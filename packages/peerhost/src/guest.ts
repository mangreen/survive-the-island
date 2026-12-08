import type { Link } from './link';
import type { HeartbeatSetting, Timers } from './options';
import { KIT_VERSION, type KitToGuest, type KitToHost } from './protocol';
import { createPeerClient, type DenyReason, type FromHub, type ToHub } from './session';

export type GuestStatus = 'connecting' | 'playing' | 'denied' | 'closed';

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
  /** 依序送出一個或多個動作；房主回覆後完成。全部被拒絕時 ok 是 false */
  submit(...actions: readonly Action[]): Promise<SubmitResult<View, Event, Profile>>;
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
}

/** 輪替制遊戲的客人：只看得到房主送來的、屬於自己座位的畫面 */
export function createGuest<Action, View, Event, Profile = unknown>(
  link: Link<FromHub<KitToGuest<View, Event>>, ToHub>,
  options: GuestOptions = {},
): Guest<Action, View, Event, Profile> {
  const client = createPeerClient<KitToGuest<View, Event>, KitToHost>(link, {
    version: KIT_VERSION,
    ...(options.token === undefined ? {} : { token: options.token }),
    ...(options.meta === undefined ? {} : { meta: options.meta }),
    ...(options.heartbeat === undefined ? {} : { heartbeat: options.heartbeat }),
    ...(options.timers ? { timers: options.timers } : {}),
    ...(options.now ? { now: options.now } : {}),
  });
  let game = {
    view: null as View | null,
    actor: null as number | null,
    step: 0,
    events: [] as readonly Event[],
    started: false,
    roster: [] as readonly (Profile | null)[],
  };
  const listeners = new Set<() => void>();
  const pending = new Map<number, (result: SubmitResult<View, Event, Profile>) => void>();
  let nextN = 1;
  let state = snapshot();

  function snapshot(): GuestState<View, Event, Profile> {
    const status: GuestStatus =
      client.status === 'ready' ? (game.started ? 'playing' : 'connecting') : client.status;
    return {
      status,
      ...(client.denied === null ? {} : { denied: client.denied }),
      seat: typeof client.id === 'number' ? client.id : null,
      token: client.token,
      view: game.view,
      actor: game.actor,
      step: game.step,
      events: game.events,
      roster: game.roster,
    };
  }
  const update = () => {
    state = snapshot();
    for (const listener of listeners) listener();
  };

  client.onStatus(() => {
    if (client.status === 'closed') {
      for (const settle of pending.values()) settle({ ok: false, reason: 'closed' });
      pending.clear();
    }
    update();
  });
  client.onMessage((message) => {
    switch (message.t) {
      case 'full':
        game = {
          view: message.view,
          actor: message.actor,
          step: message.step,
          events: [],
          started: true,
          roster: game.roster,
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
      case 'rejected':
        pending.get(message.n)?.({ ok: false, reason: message.reason });
        pending.delete(message.n);
        break;
    }
  });

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    submit(...actions) {
      if (state.status !== 'playing') return Promise.resolve({ ok: false, reason: state.status });
      const n = nextN++;
      return new Promise((resolve) => {
        pending.set(n, resolve);
        client.send({ t: 'act', n, actions });
      });
    },
    close: () => client.close(),
  };
}
