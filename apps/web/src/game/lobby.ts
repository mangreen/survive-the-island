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
  type SealedItem,
  type Timers,
  type ToHub,
} from '@sti/peerhost';
import { survivePeerGame, type RoomSetup, type SeatState } from '@sti/room';
import type { Action, GameEvent, GameSettings, PlayerId } from '@sti/rules';
import { openOnlineSession, type JoinFailure, type OnlineGuest } from './guestPort';
import type { HostSave, HostSaveCore } from './hostSave';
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
  /** `hostKey`：房主金鑰，房間要能在房主重整後接回時才帶 */
  options?: { readonly hostKey?: string },
) => Promise<
  | { readonly ok: true; readonly room: { readonly code: string; close(): void } }
  | { readonly ok: false; readonly reason: string }
>;
/** 房主重整後接回自己的房間（房號與金鑰已經綁在函式裡） */
export type ResumeRoom = (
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
  /** 房主金鑰（至少 32 字元的亂數） */
  readonly hostKey: () => string;
}

export const browserDeps = (): LobbyDeps => ({
  entropy: (n) => crypto.getRandomValues(new Uint32Array(n)),
  newToken: () => crypto.randomUUID(),
  hostKey: () => `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll('-', ''),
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
export function held(link: HostSide, onMeta: () => void) {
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

/** 房主換人用：備份鑰匙與接手憑證（`startEscrow` 產生並已託管給中繼） */
export interface HostBackup {
  readonly key: string;
  readonly claimSecret: string;
}

/** 向中繼託管新的備份鑰匙；中繼沒開換人或連線有問題就回傳 null（這局照舊，只是不能換人） */
export type EscrowKeys = () => Promise<HostBackup | null>;

/** 房主端要存檔時呼叫：有內容就存，`null` 代表這一局結束了或房主離開了，把存檔清掉 */
export type HostPersist = (core: HostSaveCore | null) => void;

export interface HostLobbyOptions {
  /** 每一步的限時（毫秒）；0 或沒給＝不限時 */
  readonly turnLimitMs?: number;
  /** 開局後每有變動就呼叫，讓房主重整頁面後能接回；沒給就不存 */
  readonly persist?: HostPersist;
  /** 開局時託管備份鑰匙（房主換人）；沒給就不開備份，和以前一樣 */
  readonly escrow?: EscrowKeys;
}

/** 房主端的遊戲（開局與重整接回共用）：電腦節奏、名單、限時、存檔都在這裡接好 */
function buildHost(args: {
  readonly setup: RoomSetup;
  readonly deps: LobbyDeps;
  readonly turnLimitMs: number;
  readonly hostName: string;
  readonly code: string;
  readonly hostKey: string;
  readonly own: () => OnlineGuest | null;
  readonly session: () => Session | null;
  readonly persist: HostPersist | undefined;
  readonly resume?: HostSave['snapshot'];
  /** 房主換人的備份（鑰匙與接手憑證）；沒給就不開備份 */
  readonly backup?: HostBackup;
}): { readonly host: Host<SeatState, GameEvent>; readonly persistNow: () => void } {
  const { deps, setup } = args;
  let built: Host<SeatState, GameEvent, Action> | null = null;
  const persistNow = () => {
    if (!args.persist || !built) return;
    const seat = args.own()?.getState().seat;
    const snapshot = built.snapshot();
    if (seat === null || seat === undefined || !snapshot) return;
    if (snapshot.over) return args.persist(null);
    args.persist({
      code: args.code,
      hostKey: args.hostKey,
      setup,
      seat,
      hostName: args.hostName,
      turnLimitMs: args.turnLimitMs,
      snapshot,
    });
  };
  built = createHost<RoomSetup, Action, SeatState, GameEvent>({
    game: survivePeerGame,
    setup,
    timers: deps.timers,
    newToken: deps.newToken,
    profile: profileOf,
    ...(args.turnLimitMs > 0 ? { turnLimitMs: args.turnLimitMs } : {}),
    ...(args.resume
      ? {
          history: args.resume.history,
          restore: {
            tokens: args.resume.tokens,
            profiles: args.resume.profiles,
            auto: args.resume.auto,
          },
        }
      : {}),
    // 客人斷線超過寬限：不自動代打，畫面會問房主（`away` 狀態是 `expired`）
    onAwayExpired: () => {},
    // 電腦由房主走，節奏和單人一樣：等房主自己這邊的演出演完
    pace: (events) => {
      const view = args.own()?.getState().view?.view;
      return view ? botDelay(events, view, args.session()?.getSnapshot().fast ?? false) : 0;
    },
    ...(args.backup
      ? {
          backup: {
            key: args.backup.key,
            ctx: args.code,
            claimSecret: args.backup.claimSecret,
            // 房主自己的座位：接手的人要知道是誰不見了
            hostSeat: () => args.own()?.getState().seat ?? null,
            // 限時設定跟著備份走（接手的人沿用）
            meta: { turnLimitMs: args.turnLimitMs },
          },
        }
      : {}),
    onChange: persistNow,
  });
  return { host: built, persistNow };
}

export async function openHostLobby(
  open: OpenRoom,
  settings: GameSettings,
  /** 房主自己的暱稱（可以是空字串） */
  hostName: string,
  deps: LobbyDeps = browserDeps(),
  options: HostLobbyOptions = {},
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

  const turnLimitMs = options.turnLimitMs ?? 0;
  const hostKey = deps.hostKey();
  const opened = await open(
    (link) => {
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
    },
    options.persist ? { hostKey } : {},
  );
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
      const backup = (await options.escrow?.()) ?? undefined;
      const built = buildHost({
        setup,
        deps,
        turnLimitMs,
        hostName,
        code: opened.room.code,
        hostKey,
        own: () => own,
        session: () => session,
        persist: options.persist,
        ...(backup ? { backup } : {}),
      });
      host = built.host;
      const [guestEnd, hostEnd] = loopbackPair<ToHub, FromHost>();
      host.attach(hostEnd);
      own = createGuest<Action, SeatState, GameEvent, string>(guestEnd, {
        ...(hostMeta ? { meta: hostMeta } : {}),
      });
      // 房主自己先入座，座位順序才固定（房主拿第一個真人座位），再接暫存的客人
      const seated = await openOnlineSession(own, deps.timers);
      if (!seated.ok) throw new Error('房主自己的玩家沒能入座');
      session = seated.session;
      for (const entry of entries) host.attach(entry.side);
      changed();
      built.persistNow(); // 房主自己的座位確定了，第一份存檔從這裡開始
      return { session, seat: seated.seat, host, guest: own };
    },
    close() {
      const wasPlaying = host !== null;
      started = true;
      host?.close();
      for (const entry of waiting.splice(0)) entry.side.close();
      opened.room.close();
      // 房主明確離開一局進行中的房間：不用接回。還沒開局就取消的不動存檔（可能是上一間還能接回的房）
      if (wasPlaying) options.persist?.(null);
    },
  };
  return { ok: true, lobby };
}

/**
 * 房主頁面重整後接回自己的房間：用存檔還原局面與座位憑證，向中繼證明「這是同一位房主」，
 * 房主自己的玩家用原憑證回到原座位；客人會自動重連，用各自的憑證接回座位。
 * 失敗原因：`broken`（存檔和目前版本不合）或中繼的原因（`no-room`＝房間已經關了、`forbidden` 等）。
 */
export async function resumeHostGame(
  resume: ResumeRoom,
  save: HostSaveCore,
  deps: LobbyDeps = browserDeps(),
  options: {
    readonly persist?: HostPersist;
    readonly escrow?: EscrowKeys;
    /** 房主換人後，上一位房主的座位：先由電腦代打（他回來會以客人身分接回座位） */
    readonly takeOver?: number | null;
  } = {},
): Promise<
  | {
      readonly ok: true;
      readonly game: StartedGame & { readonly close: () => void };
    }
  | { readonly ok: false; readonly reason: string }
> {
  let own: OnlineGuest | null = null;
  let session: Session | null = null;
  const make = (backup?: HostBackup) =>
    buildHost({
      setup: save.setup,
      deps,
      turnLimitMs: save.turnLimitMs,
      hostName: save.hostName,
      code: save.code,
      hostKey: save.hostKey,
      own: () => own,
      session: () => session,
      persist: options.persist,
      resume: save.snapshot,
      ...(backup ? { backup } : {}),
    });
  let built: ReturnType<typeof buildHost>;
  let resumed: Awaited<ReturnType<ResumeRoom>>;
  if (!options.escrow) {
    try {
      built = make();
    } catch {
      return { ok: false, reason: 'broken' }; // 日誌套不上：改版或存檔壞掉
    }
    const { host } = built;
    resumed = await resume((link) => host.attach(link));
    if (!resumed.ok) {
      host.close();
      return resumed;
    }
  } else {
    // 要託管新的備份鑰匙：先接回房間（託管要用房主身分），客人在房主建好之前先暫存
    const waiting: ReturnType<typeof held>[] = [];
    let live: Host<SeatState, GameEvent> | null = null;
    resumed = await resume((link) => {
      if (live) return void live.attach(link);
      waiting.push(held(link, () => {}));
    });
    if (!resumed.ok) return resumed;
    const backup = (await options.escrow()) ?? undefined;
    try {
      built = make(backup);
    } catch {
      resumed.room.close();
      return { ok: false, reason: 'broken' };
    }
    live = built.host;
    for (const entry of waiting) live.attach(entry.side);
  }
  const { host } = built;
  if (options.takeOver !== undefined && options.takeOver !== null && options.takeOver !== save.seat)
    host.takeOver(options.takeOver);
  const token = save.snapshot.tokens.find(([seat]) => seat === save.seat)?.[1];
  const meta = profileMeta(save.hostName);
  const [guestEnd, hostEnd] = loopbackPair<ToHub, FromHost>();
  host.attach(hostEnd);
  own = createGuest<Action, SeatState, GameEvent, string>(guestEnd, {
    ...(token === undefined ? {} : { token }),
    ...(meta ? { meta } : {}),
  });
  const seated = await openOnlineSession(own, deps.timers);
  if (!seated.ok) {
    host.close();
    resumed.room.close();
    return { ok: false, reason: 'broken' };
  }
  session = seated.session;
  built.persistNow();
  return {
    ok: true,
    game: {
      session,
      seat: seated.seat,
      host,
      guest: own,
      close: () => {
        host.close();
        resumed.room.close();
        options.persist?.(null);
      },
    },
  };
}

/** 客人加入：連上房主後馬上回傳；`ready` 在房主開局、客人拿到第一份狀態時完成（或失敗） */
/**
 * 客人到房主的心跳（暫訂）：每 5 秒量一次來回時間，連續 20 秒聽不到房主就當作斷線、走自動重連。
 * 直連沒有中繼的 ping/pong，靠這個偵測「無聲斷掉」（例如手機切換網路）。
 */
export const GUEST_HEARTBEAT = { intervalMs: 5_000, timeoutMs: 20_000 } as const;

export async function joinLobby(
  join: JoinRoom,
  name: string,
  /** `token`：回到房間時帶上次的座位憑證，接回原來的座位；`heartbeat`：測試可以關掉或換掉 */
  options: {
    readonly token?: string;
    readonly heartbeat?: { readonly intervalMs: number; readonly timeoutMs: number } | null;
    /** 替房主保管封存備份（密文）：房主換人時，持有備份的客人才接得了手。`initial`／`claimSecret` 是上次存下的 */
    readonly backup?: { readonly initial?: readonly SealedItem[]; readonly claimSecret?: string };
  } = {},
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
    ...(options.token === undefined ? {} : { token: options.token }),
    // 入座之後斷線不算結束：畫面會自動重連，用同一張憑證接回座位
    resumable: true,
    backup: { ...(options.backup ?? {}) },
    ...(options.heartbeat === null ? {} : { heartbeat: options.heartbeat ?? GUEST_HEARTBEAT }),
  });
  return { ok: true, guest, ready: openOnlineSession(guest) };
}

export type { JoinFailure };
