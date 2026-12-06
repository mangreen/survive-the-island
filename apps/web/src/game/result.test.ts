import type { GameResult, PlayerScore } from '@sti/rules';
import { describe, expect, it } from 'vitest';
import { tieBreak } from './result';

const place = (player: number, score: number, rescued: number, turns: number): PlayerScore => ({
  player,
  score,
  rescued,
  turns,
});
const result = (standings: PlayerScore[], winners: number[]): GameResult => ({
  standings,
  winners,
});

describe('結算的同分說明', () => {
  it('最高分只有一人：不用說明', () => {
    expect(tieBreak(result([place(1, 12, 3, 5), place(0, 10, 3, 5)], [1]))).toEqual({
      kind: 'none',
    });
  });

  it('同分、上岸人數不同：比上岸人數', () => {
    expect(tieBreak(result([place(1, 10, 4, 5), place(0, 10, 3, 5)], [1]))).toEqual({
      kind: 'rescued',
    });
  });

  it('同分、同上岸人數：比回合數，列出一起比的人（回歸：只顯示勝利者讓人看不出原因）', () => {
    const standings = [place(4, 10, 3, 6), place(0, 10, 3, 7), place(5, 8, 3, 6)];
    expect(tieBreak(result(standings, [4]))).toEqual({
      kind: 'turns',
      compared: new Set([4, 0]),
    });
  });

  it('三項都一樣：並列勝利', () => {
    expect(tieBreak(result([place(0, 10, 3, 6), place(1, 10, 3, 6)], [0, 1]))).toEqual({
      kind: 'shared',
    });
  });
});
