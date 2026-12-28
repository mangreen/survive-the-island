import { describe, expect, it } from 'vitest';
import { MAX_PLAYERS, MIN_PLAYERS, RAFT_TOTAL, playerSetup, valuesFor } from './config';
import { TILE_CELLS } from './board';
import {
  ABILITY_KINDS,
  ADVENTURER_VALUES,
  CREATURE_SUPPLY,
  DIE_FACES,
  EFFECT_KINDS,
  TERRAIN_COUNTS,
  TERRAIN_ORDER,
  TILE_DISTRIBUTION,
  TILE_SET,
  isEffectKind,
} from './tiles';

const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

describe('Island 2024 板塊與配件（ISL-T）', () => {
  it('ISL-T1 板塊共 40 片：海灘 16、森林 16、山 8，與島嶼格數相同', () => {
    expect(TILE_SET).toHaveLength(40);
    expect(TILE_SET).toHaveLength(TILE_CELLS.length);
    for (const terrain of TERRAIN_ORDER) {
      expect(TILE_SET.filter((tile) => tile.terrain === terrain)).toHaveLength(
        TERRAIN_COUNTS[terrain],
      );
    }
  });

  it('ISL-T2 背面組成：紅框 25 片、綠框 15 片；火山 4 片全在山，山的另外 4 片是漩渦', () => {
    const count = (kinds: readonly string[]) =>
      TILE_SET.filter((tile) => kinds.includes(tile.kind)).length;
    expect(count(EFFECT_KINDS)).toBe(25);
    expect(count(ABILITY_KINDS)).toBe(15);
    expect(
      TILE_SET.filter((t) => t.kind === 'volcano').every((t) => t.terrain === 'mountain'),
    ).toBe(true);
    expect(
      TILE_SET.filter((t) => t.terrain === 'mountain')
        .map((t) => t.kind)
        .sort(),
    ).toEqual([
      'volcano',
      'volcano',
      'volcano',
      'volcano',
      'whirlpool',
      'whirlpool',
      'whirlpool',
      'whirlpool',
    ]);
    expect(isEffectKind('shark')).toBe(true);
    expect(isEffectKind('dolphin')).toBe(false);
  });

  it('ISL-T2 各背面總數：鯊魚 6、怪獸 5、筏 4、漩渦 6、火山 4、划槳 2、海豚 4、潛水 2、生物骰 4、驅趕 3', () => {
    const total = (kind: keyof typeof TILE_DISTRIBUTION) =>
      sum(Object.values(TILE_DISTRIBUTION[kind]));
    expect(
      (Object.keys(TILE_DISTRIBUTION) as (keyof typeof TILE_DISTRIBUTION)[]).map(total),
    ).toEqual([6, 5, 4, 6, 4, 2, 4, 2, 4, 3]);
  });

  it('ISL-C1 生物：海蛇 5、鯊魚 6、怪獸 2；骰子六面各 2 面', () => {
    expect(CREATURE_SUPPLY).toEqual({ serpent: 5, shark: 6, kaiju: 2 });
    expect(DIE_FACES).toHaveLength(6);
    for (const creature of ['serpent', 'shark', 'kaiju'] as const) {
      expect(DIE_FACES.filter((face) => face === creature)).toHaveLength(2);
    }
  });

  it('ISL-P1 每色 10 個冒險者，寶藏值 1～5 各 2 個（合計 30）', () => {
    expect(ADVENTURER_VALUES).toHaveLength(10);
    expect(sum(ADVENTURER_VALUES)).toBe(30);
    for (const value of [1, 2, 3, 4, 5]) {
      expect(ADVENTURER_VALUES.filter((v) => v === value)).toHaveLength(2);
    }
  });

  it('ISL-P2 人數配件：2 人每人 20 人 4 艘筏；3–5 人 10 人 2 艘；6 人暫訂 8 人 2 艘（筏剛好用完）', () => {
    expect(playerSetup(2)).toEqual({ adventurers: 20, rafts: 4, raftSupply: 4 });
    expect(playerSetup(3)).toMatchObject({ adventurers: 10, rafts: 2, raftSupply: 6 });
    expect(playerSetup(4)).toMatchObject({ adventurers: 10, rafts: 2, raftSupply: 4 });
    expect(playerSetup(5)).toMatchObject({ adventurers: 10, rafts: 2, raftSupply: 2 });
    expect(playerSetup(6)).toMatchObject({ adventurers: 8, rafts: 2, raftSupply: 0 });
    for (let n = MIN_PLAYERS; n <= MAX_PLAYERS; n += 1) {
      const setup = playerSetup(n);
      expect(n * setup.rafts + setup.raftSupply).toBe(RAFT_TOTAL);
      expect(n * setup.adventurers).toBeLessThanOrEqual(5 * 10);
    }
    expect(() => playerSetup(1)).toThrow(RangeError);
    expect(() => playerSetup(7)).toThrow(RangeError);
  });

  it('ISL-P3 2 人每人 20 個冒險者，寶藏值 1～5 各 4 個（合計 60），值的個數等於人數', () => {
    const two = valuesFor(2);
    expect(two).toHaveLength(playerSetup(2).adventurers);
    expect(sum(two)).toBe(60);
    for (const value of [1, 2, 3, 4, 5]) expect(two.filter((v) => v === value)).toHaveLength(4);
    for (let n = MIN_PLAYERS; n <= MAX_PLAYERS; n += 1) {
      expect(valuesFor(n)).toHaveLength(playerSetup(n).adventurers);
    }
  });

  it('ISL-P4 6 人每人 8 個：拿掉 1 和 5 各一個，平均維持 3 分', () => {
    const six = valuesFor(6);
    expect(six).toEqual([1, 2, 2, 3, 3, 4, 4, 5]);
    expect(sum(six) / six.length).toBe(3);
    expect(valuesFor(4)).toBe(ADVENTURER_VALUES);
  });
});
