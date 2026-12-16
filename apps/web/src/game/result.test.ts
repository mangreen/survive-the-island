import type { GameResult, PlayerScore } from '@sti/rules';
import { describe, expect, it } from 'vitest';
import { tieBreak } from './result';

const place = (player: number, score: number, rescued: number, turns: number): PlayerScore => ({
  player,
  score,
  rescued,
  turns,
});
const result = (
  standings: PlayerScore[],
  winners: number[],
  ranking: GameResult['ranking'] = 'score',
): GameResult => ({
  ranking,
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

  describe('挑戰 #3 人數決勝：先比上岸人數，再比分數', () => {
    const head = (standings: PlayerScore[], winners: number[]) =>
      tieBreak(result(standings, winners, 'headcount'));

    it('上岸人數最多的只有一人：不用說明（就算分數比較低）', () => {
      expect(head([place(1, 6, 4, 5), place(0, 20, 3, 5)], [1])).toEqual({ kind: 'none' });
    });

    it('人數相同：比分數', () => {
      expect(head([place(1, 12, 3, 5), place(0, 10, 3, 5)], [1])).toEqual({ kind: 'score' });
    });

    it('人數、分數都同：比回合數，列出一起比的人', () => {
      const standings = [place(2, 10, 3, 6), place(0, 10, 3, 7), place(1, 8, 3, 6)];
      expect(head(standings, [2])).toEqual({ kind: 'headTurns', compared: new Set([2, 0]) });
    });

    it('三項都一樣：並列勝利', () => {
      expect(head([place(0, 10, 3, 6), place(1, 10, 3, 6)], [0, 1])).toEqual({
        kind: 'headShared',
      });
    });
  });
});
