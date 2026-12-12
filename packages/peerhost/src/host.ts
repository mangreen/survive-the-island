import type { GameInstance, HostedGame } from './game';
import {
  BACKUP_CAP,
  createBackupWriter,
  type BackupWriter,
  type CryptoLike,
  type SealedItem,
} from './backup';
import { encodeTurnBackup } from './backup-kit';
import type { Link } from './link';
import { KIT_VERSION, type AwaySeat, type KitToGuest, type KitToHost } from './protocol';
import {
  DEFAULT_AWAY_GRACE_MS,
  DEFAULT_HOST_LIMITS,
  withDefaults,
  type HeartbeatSetting,
  type HostLimits,
  type Timers,
} from './options';
import { createHub, type FromHub, type ToHub } from './session';

export type { Timers };

/**
 * 房主的可還原狀態：重整頁面後把它（連同 `setup`）交給 `createHost` 的 `history`／`restore`，
 * 局面、座位憑證、名單與代打狀態都回得來。**含座位憑證，只能放在房主自己的裝置**。
 */
export interface HostSnapshot<Action> {
  readonly step: number;
  readonly history: readonly Action[];
  /** 座位 → 憑證 */
  readonly tokens: readonly (readonly [number, string])[];
  /** 座位順序的自我介紹 */
  readonly profiles: readonly unknown[];
  /** 目前由電腦代打的座位 */
  readonly auto: readonly number[];
  /** 這一局已經打完（打完的局不用接回） */
  readonly over: boolean;
  /**
   * 從封存備份還原（房主換人）時，備份裡記的上一位房主的座位；自己存的快照沒有這個欄位。
   * 接手的人通常要讓這個座位先由電腦代打（`host.takeOver`）。
   */
  readonly hostSeat?: number;
  /** 同上：備份裡記的開局設定與遊戲自己的小東西（`backup.meta`） */
  readonly setup?: unknown;
  readonly meta?: unknown;
}

/** 還原用的部分（動作日誌另外用 `history` 傳） */
export type HostRestore = Pick<HostSnapshot<never>, 'tokens' | 'profiles' | 'auto'>;

