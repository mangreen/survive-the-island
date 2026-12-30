import { describe, expect, it } from 'vitest';
import type { Point } from '../paper/cut';
import { intersect, strip } from './kaijuPaper';

const area = (points: readonly Point[]): number =>
  Math.abs(
    points.reduce((sum, [x, y], i) => {
      const [nx, ny] = points[(i + 1) % points.length]!;
      return sum + (x * ny - nx * y);
    }, 0) / 2,
  );

describe('紙雕脊龍的剪紙小工具', () => {
  it('兩個方塊的交集是重疊的那一塊', () => {
    const a: Point[] = [
      [0, 0],
      [4, 0],
      [4, 4],
      [0, 4],
    ];
    const b: Point[] = [
      [2, 2],
      [6, 2],
      [6, 6],
      [2, 6],
    ];
    expect(area(intersect(a, b))).toBeCloseTo(4);
  });

  it('凹多邊形也能被凸多邊形裁開（只留重疊的部分）', () => {
    // 「U」字形，用一條橫帶只裁下底部
    const u: Point[] = [
      [0, 0],
      [6, 0],
      [6, 4],
      [4, 4],
      [4, 2],
      [2, 2],
      [2, 4],
      [0, 4],
    ];
    const band: Point[] = [
      [-1, -1],
      [7, -1],
      [7, 1],
      [-1, 1],
    ];
    expect(area(intersect(u, band))).toBeCloseTo(6);
  });

  it('沒有重疊就裁成空的', () => {
    const a: Point[] = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ];
    const b: Point[] = [
      [5, 5],
      [6, 5],
      [6, 6],
      [5, 6],
    ];
    expect(intersect(a, b)).toHaveLength(0);
  });

  it('細帶的寬度就是指定的寬度', () => {
    const band = strip(
      [
        [0, 0],
        [10, 0],
      ],
      2,
    );
    expect(area(band)).toBeCloseTo(20);
  });
});
