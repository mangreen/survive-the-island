import type { Link } from './link';
import { BACKUP_CAP, type SealedItem } from './backup';
import type { HeartbeatSetting, Timers } from './options';
import { KIT_VERSION, type AwaySeat, type KitToGuest, type KitToHost } from './protocol';
import {
  createPeerClient,
  type DenyReason,
  type FromHub,
  type PeerClient,
  type ToHub,
} from './session';

const isSealedItem = (value: unknown): value is SealedItem =>
  typeof value === 'object' &&
  value !== null &&
  Number.isInteger((value as SealedItem).seq) &&
  ((value as SealedItem).kind === 'a' || (value as SealedItem).kind === 'c') &&
  typeof (value as SealedItem).prev === 'string' &&
  typeof (value as SealedItem).iv === 'string' &&
  typeof (value as SealedItem).data === 'string';

/** `offline`：連線斷了但可以用 `rebind` 接回（只有 `resumable: true` 的客人，且已經入座過才會有） */
export type GuestStatus = 'connecting' | 'playing' | 'denied' | 'closed' | 'offline';

export interface GuestState<View, Event, Profile = unknown> {
  readonly status: GuestStatus;
  readonly denied?: DenyReason;
  readonly seat: number | null;
  /** 房主發的座位憑證；存起來斷線後可以接回 */
  readonly token: string | null;
  readonly view: View | null;
  readonly actor: number | null;
  readonly step: number;
  /** 最近一次更新帶來的公開事件 */
  readonly events: readonly Event[];
  /** 每個座位的自我介紹（座位順序，沒有是 null）；房主沒開這個功能時是空的 */
  readonly roster: readonly (Profile | null)[];
  /** 哪些座位目前離線（房主通知的）；`graceMs` 是**收到那一刻**還剩的寬限，倒數請用 `awaySince` 算 */
  readonly away: readonly AwaySeat[];
  /** 收到離線名單的時間（用客人的 `now`，沒傳就是 Date.now），用來倒數 `graceMs` */
  readonly awaySince: number;
  /**
   * 這一步的限時倒數（輪到的人是真人、房主有設限時才有）：`ms` 是**收到那一刻**還剩的時間，
   * 倒數用 `since`（客人的 `now`）算，每位客人看到的是同一個時間限制。沒有限時就是 null。
   */
  readonly clock: { readonly actor: number; readonly ms: number; readonly since: number } | null;
  /** 最近一次「時間到、由電腦代打」：哪個座位、發生在第幾步；還沒發生過是 null */
  readonly lastTimeout: { readonly seat: number; readonly step: number } | null;
  /**
   * 房主換人後，新房主手上的局面比這位客人之前看到的舊（備份少了最後幾步）：
   * `from` 是之前看到的步數，`to` 是現在的。下一次局面往前走就清掉；沒發生過是 null。
   */
  readonly rollback: { readonly from: number; readonly to: number } | null;
}

export type SubmitResult<View, Event, Profile = unknown> =
  | {
      readonly ok: true;
      readonly applied: number;
      readonly state: GuestState<View, Event, Profile>;
    }
  | { readonly ok: false; readonly reason: string };

export interface Guest<Action, View, Event, Profile = unknown> {
  getState(): GuestState<View, Event, Profile>;
  subscribe(listener: () => void): () => void;
  /**
   * 連線斷了（`status` 是 `offline`）之後，換一條新連線並用同一張憑證接回座位。
   * 房主會重送完整狀態；斷線時還在等回覆的 `submit` 已經以 `closed` 結束，不會重送。
   * 不是 `offline` 時沒有作用。
   */
  rebind(link: Link<FromHub<KitToGuest<View, Event>>, ToHub>): void;
  /** 依序送出一個或多個動作；房主回覆後完成。全部被拒絕時 ok 是 false */
  submit(...actions: readonly Action[]): Promise<SubmitResult<View, Event, Profile>>;
  /** 到房主的來回時間（毫秒，平滑後）；沒開心跳、還沒量到、或連線斷了就是 null */
  rtt(): number | null;
  /**
   * 替房主保管的封存備份（密文；`backup: true` 才會收到，否則是空的）。
   * 這串密文沒有鑰匙讀不了；房主換人時由接手的人用 `openBackup` 開啟。
   */
  backup(): readonly SealedItem[];
  /** 房主給的接手憑證（房主有開換人才有）；要接手的人連同 `backup()` 一起存本機 */
  claimSecret(): string | null;
  /** 備份有新項目時通知（要存本機就在這裡存）；回傳取消訂閱 */
  onBackup(listener: (items: readonly SealedItem[]) => void): () => void;
  close(): void;
}

