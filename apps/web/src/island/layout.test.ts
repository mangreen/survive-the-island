import { describe, expect, it } from 'vitest';
import { createIslandGame, islandView, type IslandView } from '@sti/rules/island';
import { CAMPS, toWorld } from './board';
import { campOutward } from '../scene/layout';
import { SEA_LEVELS } from '../scene/seaStyles';
import { LANDING_CELLS, hexKey } from './board';
import { arrangeIsland, seaRing } from './layout';

const opening = islandView(createIslandGame({ playerCount: 3 }, [7, 4, 2, 6]), 0);
const [tileCell, tileCell2] = opening.tiles.map((tile) => tile.cell) as [string, string];
const seaCell = '-10,-6';
const seaCell2 = '8,-2';

type Adventurer = IslandView['adventurers'][number];
const person = (id: number, owner: number, at: Adventurer['at']): Adventurer => ({
  id,
  owner,
  number: id,
  color: owner,
  at,
});

const view: IslandView = {
  ...opening,
  volcanoes: ['0,0', '2,0', '-2,0'],
  rafts: [{ id: 1, cell: seaCell2 }],
  creatures: [
    { id: 1, kind: 'serpent', cell: seaCell },
    { id: 2, kind: 'kaiju', cell: seaCell },
  ],
  adventurers: [
    person(1, 0, { kind: 'tile', cell: tileCell }),
    person(2, 0, { kind: 'tile', cell: tileCell }),
    person(3, 1, { kind: 'tile', cell: tileCell2 }),
    person(4, 1, { kind: 'sea', cell: seaCell }),
    person(5, 2, { kind: 'raft', raft: 1 }),
    person(6, 2, { kind: 'raft', raft: 1 }),
    person(7, 0, { kind: 'rescued', island: 2 }),
    person(8, 1, { kind: 'rescued', island: 2 }),
    person(9, 1, { kind: 'lost' }),
  ],
};
const pieces = arrangeIsland(view);
const byKey = new Map(pieces.map((piece) => [piece.key, piece]));
const near = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z);

describe('Island 棋子排版', () => {
  it('每個還在場上的人恰好一個棋子，淘汰的人不畫；棋子 key 不重複', () => {
    expect(pieces.length).toBe(byKey.size);
    for (const id of [1, 2, 3, 4, 5, 6, 7, 8]) expect(byKey.has(`adv:${id}`)).toBe(true);
    expect(byKey.has('adv:9')).toBe(false);
  });

  it('人在板塊上、泳者在海裡、獲救的人坐在營地', () => {
    const tile = toWorld({ c: Number(tileCell.split(',')[0]), r: Number(tileCell.split(',')[1]) });
    expect(near(byKey.get('adv:1')!, tile)).toBeLessThan(1.6);
    expect(byKey.get('adv:1')).toMatchObject({ habitat: 'land' });
    expect(byKey.get('adv:4')).toMatchObject({ habitat: 'sea' });
    expect(byKey.get('adv:7')).toMatchObject({ habitat: 'camp' });
    expect(near(byKey.get('adv:7')!, CAMPS[2]!)).toBeLessThan(2.2);
  });

  it('獲救的人面向營火', () => {
    for (const id of [7, 8]) {
      const person = byKey.get(`adv:${id}`)!;
      const [toX, toZ] = [CAMPS[2]!.x - person.x, CAMPS[2]!.z - person.z];
      const facing =
        (Math.sin(person.yaw) * toX + Math.cos(person.yaw) * toZ) / Math.hypot(toX, toZ);
      expect(facing).toBeGreaterThan(0.999);
    }
  });

  it('獲救的人先坐在靠草地（島外側）那一邊', () => {
    const out = campOutward(CAMPS[2]!);
    for (const id of [7, 8]) {
      const person = byKey.get(`adv:${id}`)!;
      const along = (person.x - CAMPS[2]!.x) * out.x + (person.z - CAMPS[2]!.z) * out.z;
      expect(along).toBeGreaterThan(0.3);
    }
  });

  it('同一格人越多，棋子越小', () => {
    expect(byKey.get('adv:1')!.scale).toBeLessThan(byKey.get('adv:3')!.scale);
  });

  it('木筏上的人坐在自己的木筏上', () => {
    const raft = byKey.get('raft:1')!;
    for (const id of [5, 6]) {
      const rider = byKey.get(`adv:${id}`)!;
      expect(near(rider, raft)).toBeLessThan(0.7);
      expect(rider.y).toBeGreaterThan(raft.y);
    }
  });

  it('生物、火山、四座營火都畫出來', () => {
    expect(byKey.get('creature:1')).toMatchObject({ creature: 'serpent' });
    expect(byKey.get('creature:2')).toMatchObject({ creature: 'kaiju' });
    expect(byKey.get('volcano:0,0')).toMatchObject({ kind: 'volcano', variant: 0 });
    // 三座火山依翻出的順序各是一種造型
    expect(
      [0, 1, 2].map(
        (i) => (pieces.filter((p) => p.kind === 'volcano')[i] as { variant: number }).variant,
      ),
    ).toEqual([0, 1, 2]);
    expect(pieces.filter((piece) => piece.kind === 'flame')).toHaveLength(4);
  });

  it('同一格的海上棋子不疊在一起', () => {
    const here = ['creature:1', 'creature:2', 'adv:4'].map((key) => byKey.get(key)!);
    for (const [i, a] of here.entries())
      for (const b of here.slice(i + 1)) expect(near(a, b)).toBeGreaterThan(0.2);
  });

  it('排版是固定的：同一局面排兩次結果一樣', () => {
    expect(arrangeIsland(view)).toEqual(pieces);
  });

  it('海有深淺：登陸格最淺（第 0 圈）、海中央最深，怪獸帶著所在格的圈數', () => {
    for (const cell of LANDING_CELLS.flat()) expect(seaRing(hexKey(cell))).toBe(0);
    expect(seaRing('0,0')).toBe(SEA_LEVELS - 1);
    // 整張棋盤的圈數都在範圍內，而且淺的與深的都有
    const rings = new Set(
      Array.from({ length: 13 }, (_, i) => seaRing(`${(i % 2 === 0 ? -10 : -11) + 0},${i - 6}`)),
    );
    expect(Math.min(...rings)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...rings)).toBeLessThan(SEA_LEVELS);
    // 登陸格上的怪獸最淺
    expect(byKey.get('creature:2')).toMatchObject({ ring: 0 });
  });
});
