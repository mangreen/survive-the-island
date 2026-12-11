/**
 * 把瀏覽器的 `RTCPeerConnection` 包成 peerhost 的 `RtcPeer`。
 * 只在這裡碰 WebRTC：peerhost 本身不依賴任何 WebRTC 型別，也不內建伺服器位址。
 *
 * 隱私與連線說明：
 * - 直連會讓對方的瀏覽器看到你的網路位址（IP）。這個遊戲只和你邀請的朋友連，房號就是邀請。
 * - STUN 用公開服務（只用來查自己的對外位址，**不轉送任何遊戲內容**）；不使用 TURN，
 *   打不通（例如對稱 NAT）就留在中繼，遊戲照常。
 */
import type { DirectChannel, RtcFactory, RtcPeer } from '@sti/peerhost';

/** 公開的 STUN（使用者 2026-12-09 同意）；之後要換自己的只改這裡 */
export const ICE_SERVERS: readonly { readonly urls: string }[] = [
  { urls: 'stun:stun.l.google.com:19302' },
];

/** 資料通道的名字（只有一條） */
const CHANNEL_LABEL = 'peerhost';

function wrapChannel(channel: RTCDataChannel): {
  channel: DirectChannel;
  onOpen: (run: () => void) => void;
} {
  return {
    channel: {
      get isOpen() {
        return channel.readyState === 'open';
      },
      send: (text) => channel.send(text),
      onMessage: (handler) =>
        channel.addEventListener('message', (event) => {
          if (typeof event.data === 'string') handler(event.data);
        }),
      onClose: (handler) => {
        channel.addEventListener('close', handler);
        channel.addEventListener('error', handler);
      },
      close: () => channel.close(),
      buffered: () => channel.bufferedAmount,
    },
    onOpen: (run) => channel.addEventListener('open', run, { once: true }),
  };
}

function browserPeer(servers: readonly { readonly urls: string }[]): RtcPeer {
  const pc = new RTCPeerConnection({ iceServers: servers.map((server) => ({ ...server })) });
  let onChannel: ((channel: DirectChannel, onOpen: (run: () => void) => void) => void) | null =
    null;
  let onCandidate: ((candidate: unknown) => void) | null = null;
  const failed: (() => void)[] = [];
  /** 遠端描述還沒設好就先到的候選：先放著 */
  let pending: RTCIceCandidateInit[] = [];

  pc.addEventListener('icecandidate', (event) => {
    if (event.candidate) onCandidate?.(event.candidate.toJSON());
  });
  pc.addEventListener('connectionstatechange', () => {
    if (pc.connectionState === 'failed' || pc.connectionState === 'closed')
      for (const run of failed) run();
  });
  pc.addEventListener('datachannel', (event) => {
    const wrapped = wrapChannel(event.channel);
    onChannel?.(wrapped.channel, wrapped.onOpen);
  });

  const flush = async () => {
    const ready = pending;
    pending = [];
    for (const candidate of ready) await pc.addIceCandidate(candidate);
  };
  const describe = async (): Promise<string> => {
    await pc.setLocalDescription();
    return JSON.stringify(pc.localDescription);
  };

  return {
    async createOffer() {
      const wrapped = wrapChannel(pc.createDataChannel(CHANNEL_LABEL, { ordered: true }));
      onChannel?.(wrapped.channel, wrapped.onOpen);
      return describe();
    },
    async acceptOffer(offer) {
      await pc.setRemoteDescription(JSON.parse(offer) as RTCSessionDescriptionInit);
      const answer = await describe();
      await flush();
      return answer;
    },
    async acceptAnswer(answer) {
      await pc.setRemoteDescription(JSON.parse(answer) as RTCSessionDescriptionInit);
      await flush();
    },
    async addCandidate(candidate) {
      if (pc.remoteDescription) await pc.addIceCandidate(candidate as RTCIceCandidateInit);
      else pending.push(candidate as RTCIceCandidateInit);
    },
    onCandidate: (handler) => void (onCandidate = handler),
    onChannel: (handler) => void (onChannel = handler),
    onFailed: (handler) => void failed.push(handler),
    close: () => pc.close(),
  };
}

/** 網址帶 `?direct=0` 可以關掉直連（除錯用，等於「這端沒有直連能力」，會留在中繼） */
export const directEnabled = (search: string): boolean =>
  new URLSearchParams(search).get('direct') !== '0';

/** 這個瀏覽器可以直連就回傳工廠，不能（或被關掉）就回傳 undefined */
export function browserRtc(search: string = location.search): RtcFactory | undefined {
  if (typeof RTCPeerConnection === 'undefined' || !directEnabled(search)) return undefined;
  return () => browserPeer(ICE_SERVERS);
}