export interface GuestOptions {
  /** 有憑證就接回原來的座位，沒有就領一個空位 */
  readonly token?: string;
  /** 自我介紹（例如暱稱），房主的 `profile` 會檢查後放進名單 */
  readonly meta?: unknown;
  /** 太久沒聽到房主任何訊息就當作斷線；預設不啟用 */
  readonly heartbeat?: HeartbeatSetting;
  readonly timers?: Timers;
  readonly now?: () => number;
  /**
   * 入座之後連線意外斷掉時，狀態變成 `offline`（而不是 `closed`），可以用 `rebind` 接回。
   * 自己呼叫 `close()` 還是 `closed`。預設 false。
   */
  readonly resumable?: boolean;
  /**
   * 替房主保管封存備份（ADR-0005）：打招呼時聲明 `BACKUP_CAP`，房主有開才會傳密文過來。
   * 預設 false：不聲明、不收，行為與沒有這個功能的版本完全相同。
   * `initial` 是上次存下來的密文（重新整理後回來可以接著保管；房主會在接回時重送整條，所以沒給也行）。
   */
  readonly backup?:
    boolean | { readonly initial?: readonly SealedItem[]; readonly claimSecret?: string };
}

/** 輪替制遊戲的客人：只看得到房主送來的、屬於自己座位的畫面 */
export function createGuest<Action, View, Event, Profile = unknown>(
  link: Link<FromHub<KitToGuest<View, Event>>, ToHub>,
  options: GuestOptions = {},
): Guest<Action, View, Event, Profile> {
  const nowMs = options.now ?? (() => Date.now());
  let game = {
    view: null as View | null,
    actor: null as number | null,
    step: 0,
    events: [] as readonly Event[],
    started: false,
    roster: [] as readonly (Profile | null)[],
    away: [] as readonly AwaySeat[],
    awaySince: 0,
    clock: null as GuestState<View, Event>['clock'],
    lastTimeout: null as GuestState<View, Event>['lastTimeout'],
    rollback: null as GuestState<View, Event>['rollback'],
  };
  const listeners = new Set<() => void>();
  const backupListeners = new Set<(items: readonly SealedItem[]) => void>();
  let sealed: readonly SealedItem[] =
    typeof options.backup === 'object'
      ? [...(options.backup.initial ?? [])].filter(isSealedItem)
      : [];
  let claim: string | null =
    typeof options.backup === 'object' ? (options.backup.claimSecret ?? null) : null;
  const pending = new Map<number, (result: SubmitResult<View, Event, Profile>) => void>();
  let nextN = 1;
  let client: PeerClient<KitToGuest<View, Event>, KitToHost>;
  /** 入座過之後連線斷了、等著 rebind */
  let lost = false;
  let closedByUser = false;
  let seatToken: string | null = options.token ?? null;
  let state: GuestState<View, Event, Profile>;

  function snapshot(): GuestState<View, Event, Profile> {
    const status: GuestStatus = lost
      ? 'offline'
      : client.status === 'ready'
        ? game.started
          ? 'playing'
          : 'connecting'
        : client.status;
    return {
      status,
      ...(client.denied === null ? {} : { denied: client.denied }),
      seat: typeof client.id === 'number' ? client.id : null,
      token: client.token ?? seatToken,
      view: game.view,
      actor: game.actor,
      step: game.step,
      events: game.events,
      roster: game.roster,
      away: game.away,
      awaySince: game.awaySince,
      clock: game.clock,
      lastTimeout: game.lastTimeout,
      rollback: game.rollback,
    };
  }
  const update = () => {
    state = snapshot();
    for (const listener of listeners) listener();
  };
  const failPending = () => {
    for (const settle of pending.values()) settle({ ok: false, reason: 'closed' });
    pending.clear();
  };

  function connect(next: Link<FromHub<KitToGuest<View, Event>>, ToHub>) {
    const mine = createPeerClient<KitToGuest<View, Event>, KitToHost>(next, {
      version: KIT_VERSION,
      ...(seatToken === null ? {} : { token: seatToken }),
      ...(options.meta === undefined ? {} : { meta: options.meta }),
      ...(options.backup ? { caps: [BACKUP_CAP] } : {}),
      ...(options.heartbeat === undefined ? {} : { heartbeat: options.heartbeat }),
      ...(options.timers ? { timers: options.timers } : {}),
      ...(options.now ? { now: options.now } : {}),
    });
    client = mine;
    mine.onStatus(() => {
      if (mine !== client) return; // 已經換成新連線，舊的不再算數
      if (mine.token !== null) seatToken = mine.token;
      if (mine.status === 'closed') {
        failPending();
        // 入座過、不是自己關的、而且客人選了可接回：等 rebind
        if (options.resumable && !closedByUser && game.started) lost = true;
      }
      update();
    });
    mine.onMessage((message) => {
      if (mine !== client) return;
      switch (message.t) {
        case 'full':
          game = {
            ...game,
            // 新房主的局面比之前看到的舊：記下來讓畫面說明（最後幾步被撤回）
            rollback:
              game.started && message.step < game.step
                ? { from: game.step, to: message.step }
                : null,
            view: message.view,
            actor: message.actor,
            step: message.step,
            events: [],
            started: true,
            clock: clockOf(message.actor, message.clockMs),
          };
          update();
          break;
        case 'step':
          // 舊的或重複的更新直接丟掉
          if (message.step <= game.step) break;
          game = {
            ...game,
            view: message.view,
            actor: message.actor,
            step: message.step,
            events: message.events,
            rollback: null,
            clock: clockOf(message.actor, message.clockMs),
            lastTimeout:
              message.timedOut === undefined
                ? game.lastTimeout
                : { seat: message.timedOut, step: message.step },
          };
          update();
          if (message.ack) {
            pending.get(message.ack.n)?.({ ok: true, applied: message.ack.applied, state });
            pending.delete(message.ack.n);
          }
          break;
        case 'roster':
          game = { ...game, roster: message.profiles as readonly (Profile | null)[] };
          update();
          break;
        case 'presence':
          game = { ...game, away: message.away, awaySince: nowMs() };
          update();
          break;
        case 'bk':
          if (options.backup) takeBackup(message.items, message.full === true);
          break;
        case 'claim':
          if (options.backup && typeof message.secret === 'string' && message.secret !== claim) {
            claim = message.secret;
            for (const listener of backupListeners) listener(sealed);
          }
          break;
        case 'rejected':
          pending.get(message.n)?.({ ok: false, reason: message.reason });
          pending.delete(message.n);
          break;
      }
    });
  }

  /** 收下房主送來的密文：整條鏈換掉，或接在後面（流水號必須剛好接上，快照取代之前全部） */
  function takeBackup(items: unknown, full: boolean) {
    if (!Array.isArray(items) || !items.every(isSealedItem)) return;
    const next = items as readonly SealedItem[];
    const restarted =
      !full &&
      next[0] !== undefined &&
      next[0].kind === 'a' &&
      next[0].seq === 0 &&
      next[0].prev === '' &&
      (sealed.at(-1)?.seq ?? -1) >= 0;
    if (full) {
      if (next.length === 0) return;
      sealed = next;
    } else if (restarted) {
      // 房主換人後新房主從頭寫一條新的鏈（新鑰匙）：整條換掉
      sealed = next;
    } else {
      const added = next.filter((item) => item.seq > (sealed.at(-1)?.seq ?? -1));
      if (added.length === 0) return;
      const tail = sealed.at(-1);
      const first = added[0]!;
      if (first.kind === 'c') sealed = added;
      else if (tail && first.seq === tail.seq + 1) sealed = [...sealed, ...added];
      else if (!tail && first.seq === 0) sealed = added;
      else return; // 中間缺了：忽略，下次接回時房主會重送整條
    }
    for (const listener of backupListeners) listener(sealed);
  }

  const clockOf = (
    actor: number | null,
    ms: number | undefined,
  ): GuestState<View, Event>['clock'] =>
    actor === null || ms === undefined ? null : { actor, ms, since: nowMs() };

  connect(link);
  state = snapshot();

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    rtt: () => (lost || client.status !== 'ready' ? null : client.rtt),
    backup: () => sealed,
    claimSecret: () => claim,
    onBackup(listener) {
      backupListeners.add(listener);
      return () => void backupListeners.delete(listener);
    },
    rebind(next) {
      if (!lost) return;
      lost = false;
      // 離線期間的離線名單已經過時，接回後房主會重送
      game = { ...game, away: [], awaySince: nowMs() };
      connect(next);
      update();
    },
    submit(...actions) {
      if (state.status !== 'playing') return Promise.resolve({ ok: false, reason: state.status });
      const n = nextN++;
      return new Promise((resolve) => {
        pending.set(n, resolve);
        client.send({ t: 'act', n, actions });
      });
    },
    close() {
      closedByUser = true;
      lost = false;
      client.close();
      update(); // 連線早就斷了、正在等接回時，狀態要從 offline 變成 closed
    },
  };
}
