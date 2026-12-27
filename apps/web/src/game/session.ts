/**
 * 畫面和房間之間的唯一介面：畫面訂閱快照、送出動作；電腦的步調由這裡控制。
 * 之後房間搬到 Web Worker 或改成連線時，只換這一層的實作。
 */
import type { Room } from '@sti/room';
import type { Action, CellKey, GameEvent, PlayerId, PlayerView, Route, TileKind } from '@sti/rules';
import { localPort, type RoomPort, type RoomState, type StepResult } from './roomPort';
import { isImportant, type LogStep } from './log';
import { showFor, showMillis } from './shows';

export interface Snapshot {
  readonly view: PlayerView;
  /** 輪到這個座位時可做的動作，其他時候是空的 */
  readonly actions: readonly Action[];
  /** 移動步驟裡走得到的目的地；其他時候是空的 */
  readonly routes: readonly Route[];
  readonly actor: PlayerId | null;
  /** 開發者模式（單人離線）才有：每塊板塊的隱藏背面 */
  readonly devBacks?: Readonly<Record<CellKey, TileKind>>;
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

/**
 * 電腦下一步要等多久：布置階段走快一點、有演出就等演完、要緊的事多留時間讀。
 * 同一個執行緒的 Session 和連線房主（`pace`）共用，兩邊節奏一致。
 */
export function botDelay(events: readonly GameEvent[], view: PlayerView, fast: boolean): number {
  const slow = view.phase.kind === 'turn' ? BOT_DELAY.turn : BOT_DELAY.setup;
  // 有演出就等演完，電腦才不會蓋掉畫面
  const show = showFor(events, view);
  const watching = showMillis(show, fast);
  const reading = !isImportant(events) ? 0 : fast ? READ_DELAY.fast : READ_DELAY.normal;
  // 說明在大場面演完才出現，要再留時間讀；擲骰停下時就看得到了
  const after = show && show.kind !== 'die' ? watching + reading : Math.max(watching, reading);
  return Math.max(fast ? BOT_DELAY.fast : slow, after);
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

/** 同一個執行緒裡的房間；開局時的狀態同步取得，所以可以馬上建立 */
export function createLocalSession(
  room: Room,
  viewer: PlayerId,
  timers: Timers = WINDOW_TIMERS,
  options: SessionOptions = {},
): Session {
  const devBacks = room.peekBacks();
  const initial: RoomState = {
    view: room.view(viewer),
    actions: room.actions(viewer),
    routes: room.routes(viewer),
    actor: room.actor(),
    ...(devBacks ? { devBacks } : {}),
  };
  return createSession(localPort(room), viewer, initial, timers, options);
}

/**
 * 房間透過 port 溝通：每次呼叫都是非同步的，Session 把呼叫排成一條佇列，一個做完才做下一個，
 * 所以動作的先後和送出的順序一致。畫面看到的快照在呼叫完成後才更新。
 */
export function createSession(
  port: RoomPort,
  viewer: PlayerId,
  initial: RoomState,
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
  let state = initial;
  let queue: Promise<unknown> = Promise.resolve();

  /** 排進佇列；失敗時把錯誤丟到全域，不吞掉也不卡住後面的呼叫 */
  function enqueue(job: () => Promise<void>) {
    queue = queue.then(job).catch((error: unknown) => {
      queueMicrotask(() => {
        throw error;
      });
    });
  }

  const take = (): Snapshot => ({
    view: state.view,
    actions: state.actions,
    routes: state.routes,
    actor: state.actor,
    ...(state.devBacks ? { devBacks: state.devBacks } : {}),
    step,
    events,
    history,
    paused,
    fast,
  });
  let snapshot = take();
  // 連線房間：別人（或電腦）走的步由房主推過來，和自己的呼叫共用同一條佇列，順序不亂
  port.subscribe?.((result) => enqueue(async () => applied(result)));

  function cancel() {
    if (pending !== null) timers.clear(pending);
    pending = null;
  }

  function schedule() {
    cancel();
    const { actor, view } = snapshot;
    if (port.drivesBots === false) return;
    if (paused || listeners.size === 0 || actor === null || port.seats[actor] !== 'bot') return;
    pending = timers.set(
      () => {
        pending = null;
        enqueue(async () => applied(await port.stepBot(viewer)));
      },
      botDelay(snapshot.events, view, fast),
    );
  }

  /** 房間前進了：記下這一步、更新快照、通知畫面。null 代表房間沒有改變 */
  function applied(result: StepResult | null) {
    if (result === null) return;
    // 手牌多了代表自己收下一片板塊（加在最後面）
    const handBefore = state.view.hand.length;
    state = result.state;
    events = result.events;
    step++;
    const { hand } = state.view;
    const gained = hand.length > handBefore ? hand.at(-1) : undefined;
    history = [...history, { step, events, ...(gained ? { gained } : {}) }];
    options.onStep?.();
    publish();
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
      enqueue(async () => applied(await port.submit(viewer, steps)));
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
