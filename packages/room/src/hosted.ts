/**
 * 把本專案的房間接成 peerhost 的遊戲：房主用它開局、替每位客人算出他看得到的東西。
 * 客人拿到的「座位狀態」除了過濾後的畫面，還有輪到他時合法的動作與可走的路線：
 * 這兩樣只能由持有完整狀態的房主算（畫面本身推不出合法動作），沒輪到的座位本來就是空的。
 */
import type { HostedGame } from '@sti/peerhost';
import type { Action, GameEvent, PlayerId, PlayerView, Route } from '@sti/rules';
import { createRoom, type RoomResult, type RoomSetup } from './room';

/** 某個座位此刻看得到的房間狀態 */
export interface SeatState {
  readonly view: PlayerView;
  /** 輪到這個座位時可做的動作，其他時候是空的 */
  readonly actions: readonly Action[];
  /** 移動步驟裡走得到的目的地；其他時候是空的 */
  readonly routes: readonly Route[];
  readonly actor: PlayerId | null;
}

const outcome = (result: RoomResult) =>
  result.ok
    ? ({ ok: true, events: result.events } as const)
    : ({ ok: false, reason: result.reason } as const);

export const survivePeerGame: HostedGame<RoomSetup, Action, SeatState, GameEvent> = {
  create(setup, history) {
    const room = createRoom(setup, history);
    return {
      seats: room.seats,
      actor: () => room.actor(),
      view: (seat) => ({
        view: room.view(seat),
        actions: room.actions(seat),
        routes: room.routes(seat),
        actor: room.actor(),
      }),
      submit: (seat, action) => outcome(room.submit(seat, action)),
      stepBot() {
        const result = room.stepBot();
        return result === null ? null : outcome(result);
      },
      autoStep() {
        const result = room.autoStep();
        return result === null ? null : outcome(result);
      },
      setAutoplay: (seat, on) => void room.setAutoplay(seat, on),
      autoplay: (seat) => room.autoplay(seat),
      history: () => room.record().actions,
    };
  },
  /** 只確認長得像動作；合不合法由規則引擎判斷（不合法的會被拒絕，不會改變局面） */
  parseAction(raw) {
    if (typeof raw !== 'object' || raw === null) return null;
    const { type, player } = raw as { type?: unknown; player?: unknown };
    if (typeof type !== 'string' || !Number.isInteger(player)) return null;
    return raw as Action;
  },
};
