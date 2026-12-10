/**
 * 測試用的假 WebRTC：不碰真的網路，在虛擬時鐘下重現「協商 → 資料通道打開 → 切換」，
 * 並且可以讓協商失敗、通道中途斷線、通道延遲與原本的連線不同。
 * 給每個要用 `upgradeLink` 的遊戲在壞網路下驗證切換不丟訊息。
 */
import { simulatedPair, type NetworkConditions } from './simulated';
import type { Timers } from './options';
import type { DirectChannel, RtcFactory, RtcPeer } from './upgrade';

export interface SimulatedRtcOptions {
  readonly timers: Timers;
  readonly now: () => number;
  /** 資料通道的網路狀況（預設單程 5 毫秒）；通常比經過中繼的連線快 */
  readonly channel?: Partial<NetworkConditions>;
  /** 兩端交換完信令後，多久通道才打通（毫秒），預設 50 */
  readonly connectMs?: number;
  /** 提出方的通道比回應方晚多久才「打開」（毫秒），預設 2；拉長可以測「對方還沒打開就收到訊息」的時序 */
  readonly lateOpenMs?: number;
  /** `true`：永遠打不通（模擬對稱 NAT）；兩端的 `onFailed` 會在 `failAfterMs` 後觸發 */
  readonly unreachable?: boolean;
  readonly failAfterMs?: number;
}

export interface SimulatedRtc {
  /** 提出方（客人）與回應方（房主）用的工廠，各呼叫一次就是一個 `RTCPeerConnection` */
  readonly offerer: RtcFactory;
  readonly answerer: RtcFactory;
  /** 資料通道中途斷線（兩端的通道都收到 onClose） */
  dropChannel(): void;
  /** 資料通道改網路狀況 */
  setChannel(conditions: Partial<NetworkConditions>): void;
  /** 資料通道目前還在路上的訊息數 */
  channelInFlight(): number;
  /** 兩端的整條 WebRTC 連線失敗 */
  failPeers(): void;
}

export function simulatedRtc(options: SimulatedRtcOptions): SimulatedRtc {
  const side = {
    offer: null as null | Peer,
    answer: null as null | Peer,
  };
  let channelControl: ReturnType<typeof simulatedPair<string, string>>[2] | null = null;
  let connecting = false;

  interface Peer extends RtcPeer {
    described: boolean;
    candidates: number;
    failHandlers: (() => void)[];
    channelHandler: ((channel: DirectChannel, onOpen: (run: () => void) => void) => void) | null;
    give(channel: DirectChannel, onOpen: (run: () => void) => void): void;
    closed: boolean;
  }

  function makeChannel(link: ReturnType<typeof simulatedPair<string, string>>[0]) {
    let open = false;
    const openers: (() => void)[] = [];
    const channel: DirectChannel = {
      get isOpen() {
        return open;
      },
      send: (text) => link.send(text),
      // 還沒打開的通道收不到東西（先到的訊息掉了），和真的資料通道在極端時序下一樣
      onMessage: (handler) => link.onMessage((text) => open && handler(text)),
      onClose: (handler) => link.onClose(handler),
      close: () => link.close(),
      buffered: () => link.buffered?.() ?? 0,
    };
    return {
      channel,
      openNow() {
        open = true;
        for (const run of openers) run();
      },
      onOpen: (run: () => void) => void openers.push(run),
    };
  }

  function tryConnect() {
    const { offer, answer } = side;
    if (connecting || !offer || !answer) return;
    if (!offer.described || !answer.described || offer.candidates < 1 || answer.candidates < 1)
      return;
    connecting = true;
    if (options.unreachable) {
      options.timers.set(() => {
        for (const peer of [offer, answer]) for (const run of peer.failHandlers) run();
      }, options.failAfterMs ?? 5000);
      return;
    }
    options.timers.set(() => {
      if (offer.closed || answer.closed) return;
      const [a, b, control] = simulatedPair<string, string>({
        timers: options.timers,
        now: options.now,
        latencyMs: 5,
        ...options.channel,
      });
      channelControl = control;
      const x = makeChannel(a);
      const y = makeChannel(b);
      // 回應方的通道一出現就是打開的；提出方的晚一點才打開（兩種順序都要能處理）
      y.openNow();
      answer.give(y.channel, y.onOpen);
      offer.give(x.channel, x.onOpen);
      options.timers.set(() => x.openNow(), options.lateOpenMs ?? 2);
    }, options.connectMs ?? 50);
  }

  function create(role: 'offer' | 'answer'): RtcPeer {
    let candidateHandler: ((candidate: unknown) => void) | null = null;
    const peer: Peer = {
      described: false,
      candidates: 0,
      failHandlers: [],
      channelHandler: null,
      closed: false,
      async createOffer() {
        side.offer = peer;
        peer.described = true;
        options.timers.set(() => candidateHandler?.({ from: 'offer' }), 1);
        return 'sdp-offer';
      },
      async acceptOffer(offer) {
        if (offer !== 'sdp-offer') throw new Error('不認得的 offer');
        side.answer = peer;
        peer.described = true;
        options.timers.set(() => candidateHandler?.({ from: 'answer' }), 1);
        tryConnect();
        return 'sdp-answer';
      },
      async acceptAnswer(answer) {
        if (answer !== 'sdp-answer') throw new Error('不認得的 answer');
        tryConnect();
      },
      async addCandidate() {
        peer.candidates++;
        tryConnect();
      },
      onCandidate: (handler) => void (candidateHandler = handler),
      onChannel: (handler) => void (peer.channelHandler = handler),
      onFailed: (handler) => void peer.failHandlers.push(handler),
      give(channel, onOpen) {
        peer.channelHandler?.(channel, onOpen);
      },
      close() {
        peer.closed = true;
      },
    };
    void role;
    return peer;
  }

  return {
    offerer: () => create('offer'),
    answerer: () => create('answer'),
    dropChannel: () => channelControl?.drop(),
    setChannel: (conditions) => channelControl?.set(conditions),
    channelInFlight: () => channelControl?.inFlight() ?? 0,
    failPeers() {
      for (const peer of [side.offer, side.answer])
        for (const run of peer?.failHandlers ?? []) run();
    },
  };
}
