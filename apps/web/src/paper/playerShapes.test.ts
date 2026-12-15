import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { PLAYER_COLORS } from './palette';
import { PLAYER_SHAPES, SHAPE_NAMES, marksEnabled, setMarksEnabled } from './playerShapes';
import { explorerForms, withMark } from './pieces';

const area = (points: readonly (readonly [number, number])[]) =>
  Math.abs(
    points.reduce((sum, [x, y], i) => {
      const [nx, ny] = points[(i + 1) % points.length]!;
      return sum + (x * ny - nx * y);
    }, 0) / 2,
  );

/** 輪廓的旋轉不變描述：頂點數＋面積（取到小數兩位），用來確認六個形狀彼此不同 */
const signature = (points: readonly (readonly [number, number])[]) =>
  `${points.length}:${area(points).toFixed(2)}`;

describe('玩家形狀（色弱用的第二種辨識）', () => {
  it('每個玩家色都有一個形狀，名字也對得上', () => {
    expect(PLAYER_SHAPES).toHaveLength(PLAYER_COLORS.length);
    expect(SHAPE_NAMES).toHaveLength(PLAYER_COLORS.length);
  });

  it('六個形狀的輪廓都不一樣，大小相近（面積在同一個量級）', () => {
    const shapes = PLAYER_SHAPES.map((shape) => shape(1));
    expect(new Set(shapes.map(signature)).size).toBe(shapes.length);
    const areas = shapes.map(area);
    expect(Math.max(...areas) / Math.min(...areas)).toBeLessThan(2.6);
  });

  it('人物三種外形頭頂都多了標誌，比沒有標誌的版本高', () => {
    const top = (figure: THREE.BufferGeometry) => {
      figure.computeBoundingBox();
      return figure.boundingBox!.max.y;
    };
    PLAYER_COLORS.forEach((color, index) => {
      const bare = explorerForms(color, -1);
      const marked = explorerForms(color, index);
      for (const name of ['land', 'sea', 'camp'] as const) {
        expect(top(marked[name]), `${name}:${index}`).toBeGreaterThan(top(bare[name]) + 0.2);
      }
    });
  });

  it('標誌飄在原本人物的上面：加了標誌後最高點比原本高', () => {
    const plain = explorerForms(PLAYER_COLORS[0], -1);
    plain.land.computeBoundingBox();
    const marked = withMark(plain.land.clone(), 0);
    marked.computeBoundingBox();
    expect(marked.boundingBox!.max.y).toBeGreaterThan(plain.land.boundingBox!.max.y + 0.2);
  });

  it('關掉頭頂形狀後，人物外形不再帶標誌；重新打開就回來', () => {
    expect(marksEnabled()).toBe(true);
    const count = (g: THREE.BufferGeometry) => g.getAttribute('position').count;
    const on = count(explorerForms(PLAYER_COLORS[0]!, 0).land);
    setMarksEnabled(false);
    try {
      const off = count(explorerForms(PLAYER_COLORS[0]!, 0).land);
      expect(off).toBeLessThan(on);
    } finally {
      setMarksEnabled(true);
    }
    expect(count(explorerForms(PLAYER_COLORS[0]!, 0).land)).toBe(on);
  });
});
