/**
 * 經過中繼伺服器的連線：訊息型別，以及把 socket 包成 `Link` 的轉接器。
 * 不依賴任何套件：socket 物件（例如 socket.io-client 的）由呼叫端傳進來，只要符合 `SocketLike`。
 * 中繼只轉發，不看也不改訊息內容（`body` 是不透明的 JSON）。
 */
import type { Link } from './link';
import { systemTimers, type Timers as KeepTimers } from './options';

/** socket.io 的 socket 的最小子集 */
export interface SocketLike {
  emit(event: string, ...args: unknown[]): unknown;
  on(event: string, handler: (...args: never[]) => void): unknown;
  disconnect(): unknown;
}

/** 中繼拒絕的原因：找不到房、房滿了、房間太多、格式不對、遊戲代號不認得、來源不允許、
 * 太忙（流量預算用完）、開房太頻繁、房主重整中（`host-away`：房間還在，稍後再試）。
 * 房主換人才會有的：`unsupported`（這個中繼／遊戲沒開）、`no-escrow`（沒託管鑰匙）、
 * `host-present`（房主還在）、`too-early`（房主離開還不夠久）、`taken`（已經被別人接手）、
 * `replaced`（你的房主身分已被接手的人取代） */
export type RelayDeny =
  | 'no-room'
  | 'room-full'
  | 'too-many-rooms'
  | 'bad-request'
  | 'unknown-game'
  | 'forbidden'
  | 'busy'
  | 'rate-limited'
  | 'host-away'
  | 'unsupported'
  | 'no-escrow'
  | 'host-present'
  | 'too-early'
  | 'taken'
  | 'replaced';

/** 事件名稱與內容（客人與房主各自可以送、收的） */
export const RELAY_EVENTS = {
  /** 房主 → 中繼：開一間房 */
  hostCreate: 'host:create',
  /** 房主 → 中繼：頁面重整後用房號與金鑰接回自己的房間 */
  hostResume: 'host:resume',
  /** 房主 → 中繼：我要離開了，馬上關房（不是重整，不用保留） */
  hostClose: 'host:close',
  /** 房主 → 中繼：託管備份鑰匙與接手憑證的雜湊（房主換人用；中繼只放記憶體） */
  hostEscrow: 'host:escrow',
  /** 客人 → 中繼：房主不見夠久之後，用接手憑證與新的房主金鑰接手成為房主（先到先得） */
  hostClaim: 'host:claim',
  /** 客人 → 中繼：用房號加入 */
  guestJoin: 'guest:join',
  /** 客人 → 房主 */
  toHost: 'to-host',
  /** 房主 → 某位客人 */
  toPeer: 'to-peer',
  /** 房主 → 中繼：請中繼把某位客人踢掉 */
  kick: 'kick',
  /** 中繼 → 房主 */
  peerOpen: 'peer-open',
  peerMsg: 'peer-msg',
  peerClose: 'peer-close',
  /** 中繼 → 客人 */
  hostMsg: 'host-msg',
  hostDown: 'host-down',
  /** 中繼 → 房主與客人：房間被中繼關閉（資訊用，接著連線會被斷開）；原因有 `idle`（閒置）、`busy`（中繼的流量預算用完） */
  roomClosed: 'room-closed',
} as const;

export type HostCreateAck =
  | { readonly ok: true; readonly code: string; readonly escrowKey?: string }
  | { readonly ok: false; readonly reason: RelayDeny; readonly retryAfterMs?: number };
export type GuestJoinAck =
  { readonly ok: true; readonly peer: number } | { readonly ok: false; readonly reason: RelayDeny };

export interface RelayRoom {
  readonly code: string;
  /** 關掉房間（所有客人會收到斷線） */
  close(): void;
}

type PeerLink<In, Out> = Link<In, Out>;

export type OpenRelayResult =
  | { readonly ok: true; readonly room: RelayRoom }
  | { readonly ok: false; readonly reason: RelayDeny | 'closed' };

/**
 * 房主：向中繼開一間房；每位客人連進來時呼叫 `onPeer`，給一條可以直接 `host.attach` 的連線。
 * 連線上收到的是客人送來的訊息，送出的是給那位客人的訊息。
 *
 * `hostKey`（選用）：房主金鑰，客人端用安全亂數產生、至少 32 字元，存在房主自己的裝置。
 * 帶了金鑰的房間，房主頁面重整後可以用 `resumeRelayRoom` 接回；沒帶就照舊，房主一斷線房間就關。
 */
