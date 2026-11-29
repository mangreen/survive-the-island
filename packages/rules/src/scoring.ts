/** 終局計分（END-1～3）。 */
import type { GameResult, GameState, PlayerScore } from './types';

/** 正數表示 b 的名次在前 */
const compare = (a: PlayerScore, b: PlayerScore): number =>
  b.score - a.score || b.rescued - a.rescued || a.turns - b.turns;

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
  const standings = scores.sort((a, b) => compare(a, b) || a.player - b.player);
  const winners = standings.filter((s) => compare(s, standings[0]!) === 0).map((s) => s.player);
  return { standings, winners };
}
