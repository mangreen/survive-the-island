/** 逐格走的路徑：手牌的海豚、船移動，和生物移動共用。 */
import { neighbors, type CellKey } from './board';
import { seaProblem } from './movement';
import type { GameState, RejectReason } from './types';

/**
 * 一步步檢查路徑。blocked：不能進去也不能經過的格子；stops：進去就停下的格子，後面不能再走；
 * noStop：可以經過、但不能停在那裡的格子（使用者 12-27：自殺格只禁止停留）
 */
export function pathProblem(
  state: GameState,
  start: CellKey,
  path: readonly CellKey[],
  blocked: (cell: CellKey) => boolean,
  stops: (cell: CellKey) => boolean,
  maxSteps: number,
  noStop: (cell: CellKey) => boolean = () => false,
): RejectReason | null {
  if (!Array.isArray(path) || path.length < 1 || path.length > maxSteps) return 'bad-path';
  // 終點不能是出發的那一格：繞回原格等於沒移動（可以經過，不能停下）
  if (path.at(-1) === start) return 'bad-path';
  let here = start;
  for (const [i, cell] of path.entries()) {
    const problem = seaProblem(state, cell);
    if (problem) return problem;
    if (!neighbors(here).includes(cell)) return 'not-adjacent';
    if (blocked(cell)) return 'space-blocked';
    if (stops(cell) && i < path.length - 1) return 'bad-path';
    here = cell;
  }
  if (noStop(path.at(-1)!)) return 'space-blocked';
  return null;
}

/** 從 start 出發的所有合法路徑 */
export function paths(
  start: CellKey,
  allowed: (cell: CellKey) => boolean,
  stops: (cell: CellKey) => boolean,
  steps: number,
  /** 真正出發的那一格：路徑可以經過它，但不能停在它（停在原格等於沒移動） */
  origin: CellKey = start,
  /** 可以經過、不能停下的格子 */
  noStop: (cell: CellKey) => boolean = () => false,
): CellKey[][] {
  if (steps === 0) return [];
  return neighbors(start)
    .filter(allowed)
    .flatMap((cell) => [
      ...(cell === origin || noStop(cell) ? [] : [[cell]]),
      ...(stops(cell)
        ? []
        : paths(cell, allowed, stops, steps - 1, origin, noStop).map((rest) => [cell, ...rest])),
    ])
    .filter((path) => path.at(-1) !== origin && !noStop(path.at(-1)!));
}
