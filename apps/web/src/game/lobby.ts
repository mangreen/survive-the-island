/**
 * 連線大廳的邏輯（不含畫面、不碰 socket）：房主開房、等客人進來、湊齊後開局；客人加入後等房主開局。
 * 房間怎麼連到對方由呼叫端傳進來（`OpenRoom`／`JoinRoom`，正式環境是 peerhost 的 `openRelayRoom`／`joinRelayRoom`
 * 綁上 socket），所以這裡可以用記憶體連線完整測試。
 *
 * 流程：房主開房 → 客人連進來時先「暫存」（客人打的招呼不會掉）→ 房主按開始 →
 * 依真人數排座位 → 建房主 → 把房主自己的玩家（記憶體迴路）和暫存的客人依序接上去。
 * 座位號碼就是接上的順序，所以房主自己拿第一個真人座位。
 */
import {
  createGuest,
  createHost,
  loopbackPair,
  type FromHub,
  type Host,
  type KitToGuest,
  type Link,
  type Timers,
  type ToHub,
} from '@sti/peerhost';
import { survivePeerGame, type RoomSetup, type SeatState } from '@sti/room';
import type { Action, GameEvent, GameSettings, PlayerId } from '@sti/rules';
import { openOnlineSession, type JoinFailure, type OnlineGuest } from './guestPort';
import { assignSeats } from './newGame';
import { profileMeta, profileOf } from './profile';
import { botDelay, type Session } from './session';

type FromHost = FromHub<KitToGuest<SeatState, GameEvent>>;
/** 房主這一端看到的一位客人：收到客人的訊息、送出給客人的訊息 */
export type HostSide = Link<ToHub, FromHost>;
/** 客人這一端看到的房主 */
export type GuestSide = Link<FromHost, ToHub>;

export type OpenRoom = (
  onPeer: (link: HostSide, peer: number) => void,
) => Promise<
  | { readonly ok: true; readonly room: { readonly code: string; close(): void } }
  | { readonly ok: false; readonly reason: string }
>;
export type JoinRoom = () => Promise<
  { readonly ok: true; readonly link: GuestSide } | { readonly ok: false; readonly reason: string }
>;

/** 亂數與計時器：正式環境用瀏覽器的，測試傳固定的 */
export interface LobbyDeps {
  /** 回傳 n 個 32 位元亂數 */
  readonly entropy: (n: number) => Uint32Array;
  readonly newToken: () => string;
  readonly timers: Timers;
}

export const browserDeps = (): LobbyDeps => ({
  entropy: (n) => crypto.getRandomValues(new Uint32Array(n)),
  newToken: () => crypto.randomUUID(),
  timers: {
    set: (run, ms) => setTimeout(run, ms),
    clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  },
});

export interface LobbyState {
  /** 已經連進來等開局的客人（不含房主） */
  readonly guests: number;
  /** 最多還能再進幾位客人（玩家數 − 1） */
  readonly capacity: number;
  /** 目前每位真人的名字，依入座順序（第一個是房主）；開局後座位就照這個順序排 */
  readonly names: readonly string[];
  readonly started: boolean;
}

export interface StartedGame {
  readonly session: Session;
  readonly seat: PlayerId;
  readonly host: Host<SeatState, GameEvent>;
  /** 房主自己的連線端；名單（`getState().roster`）從這裡讀 */
  readonly guest: OnlineGuest;
}

export interface HostLobby {
  readonly code: string;
  getState(): LobbyState;
  subscribe(listener: () => void): () => void;
  /** 湊好人了就開局；回傳房主自己的 Session。已經開過就回傳 null */
  start(shuffle: boolean): Promise<StartedGame | null>;
  close(): void;
}

/** 先收下連線上來的訊息，等有人接手再一次交出去；中途斷線也記得 */
function held(link: HostSide, onMeta: () => void) {
  const queue: ToHub[] = [];
  const closes: (() => void)[] = [];
  let handler: ((m: ToHub) => void) | null = null;
  let closed = false;
  let leave: () => void = () => {};
  let meta: unknown;
  link.onMessage((message) => {
    // 打招呼裡附的自我介紹先記下來，大廳要顯示名字；訊息本身照原樣交給房主
    if (message.t === 'hello' && meta === undefined && message.meta !== undefined) {
      meta = message.meta;
      onMeta(); // 連線先到、招呼晚一步才到：名字有了要讓大廳重畫
    }
    if (handler) handler(message);
    else queue.push(message);
  });
  link.onClose(() => {
    closed = true;
    leave();
    for (const run of closes) run();
  });
  const side: HostSide = {
    send: (m) => link.send(m),
    onMessage(next) {
      handler = next;
      for (const message of queue.splice(0)) next(message);
    },
    onClose(run) {
      if (closed) run();
      else closes.push(run);
    },
    close: () => link.close(),
  };
  return {
    side,
    meta: () => meta,
    isClosed: () => closed,
    onLeave: (run: () => void) => void (leave = run),
  };
}

