/** 一個動作造成的連鎖結果。移動和沉島共用。 */
import type { CellKey } from './board';
import { exposedSwimmersAt, idleDolphinsAt, isProtected, withDolphin } from './dolphins';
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
  const lose = (id: number, cause: LossCause, cell: CellKey, squid?: number) => {
    put(id, { kind: 'lost' });
    events.push({
      type: 'explorerLost',
      cause,
      explorerId: id,
      cell,
      ...(squid === undefined ? {} : { squid }),
    });
  };
  /** 海豚：這位泳者受這一格一隻空閒海豚保護 */
  const protect = (
    id: number,
    cell: CellKey,
    cause: Extract<GameEvent, { type: 'dolphinProtects' }>['cause'],
    /** 指定哪一隻海豚；沒指定就用這一格的一隻空閒海豚 */
    dolphinId?: number,
  ) => {
    const dolphin = dolphinId ?? idleDolphinsAt(state, cell)[0]!.id;
    state = withDolphin(state, dolphin, { protects: id });
    events.push({ type: 'dolphinProtects', cause, id: dolphin, explorerId: id, cell });
  };
  /** 海蛇、鯊魚對這一格沒受保護的泳者生效；sharkWaits 表示鯊魚要先等防禦（Q15） */
  const bite = (cell: CellKey, sharkWaits: boolean) => {
    const serpent = isAt(state.serpents, cell);
    if (!serpent && (sharkWaits || !isAt(state.sharks, cell))) return;
    for (const id of exposedSwimmersAt(state, cell)) lose(id, serpent ? 'serpent' : 'shark', cell);
  };
  /**
   * 海豚：同時落進這一格的泳者（沉板塊、船被撞毀）。空閒海豚夠就各保護一位；
   * 不夠就留待當前回合玩家選（`pendingProtect`），海蛇和鯊魚等選完才咬。回傳是否要等選擇
   */
  const landSwimmers = (
    ids: readonly number[],
    cell: CellKey,
    cause: Extract<GameEvent, { type: 'dolphinProtects' }>['cause'],
    sharkWaits: boolean,
  ): boolean => {
    const idle = idleDolphinsAt(state, cell).length;
    const waiting = ids.filter((id) => !isProtected(state, id));
    if (idle > 0 && waiting.length > idle) {
      state = { ...state, pendingProtect: { cell, shark: !sharkWaits } };
      return true;
    }
    for (const id of waiting.slice(0, idle)) protect(id, cell, cause);
    return false;
  };
  /**
   * MOVE-10：人物進到海裡時，海蛇和鯊魚立刻生效；sharkWaits 表示鯊魚要先等防禦（Q15）。
   * 海豚（D6）：同格有空閒海豚就自動受保護；carry 是帶著走的海豚（一定受保護）
   */
  const swim = (id: number, cell: CellKey, sharkWaits = false, carry?: number) => {
    put(id, { kind: 'sea', cell });
    if (carry !== undefined) {
      state = withDolphin(state, carry, { cell, protects: id });
    } else if (idleDolphinsAt(state, cell).length > 0) {
      protect(id, cell, 'move');
    }
    if (!isProtected(state, id)) bite(cell, sharkWaits);
  };
  /** 船被撞毀：船上的人落水；海蛇同時吃掉該格所有沒受保護的泳者 */
  const wreck = (boat: Piece, cause: 'serpent' | 'whale', sharkWaits = false): number[] => {
    const crew = crewOf(state, boat.id).map((e) => e.id);
    state = { ...state, boats: state.boats.filter((b) => b.id !== boat.id) };
    events.push({ type: 'boatDestroyed', cause, boatId: boat.id, cell: boat.cell });
    for (const id of crew) {
      events.push({ type: 'explorerFellIn', cause, explorerId: id, cell: boat.cell });
      put(id, { kind: 'sea', cell: boat.cell });
    }
    if (!landSwimmers(crew, boat.cell, cause, sharkWaits)) {
      // 海蛇吃掉該格所有沒受保護的泳者；鯊魚（不用等防禦時）也一樣
      bite(boat.cell, sharkWaits);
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
    protect,
    bite,
    landSwimmers,
    attacker,
    state: () => state,
    sail(id: number, cell: CellKey) {
      state = { ...state, boats: state.boats.map((b) => (b.id === id ? { id, cell } : b)) };
    },
  };
}

export type Effects = ReturnType<typeof createEffects>;