export function openRelayRoom<In, Out>(
  socket: SocketLike,
  options: { readonly game: string; readonly hostKey?: string },
  onPeer: (link: PeerLink<In, Out>, peer: number) => void,
): Promise<OpenRelayResult> {
  return hostRoom(
    socket,
    RELAY_EVENTS.hostCreate,
    { game: options.game, ...(options.hostKey === undefined ? {} : { hostKey: options.hostKey }) },
    onPeer,
  );
}

/** 房主：頁面重整後用房號與金鑰接回自己的房間（客人會斷線並自動重連回來）。金鑰不對、房間已關都會失敗 */
export function resumeRelayRoom<In, Out>(
  socket: SocketLike,
  options: { readonly code: string; readonly hostKey: string },
  onPeer: (link: PeerLink<In, Out>, peer: number) => void,
): Promise<OpenRelayResult> {
  return hostRoom(socket, RELAY_EVENTS.hostResume, options, onPeer);
}

/** 接手結果：成功時多一把中繼交還的備份鑰匙（用來解開客人手上的備份）；太早時 `retryAfterMs` 是還要等多久 */
export type ClaimRelayResult =
  | { readonly ok: true; readonly room: RelayRoom; readonly escrowKey: string }
  | { readonly ok: false; readonly reason: RelayDeny | 'closed'; readonly retryAfterMs?: number };

/**
 * 客人：房主不見夠久後，向中繼接手成為新房主（房主換人，見 ADR-0005）。
 * `claimSecret` 是舊房主交給客人的接手憑證；`hostKey` 是新房主自己產生的新金鑰（取代舊的，舊房主就接不回去）。
 * 成功後行為和 `openRelayRoom` 一樣（每位客人連進來呼叫 `onPeer`）。先到先得，後到的得到 `taken`。
 */
export async function claimRelayRoom<In, Out>(
  socket: SocketLike,
  options: { readonly code: string; readonly claimSecret: string; readonly hostKey: string },
  onPeer: (link: PeerLink<In, Out>, peer: number) => void,
): Promise<ClaimRelayResult> {
  const result = await hostRoom<In, Out>(socket, RELAY_EVENTS.hostClaim, options, onPeer);
  if (!result.ok) return result;
  if (result.escrowKey === undefined) {
    result.room.close();
    return { ok: false, reason: 'closed' };
  }
  return { ok: true, room: result.room, escrowKey: result.escrowKey };
}

/**
 * 房主：把備份鑰匙與接手憑證的雜湊託管在中繼（只放記憶體）。
 * 房主不見夠久後，持有憑證的客人才能向中繼取回鑰匙。中繼沒開這個功能會回 `unsupported`。
 * 每次房主換人後，新房主要用新的鑰匙與憑證重新託管。
 */
export function escrowBackupKey(
  socket: SocketLike,
  options: { readonly key: string; readonly claimHash: string },
): Promise<{ readonly ok: true } | { readonly ok: false; readonly reason: RelayDeny | 'closed' }> {
  return new Promise((resolve) => {
    let answered = false;
    socket.on('disconnect', (() => {
      if (!answered) resolve({ ok: false, reason: 'closed' });
    }) as never);
    socket.emit(RELAY_EVENTS.hostEscrow, options, (ack: { ok: boolean; reason?: RelayDeny }) => {
      answered = true;
      resolve(ack.ok ? { ok: true } : { ok: false, reason: ack.reason ?? 'bad-request' });
    });
  });
}

/** 房主明確離開時，等中繼收到「關房」後斷線的最長時間 */
const HOST_CLOSE_FALLBACK_MS = 2000;

/** 這個套件不依賴瀏覽器或 Node 的型別，計時器從全域取 */
interface Timers {
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}

type HostRoomResult =
  | { readonly ok: true; readonly room: RelayRoom; readonly escrowKey?: string }
  | { readonly ok: false; readonly reason: RelayDeny | 'closed'; readonly retryAfterMs?: number };

