/** 連到中繼伺服器：socket.io 的細節只放這裡，其他地方只看到 peerhost 的連線與大廳邏輯。 */
import {
  joinRelayRoom,
  keepRelayRoom,
  openRelayRoom,
  resumeRelayRoom,
  startEscrow,
  systemTimers,
  takeOverRoom,
  upgradeLink,
  type FromHub,
  type KitToGuest,
  type SocketLike,
  type ToHub,
} from '@sti/peerhost';
import type { SeatState } from '@sti/room';
import type { Action, GameEvent } from '@sti/rules';
import { io } from 'socket.io-client';
import type { ClaimRoom } from '../game/migration';
import type {
  EscrowKeys,
  GuestSide,
  HostSide,
  JoinRoom,
  OpenRoom,
  ResumeRoom,
} from '../game/lobby';
import { browserRtc } from './rtc';
import type { PeerRoutes } from './peerRoutes';
import type { RouteStore } from './route';

export interface RelayEnv {
  readonly VITE_RELAY_URL?: string | undefined;
  readonly DEV: boolean;
}

/** 中繼的位址；沒設定也不是開發模式就回傳 null（這個版本沒有中繼可連） */
export function relayUrl(env: RelayEnv, hostname: string): string | null {
  const given = env.VITE_RELAY_URL?.trim();
  if (given) return given;
  return env.DEV ? `http://${hostname}:8787` : null;
}

export const currentRelayUrl = (): string | null =>
  relayUrl(
    { VITE_RELAY_URL: import.meta.env.VITE_RELAY_URL, DEV: import.meta.env.DEV },
    location.hostname,
  );

type FromHost = FromHub<KitToGuest<SeatState, GameEvent>>;

/** 連線逾時或失敗就回傳 `unreachable` */
export function connectRelay(
  url: string,
  options: {
    /** 逾時（毫秒）。免費主機閒置後會休眠，第一次連線要等約 1 分鐘，所以預設給 75 秒 */
    readonly timeoutMs?: number;
    /** 連線超過 `slowMs` 還沒好時通知一次（畫面可以提示「中繼可能在喚醒中」） */
    readonly onSlow?: () => void;
    readonly slowMs?: number;
  } = {},
): Promise<{ readonly ok: true; readonly socket: SocketLike } | { readonly ok: false }> {
  const timeoutMs = options.timeoutMs ?? 75_000;
  return new Promise((resolve) => {
    const socket = io(url, { transports: ['websocket'], reconnection: false, timeout: timeoutMs });
    const fail = () => {
      clearTimeout(slow);
      socket.disconnect();
      resolve({ ok: false });
    };
    const timer = setTimeout(fail, timeoutMs + 500);
    const slow = setTimeout(() => options.onSlow?.(), options.slowMs ?? 3000);
    socket.once('connect', () => {
      clearTimeout(timer);
      clearTimeout(slow);
      resolve({ ok: true, socket: socket as unknown as SocketLike });
    });
    socket.once('connect_error', () => {
      clearTimeout(timer);
      fail();
    });
  });
}

/** 這款遊戲在中繼上的代號（中繼的 GAME／GAMES 要列同一個） */
export const RELAY_GAME = 'survive-the-island';

/**
 * 每位客人的連線都在背景嘗試升級成直連（房主是回應方）；打不通就留在中繼。
 * `rtc` 預設用瀏覽器的 WebRTC，沒有（或網址帶 `?direct=0`）就不升級。
 */
const upgradeGuest = (
  link: HostSide,
  peer: number,
  peers: PeerRoutes | undefined,
  rtc = browserRtc(),
): HostSide => {
  const wrapped = rtc ? upgradeLink(link, { role: 'answer', rtc, timers: systemTimers }) : link;
  if (peers) {
    peers.set(peer, 'relay');
    if (rtc) (wrapped as ReturnType<typeof upgradeLink>).onRoute((route) => peers.set(peer, route));
    wrapped.onClose(() => peers.set(peer, null));
  }
  return wrapped;
};

/** 房主的中繼連線意外斷掉時怎麼重連（重新連中繼；連不上回傳 null） */
export type Reconnect = () => Promise<SocketLike | null>;

export const reconnectRelay =
  (url: string): Reconnect =>
  async () => {
    const connection = await connectRelay(url, { timeoutMs: 15_000 });
    return connection.ok ? connection.socket : null;
  };

