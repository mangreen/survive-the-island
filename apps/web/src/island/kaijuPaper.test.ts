import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { Point } from '../paper/cut';
import {
  COLOR,
  LIMB_FLUSH,
  LIMB_Z,
  SAIL,
  WATERLINE,
  bellyCentre,
  waterlineAt,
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
    expect(stripes.length).toBeGreaterThanOrEqual(18);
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

  it('站姿紙偶整隻不空：腳底在水面下一個水位的深度，整隻夠高、前後厚度放得進一格', () => {
    const { paper } = paperKaiju();
    paper.computeBoundingBox();
    const { min, max } = paper.boundingBox!;
    // 最淺的水位蓋住腳掌：腳底在水面下約 0.6 個原畫單位（×縮放 0.29）
    expect(min.y).toBeCloseTo(-WATERLINE.feet * 0.29, 1);
    expect(max.y - min.y).toBeGreaterThan(0.8);
    expect(max.z - min.z).toBeLessThan(0.6);
  });

  it('嘴貼在殼的外面：左右兩側都有酒紅的口腔（白膚色也看得到牙）', () => {
    const { paper } = paperKaiju();
    const colors = paper.getAttribute('color')!;
    const position = paper.getAttribute('position')!;
    const near = (hex: string, side: 1 | -1) => {
      const target = new THREE.Color(hex);
      let n = 0;
      for (let i = 0; i < colors.count; i++) {
        const same =
          Math.abs(colors.getX(i) - target.r) < 1e-3 &&
          Math.abs(colors.getY(i) - target.g) < 1e-3 &&
          Math.abs(colors.getZ(i) - target.b) < 1e-3;
        if (same && Math.sign(position.getZ(i)) === side) n++;
      }
      return n;
    };
    for (const side of [1, -1] as const) {
      expect(near(COLOR.mouth, side)).toBeGreaterThan(0);
    }
    // 口腔要夠暗，牙齒（白）才明顯
    const luma = (hex: string) => {
      const c = new THREE.Color(hex);
      return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    };
    expect(luma(COLOR.mouth)).toBeLessThan(0.05);
  });

  it('腹帶從尾巴尖的零寬度平順變寬到胸口：不會先一樣窄、到胸口才突然變寬', () => {
    const { width } = bellyCentre();
    expect(width[0]!).toBeLessThan(1);
    expect(width[width.length - 1]!).toBeGreaterThan(80);
    // 相鄰兩個取樣點的寬度差很小（沒有階梯）
    for (let i = 1; i < width.length; i++) {
      expect(Math.abs(width[i]! - width[i - 1]!)).toBeLessThan(6);
    }
    // 前面大半段（尾巴到肚子）單調變寬
    const tail = width.slice(0, Math.floor(width.length * 0.7));
    for (let i = 1; i < tail.length; i++)
      expect(tail[i]!).toBeGreaterThanOrEqual(tail[i - 1]! - 0.5);
  });

  it('腹部印花是一個不自我交叉的多邊形', () => {
    const cross = (a: Point, b: Point, c: Point) =>
      (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const n = UNDER.length;
    for (let i = 0; i < n; i++) {
      for (let j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue;
        const [a, b] = [UNDER[i]!, UNDER[(i + 1) % n]!];
        const [c, d] = [UNDER[j]!, UNDER[(j + 1) % n]!];
        const crossing = cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
        expect(crossing).toBe(false);
      }
    }
  });

  it('斜紋間隔平均：相鄰兩條的距離接近一個週期（40 像素）', () => {
    const stripes = bellyStripes();
    const centres = stripes.map((piece) => [
      piece.reduce((sum, p) => sum + p[0], 0) / piece.length,
      piece.reduce((sum, p) => sum + p[1], 0) / piece.length,
    ]);
    const gaps = centres
      .slice(1)
      .map((c, i) => Math.hypot(c[0]! - centres[i]![0]!, c[1]! - centres[i]![1]!));
    const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    expect(mean).toBeGreaterThan(36);
    expect(mean).toBeLessThan(44);
    for (const gap of gaps) {
      expect(gap).toBeGreaterThan(24);
      expect(gap).toBeLessThan(56);
    }
  });

  it('水位：最淺只蓋腳掌、最深只露出頭，中間逐步升高', () => {
    expect(waterlineAt(0)).toBe(WATERLINE.feet);
    expect(waterlineAt(1)).toBe(WATERLINE.head);
    expect(waterlineAt(-1)).toBe(WATERLINE.feet);
    expect(waterlineAt(2)).toBe(WATERLINE.head);
    for (let i = 1; i <= 11; i++) {
      expect(waterlineAt(i / 11)).toBeGreaterThan(waterlineAt((i - 1) / 11));
    }
  });
});

describe('四肢貼著身體（使用者 01-02：轉向後四肢不能離開身體）', () => {
  it('近側在前面、遠側在後面，手臂比腿更外面，而且都在身體殼附近', () => {
    expect(LIMB_Z.nearLeg).toBeGreaterThan(0);
    expect(LIMB_Z.nearArm).toBeGreaterThan(LIMB_Z.nearLeg);
    expect(LIMB_Z.farLeg).toBeLessThan(LIMB_Z.farArm);
    expect(LIMB_Z.farArm).toBeLessThan(0);
    // 殼在 ±0.18；四肢只比殼多出殼外的印花與半張紙厚，不再像以前隔著 0.3～1.0 的空隙
    expect(LIMB_FLUSH).toBeGreaterThan(0.18);
    expect(LIMB_FLUSH).toBeLessThan(0.45);
  });

  it('整隻怪獸的前後厚度很薄（以前遠側後腿離身體 0.3，整隻厚約 0.5）', () => {
    const { body, paper, belly } = paperKaiju(0);
    const box = new THREE.Box3();
    for (const g of [body, paper, belly]) {
      g.computeBoundingBox();
      box.union(g.boundingBox!);
    }
    expect(box.max.z - box.min.z).toBeLessThan(0.28);
  });
});
