/** 測試用的玩具遊戲：每人有一個只有自己看得到的數字；輪流「加一」或「結束回合」，總和到 6 就結束。 */
import type { GameInstance, HostedGame, SeatKind } from './game';

export type ToyAction = { readonly type: 'bump' | 'end'; readonly player: number };
export type ToyEvent = { readonly type: 'bumped' | 'ended'; readonly player: number };
export interface ToyView {
  readonly you: number;
  readonly secret: number;
  readonly total: number;
  readonly others: number;
  readonly over: boolean;
}
export interface ToySetup {
  readonly seats: readonly SeatKind[];
  readonly secrets: readonly number[];
}

export const toyGame: HostedGame<ToySetup, ToyAction, ToyView, ToyEvent> = {
  parseAction(raw) {
    if (typeof raw !== 'object' || raw === null) return null;
    const { type, player } = raw as Record<string, unknown>;
    if ((type !== 'bump' && type !== 'end') || typeof player !== 'number') return null;
    return { type, player };
  },
  create(setup, history = []): GameInstance<ToyAction, ToyView, ToyEvent> {
    let total = 0;
    let turn = 0;
    const auto = new Set<number>();
    const log: ToyAction[] = [];
    const apply = (action: ToyAction): ToyEvent[] => {
      log.push(action);
      if (action.type === 'bump') total++;
      else turn = (turn + 1) % setup.seats.length;
      return [{ type: action.type === 'bump' ? 'bumped' : 'ended', player: action.player }];
    };
    const over = () => total >= 6;
    const game: GameInstance<ToyAction, ToyView, ToyEvent> = {
      seats: setup.seats,
      actor: () => (over() ? null : turn),
      view: (seat) => ({
        you: seat,
        secret: setup.secrets[seat]!,
        total,
        others: setup.secrets.length - 1,
        over: over(),
      }),
      submit(seat, action) {
        if (action.player === 13) throw new Error('壞掉了');
        if (action.player !== seat || auto.has(seat)) return { ok: false, reason: 'not-your-seat' };
        if (game.actor() !== seat) return { ok: false, reason: 'not-your-turn' };
        return { ok: true, events: apply(action) };
      },
      stepBot() {
        const actor = game.actor();
        if (actor === null || (setup.seats[actor] !== 'bot' && !auto.has(actor))) return null;
        return {
          ok: true,
          events: apply({ type: total % 2 === 0 ? 'bump' : 'end', player: actor }),
        };
      },
      autoStep() {
        const actor = game.actor();
        if (actor === null) return null;
        return {
          ok: true,
          events: apply({ type: total % 2 === 0 ? 'bump' : 'end', player: actor }),
        };
      },
      setAutoplay(seat, on) {
        if (on) auto.add(seat);
        else auto.delete(seat);
      },
      autoplay: (seat) => auto.has(seat),
      history: () => log,
    };
    for (const action of history) apply(action);
    return game;
  },
};
