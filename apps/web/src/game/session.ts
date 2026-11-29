/**
 * 畫面和房間之間的唯一介面：畫面訂閱快照、送出動作；電腦的步調由這裡控制。
 * 之後房間搬到 Web Worker 或改成連線時，只換這一層的實作。
 */
import type { Room } from '@sti/room';
import type { Action, PlayerId, PlayerView } from '@sti/rules';

export interface Snapshot {
  readonly view: PlayerView;
  /** 輪到這個座位時可做的動作，其他時候是空的 */
  readonly actions: readonly Action[];
  readonly actor: PlayerId | null;
  /** 走過幾步；盤面有變化才加，畫面用它清掉過期的選擇 */
  readonly step: number;
  readonly paused: boolean;
  readonly fast: boolean;
}

export interface Session {
  /** 第一個訂閱者出現後電腦才開始走，最後一個離開就停 */
  subscribe(listener: () => void): () => void;
  getSnapshot(): Snapshot;
  submit(action: Action): void;
  setPaused(paused: boolean): void;
  setFast(fast: boolean): void;
}

export interface Timers {
  set(run: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

/** 電腦每一步的間隔（毫秒）；布置階段步數多，走快一點 */
export const BOT_DELAY = { turn: 900, setup: 300, fast: 120 } as const;

const WINDOW_TIMERS: Timers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export function createLocalSession(
  room: Room,
  viewer: PlayerId,
  timers: Timers = WINDOW_TIMERS,
): Session {
  const listeners = new Set<() => void>();
  let paused = false;
  let fast = false;
  let pending: unknown = null;
  let step = 0;

  const take = (): Snapshot => ({
    view: room.view(viewer),
    actions: room.actions(viewer),
    actor: room.actor(),
    step,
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
    pending = timers.set(
      () => {
        pending = null;
        const result = room.stepBot();
        if (result && !result.ok) throw new Error(`電腦送出無效動作：${result.reason}`);
        step++;
        publish();
      },
      fast ? BOT_DELAY.fast : slow,
    );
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
    submit(action) {
      // 被拒絕時房間沒有任何改變，不用通知
      if (!room.submit(viewer, action).ok) return;
      step++;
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
