import { describe, expect, it } from 'vitest';
import { ISLAND_CELLS as ATLANTIS_ISLAND, SERPENT_STARTS as ATLANTIS_SERPENTS } from '../board';
import {
  ALL_CELLS,
  CENTER,
  RAFT_SETUP_CELLS,
  RESCUE_ISLANDS,
  SERPENT_STARTS,
  SPACES,
  TILE_CELLS,
  hexKey,
  isAdjacent,
  isRescueCell,
  isSpace,
  isTileCell,
  neighbors,
  rescueAccess,
  rescueIslandsNextTo,
} from './board';

const keys = (cells: readonly { c: number; r: number }[]) => cells.map(hexKey).sort();

describe('Island 2024 棋盤（ISL-B）', () => {
  it('ISL-B1 共 149 格：13 列，偶數列 11 格、奇數列 12 格，符合倍寬座標的奇偶規則', () => {
    expect(ALL_CELLS).toHaveLength(149);
    expect(new Set(keys(ALL_CELLS)).size).toBe(149);
    expect(ALL_CELLS.every(({ c, r }) => Math.abs(c - r) % 2 === 0)).toBe(true);
    for (let r = -6; r <= 6; r += 1) {
      expect(ALL_CELLS.filter((hex) => hex.r === r)).toHaveLength(Math.abs(r) % 2 === 0 ? 11 : 12);
    }
  });

  it('ISL-B1 棋盤上下左右各自對稱（180° 旋轉對稱）', () => {
    const all = new Set(keys(ALL_CELLS));
    for (const { c, r } of ALL_CELLS) {
      expect(all.has(hexKey({ c: -c, r: -r }))).toBe(true);
      expect(all.has(hexKey({ c: -c, r }))).toBe(true);
    }
  });

  it('ISL-B2 島嶼板塊 40 格，形狀與 Atlantis 的島相同，中央 (0,0) 是水格', () => {
    expect(TILE_CELLS).toHaveLength(40);
    expect(keys(TILE_CELLS)).toEqual(keys(ATLANTIS_ISLAND));
    expect(isTileCell(hexKey(CENTER))).toBe(false);
    expect(neighbors(hexKey(CENTER)).every(isTileCell)).toBe(true);
    const perRow = [-3, -2, -1, 0, 1, 2, 3].map((r) => TILE_CELLS.filter((h) => h.r === r).length);
    expect(perRow).toEqual([4, 5, 8, 6, 8, 5, 4]);
  });

  it('ISL-B3 四座救援島各 2 格，不算可下棋的格子；水格共 101 個（含中央）', () => {
    expect(RESCUE_ISLANDS).toHaveLength(4);
    expect(SPACES).toHaveLength(149 - 8);
    expect(SPACES.filter((hex) => !isTileCell(hexKey(hex)))).toHaveLength(101);
    for (const pair of RESCUE_ISLANDS) {
      for (const hex of pair) {
        expect(isRescueCell(hexKey(hex))).toBe(true);
        expect(isSpace(hexKey(hex))).toBe(false);
      }
    }
  });

  it('ISL-B4（暫訂）每座救援島有 3 個緊鄰的水格，海蛇起點都在其中；救援島對 180° 旋轉對稱', () => {
    const starts = keys(SERPENT_STARTS.slice(0, 4));
    RESCUE_ISLANDS.forEach((_, island) => {
      const access = rescueAccess(island);
      expect(access).toHaveLength(3);
      expect(access.some((key) => starts.includes(key))).toBe(true);
      expect(access.every((key) => !isTileCell(key))).toBe(true);
      const mirrored = RESCUE_ISLANDS[3 - island]!.map(hexKey).sort();
      expect(mirrored).toEqual(
        RESCUE_ISLANDS[island]!.map(({ c, r }) => hexKey({ c: -c, r: -r })).sort(),
      );
    });
    expect(rescueAccess(0)).toEqual(['-10,-4', '-8,-6', '-9,-5'].sort());
    expect(rescueIslandsNextTo('-9,-5')).toEqual([0]);
    expect(rescueIslandsNextTo('0,4')).toEqual([]);
  });

  it('ISL-S1 海蛇起點 5 處：四角各 1、中央 1，都是水格；與 Atlantis 的起點相同', () => {
    expect(SERPENT_STARTS).toHaveLength(5);
    expect(keys(SERPENT_STARTS)).toEqual(keys(ATLANTIS_SERPENTS));
    for (const hex of SERPENT_STARTS) {
      expect(isSpace(hexKey(hex))).toBe(true);
      expect(isTileCell(hexKey(hex))).toBe(false);
    }
  });

  it('ISL-S5 開局放筏的水格＝緊鄰島嶼板塊的水格：28 個（不含有海蛇的中央），與截圖的紅圈一致', () => {
    const expected = [
      [-4, -4],
      [-2, -4],
      [0, -4],
      [2, -4],
      [4, -4],
      [-5, -3],
      [5, -3],
      [-8, -2],
      [-6, -2],
      [6, -2],
      [8, -2],
      [-9, -1],
      [9, -1],
      [-8, 0],
      [8, 0],
      [-9, 1],
      [9, 1],
      [-8, 2],
      [-6, 2],
      [6, 2],
      [8, 2],
      [-5, 3],
      [5, 3],
      [-4, 4],
      [-2, 4],
      [0, 4],
      [2, 4],
      [4, 4],
    ].map(([c, r]) => hexKey({ c: c!, r: r! }));
    const ring = RAFT_SETUP_CELLS.filter((hex) => hexKey(hex) !== hexKey(CENTER));
    expect(keys(ring)).toEqual([...expected].sort());
    expect(RAFT_SETUP_CELLS).toHaveLength(29);
  });

  it('鄰格：島內格有 6 個鄰格、鄰接是對稱的；鄰格不含救援島的格子；救援島格子的鄰格就是水上入口', () => {
    expect(neighbors(hexKey(CENTER))).toHaveLength(6);
    for (const hex of SPACES) {
      const key = hexKey(hex);
      for (const other of neighbors(key)) {
        expect(isAdjacent(other, key)).toBe(true);
        expect(isSpace(other)).toBe(true);
      }
    }
    expect(neighbors('-10,-6')).toEqual(['-8,-6', '-9,-5']);
  });
});