export interface HostOptions<Setup, Action, View, Event> {
  readonly game: HostedGame<Setup, Action, View, Event>;
  readonly setup: Setup;
  /** 接續一局時，之前所有動作 */
  readonly history?: readonly Action[];
  readonly timers: Timers;
  /** 座位憑證用的亂數，由呼叫端用安全亂數產生（peerhost 不自己抽） */
  readonly newToken: () => string;
  /** 這些事件發生後，電腦要等多久才走下一步（毫秒）；預設馬上走 */
  readonly pace?: (events: readonly Event[]) => number;
  /** 限制（沒傳的欄位用 DEFAULT_HOST_LIMITS） */
  readonly limits?: Partial<HostLimits>;
  /** 客人連線的心跳；預設不啟用（見 DEFAULT_HEARTBEAT） */
  readonly heartbeat?: HeartbeatSetting;
  /** 客人連著但太久沒送動作時通知遊戲（毫秒；預設不偵測）。peerhost 只通知，由遊戲決定怎麼處理 */
  readonly guestIdleMs?: number;
  readonly onGuestIdle?: (seat: number) => void;
  /** 時鐘，測試用；預設 Date.now */
  readonly now?: () => number;
  /**
   * 把客人打招呼附的自我介紹（不可信）檢查、整理成可以給大家看的樣子（例如暱稱）；
   * `taken` 是其他座位目前的介紹，可以用來避免重名。回傳 null 代表沒有。沒給就不收任何自我介紹。
   */
  readonly profile?: (meta: unknown, taken: readonly unknown[]) => unknown;
  /**
   * 真人座位離線後，房主等他帶憑證回來的寬限（毫秒），預設 `DEFAULT_AWAY_GRACE_MS`。
   * 等的時候局面自然停在他那一步（輪到他才需要他）；電腦座位照常走。
   */
  readonly awayGraceMs?: number;
  /**
   * 每一步的限時（毫秒），0 或不給就是不限時。輪到真人時開始倒數，時間到由電腦替他走這一步
   * （`GameInstance.autoStep`），之後他還是自己玩。每一步重新計時；回應會附上剩餘時間，所有人看到同一個倒數。
   */
  readonly turnLimitMs?: number;
  /**
   * 寬限到了還沒回來：交給遊戲決定。呼叫 `host.takeOver(seat)` 讓電腦代打，或 `host.keepWaiting(seat)` 繼續等。
   * 沒給的話預設直接讓電腦代打（遊戲要支援 `setAutoplay`）。
   */
  readonly onAwayExpired?: (seat: number) => void;
  /**
   * 房主重整後還原：連同 `history` 一起傳。還原的座位一開始都算「離線」，各自有一份寬限，
   * 帶著憑證回來就接回原座位（代打中的座位繼續代打直到他回來）。
   */
  readonly restore?: HostRestore;
  /**
   * 封存備份（ADR-0005）：把「重播這一局需要的東西」加密後傳給**打招呼時聲明了 `BACKUP_CAP`** 的客人保管。
   * 預設關閉：不給就沒有任何新訊息、也不多存任何資料。鑰匙由呼叫端保管（`generateBackupKey`），
   * 不會傳給客人。遊戲必須實作 `history`（沒有就什麼都不做）。
   */
  readonly backup?: {
    readonly key: string;
    /** 綁進認證資料的情境字串（例如房號） */
    readonly ctx: string;
    readonly crypto?: CryptoLike;
    /** 接著既有的鏈寫（房主還原、換人之後）；必須對應 `history` 與 `restore` 的同一份快照 */
    readonly continueFrom?: readonly SealedItem[];
    /** 備份失敗（加密丟出錯誤）時通知；備份壞掉不影響遊戲進行 */
    readonly onError?: (error: unknown) => void;
    /**
     * 接手憑證（`generateClaimSecret`）：連同備份交給客人保管，房主不見後客人憑它向中繼取回鑰匙。
     * 沒給就不送（客人只保管密文，不能自己換人）。
     */
    readonly claimSecret?: string;
    /** 房主自己的座位；放進備份讓接手的人知道誰不見了。沒給就不記 */
    readonly hostSeat?: () => number | null;
    /** 遊戲要跟著備份帶走的小東西（JSON，只放在第一項；例如限時設定）；peerhost 不看內容 */
    readonly meta?: unknown;
  };
  /** 局面或座位名單有變（走了一步、有人入座、改代打）時呼叫；要存檔就在這裡呼叫 `host.snapshot()` */
  readonly onChange?: () => void;
}

