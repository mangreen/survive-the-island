/**
 * 海豚（挑戰 #6，ADR-0011 D1–D11）：場上的海豚和它們保護的泳者。
 * 保護只記在海豚身上（`protects`）；泳者離開那一格，記號就自動失效，不用清。
 */
import type { CellKey } from './board';
import type { Dolphin, GameState } from './types';

/** 海豚標記一共 4 個，和海豚板塊 4 片一一對應 */
export const DOLPHIN_TOKENS = 4;

export const dolphinsOf = (state: GameState): readonly Dolphin[] => state.dolphins ?? [];

/** 泳者 id 現在在這一格嗎 */
const swimsAt = (state: GameState, id: number, cell: CellKey): boolean => {
  const at = state.explorers[id]?.at;
  return at?.kind === 'sea' && at.cell === cell;
};

/** 這隻海豚現在保護的泳者（沒有就是空閒） */
export const protectedOf = (state: GameState, dolphin: Dolphin): number | undefined =>
  dolphin.protects !== undefined && swimsAt(state, dolphin.protects, dolphin.cell)
    ? dolphin.protects
    : undefined;

/** 保護這位泳者的海豚 */
export const guardianOf = (state: GameState, explorer: number): Dolphin | undefined =>
  dolphinsOf(state).find((dolphin) => protectedOf(state, dolphin) === explorer);

export const isProtected = (state: GameState, explorer: number): boolean =>
  guardianOf(state, explorer) !== undefined;

/** 這一格沒在保護人的海豚 */
export const idleDolphinsAt = (state: GameState, cell: CellKey): Dolphin[] =>
  dolphinsOf(state).filter(
    (dolphin) => dolphin.cell === cell && protectedOf(state, dolphin) === undefined,
  );

/** 這一格沒受保護的泳者（會被海蛇和鯊魚攻擊的） */
export const exposedSwimmersAt = (state: GameState, cell: CellKey): number[] =>
  state.explorers
    .filter(({ id, at }) => at.kind === 'sea' && at.cell === cell && !isProtected(state, id))
    .map(({ id }) => id);

/** 這隻海豚不再保護任何人 */
export const clearProtection = (state: GameState, id: number): GameState => ({
  ...state,
  dolphins: dolphinsOf(state).map((dolphin) => {
    if (dolphin.id !== id) return dolphin;
    const { id: keep, cell } = dolphin;
    return { id: keep, cell };
  }),
});

/** 改某隻海豚 */
export const withDolphin = (state: GameState, id: number, change: Partial<Dolphin>): GameState => ({
  ...state,
  dolphins: dolphinsOf(state).map((dolphin) =>
    dolphin.id === id ? { ...dolphin, ...change } : dolphin,
  ),
});
