/**
 * 畫面和房間之間的唯一介面：畫面訂閱快照、送出動作；電腦的步調由這裡控制。
 * 之後房間搬到 Web Worker 或改成連線時，只換這一層的實作。
 */
import type { Room } from '@sti/room';
import type { Action, GameEvent, PlayerId, PlayerView, Route } from '@sti/rules';
import { isImportant, type LogStep } from './log';
import { showFor, showMillis } from './shows';

export interface Snapshot {
  readonly view: PlayerView;
  /** 輪到這個座位時可做的動作，其他時候是空的 */
  readonly actions: readonly Action[];
  /** 移動步驟裡走得到的目的地；其他時候是空的 */
  readonly routes: readonly Route[];
  readonly actor: PlayerId | null;
  /** 走過幾步；盤面有變化才加，畫面用它清掉過期的選擇 */
  readonly step: number;
  /** 最近一步發生的事，畫面用來決定要演什麼 */
  readonly events: readonly GameEvent[];
  /** 這局到目前每一步發生的事，給遊戲紀錄用 */
  readonly history: readonly LogStep[];
  readonly paused: boolean;
  readonly fast: boolean;
}

export interface Session {
  /** 第一個訂閱者出現後電腦才開始走，最後一個離開就停 */
  subscribe(listener: () => void): () => void;
  getSnapshot(): Snapshot;
  /** 走好幾步時一次給齊，演出和畫面更新只算一次 */
  submit(...steps: readonly Action[]): void;
  setPaused(paused: boolean): void;
  setFast(fast: boolean): void;
}

export interface Timers {
  set(run: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

/** 電腦每一步的間隔（毫秒）；布置階段步數多，走快一點 */
export const BOT_DELAY = { turn: 900, setup: 300, fast: 120 } as const;
/** 發生要緊的事之後多停一下，讓玩家讀完說明 */
export const READ_DELAY = { normal: 2200, fast: 600 } as const;

const WINDOW_TIMERS: Timers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export interface SessionOptions {
  /** 接續一局時，之前每一步發生的事 */
  readonly history?: readonly LogStep[];
  /** 盤面每變一次呼叫一次，用來自動存檔 */
  readonly onStep?: () => void;
}

export function createLocalSession(
  room: Room,
  viewer: PlayerId,
  timers: Timers = WINDOW_TIMERS,
  options: SessionOptions = {},
): Session {
  const listeners = new Set<() => void>();
  let paused = false;
  let fast = false;
  let pending: unknown = null;
  let history: readonly LogStep[] = options.history ?? [];
  let step = history.length;
  let events: readonly GameEvent[] = [];

  const take = (): Snapshot => ({
    view: room.view(viewer),
    actions: room.actions(viewer),
    routes: room.routes(viewer),
    actor: room.actor(),
    step,
    events,
    history,
    paused,
    fast,
  });
  let snapshot = take();

  function cancel() {
    if (pending !== null) timers.clear(pending);
    pending = null;
  }

  function schedule() {
    cancel();
    const { actor, view } = snapshot;
    if (paused || listeners.size === 0 || actor === null || room.seats[actor] !== 'bot') return;
    const slow = view.phase.kind === 'turn' ? BOT_DELAY.turn : BOT_DELAY.setup;
    // 有演出就等演完，電腦才不會蓋掉畫面
    const show = showFor(snapshot.events, view);
    const watching = showMillis(show, fast);
    const reading = !isImportant(snapshot.events) ? 0 : fast ? READ_DELAY.fast : READ_DELAY.normal;
    // 說明在大場面演完才出現，要再留時間讀；擲骰停下時就看得到了
    const after = show && show.kind !== 'die' ? watching + reading : Math.max(watching, reading);
    pending = timers.set(
      () => {
        pending = null;
        const hand = room.view(viewer).hand.length;
        const result = room.stepBot();
        if (result && !result.ok) throw new Error(`電腦送出無效動作：${result.reason}`);
        record(result?.events ?? [], hand);
        publish();
      },
      Math.max(fast ? BOT_DELAY.fast : slow, after),
    );
  }

  /** 記下這一步；手牌多了代表自己收下一片板塊（加在最後面） */
  function record(happened: readonly GameEvent[], handBefore: number) {
    events = happened;
    step++;
    const { hand } = room.view(viewer);
    const gained = hand.length > handBefore ? hand.at(-1) : undefined;
    history = [...history, { step, events, ...(gained ? { gained } : {}) }];
    options.onStep?.();
  }

  function publish() {
    snapshot = take();
    schedule();
    for (const listener of listeners) listener();
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      if (listeners.size === 1) schedule();
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) cancel();
      };
    },
    getSnapshot: () => snapshot,
    submit(...steps) {
      const happened: GameEvent[] = [];
      const hand = room.view(viewer).hand.length;
      let moved = false;
      for (const action of steps) {
        const result = room.submit(viewer, action);
        if (!result.ok) break;
        moved = true;
        happened.push(...result.events);
      }
      // 被拒絕時房間沒有任何改變，不用通知
      if (!moved) return;
      record(happened, hand);
      publish();
    },
    setPaused(next) {
      paused = next;
      publish();
    },
    setFast(next) {
      fast = next;
      publish();
    },
  };
}
