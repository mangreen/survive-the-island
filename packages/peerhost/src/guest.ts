import type { Link } from './link';
import type { DenyReason, ToGuest, ToHost } from './protocol';

export type GuestStatus = 'connecting' | 'playing' | 'denied' | 'closed';

export interface GuestState<View, Event> {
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
}

export type SubmitResult<View, Event> =
  | { readonly ok: true; readonly applied: number; readonly state: GuestState<View, Event> }
  | { readonly ok: false; readonly reason: string };

export interface Guest<Action, View, Event> {
  getState(): GuestState<View, Event>;
  subscribe(listener: () => void): () => void;
  /** 依序送出一個或多個動作；房主回覆後完成。全部被拒絕時 ok 是 false */
  submit(...actions: readonly Action[]): Promise<SubmitResult<View, Event>>;
  close(): void;
}

export interface GuestOptions {
  /** 有憑證就接回原來的座位，沒有就領一個空位 */
  readonly token?: string;
}

/** 客人：只看得到房主送來的、屬於自己座位的畫面 */
export function createGuest<Action, View, Event>(
  link: Link<ToGuest<View, Event>, ToHost>,
  options: GuestOptions = {},
): Guest<Action, View, Event> {
  let state: GuestState<View, Event> = {
    status: 'connecting',
    seat: null,
    token: options.token ?? null,
    view: null,
    actor: null,
    step: 0,
    events: [],
  };
  const listeners = new Set<() => void>();
  const pending = new Map<number, (result: SubmitResult<View, Event>) => void>();
  let nextN = 1;

  const update = (next: Partial<GuestState<View, Event>>) => {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  };
  const failAll = (reason: string) => {
    for (const settle of pending.values()) settle({ ok: false, reason });
    pending.clear();
  };

  link.onMessage((message) => {
    switch (message.t) {
      case 'welcome':
        update({ seat: message.seat, token: message.token });
        break;
      case 'denied':
        update({ status: 'denied', denied: message.reason });
        break;
      case 'full':
        update({
          status: 'playing',
          step: message.step,
          actor: message.actor,
          view: message.view,
          events: [],
        });
        break;
      case 'step': {
        // 舊的或重複的更新直接丟掉
        if (message.step <= state.step) break;
        update({
          step: message.step,
          actor: message.actor,
          view: message.view,
          events: message.events,
        });
        if (message.ack) {
          pending.get(message.ack.n)?.({ ok: true, applied: message.ack.applied, state });
          pending.delete(message.ack.n);
        }
        break;
      }
      case 'rejected':
        pending.get(message.n)?.({ ok: false, reason: message.reason });
        pending.delete(message.n);
        break;
    }
  });
  link.onClose(() => {
    failAll('closed');
    update({ status: 'closed' });
  });
  link.send(options.token === undefined ? { t: 'join' } : { t: 'join', token: options.token });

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
        link.send({ t: 'act', n, actions });
      });
    },
    close: () => link.close(),
  };
}
