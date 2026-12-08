import type { GameInstance, HostedGame } from './game';
import type { Link } from './link';
import { KIT_VERSION, type KitToGuest, type KitToHost } from './protocol';
import {
  DEFAULT_HOST_LIMITS,
  withDefaults,
  type HeartbeatSetting,
  type HostLimits,
  type Timers,
} from './options';
import { createHub, type FromHub, type ToHub } from './session';

export type { Timers };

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
}

export interface Host<View, Event> {
  /** 收下一條新的連線（客人要先打招呼） */
  attach(link: Link<ToHub, FromHub<KitToGuest<View, Event>>>): void;
  /** 目前走了幾步 */
  step(): number;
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
): Host<View, Event> {
  const { game, timers } = options;
  const instance: GameInstance<Action, View, Event> = game.create(options.setup, options.history);
  let step = options.history?.length ?? 0;
  let closed = false;
  let botTimer: unknown = null;
  /** 每個座位的自我介紹，座位順序 */
  const profiles: unknown[] = [];
  const limits = withDefaults(DEFAULT_HOST_LIMITS, options.limits);

  const hub = createHub<KitToGuest<View, Event>>({
    version: KIT_VERSION,
    newToken: options.newToken,
    timers,
    ...(options.now ? { now: options.now } : {}),
    ...(options.heartbeat === undefined ? {} : { heartbeat: options.heartbeat }),
    ...(options.guestIdleMs === undefined ? {} : { idleMs: options.guestIdleMs }),
    onIdle: (id) => options.onGuestIdle?.(id as number),
    admit: (taken) => {
      const seat = instance.seats.findIndex((kind, i) => kind === 'human' && !taken.has(i));
      return seat < 0 ? null : seat;
    },
    onJoin(id, resumed, meta) {
      const seat = id as number;
      if (!resumed && options.profile) {
        const others = profiles.map((p, i) => (i === seat ? null : p));
        profiles[seat] = options.profile(meta, others) ?? null;
      }
      hub.send(seat, { t: 'full', step, actor: instance.actor(), view: instance.view(seat) });
      // 名單：座位順序，沒人介紹的是 null；大家都重送一份
      if (options.profile) {
        const roster = instance.seats.map((_, i) => profiles[i] ?? null);
        for (const other of hub.connected()) hub.send(other, { t: 'roster', profiles: roster });
      }
      // 第一位客人入座後，輪到電腦的局面才開始走
      if (botTimer === null) scheduleBot([]);
    },
    onMessage(id, body) {
      if (isRecord(body) && body['t'] === 'act') {
        act(id as number, body['n'], (body as unknown as KitToHost).actions);
      }
    },
  });

  function broadcast(events: readonly Event[], ack?: { seat: number; n: number; applied: number }) {
    for (const id of hub.connected()) {
      const seat = id as number;
      const base = {
        t: 'step',
        step,
        actor: instance.actor(),
        events,
        view: instance.view(seat),
      } as const;
      hub.send(
        seat,
        ack && ack.seat === seat ? { ...base, ack: { n: ack.n, applied: ack.applied } } : base,
      );
    }
  }

  function scheduleBot(lastEvents: readonly Event[]) {
    if (botTimer !== null) timers.clear(botTimer);
    botTimer = null;
    const actor = instance.actor();
    if (closed || actor === null || instance.seats[actor] !== 'bot') return;
    botTimer = timers.set(
      () => {
        botTimer = null;
        const result = instance.stepBot();
        if (result === null) return;
        // 電腦送出無效動作是遊戲的 bug，不是網路問題：丟出去讓它被看見
        if (!result.ok) throw new Error(`電腦送出無效動作：${result.reason}`);
        step++;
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
    broadcast(events, { seat, n, applied });
    scheduleBot(events);
  }

  return {
    attach: (link) => hub.attach(link),
    step: () => step,
    close() {
      closed = true;
      if (botTimer !== null) timers.clear(botTimer);
      hub.close();
    },
  };
}
