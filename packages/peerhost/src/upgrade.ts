/**
 * 把一條可靠的連線（通常是經過中繼的 WebSocket）在背景升級成 WebRTC 直連，並且**不丟、不重、不亂序**地切換。
 *
 * 做法（標記法）：
 * 1. 兩端先照常走原本的連線（中繼）。信令（offer／answer／ICE）也走這條連線，用保留的 `$ph` 欄位夾在一般訊息之間。
 * 2. 資料通道在兩端都打開、而且各自確認對方也收得到（互送一則 `hi`）之後，**各自獨立**切換自己這個方向：
 *    先在原本的連線上送一個「切換」標記，之後的訊息都改走資料通道。
 * 3. 收的一端：資料通道來的訊息先暫存，等原本連線上對方的標記到了（原本連線有序，標記之前的訊息一定已經交出去）
 *    才依序交出暫存的與之後的訊息。
 * 4. 失敗：還沒切換（任何一個方向）就失敗，默默放棄、繼續走中繼；**已經切換之後**才失敗，因為無法確定哪些訊息遺失，
 *    整條連線當作中斷（`onClose`）處理，上層照一般斷線流程重連、重送當前畫面，不悄悄補。
 *
 * 只有一端提供 `rtc`、或對面是不認得 `$ph` 的舊版時，不會升級，連線維持原樣。
 * peerhost 不依賴任何 WebRTC 型別：實際的 `RTCPeerConnection` 由呼叫端包成 `RtcPeer` 傳入
 * （測試用 `simulatedRtc`，在虛擬時鐘下完整驗證切換過程）。
 */
import type { Link } from './link';
import type { Timers } from './options';

/** 打通後的資料通道（可靠、有序的文字訊息） */
export interface DirectChannel {
  /** 通道現在是否可以送（`open`） */
  readonly isOpen: boolean;
  send(text: string): void;
  onMessage(handler: (text: string) => void): void;
  onClose(handler: () => void): void;
  close(): void;
  /** 選用：已交給傳輸層、對方還沒收到的位元組（資料通道的 `bufferedAmount`） */
  buffered?(): number;
}

/** 對 `RTCPeerConnection` 的最小包裝：兩端都用同一個形狀，信令內容對這一層是不透明的 */
export interface RtcPeer {
  /** 提出方：產生 offer（同時建立資料通道） */
  createOffer(): Promise<string>;
  /** 回應方：收到 offer，回 answer */
  acceptOffer(offer: string): Promise<string>;
  /** 提出方：收到 answer */
  acceptAnswer(answer: string): Promise<void>;
  /** 收到對方的 ICE 候選 */
  addCandidate(candidate: unknown): Promise<void>;
  /** 本端產生了 ICE 候選，要傳給對方 */
  onCandidate(handler: (candidate: unknown) => void): void;
  /** 資料通道出現（不一定已經打開，用 `isOpen` 與 `onOpen` 判斷） */
  onChannel(handler: (channel: DirectChannel, onOpen: (run: () => void) => void) => void): void;
  /** 整條 WebRTC 連線失敗（ICE 失敗、中斷）；通道本身關閉另外由 `DirectChannel.onClose` 通知 */
  onFailed(handler: () => void): void;
  close(): void;
}

export type RtcFactory = () => RtcPeer;

/** 這條連線現在走哪裡 */
export type Route = 'relay' | 'direct';

export interface UpgradedLink<In, Out> extends Link<In, Out> {
  /** 現在送出的訊息走哪裡（接收兩個方向各自切換，這裡指「我送出」的方向） */
  route(): Route;
  /** 路徑改變時通知（切到直連、或直連失敗退回中繼——退回只會發生在切換之前） */
  onRoute(handler: (route: Route) => void): void;
}

export interface UpgradeOptions {
  /** `offer`：由這端發起（建議客人）；`answer`：等對方發起（建議房主）。兩端要相反 */
  readonly role: 'offer' | 'answer';
  /** 沒有（瀏覽器不支援、使用者關閉）就不升級，連線維持原樣 */
  readonly rtc?: RtcFactory | undefined;
  readonly timers: Timers;
  /** 開始協商後多久還沒切換成功就放棄、留在原本的連線（毫秒），預設 15 秒 */
  readonly timeoutMs?: number;
}

export const DEFAULT_UPGRADE_TIMEOUT_MS = 15_000;

/** 夾在一般訊息之間的保留欄位 */
const CONTROL = '$ph';

type Control =
  | { readonly [CONTROL]: 'offer'; readonly sdp: string }
  | { readonly [CONTROL]: 'answer'; readonly sdp: string }
  | { readonly [CONTROL]: 'ice'; readonly candidate: unknown }
  /** 我之後送出的訊息都走資料通道 */
  | { readonly [CONTROL]: 'switch' };

const isControl = (value: unknown): value is Control =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as Record<string, unknown>)[CONTROL] === 'string';