export const openerFor =
  (
    socket: SocketLike,
    peers?: PeerRoutes,
    reconnect?: Reconnect,
    relayDown?: { set(down: boolean): void },
    /** 房主身分被別人接手了（換人）：不會再重試，通常要把自己降級成客人 */
    onReplaced?: () => void,
  ): OpenRoom =>
  async (onPeer, options) => {
    const attach = (link: HostSide, peer: number) => onPeer(upgradeGuest(link, peer, peers), peer);
    const opened = await openRelayRoom<ToHub, FromHost>(
      socket,
      { game: RELAY_GAME, ...(options?.hostKey ? { hostKey: options.hostKey } : {}) },
      attach,
    );
    if (!opened.ok || !reconnect || !options?.hostKey) return opened;
    return {
      ok: true,
      room: keepRelayRoom(socket, opened.room, {
        code: opened.room.code,
        hostKey: options.hostKey,
        onPeer: attach,
        reconnect,
        onConnection: (up) => relayDown?.set(!up),
        ...(onReplaced ? { onReplaced } : {}),
      }),
    };
  };

/** 房主頁面重整後接回自己的房間（用房號與只存在房主裝置的金鑰） */
export const resumerFor =
  (
    socket: SocketLike,
    code: string,
    hostKey: string,
    peers?: PeerRoutes,
    reconnect?: Reconnect,
    relayDown?: { set(down: boolean): void },
    onReplaced?: () => void,
  ): ResumeRoom =>
  async (onPeer) => {
    const attach = (link: HostSide, peer: number) => onPeer(upgradeGuest(link, peer, peers), peer);
    const resumed = await resumeRelayRoom<ToHub, FromHost>(socket, { code, hostKey }, attach);
    if (!resumed.ok || !reconnect) return resumed;
    return {
      ok: true,
      room: keepRelayRoom(socket, resumed.room, {
        code,
        hostKey,
        onPeer: attach,
        reconnect,
        onConnection: (up) => relayDown?.set(!up),
        ...(onReplaced ? { onReplaced } : {}),
      }),
    };
  };

/**
 * 房主換人：向中繼託管新的備份鑰匙與接手憑證（開局、接回、接手後都做一次）。
 * 中繼沒開換人或連線有問題就回傳 null：這一局照舊，只是不能換人。
 */
export const escrowFor =
  (socket: SocketLike): EscrowKeys =>
  async () => {
    const started = await startEscrow(socket).catch(() => null);
    return started?.ok ? { key: started.key, claimSecret: started.claimSecret } : null;
  };

/** 客人接手：向中繼取回房主身分與備份鑰匙、開啟自己保管的備份，成為新房主（接手後的連線照房主的方式維持） */
export const claimerFor =
  (
    socket: SocketLike,
    code: string,
    peers?: PeerRoutes,
    reconnect?: Reconnect,
    relayDown?: { set(down: boolean): void },
    onReplaced?: () => void,
  ): ClaimRoom =>
  async (onPeer, input) => {
    const attach = (link: HostSide, peer: number) => onPeer(upgradeGuest(link, peer, peers), peer);
    const taken = await takeOverRoom<ToHub, FromHost, Action>({
      socket,
      code,
      claimSecret: input.claimSecret,
      sealed: input.sealed,
      newHostKey: input.hostKey,
      onPeer: attach,
    });
    if (!taken.ok) return taken;
    return {
      ok: true,
      snapshot: taken.snapshot,
      room: reconnect
        ? keepRelayRoom(socket, taken.room, {
            code,
            hostKey: input.hostKey,
            onPeer: attach,
            reconnect,
            onConnection: (up) => relayDown?.set(!up),
            ...(onReplaced ? { onReplaced } : {}),
          })
        : taken.room,
    };
  };

/** 客人是提出方；`route` 會跟著連線現在走中繼或直連更新（每條新連線從中繼開始） */
export const joinerFor =
  (socket: SocketLike, code: string, route?: RouteStore, rtc = browserRtc()): JoinRoom =>
  async () => {
    const joined = await joinRelayRoom<FromHost, ToHub>(socket, code);
    if (!joined.ok || !rtc) return joined;
    const link = upgradeLink(joined.link, { role: 'offer', rtc, timers: systemTimers });
    route?.set('relay');
    link.onRoute((next) => route?.set(next));
    return { ok: true, link: link as GuestSide };
  };

/** 房號：大寫字母與數字（和中繼一致，不含容易看錯的 I、O、0、1），5 碼 */
export const ROOM_CODE = /^[A-HJ-NP-Z2-9]{5}$/;
export const cleanCode = (text: string): string =>
  text
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 5);

/** 分享連結：目前這頁的網址加上 ?room=房號 */
export function shareLink(code: string, base: string = location.href): string {
  const url = new URL(base);
  url.search = '';
  url.hash = '';
  url.searchParams.set('room', code);
  return url.toString();
}

/** 從網址讀分享連結帶的房號（不合格式就當沒有） */
export function roomFromSearch(search: string): string | null {
  const code = cleanCode(new URLSearchParams(search).get('room') ?? '');
  return ROOM_CODE.test(code) ? code : null;
}