function hostRoom<In, Out>(
  socket: SocketLike,
  event: string,
  request: unknown,
  onPeer: (link: PeerLink<In, Out>, peer: number) => void,
): Promise<HostRoomResult> {
  const peers = new Map<
    number,
    { readonly messages: ((m: In) => void)[]; readonly closes: (() => void)[]; open: boolean }
  >();

  socket.on(RELAY_EVENTS.peerOpen, ((data: { peer: number }) => {
    const state = { messages: [] as ((m: In) => void)[], closes: [] as (() => void)[], open: true };
    peers.set(data.peer, state);
    onPeer(
      {
        send: (message) => {
          if (state.open) socket.emit(RELAY_EVENTS.toPeer, { peer: data.peer, body: message });
        },
        onMessage: (handler) => void state.messages.push(handler),
        onClose: (handler) => void state.closes.push(handler),
        close: () => {
          if (!state.open) return;
          state.open = false;
          socket.emit(RELAY_EVENTS.kick, { peer: data.peer });
          for (const handler of state.closes) handler();
        },
      },
      data.peer,
    );
  }) as never);
  socket.on(RELAY_EVENTS.peerMsg, ((data: { peer: number; body: In }) => {
    const state = peers.get(data.peer);
    if (!state?.open) return;
    for (const handler of state.messages) handler(data.body);
  }) as never);
  socket.on(RELAY_EVENTS.peerClose, ((data: { peer: number }) => {
    const state = peers.get(data.peer);
    peers.delete(data.peer);
    if (!state?.open) return;
    state.open = false;
    for (const handler of state.closes) handler();
  }) as never);

  return new Promise((resolve) => {
    socket.on('disconnect', (() => {
      resolve({ ok: false, reason: 'closed' }); // 還沒收到回覆就斷了
      for (const state of peers.values()) {
        if (!state.open) continue;
        state.open = false;
        for (const handler of state.closes) handler();
      }
      peers.clear();
    }) as never);
    socket.emit(event, request, (ack: HostCreateAck) => {
      resolve(
        ack.ok
          ? {
              ok: true,
              ...(ack.escrowKey === undefined ? {} : { escrowKey: ack.escrowKey }),
              room: {
                code: ack.code,
                // 明確離開：告訴中繼馬上關房（不是重整）。斷線交給中繼收到後去做，
                // 這樣關房訊息一定先到；如果中繼一直沒動作（舊版、網路不通），2 秒後自己斷線
                close: () => {
                  socket.emit(RELAY_EVENTS.hostClose, {});
                  const timers = globalThis as unknown as Timers;
                  const fallback = timers.setTimeout(
                    () => socket.disconnect(),
                    HOST_CLOSE_FALLBACK_MS,
                  );
                  socket.on('disconnect', (() => timers.clearTimeout(fallback)) as never);
                },
              },
            }
          : {
              ok: false,
              reason: ack.reason,
              ...(ack.retryAfterMs === undefined ? {} : { retryAfterMs: ack.retryAfterMs }),
            },
      );
    });
  });
}

/** 客人：用房號加入；成功後給一條和房主溝通的連線（斷線或房主離開都會觸發 `onClose`） */
export function joinRelayRoom<In, Out>(
  socket: SocketLike,
  code: string,
): Promise<
  | { readonly ok: true; readonly link: PeerLink<In, Out> }
  | { readonly ok: false; readonly reason: RelayDeny | 'closed' }
> {
  const messages: ((m: In) => void)[] = [];
  const closes: (() => void)[] = [];
  let open = true;
  const closeAll = () => {
    if (!open) return;
    open = false;
    for (const handler of closes) handler();
  };
  socket.on(RELAY_EVENTS.hostMsg, ((data: { body: In }) => {
    if (!open) return;
    for (const handler of messages) handler(data.body);
  }) as never);
  socket.on(RELAY_EVENTS.hostDown, closeAll as never);

  return new Promise((resolve) => {
    socket.on('disconnect', (() => {
      resolve({ ok: false, reason: 'closed' });
      closeAll();
    }) as never);
    socket.emit(RELAY_EVENTS.guestJoin, { code }, (ack: GuestJoinAck) => {
      if (!ack.ok) {
        // 先回報真正的原因：斷線事件也會把這個 Promise 結束（原因是 closed），先到的算
        resolve({ ok: false, reason: ack.reason });
        socket.disconnect();
        return;
      }
      resolve({
        ok: true,
        link: {
          send: (message) => {
            if (open) socket.emit(RELAY_EVENTS.toHost, { body: message });
          },
          onMessage: (handler) => void messages.push(handler),
          onClose: (handler) => void closes.push(handler),
          close: () => {
            socket.disconnect();
            closeAll();
          },
        },
      });
    });
  });
}

