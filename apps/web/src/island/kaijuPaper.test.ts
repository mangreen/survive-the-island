import { describe, expect, it } from 'vitest';
import type { Point } from '../paper/cut';
import {
  SAIL,
  UNDER,
  bellyStripes,
  clipTo,
  intersect,
  paperKaiju,
  smooth,
  strip,
} from './kaijuPaper';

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

  it('凹的裁框也能裁：「U」形被整塊方框裁，面積等於重疊的部分', () => {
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
    const box: Point[] = [
      [-1, -1],
      [7, -1],
      [7, 3],
      [-1, 3],
    ];
    const pieces = clipTo(box, u);
    // U 在 y<3 的部分：底 6x2 加兩支 2x1
    expect(pieces.reduce((sum, piece) => sum + area(piece), 0)).toBeCloseTo(16);
  });

  it('削圓的角不會讓多邊形變大', () => {
    const rounded = smooth(SAIL);
    expect(rounded.length).toBeGreaterThan(SAIL.length);
    expect(area(rounded)).toBeLessThanOrEqual(area(SAIL));
  });

  it('腹部斜紋從尾巴一路排到胸口，每一條都落在腹部印花的範圍內', () => {
    const stripes = bellyStripes();
    expect(stripes.length).toBeGreaterThan(20);
    const xs = UNDER.map((p) => p[0]);
    const ys = UNDER.map((p) => p[1]);
    for (const piece of stripes) {
      for (const [x, y] of piece) {
        expect(x).toBeGreaterThanOrEqual(Math.min(...xs) - 0.5);
        expect(x).toBeLessThanOrEqual(Math.max(...xs) + 0.5);
        expect(y).toBeGreaterThanOrEqual(Math.min(...ys) - 0.5);
        expect(y).toBeLessThanOrEqual(Math.max(...ys) + 0.5);
      }
    }
    // 尾巴那段（x<400、y>650）與胸口那段（y<500）都有紋
    const center = (piece: Point[]) => [
      piece.reduce((s, p) => s + p[0], 0) / piece.length,
      piece.reduce((s, p) => s + p[1], 0) / piece.length,
    ];
    expect(stripes.some((piece) => center(piece)[0]! < 400)).toBe(true);
    expect(stripes.some((piece) => center(piece)[1]! < 500)).toBe(true);
  });

  it('站姿紙偶整隻不空、落在地面附近，而且兩側的厚度（z）對稱地放得進一格', () => {
    const { figure } = paperKaiju();
    figure.computeBoundingBox();
    const { min, max } = figure.boundingBox!;
    expect(min.y).toBeGreaterThan(-0.1);
    expect(min.y).toBeLessThan(0.05);
    expect(max.y - min.y).toBeGreaterThan(0.8);
    expect(max.z - min.z).toBeLessThan(0.6);
  });
});
