/** 終局計分（END-1～3）。 */
import { ruleOptions } from './rules';
import type { GameResult, GameState, PlayerScore } from './types';

/**
 * 正數表示 b 的名次在前。預設：分值總和 → 救出人數 → 回合數少。
 * 挑戰 #3（人數決勝）：救出人數 → 分值總和 → 回合數少（ADR-0011 C3）。
 */
const compare =
  (headcount: boolean) =>
  (a: PlayerScore, b: PlayerScore): number =>
    headcount
      ? b.rescued - a.rescued || b.score - a.score || a.turns - b.turns
      : b.score - a.score || b.rescued - a.rescued || a.turns - b.turns;

export function finalResult(state: GameState): GameResult {
  const count = state.settings.playerCount;
  const scores = Array.from({ length: count }, (_, player): PlayerScore => {
    const rescued = state.explorers.filter((e) => e.owner === player && e.at.kind === 'safe');
    return {
      player,
      score: rescued.reduce((sum, { value }) => sum + value, 0),
      rescued: rescued.length,
      // 回合從 0 號開始輪；翻出火山的那一回合也算
      turns: Math.floor(state.turnCount / count) + (player < state.turnCount % count ? 1 : 0),
    };
  });
  const headcount = ruleOptions(state.settings).headcount;
  const order = compare(headcount);
  const standings = scores.sort((a, b) => order(a, b) || a.player - b.player);
  const winners = standings.filter((s) => order(s, standings[0]!) === 0).map((s) => s.player);
  return { ranking: headcount ? 'headcount' : 'score', standings, winners };
}
