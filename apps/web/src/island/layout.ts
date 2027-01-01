/**
 * Island 局面 → 畫面上的棋子（純函式，不碰 three.js，可以直接測）。
 * 人物、木筏、生物依所在格子擺：同一格有幾個就用 `shareCell` 縮小、錯開，
 * 木筏上的人坐在木筏的座位上，獲救的人圍著自己那座島的營火。
 */
import type { IslandView } from '@sti/rules/island';
import { EXPLORER_ON_TILE, TILE_TOP } from '../paper/pieces';
import {
  BOAT_DECK,
  BOAT_SEATS,
  SEA_PIECE_Y,
  SEA_SHIFT,
  SEA_SIZE,
  SITTER_SCALE,
  campOutward,
  campSeats,
  faceFire,
  jitter,
  shareCell,
} from '../scene/layout';
import { ISLE_TOP } from '../scene/isles';
import { depthAt, levelOf, SEA_LEVELS } from '../scene/seaStyles';
import { CAMPS, ISLE_SHALLOWS, toWorld, type Hex } from './board';

export type IslandCreatureKind = 'serpent' | 'shark' | 'kaiju';

interface Spot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
}

export type IslandPiece =
  | (Spot & {
      readonly kind: 'explorer';
      readonly habitat: 'land' | 'sea' | 'camp';
      readonly color: number;
      readonly key: string;
    })
  | (Spot & { readonly kind: 'raft'; readonly key: string })
  | (Spot & {
      readonly kind: 'creature';
      readonly creature: IslandCreatureKind;
      /** 所在海格的等高線圈數（怪獸依它決定水淹多高） */
      readonly ring: number;
      readonly key: string;
    })
  | (Spot & { readonly kind: 'volcano'; readonly variant: number; readonly key: string })
  | (Spot & { readonly kind: 'flame'; readonly key: string });

/**
 * 這一格的海有多深：海面等高線的第幾圈（0 最淺、SEA_LEVELS-1 海中央）。
 * 和畫在地上的等高線是同一個公式，所以怪獸的水位會和腳下那圈海的顏色一致；登陸格都是第 0 圈。
 */
export const seaRing = (cell: string): number => {
  const { x, z } = toWorld(hexOf(cell));
  return levelOf(depthAt(x, z, ISLE_SHALLOWS), SEA_LEVELS);
};

const hexOf = (cell: string): Hex => {
  const [c, r] = cell.split(',').map(Number) as [number, number];
  return { c, r };
};
const swing = (seed: string, range: number): number => (jitter(seed) - 0.5) * range;
const RAFT_YAW_RANGE = 0.3;
const RAFT_SIZE = 1;
const KAIJU = { size: 0.85, shift: { x: 0.1, z: 0 } } as const;
const VOLCANO_SIZE = 1;

function group<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const name = key(item);
    const list = groups.get(name);
    if (list) list.push(item);
    else groups.set(name, [item]);
  }
  return groups;
}

