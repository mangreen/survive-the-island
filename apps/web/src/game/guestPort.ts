/**
 * 連線的客人：把 peerhost 的客人接成 `RoomPort`，畫面的 Session 不必知道房間在別台機器上。
 * 客人收到的是房主算好、只屬於自己座位的狀態（`SeatState`）；電腦由房主走，這邊不走。
 */
import type { Guest } from '@sti/peerhost';
import type { SeatState } from '@sti/room';
import type { Action, GameEvent, PlayerId } from '@sti/rules';
import type { RoomPort, StepResult } from './roomPort';
import { createSession, type Session, type SessionOptions, type Timers } from './session';

/** 名單上的名字（座位順序；電腦沒有名字，是 null） */
export type OnlineGuest = Guest<Action, SeatState, GameEvent, string>;

/** 客人還沒收到第一份狀態（或已被拒絕、斷線）時，要用的原因 */
export type JoinFailure = 'denied' | 'closed';

export function guestPort(guest: OnlineGuest): RoomPort {
  let lastStep = guest.getState().step;
  let lastRollback: unknown = null;
  return {
    // 看不到別人是不是電腦，也不需要：電腦由房主走
    seats: [],
    drivesBots: false,
    async state() {
      const { view } = guest.getState();
      if (!view) throw new Error('還沒收到房主的狀態');
      return view;
    },
    async submit(_seat, steps) {
      // 結果會從 subscribe 回來；這裡只等房主回覆，被拒絕就當作沒有改變
      await guest.submit(...steps);
      return null;
    },
    async stepBot() {
      return null;
    },
    subscribe(listener) {
      return guest.subscribe(() => {
        const state = guest.getState();
        if (state.status !== 'playing' || !state.view) return;
        // 房主換人後局面退回到較早的一步：直接換成那一步的狀態（沒有事件可播），之後照常往前
        if (state.rollback && state.rollback !== lastRollback) {
          lastRollback = state.rollback;
          lastStep = state.step;
          listener({ events: [], state: state.view });
          return;
        }
        if (state.step <= lastStep) return;
        lastStep = state.step;
        const result: StepResult = { events: state.events, state: state.view };
        listener(result);
      });
    },
  };
}

/**
 * 等客人拿到第一份狀態（房主開局後才會送來）再建立 Session。
 * 被拒絕（座位滿了、版本不合）或連線先斷了就回傳原因。
 */
export function openOnlineSession(
  guest: OnlineGuest,
  timers?: Timers,
  options?: SessionOptions,
): Promise<
  | { readonly ok: true; readonly session: Session; readonly seat: PlayerId }
  | { readonly ok: false; readonly reason: JoinFailure }
> {
  return new Promise((resolve) => {
    const check = () => {
      const state = guest.getState();
      if (state.status === 'denied' || state.status === 'closed') {
        stop();
        resolve({ ok: false, reason: state.status });
      } else if (state.status === 'playing' && state.view && state.seat !== null) {
        stop();
        const session = createSession(guestPort(guest), state.seat, state.view, timers, {
          ...options,
          history: options?.history ?? [],
        });
        resolve({ ok: true, session, seat: state.seat });
      }
    };
    const stop = guest.subscribe(check);
    check();
  });
}
