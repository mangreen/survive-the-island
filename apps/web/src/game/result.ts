/** 結算畫面：同分時要說明是怎麼分出勝負的（規則 END-3；挑戰 #3 的順序不同）。 */
import type { GameResult, PlayerId } from '@sti/rules';

export type TieBreak =
  /** 最高的只有一個人，沒有平手 */
  | { readonly kind: 'none' }
  /** 同分，比上岸人數 */
  | { readonly kind: 'rescued' }
  /** 同分、上岸人數也同，比自己進行的回合數；turns 列出一起比的人 */
  | { readonly kind: 'turns'; readonly compared: ReadonlySet<PlayerId> }
  /** 三項都一樣 */
  | { readonly kind: 'shared' }
  /** 挑戰 #3：上岸人數相同，比分數 */
  | { readonly kind: 'score' }
  /** 挑戰 #3：人數與分數都同，比回合數 */
  | { readonly kind: 'headTurns'; readonly compared: ReadonlySet<PlayerId> }
  /** 挑戰 #3：三項都一樣 */
  | { readonly kind: 'headShared' };

export function tieBreak({ standings, winners, ranking }: GameResult): TieBreak {
  const top = standings[0];
  if (!top) return { kind: 'none' };
  if (ranking === 'headcount') {
    const sameRescued = standings.filter((s) => s.rescued === top.rescued);
    if (sameRescued.length === 1) return { kind: 'none' };
    const sameScore = sameRescued.filter((s) => s.score === top.score);
    if (sameScore.length === 1) return { kind: 'score' };
    if (winners.length > 1) return { kind: 'headShared' };
    return { kind: 'headTurns', compared: new Set(sameScore.map((s) => s.player)) };
  }
  const sameScore = standings.filter((s) => s.score === top.score);
  if (sameScore.length === 1) return { kind: 'none' };
  const sameRescued = sameScore.filter((s) => s.rescued === top.rescued);
  if (sameRescued.length === 1) return { kind: 'rescued' };
  if (winners.length > 1) return { kind: 'shared' };
  return { kind: 'turns', compared: new Set(sameRescued.map((s) => s.player)) };
}