export function arrangeIsland(view: IslandView): IslandPiece[] {
  const placed: IslandPiece[] = [];
  const terrain = new Map(view.tiles.map((tile) => [tile.cell, tile.terrain]));

  // 火山：永久佔著那一格；第 1、2、3 座各是一種造型（依翻出的順序）
  view.volcanoes.forEach((cell, order) => {
    const { x, z } = toWorld(hexOf(cell));
    placed.push({
      kind: 'volcano',
      x,
      y: 0,
      z,
      yaw: 0,
      scale: VOLCANO_SIZE,
      variant: order,
      key: `volcano:${cell}`,
    });
  });

  // 板塊上的人
  const onTile = view.adventurers.filter((a) => a.at.kind === 'tile');
  for (const [cell, people] of group(onTile, (a) => (a.at.kind === 'tile' ? a.at.cell : ''))) {
    const y = TILE_TOP[terrain.get(cell) ?? 'beach'];
    const { x, z } = toWorld(hexOf(cell));
    people.forEach((person, i) => {
      const { dx, dz, size } = shareCell(i, people.length);
      placed.push({
        kind: 'explorer',
        habitat: 'land',
        color: person.color,
        x: x + dx,
        y,
        z: z + EXPLORER_ON_TILE.offsetZ + dz,
        yaw: swing(`land ${cell} ${person.id}`, EXPLORER_ON_TILE.yawRange * 2),
        scale: EXPLORER_ON_TILE.scale * size,
        key: `adv:${person.id}`,
      });
    });
  }

  // 海上：木筏、生物、泳者共用一格
  type Afloat =
    | { type: 'raft'; cell: string; id: number }
    | { type: 'creature'; cell: string; id: number; creature: IslandCreatureKind }
    | { type: 'swimmer'; cell: string; id: number; color: number };
  const afloat: Afloat[] = [
    ...view.rafts.map((raft): Afloat => ({ type: 'raft', cell: raft.cell, id: raft.id })),
    ...view.creatures.map((c): Afloat => ({
      type: 'creature',
      cell: c.cell,
      id: c.id,
      creature: c.kind,
    })),
    ...view.adventurers.flatMap((a): Afloat[] =>
      a.at.kind === 'sea' ? [{ type: 'swimmer', cell: a.at.cell, id: a.id, color: a.color }] : [],
    ),
  ];
  const raftSpots = new Map<number, Spot>();
  for (const [cell, items] of group(afloat, (item) => item.cell)) {
    const { x, z } = toWorld(hexOf(cell));
    items.forEach((item, i) => {
      const { dx, dz, size } = shareCell(i, items.length);
      const seed = `${item.type} ${cell} ${item.id}`;
      const spot = { x: x + dx, y: SEA_PIECE_Y, z: z + dz };
      if (item.type === 'raft') {
        const raft = { ...spot, yaw: swing(seed, RAFT_YAW_RANGE * 2), scale: RAFT_SIZE * size };
        raftSpots.set(item.id, raft);
        placed.push({ kind: 'raft', ...raft, key: `raft:${item.id}` });
      } else if (item.type === 'creature') {
        const shift = item.creature === 'kaiju' ? KAIJU.shift : SEA_SHIFT[item.creature];
        const base = item.creature === 'kaiju' ? KAIJU.size : SEA_SIZE[item.creature];
        placed.push({
          kind: 'creature',
          creature: item.creature,
          ring: seaRing(cell),
          x: spot.x + shift.x * size,
          y: spot.y,
          z: spot.z + shift.z * size,
          yaw: swing(seed, 0.7),
          scale: base * size,
          key: `creature:${item.id}`,
        });
      } else {
        placed.push({
          kind: 'explorer',
          habitat: 'sea',
          color: item.color,
          ...spot,
          yaw: swing(seed, EXPLORER_ON_TILE.yawRange * 2),
          scale: EXPLORER_ON_TILE.scale * size,
          key: `adv:${item.id}`,
        });
      }
    });
  }

  // 木筏上的人，依序坐上座位
  const seated = new Map<number, number>();
  for (const person of view.adventurers) {
    if (person.at.kind !== 'raft') continue;
    const raft = raftSpots.get(person.at.raft);
    if (!raft) throw new Error(`沒有這艘木筏：${person.at.raft}`);
    const seat = seated.get(person.at.raft) ?? 0;
    seated.set(person.at.raft, seat + 1);
    const along = BOAT_SEATS[seat % BOAT_SEATS.length]! * raft.scale;
    placed.push({
      kind: 'explorer',
      habitat: 'land',
      color: person.color,
      x: raft.x + Math.cos(raft.yaw) * along,
      y: raft.y + BOAT_DECK * raft.scale,
      z: raft.z - Math.sin(raft.yaw) * along,
      yaw: raft.yaw,
      scale: 0.9 * raft.scale,
      key: `adv:${person.id}`,
    });
  }

  // 救援島：營火一直在（點它就是上島）；獲救的人圍著火坐，同色坐在一起
  CAMPS.forEach((center, island) => {
    placed.push({
      kind: 'flame',
      x: center.x,
      y: ISLE_TOP,
      z: center.z,
      yaw: 0,
      scale: 1,
      key: `flame:${island}`,
    });
    const people = view.adventurers
      .filter((a) => a.at.kind === 'rescued' && a.at.island === island)
      .sort((a, b) => a.color - b.color || a.id - b.id);
    const seats = campSeats(people.length, campOutward(center));
    people.forEach((person, i) => {
      const { dx, dz } = seats[i]!;
      placed.push({
        kind: 'explorer',
        habitat: 'camp',
        color: person.color,
        x: center.x + dx,
        y: ISLE_TOP,
        z: center.z + dz,
        yaw: faceFire(dx, dz),
        scale: SITTER_SCALE,
        key: `adv:${person.id}`,
      });
    });
  });

  return placed;
}
