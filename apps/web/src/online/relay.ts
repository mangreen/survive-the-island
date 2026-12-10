/** 連到中繼伺服器：socket.io 的細節只放這裡，其他地方只看到 peerhost 的連線與大廳邏輯。 */
import {
  joinRelayRoom,
  openRelayRoom,
  resumeRelayRoom,
  type FromHub,
  type KitToGuest,
  type SocketLike,
  type ToHub,
} from '@sti/peerhost';
import type { SeatState } from '@sti/room';
import type { GameEvent } from '@sti/rules';
import { io } from 'socket.io-client';
import type { JoinRoom, OpenRoom, ResumeRoom } from '../game/lobby';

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

export const openerFor =
  (socket: SocketLike): OpenRoom =>
  (onPeer, options) =>
    openRelayRoom<ToHub, FromHost>(
      socket,
      { game: RELAY_GAME, ...(options?.hostKey ? { hostKey: options.hostKey } : {}) },
      onPeer,
    );

/** 房主頁面重整後接回自己的房間（用房號與只存在房主裝置的金鑰） */
export const resumerFor =
  (socket: SocketLike, code: string, hostKey: string): ResumeRoom =>
  (onPeer) =>
    resumeRelayRoom<ToHub, FromHost>(socket, { code, hostKey }, onPeer);

export const joinerFor =
  (socket: SocketLike, code: string): JoinRoom =>
  () =>
    joinRelayRoom<FromHost, ToHub>(socket, code);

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
