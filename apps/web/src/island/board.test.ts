import { describe, expect, it } from 'vitest';
import { createIslandGame, islandView } from '@sti/rules/island';
import {
  ALL_CELLS,
  CAMPS,
  LANDING_CELLS,
  TILE_CELLS,
  boardPoints,
  cellAtPoint,
  hexKey,
  toWorld,
} from './board';

describe('Island 場景座標', () => {
  it('每一格的格心都點得回自己；棋盤外面點不到', () => {
    for (const hex of ALL_CELLS) {
      const { x, z } = toWorld(hex);
      expect(cellAtPoint(x, z)).toBe(hexKey(hex));
    }
    expect(cellAtPoint(30, 0)).toBeNull();
    expect(cellAtPoint(0, -20)).toBeNull();
  });

  it('救援島的營地在棋盤格外，不蓋到任何格子；和自己的登陸格在同一個角落', () => {
    CAMPS.forEach((camp, island) => {
      for (const hex of ALL_CELLS) {
        const cell = toWorld(hex);
        // 營地空地半徑 1.5，加上格子內切圓半徑 1
        expect(Math.hypot(camp.x - cell.x, camp.z - cell.z)).toBeGreaterThan(2.5);
      }
      for (const dock of LANDING_CELLS[island]!) {
        expect(Math.sign(toWorld(dock).x)).toBe(Math.sign(camp.x));
        expect(Math.sign(toWorld(dock).z)).toBe(Math.sign(camp.z));
      }
    });
  });

  it('鏡頭框住整個棋盤與四個營地', () => {
    const points = boardPoints();
    const camp = Math.abs(CAMPS[0]!.x);
    expect(Math.max(...points.map((p) => p.x))).toBeGreaterThan(camp);
    expect(Math.min(...points.map((p) => p.x))).toBeLessThan(-camp);
    expect(Math.max(...points.map((p) => p.z))).toBeGreaterThan(Math.abs(CAMPS[0]!.z));
    expect(points.length).toBe(ALL_CELLS.length * 4 + 4);
  });

  it('規則的開局資料直接可以排板塊：40 片、都在板塊格上、地形 16／16／8', () => {
    const tiles = islandView(createIslandGame({ playerCount: 4 }, [2026, 4, 2, 6]), 0).tiles;
    expect(tiles).toHaveLength(40);
    const allowed = new Set(TILE_CELLS.map(hexKey));
    expect(tiles.every((tile) => allowed.has(tile.cell))).toBe(true);
    const count = (terrain: string) => tiles.filter((tile) => tile.terrain === terrain).length;
    expect([count('beach'), count('forest'), count('mountain')]).toEqual([16, 16, 8]);
  });
});
