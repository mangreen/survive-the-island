/**
 * 面數預算（ADR-0009 的風險項）：每個紙偶有上限，整個場景的最壞情況也有上限。
 * 目的是之後補強細節（M6-3）時，不會悄悄把基準機（2014 款 MBP，至少 30 FPS）拖垮。
 * 數字是「量到的值＋約 15% 餘裕」；要加細節就連同上限一起改，並在 PR 說明為什麼。
 * 這裡量的是幾何的三角形數，不是實際幀率（幀率只能在真機量）。
 */
import { ISLAND_CELLS } from '@sti/rules';
import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  boat,
  dolphin,
  dolphinRipple,
  explorerForms,
  floatRing,
  fruitTree,
  ripple,
  tile,
  tree,
} from './pieces';
import { volcano } from './spectacle';
import { createRng } from './random';
import { SHARK_REST, WHALE_REST, serpent, shark, whale } from './seaBodies';
import { squid } from './squidBody';

const triangles = (geometry: THREE.BufferGeometry): number =>
  (geometry.index ? geometry.index.count : geometry.getAttribute('position').count) / 3;

const forms = explorerForms('#d33', 0);
const FIGURES = {
  explorerLand: { tris: triangles(forms.land), cap: 520 },
  explorerSea: { tris: triangles(forms.sea), cap: 520 },
  // 船連同腳下的水紋圈（約 34 面）：原本 170，加圈後量到 204，上限 235
  boat: { tris: triangles(boat()), cap: 235 },
  dolphin: { tris: triangles(dolphin()), cap: 320 },
  fruitTree: { tris: triangles(fruitTree(1, createRng(1))), cap: 590 },
  volcano: { tris: triangles(volcano()), cap: 1200 },
  tree: { tris: triangles(tree(1, createRng(1))), cap: 380 },
  floatRing: { tris: triangles(floatRing()), cap: 140 },
  ripple: { tris: triangles(ripple(1, 1)), cap: 70 },
  squid: { tris: triangles(squid()), cap: 1560 },
  dolphinRipple: { tris: triangles(dolphinRipple()), cap: 70 },
  shark: { tris: triangles(shark(0, SHARK_REST)), cap: 2700 },
  whale: { tris: triangles(whale(1, WHALE_REST)), cap: 2000 },
  serpent: { tris: triangles(serpent({})), cap: 3250 },
  tileBeach: { tris: triangles(tile('beach', createRng(2))), cap: 400 },
  tileMountain: { tris: triangles(tile('mountain', createRng(2))), cap: 400 },
  tileForest: { tris: triangles(tile('forest', createRng(2))), cap: 1300 },
} as const;

describe('單件面數上限', () => {
  it.each(Object.entries(FIGURES))('%s 不超過上限', (_, { tris, cap }) => {
    expect(tris).toBeGreaterThan(0);
    expect(tris).toBeLessThanOrEqual(cap);
  });
});

describe('整個場景的最壞情況', () => {
  /** 場景三角形上限（不含陰影那一趟；陰影約再加一倍）。2014 款 MBP 的內顯足以應付，但要留意 */
  const SCENE_CAP = 150_000;

  it('六人滿載、全是森林也在預算內', () => {
    const total =
      ISLAND_CELLS.length * FIGURES.tileForest.tris + // 最壞：每一格陸地都是森林（實際只有一部分）
      60 * FIGURES.explorerSea.tris + // 六色各十人
      12 * FIGURES.boat.tris +
      FIGURES.volcano.tris +
      36 * FIGURES.fruitTree.tris + // 四座安全島各九棵樹，最壞全是果樹
      6 * FIGURES.shark.tris +
      3 * FIGURES.whale.tris +
      2 * FIGURES.serpent.tris +
      6 * FIGURES.dolphin.tris;
    expect(total).toBeLessThanOrEqual(SCENE_CAP);
  });
});