/** 房主的中繼連線意外斷掉後，重試的間隔（毫秒）；用完最後一個就一直用最後一個 */
export const KEEP_ROOM_DELAYS: readonly number[] = [1000, 2000, 3000, 5000];

export interface KeepRoomOptions<In, Out> {
  readonly code: string;
  readonly hostKey: string;
  /** 每位客人連進來（包含接回後）都呼叫，和開房時同一個 */
  readonly onPeer: (link: PeerLink<In, Out>, peer: number) => void;
  /** 重新連到中繼；連不上回傳 null */
  readonly reconnect: () => Promise<SocketLike | null>;
  /** 連線狀態變化：斷線（false）、接回（true）；畫面可以據此告訴房主「是你自己斷線了」 */
  readonly onConnection?: (up: boolean) => void;
  /** 接回時發現房主身分已被別人接手（`replaced`）：不會再重試；通常要把自己降級成客人 */
  readonly onReplaced?: () => void;
  readonly timers?: KeepTimers;
  readonly delays?: readonly number[];
}

/**
 * 房主在頁面沒重整的情況下，中繼連線意外斷了（手機切去別的 App、網路切換、休眠喚醒）：
 * 自動重連中繼，用房號與房主金鑰接回同一間房，客人自己會重連回來。
 * 房間已經不在或金鑰不對就放棄；回傳的 `close` 才是明確關房（不再重試）。
 * 只有開房時帶了 `hostKey` 的房間接得回來。
 */
export function keepRelayRoom<In, Out>(
  socket: SocketLike,
  room: RelayRoom,
  options: KeepRoomOptions<In, Out>,
): RelayRoom {
  const timers = options.timers ?? systemTimers;
  const delays = options.delays?.length ? options.delays : KEEP_ROOM_DELAYS;
  let current: { readonly socket: SocketLike; readonly room: RelayRoom } = { socket, room };
  let stopped = false;
  let busy = false;
  let timer: unknown = null;
  let attempt = 0;

  const schedule = () => {
    if (stopped || busy || timer !== null) return;
    const wait = delays[Math.min(attempt, delays.length - 1)]!;
    attempt++;
    timer = timers.set(() => {
      timer = null;
      void retry();
    }, wait);
  };

  const down = () => {
    options.onConnection?.(false);
    schedule();
  };
  const watch = (target: SocketLike) =>
    target.on('disconnect', (() => {
      if (current.socket === target) down();
    }) as never);

  async function retry() {
    busy = true;
    const next = await options.reconnect().catch(() => null);
    if (stopped || !next) {
      busy = false;
      next?.disconnect();
      if (!stopped) schedule();
      return;
    }
    let dropped = false;
    next.on('disconnect', (() => {
      dropped = true;
      if (current.socket === next) down();
    }) as never);
    const result = await resumeRelayRoom<In, Out>(
      next,
      { code: options.code, hostKey: options.hostKey },
      options.onPeer,
    );
    busy = false;
    if (stopped) {
      if (result.ok) result.room.close();
      else next.disconnect();
      return;
    }
    if (!result.ok) {
      next.disconnect();
      // 暫時連不上才再試；房間不在（保留時間過了、中繼重啟）或金鑰不對就放棄
      if (
        result.reason === 'closed' ||
        result.reason === 'busy' ||
        result.reason === 'rate-limited'
      ) {
        schedule();
      } else {
        stopped = true;
        if (result.reason === 'replaced') options.onReplaced?.();
      }
      return;
    }
    current = { socket: next, room: result.room };
    attempt = 0;
    if (dropped) down();
    else options.onConnection?.(true);
  }

  watch(socket);
  return {
    code: room.code,
    close() {
      stopped = true;
      if (timer !== null) timers.clear(timer);
      timer = null;
      current.room.close();
    },
  };
}