export interface Host<View, Event, Action = unknown> {
  /** 收下一條新的連線（客人要先打招呼） */
  attach(link: Link<ToHub, FromHub<KitToGuest<View, Event>>>): void;
  /** 目前走了幾步 */
  step(): number;
  /** 讓電腦代打一位離線的座位；他回來會接回。座位不是離線中、或遊戲不支援代打就回傳 false */
  takeOver(seat: number): boolean;
  /** 寬限到了之後決定繼續等：不再問，座位維持「等待中」直到他回來 */
  keepWaiting(seat: number): void;
  /** 目前離線的座位 */
  away(): readonly AwaySeat[];
  /** 目前的封存備份鏈（沒開備份就是空的）；房主自己換人、還原後要接著寫時存起來 */
  backupChain(): readonly SealedItem[];
  /** 現在的可還原狀態；遊戲沒實作 `history` 時是 null */
  snapshot(): HostSnapshot<Action> | null;
  close(): void;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * 輪替制遊戲的房主：持有完整的遊戲，替每位客人送出**只有他看得到的**畫面。
 * 座位就是連線層的身分；房主自己的玩家也當一位客人（透過記憶體迴路接進來），
 * 所以單人離線、房主、客人走同一條路。
 */
export function createHost<Setup, Action, View, Event>(
  options: HostOptions<Setup, Action, View, Event>,
): Host<View, Event, Action> {
  const { game, timers } = options;
  const instance: GameInstance<Action, View, Event> = game.create(options.setup, options.history);
  let step = options.history?.length ?? 0;
  let closed = false;
  let botTimer: unknown = null;
  /** 每個座位的自我介紹，座位順序 */
  const profiles: unknown[] = [...(options.restore?.profiles ?? [])];
  /** 剛還原、還沒開始計時：第一位真人回來時要開始這一步的限時 */
  let restoring = options.restore !== undefined;
  const changed = () => {
    options.onChange?.();
    replicate();
  };
  // ---- 封存備份 ----
  const backupChain: SealedItem[] = [...(options.backup?.continueFrom ?? [])];
  const writer: BackupWriter | null = options.backup
    ? createBackupWriter({
        key: options.backup.key,
        ctx: options.backup.ctx,
        ...(options.backup.crypto ? { crypto: options.backup.crypto } : {}),
        ...(options.backup.continueFrom ? { continueFrom: options.backup.continueFrom } : {}),
      })
    : null;
  /** 已經備份到日誌的第幾個動作；接著既有的鏈寫時，鏈已經涵蓋還原時的整份日誌 */
  let backedUp = options.backup?.continueFrom?.length ? (options.history?.length ?? 0) : 0;
  let backedMeta = '';
  function replicate() {
    if (!writer || closed) return;
    const snap = takeSnapshot();
    if (!snap) return;
    const hostSeat = options.backup?.hostSeat?.() ?? null;
    const meta = JSON.stringify([snap.tokens, snap.profiles, snap.auto, snap.over, hostSeat]);
    if (snap.history.length === backedUp && meta === backedMeta) return;
    const item0 = backedUp === 0;
    const item = {
      from: backedUp,
      actions: snap.history.slice(backedUp),
      tokens: snap.tokens,
      profiles: snap.profiles,
      auto: snap.auto,
      over: snap.over,
      ...(hostSeat === null ? {} : { host: hostSeat }),
      // 開局設定（含種子）與遊戲的小東西只放第一項，而且只以密文存在客人手上
      ...(item0
        ? {
            setup: options.setup,
            ...(options.backup?.meta === undefined ? {} : { meta: options.backup.meta }),
          }
        : {}),
    };
    backedUp = snap.history.length;
    backedMeta = meta;
    writer.append(encodeTurnBackup(item)).then(
      (sealed) => {
        backupChain.push(sealed);
        if (closed) return;
        for (const id of hub.connected()) {
          if (hub.caps(id).has(BACKUP_CAP)) hub.send(id, { t: 'bk', items: [sealed] });
        }
      },
      (error: unknown) => options.backup?.onError?.(error),
    );
  }
  const limits = withDefaults(DEFAULT_HOST_LIMITS, options.limits);
  const graceMs = options.awayGraceMs ?? DEFAULT_AWAY_GRACE_MS;
  const turnLimit = options.turnLimitMs && options.turnLimitMs > 0 ? options.turnLimitMs : 0;
  /** 目前這一步的限時：到期時間與計時器（沒有限時、或輪到電腦就是 null） */
  let turnClock: { deadline: number; timer: unknown } | null = null;
  const clockLeft = (): number | undefined =>
    turnClock ? Math.max(0, turnClock.deadline - now()) : undefined;
  function armClock() {
    if (turnClock) timers.clear(turnClock.timer);
    turnClock = null;
    const actor = instance.actor();
    if (turnLimit <= 0 || closed || actor === null || !instance.autoStep) return;
    if (instance.seats[actor] !== 'human' || instance.autoplay?.(actor)) return;
    const at = step;
    turnClock = {
      deadline: now() + turnLimit,
      timer: timers.set(() => {
        if (closed || step !== at) return;
        turnClock = null;
        const result = instance.autoStep?.();
        if (!result) return;
        if (!result.ok) throw new Error(`限時代打送出無效動作：${result.reason}`);
        step++;
        armClock();
        broadcast(result.events, undefined, actor);
        scheduleBot(result.events);
      }, turnLimit),
    };
  }
  const now = options.now ?? (() => Date.now());
  /** 離線的座位：寬限計時器與狀態 */
  const absent = new Map<number, { state: AwaySeat['state']; since: number; timer: unknown }>();

  const awayList = (): AwaySeat[] =>
    [...absent]
      .sort((a, b) => a[0] - b[0])
      .map(([seat, a]) =>
        a.state === 'away'
          ? { seat, state: a.state, graceMs: Math.max(0, graceMs - (now() - a.since)) }
          : { seat, state: a.state },
      );
  const announce = () => {
    hub.broadcast({ t: 'presence', away: awayList() });
  };
  function expire(seat: number) {
    const entry = absent.get(seat);
    if (!entry || entry.state !== 'away' || closed) return;
    entry.timer = null;
    entry.state = 'expired';
    announce();
    if (options.onAwayExpired) options.onAwayExpired(seat);
    else takeOver(seat);
  }
  function takeOver(seat: number): boolean {
    const entry = absent.get(seat);
    if (!entry || entry.state === 'auto' || closed || !instance.setAutoplay) return false;
    if (entry.timer !== null) timers.clear(entry.timer);
    entry.timer = null;
    entry.state = 'auto';
    instance.setAutoplay(seat, true);
    announce();
    armClock();
    scheduleBot([]);
    changed();
    return true;
  }

  const hub = createHub<KitToGuest<View, Event>>({
    version: KIT_VERSION,
    newToken: options.newToken,
    ...(options.restore ? { tokens: new Map(options.restore.tokens) } : {}),
    timers,
    ...(options.now ? { now: options.now } : {}),
    ...(options.heartbeat === undefined ? {} : { heartbeat: options.heartbeat }),
    ...(options.guestIdleMs === undefined ? {} : { idleMs: options.guestIdleMs }),
    onIdle: (id) => options.onGuestIdle?.(id as number),
    admit: (taken) => {
      const seat = instance.seats.findIndex((kind, i) => kind === 'human' && !taken.has(i));
      return seat < 0 ? null : seat;
    },
    onLeave(id) {
      const seat = id as number;
      if (closed || absent.has(seat)) return;
      absent.set(seat, {
        state: 'away',
        since: now(),
        timer: timers.set(() => expire(seat), graceMs),
      });
      announce();
    },
    onJoin(id, resumed, meta) {
      const seat = id as number;
      const was = absent.get(seat);
      if (was) {
        if (was.timer !== null) timers.clear(was.timer);
        absent.delete(seat);
        if (was.state === 'auto') instance.setAutoplay?.(seat, false);
      }
      if (!resumed && options.profile) {
        const others = profiles.map((p, i) => (i === seat ? null : p));
        profiles[seat] = options.profile(meta, others) ?? null;
      }
      // 第一位真人入座時開始第一步的計時（要在送出畫面之前，他才拿得到倒數）
      if (turnClock === null && (step === 0 || restoring)) {
        restoring = false;
        armClock();
      }
      const left = clockLeft();
      hub.send(seat, {
        t: 'full',
        step,
        actor: instance.actor(),
        view: instance.view(seat),
        ...(left === undefined ? {} : { clockMs: left }),
      });
      // 名單：座位順序，沒人介紹的是 null；大家都重送一份
      if (options.profile) {
        const roster = instance.seats.map((_, i) => profiles[i] ?? null);
        for (const other of hub.connected()) hub.send(other, { t: 'roster', profiles: roster });
      }
      // 封存備份：整條鏈一次給他（密文；之後新增的項目另外送）
      if (backupChain.length > 0 && hub.caps(seat).has(BACKUP_CAP)) {
        hub.send(seat, { t: 'bk', items: [...backupChain], full: true });
      }
      if (options.backup?.claimSecret && hub.caps(seat).has(BACKUP_CAP)) {
        hub.send(seat, { t: 'claim', secret: options.backup.claimSecret });
      }
      // 離線名單（他自己剛回來也要拿到最新的；有人離線時其他人也要看到）
      if (was || absent.size > 0) announce();
      // 第一位客人入座後，輪到電腦的局面才開始走；第一位真人的計時也從這裡開始
      if (botTimer === null) scheduleBot([]);
      changed();
    },
    onMessage(id, body) {
      if (isRecord(body) && body['t'] === 'act') {
        act(id as number, body['n'], (body as unknown as KitToHost).actions);
      }
    },
  });

  // 還原：有憑證的座位一開始都算離線（各自一份寬限）；代打中的繼續代打
  for (const [seat] of options.restore?.tokens ?? []) {
    if (options.restore?.auto.includes(seat) && instance.setAutoplay) {
      instance.setAutoplay(seat, true);
      absent.set(seat, { state: 'auto', since: now(), timer: null });
    } else {
      absent.set(seat, {
        state: 'away',
        since: now(),
        timer: timers.set(() => expire(seat), graceMs),
      });
    }
  }

  function broadcast(
    events: readonly Event[],
    ack?: { seat: number; n: number; applied: number },
    timedOut?: number,
  ) {
    const left = clockLeft();
    for (const id of hub.connected()) {
      const seat = id as number;
      const base = {
        t: 'step',
        step,
        actor: instance.actor(),
        events,
        view: instance.view(seat),
        ...(left === undefined ? {} : { clockMs: left }),
        ...(timedOut === undefined ? {} : { timedOut }),
      } as const;
      hub.send(
        seat,
        ack && ack.seat === seat ? { ...base, ack: { n: ack.n, applied: ack.applied } } : base,
      );
    }
    changed();
  }

  function scheduleBot(lastEvents: readonly Event[]) {
    if (botTimer !== null) timers.clear(botTimer);
    botTimer = null;
    const actor = instance.actor();
    if (closed || actor === null) return;
    if (instance.seats[actor] !== 'bot' && !instance.autoplay?.(actor)) return;
    botTimer = timers.set(
      () => {
        botTimer = null;
        const result = instance.stepBot();
        if (result === null) return;
        // 電腦送出無效動作是遊戲的 bug，不是網路問題：丟出去讓它被看見
        if (!result.ok) throw new Error(`電腦送出無效動作：${result.reason}`);
        step++;
        armClock();
        broadcast(result.events);
        scheduleBot(result.events);
      },
      options.pace?.(lastEvents) ?? 0,
    );
  }

  function act(seat: number, n: unknown, raw: unknown) {
    if (typeof n !== 'number' || !Array.isArray(raw)) return;
    if (raw.length > limits.maxBatchActions) {
      hub.send(seat, { t: 'rejected', n, reason: 'too-many-actions' });
      return;
    }
    const events: Event[] = [];
    let applied = 0;
    let reason = 'rejected';
    for (const item of raw) {
      const action = game.parseAction(item);
      if (action === null) {
        reason = 'bad-action';
        break;
      }
      let result;
      try {
        result = instance.submit(seat, action);
      } catch {
        // 客人傳來的東西讓遊戲丟出錯誤：當作無效動作，不能讓房主當掉
        reason = 'invalid';
        break;
      }
      if (!result.ok) {
        reason = result.reason;
        break;
      }
      applied++;
      events.push(...result.events);
    }
    if (applied === 0) {
      hub.send(seat, { t: 'rejected', n, reason });
      return;
    }
    step += applied;
    if (applied > 0) armClock();
    broadcast(events, { seat, n, applied });
    scheduleBot(events);
  }

  function takeSnapshot(): HostSnapshot<Action> | null {
    const history = instance.history?.();
    if (!history) return null;
    return {
      step,
      history: [...history],
      tokens: [...hub.tokens()].map(([id, token]) => [id as number, token] as const),
      profiles: instance.seats.map((_, i) => profiles[i] ?? null),
      auto: instance.seats.flatMap((_, i) => (instance.autoplay?.(i) ? [i] : [])),
      over: instance.actor() === null,
    };
  }

  return {
    attach: (link) => hub.attach(link),
    step: () => step,
    takeOver,
    keepWaiting(seat) {
      const entry = absent.get(seat);
      if (entry?.state === 'expired') announce();
    },
    away: awayList,
    snapshot: takeSnapshot,
    backupChain: () => [...backupChain],
    close() {
      closed = true;
      for (const entry of absent.values()) if (entry.timer !== null) timers.clear(entry.timer);
      if (turnClock) timers.clear(turnClock.timer);
      turnClock = null;
      if (botTimer !== null) timers.clear(botTimer);
      hub.close();
    },
  };
}
