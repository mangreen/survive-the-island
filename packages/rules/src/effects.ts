/** 一個動作造成的連鎖結果。移動和沉島共用。 */
import type { CellKey } from './board';
import type { Explorer, ExplorerAt, GameEvent, GameState, Piece } from './types';

type LossCause = Extract<GameEvent, { type: 'explorerLost' }>['cause'];

export const isAt = (pieces: readonly Piece[], cell: CellKey): boolean =>
  pieces.some((piece) => piece.cell === cell);

export const boatOf = (state: GameState, id: number): Piece | undefined =>
  state.boats.find((boat) => boat.id === id);

export const crewOf = (state: GameState, boat: number): Explorer[] =>
  state.explorers.filter(({ at }) => at.kind === 'boat' && at.boat === boat);

/** 一個動作裡的連鎖結果：邊改狀態邊記事件。只改自己這份淺複本。 */
export function createEffects(start: GameState, spentAtStart: readonly number[]) {
  let state = start;
  const spent = new Set(spentAtStart);
  const events: GameEvent[] = [];

  const put = (id: number, at: ExplorerAt) => {
    state = { ...state, explorers: state.explorers.map((e) => (e.id === id ? { ...e, at } : e)) };
  };
  const lose = (id: number, cause: LossCause, cell: CellKey) => {
    put(id, { kind: 'lost' });
    events.push({ type: 'explorerLost', cause, explorerId: id, cell });
  };
  /** MOVE-10：人物進到海裡時，海蛇和鯊魚立刻生效；sharkWaits 表示鯊魚要先等防禦（Q15） */
  const swim = (id: number, cell: CellKey, sharkWaits = false) => {
    put(id, { kind: 'sea', cell });
    if (isAt(state.serpents, cell)) lose(id, 'serpent', cell);
    else if (!sharkWaits && isAt(state.sharks, cell)) lose(id, 'shark', cell);
  };
  /** 船被撞毀：船上的人落水；海蛇同時吃掉該格所有泳者 */
  const wreck = (boat: Piece, cause: 'serpent' | 'whale', sharkWaits = false): number[] => {
    const crew = crewOf(state, boat.id).map((e) => e.id);
    state = { ...state, boats: state.boats.filter((b) => b.id !== boat.id) };
    events.push({ type: 'boatDestroyed', cause, boatId: boat.id, cell: boat.cell });
    for (const id of crew) {
      events.push({ type: 'explorerFellIn', cause, explorerId: id, cell: boat.cell });
      swim(id, boat.cell, sharkWaits);
    }
    if (cause === 'serpent') {
      for (const { id, at } of state.explorers) {
        if (at.kind === 'sea' && at.cell === boat.cell) lose(id, 'serpent', boat.cell);
      }
    }
    return crew;
  };
  const attacker = (cell: CellKey): 'serpent' | 'whale' | undefined => {
    if (isAt(state.serpents, cell)) return 'serpent';
    return isAt(state.whales, cell) ? 'whale' : undefined;
  };

  /** 改狀態裡的其他欄位（沉板塊、放棋子、清棋子） */
  const patch = (changes: Partial<GameState>) => {
    state = { ...state, ...changes };
  };

  return {
    events,
    spent,
    patch,
    put,
    lose,
    swim,
    wreck,
    attacker,
    state: () => state,
    sail(id: number, cell: CellKey) {
      state = { ...state, boats: state.boats.map((b) => (b.id === id ? { id, cell } : b)) };
    },
  };
}

export type Effects = ReturnType<typeof createEffects>;
