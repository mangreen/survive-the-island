/** Island 2024 計分與名次（ISL-F2、F3）。 */
import type { IslandResult, IslandScore, IslandState } from './types';

/**
 * 分數是獲救冒險者的寶藏值總和；還沒獲救的（含第 3 座火山結束時還在場上的）都是 0 分。
 * 名次：分數高者勝，同分比獲救人數多者，再比進行回合數少者；全部相同才並列。
 */
export function finalResult(state: IslandState): IslandResult {
  const scores: IslandScore[] = state.hands.map((_, player) => {
    const rescued = state.adventurers.filter((a) => a.owner === player && a.at.kind === 'rescued');
    return {
      player,
      score: rescued.reduce((sum, a) => sum + a.value, 0),
      rescued: rescued.length,
      turns: state.turnsTaken[player] ?? 0,
    };
  });
  const standings = [...scores].sort(
    (a, b) =>
      b.score - a.score || b.rescued - a.rescued || a.turns - b.turns || a.player - b.player,
  );
  const top = standings[0]!;
  const winners = standings
    .filter((s) => s.score === top.score && s.rescued === top.rescued && s.turns === top.turns)
    .map((s) => s.player);
  return { standings, winners };
}