export async function openHostLobby(
  open: OpenRoom,
  settings: GameSettings,
  /** 房主自己的暱稱（可以是空字串） */
  hostName: string,
  deps: LobbyDeps = browserDeps(),
  /** 每一步的限時（毫秒）；0＝不限時 */
  turnLimitMs = 0,
): Promise<
  { readonly ok: true; readonly lobby: HostLobby } | { readonly ok: false; readonly reason: string }
> {
  const waiting: ReturnType<typeof held>[] = [];
  const listeners = new Set<() => void>();
  let host: Host<SeatState, GameEvent> | null = null;
  let started = false;
  const capacity = settings.playerCount - 1;
  const changed = () => {
    for (const listener of listeners) listener();
  };
  const hostMeta = profileMeta(hostName);
  /** 房主先、客人依序：和開局後 `profileOf` 排出來的名單一致 */
  const namesNow = (): string[] => {
    const names: string[] = [];
    for (const meta of [hostMeta, ...waiting.map((entry) => entry.meta())]) {
      names.push(profileOf(meta, names));
    }
    return names;
  };

  const opened = await open((link) => {
    if (host) return void host.attach(link); // 開局後才來的：照一般流程，座位滿了會被拒絕
    if (waiting.length >= capacity) return void link.close();
    const entry = held(link, changed);
    entry.onLeave(() => {
      const at = waiting.indexOf(entry);
      if (at >= 0) waiting.splice(at, 1); // 開局後離開的人不在名單裡
      changed();
    });
    waiting.push(entry);
    changed();
  });
  if (!opened.ok) return opened;

  const lobby: HostLobby = {
    code: opened.room.code,
    getState: () => ({ guests: waiting.length, capacity, names: namesNow(), started }),
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    async start(shuffle) {
      if (started) return null;
      started = true;
      const entries = waiting.splice(0);
      const random = deps.entropy(5);
      const placed = assignSeats(settings, shuffle, deps.entropy(24), 1 + entries.length);
      const setup: RoomSetup = {
        settings: placed.settings,
        seed: [random[0]!, random[1]!, random[2]!, random[3]!],
        botSeed: random[4]!,
        seats: placed.seats,
      };
      let own: OnlineGuest | null = null;
      let session: Session | null = null;
      host = createHost({
        game: survivePeerGame,
        setup,
        timers: deps.timers,
        newToken: deps.newToken,
        profile: profileOf,
        ...(turnLimitMs > 0 ? { turnLimitMs } : {}),
        // 客人斷線超過寬限：不自動代打，畫面會問房主（`away` 狀態是 `expired`）
        onAwayExpired: () => {},
        // 電腦由房主走，節奏和單人一樣：等房主自己這邊的演出演完
        pace: (events) => {
          const view = own?.getState().view?.view;
          return view ? botDelay(events, view, session?.getSnapshot().fast ?? false) : 0;
        },
      });
      const [guestEnd, hostEnd] = loopbackPair<ToHub, FromHost>();
      host.attach(hostEnd);
      own = createGuest<Action, SeatState, GameEvent, string>(guestEnd, {
        ...(hostMeta ? { meta: hostMeta } : {}),
      });
      // 房主自己先入座，座位順序才固定（房主拿第一個真人座位），再接暫存的客人
      const opened = await openOnlineSession(own, deps.timers);
      if (!opened.ok) throw new Error('房主自己的玩家沒能入座');
      session = opened.session;
      for (const entry of entries) host.attach(entry.side);
      changed();
      return { session, seat: opened.seat, host, guest: own };
    },
    close() {
      started = true;
      host?.close();
      for (const entry of waiting.splice(0)) entry.side.close();
      opened.room.close();
    },
  };
  return { ok: true, lobby };
}

/** 客人加入：連上房主後馬上回傳；`ready` 在房主開局、客人拿到第一份狀態時完成（或失敗） */
export async function joinLobby(
  join: JoinRoom,
  name: string,
): Promise<
  | {
      readonly ok: true;
      readonly guest: OnlineGuest;
      readonly ready: ReturnType<typeof openOnlineSession>;
    }
  | { readonly ok: false; readonly reason: string }
> {
  const joined = await join();
  if (!joined.ok) return joined;
  const meta = profileMeta(name);
  const guest = createGuest<Action, SeatState, GameEvent, string>(joined.link, {
    ...(meta ? { meta } : {}),
    // 入座之後斷線不算結束：畫面會自動重連，用同一張憑證接回座位
    resumable: true,
  });
  return { ok: true, guest, ready: openOnlineSession(guest) };
}

export type { JoinFailure };