export function upgradeLink<In, Out>(
  base: Link<In, Out>,
  options: UpgradeOptions,
): UpgradedLink<In, Out> {
  const messages: ((message: In) => void)[] = [];
  const closes: (() => void)[] = [];
  const routes: ((route: Route) => void)[] = [];
  const timeoutMs = options.timeoutMs ?? DEFAULT_UPGRADE_TIMEOUT_MS;

  let closed = false;
  let peer: RtcPeer | null = null;
  let channel: DirectChannel | null = null;
  /** 對方的資料通道也打開了（收到它的 hi） */
  let peerOpen = false;
  /** 我送出的方向已經切到資料通道 */
  let switched = false;
  /** 對方的標記到了：資料通道來的訊息可以交出去了 */
  let peerSwitched = false;
  let queued: In[] = [];
  let giveUpTimer: unknown = null;
  /** 信令一則一則依序處理（offer、ICE 都是非同步） */
  let chain: Promise<void> = Promise.resolve();

  const deliver = (message: In) => {
    for (const handler of messages) handler(message);
  };

  const sendControl = (control: Control) => {
    if (!closed) base.send(control as unknown as Out);
  };

  const shutdown = () => {
    if (giveUpTimer !== null) options.timers.clear(giveUpTimer);
    giveUpTimer = null;
    channel?.close();
    peer?.close();
    channel = null;
    peer = null;
    queued = [];
  };

  /** 整條連線結束：原本的連線一起關，上層走一般斷線流程 */
  const closeAll = () => {
    if (closed) return;
    closed = true;
    shutdown();
    base.close();
    for (const handler of closes) handler();
  };

  /** 升級失敗：還沒切換就默默退回中繼，切換過了就當連線中斷 */
  const fail = () => {
    if (closed || (peer === null && channel === null)) return;
    if (switched || peerSwitched) return closeAll();
    shutdown();
  };

  const trySwitch = () => {
    if (closed || switched || channel === null || !channel.isOpen || !peerOpen) return;
    switched = true;
    sendControl({ [CONTROL]: 'switch' });
    for (const handler of routes) handler('direct');
  };

  const attach = (direct: DirectChannel, onOpen: (run: () => void) => void) => {
    if (closed || channel !== null) return;
    channel = direct;
    direct.onClose(fail);
    direct.onMessage((text) => {
      let message: unknown;
      try {
        message = JSON.parse(text);
      } catch {
        return; // 壞掉的內容直接丟掉
      }
      if (isControl(message)) {
        if ((message as { [CONTROL]: string })[CONTROL] === 'hi' && !peerOpen) {
          peerOpen = true;
          // 我先前送的 hi 可能在對方通道還沒打開時掉了：第一次聽到對方的 hi 時再回一則
          if (direct.isOpen) direct.send(JSON.stringify({ [CONTROL]: 'hi' }));
          trySwitch();
        }
        return;
      }
      if (peerSwitched) deliver(message as In);
      else queued.push(message as In);
    });
    const opened = () => {
      if (closed || channel !== direct) return;
      direct.send(JSON.stringify({ [CONTROL]: 'hi' }));
      trySwitch();
    };
    if (direct.isOpen) opened();
    else onOpen(opened);
  };

  const ensurePeer = (): RtcPeer | null => {
    if (peer !== null || closed || options.rtc === undefined) return peer;
    peer = options.rtc();
    peer.onCandidate((candidate) => sendControl({ [CONTROL]: 'ice', candidate }));
    peer.onChannel(attach);
    peer.onFailed(fail);
    // 協商太久沒切換成功：放棄，留在中繼（對方已經切換的話就沒有退路，當作中斷）
    giveUpTimer = options.timers.set(() => {
      giveUpTimer = null;
      if (!switched) fail();
    }, timeoutMs);
    return peer;
  };

  const handleControl = async (control: Control) => {
    const kind = (control as { [CONTROL]: string })[CONTROL];
    if (kind === 'switch') {
      if (closed) return;
      peerSwitched = true;
      const pending = queued;
      queued = [];
      for (const message of pending) deliver(message);
      return;
    }
    if (options.rtc === undefined) return; // 這端不升級：忽略信令，對方會因逾時放棄
    if (kind === 'offer' && options.role === 'answer') {
      const rtc = ensurePeer();
      if (rtc)
        sendControl({
          [CONTROL]: 'answer',
          sdp: await rtc.acceptOffer((control as { sdp: string }).sdp),
        });
    } else if (kind === 'answer' && options.role === 'offer') {
      await peer?.acceptAnswer((control as { sdp: string }).sdp);
    } else if (kind === 'ice') {
      await peer?.addCandidate((control as { candidate: unknown }).candidate);
    }
  };

  base.onMessage((message) => {
    if (!isControl(message)) {
      if (!closed) deliver(message as In);
      return;
    }
    chain = chain.then(() => handleControl(message)).catch(fail);
  });
  base.onClose(() => {
    if (closed) return;
    closed = true;
    shutdown();
    for (const handler of closes) handler();
  });

  if (options.rtc !== undefined && options.role === 'offer') {
    const rtc = ensurePeer();
    if (rtc) {
      chain = chain
        .then(async () => sendControl({ [CONTROL]: 'offer', sdp: await rtc.createOffer() }))
        .catch(fail);
    }
  }

  return {
    send(message) {
      if (closed) return;
      if (switched && channel?.isOpen) {
        try {
          channel.send(JSON.stringify(message));
        } catch {
          closeAll();
        }
        return;
      }
      if (switched) return closeAll(); // 已經切換、通道卻不能送：訊息可能已經掉了，當作中斷
      base.send(message);
    },
    onMessage: (handler) => void messages.push(handler),
    onClose: (handler) => void closes.push(handler),
    close: closeAll,
    buffered: () => (switched ? (channel?.buffered?.() ?? 0) : (base.buffered?.() ?? 0)),
    route: () => (switched ? 'direct' : 'relay'),
    onRoute: (handler) => void routes.push(handler),
  };
}
