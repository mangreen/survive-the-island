/** 四角的安全島：分層的剪紙沙灘與草地、碼頭、樹，以及可上岸格的框線。 */
import type * as THREE from 'three';
import {
  CAMPS,
  CAMP_RADIUS,
  HEX_RADIUS,
  PIERS,
  SAFE_ISLES,
  toWorld,
  type Hex,
} from '../board/atlantis';
import { carveBay } from './bay';
import { ellipse, hexagon, jitter, merge, place, slab, textured, type Point } from '../paper/cut';
import { PALETTE } from '../paper/palette';
import { fruitTree, tree } from '../paper/pieces';
import { between, createRng, type Rng } from '../paper/random';

/** 沙灘表面的高度；營地直接在沙灘上，人物和火堆都放在這個高度 */
export const ISLE_TOP = 0.062;

/**
 * 營地：草地在這裡凹進一個灣，露出沙地，不另外鋪一塊圓形空地。
 * 回傳石頭圈、交叉的柴，和火堆旁踩實的一小片地。
 */
export function campGround(x: number, z: number, rng: Rng): THREE.BufferGeometry[] {
  const trampled = textured(
    slab(jitter(ellipse(x, z, 0.66, 0.58, 14), 0.07, rng, 2), PALETTE.sandDark, 0.058, 0.007),
    'sand',
  );
  const stones = Array.from({ length: 9 }, (_, i) => {
    const angle = (i / 9) * Math.PI * 2;
    return slab(
      ellipse(x + Math.cos(angle) * 0.34, z + Math.sin(angle) * 0.3, 0.09, 0.08, 6),
      i % 2 ? PALETTE.rock : PALETTE.rockLight,
      ISLE_TOP,
      0.06,
    );
  });
  const logs = [0.6, -0.6].map((turn) => {
    const log = slab(
      [
        [-0.28, -0.06],
        [0.28, -0.06],
        [0.28, 0.06],
        [-0.28, 0.06],
      ],
      PALETTE.woodDark,
      0,
      0.07,
    );
    return place(log, x, ISLE_TOP + 0.008 + (turn > 0 ? 0.03 : 0), z, turn);
  });
  return [trampled, ...stones, ...logs];
}

/** 營地灣邊的幾撮草，打散交界的線條 */
export function tufts(
  camp: { x: number; z: number },
  meadow: { x: number; z: number },
  rng: Rng,
): THREE.BufferGeometry[] {
  const toward = Math.atan2(meadow.z - camp.z, meadow.x - camp.x);
  return Array.from({ length: 11 }, (_, i) => {
    const angle = toward + (i / 10 - 0.5) * 2.6 + between(rng, -0.08, 0.08);
    const distance = CAMP_RADIUS * between(rng, 0.94, 1.16);
    const size = between(rng, 0.09, 0.17);
    const shape = ellipse(
      camp.x + Math.cos(angle) * distance,
      camp.z + Math.sin(angle) * distance,
      size,
      size * 0.7,
      7,
    );
    return textured(
      slab(jitter(shape, size * 0.35, rng, 1), i % 3 ? PALETTE.grass : PALETTE.leaf, 0.062, 0.03),
      'grass',
    );
  });
}

/**
 * 四座島的擺法：每座島的上岸格、營地中心、棧橋所在的格子，
 * 以及整座島相對 Atlantis 的位移（Island 的登陸格比較靠外，島跟著往外挪）。
 * `organic`：沙灘與草地的交界用不規則的瓣狀輪廓（Island 用），而不是橢圓加小抖動。
 */
export interface IsleLayout {
  readonly docks: readonly (readonly [Hex, Hex])[];
  readonly camps: readonly { readonly x: number; readonly z: number }[];
  readonly piers: readonly (readonly Hex[])[];
  readonly shift: { readonly x: number; readonly z: number };
  readonly organic?: boolean;
  readonly seed?: number;
  /** 沙灘不能蓋到的格子（世界座標的格心）；沙灘邊緣離每個格心至少 `KEEP_OUT` */
  readonly keepOut?: readonly { readonly x: number; readonly z: number }[];
}

/** 沙灘邊緣離棋盤格心的最短距離（格子外接圓半徑約 1.15，多留一點空隙） */
const KEEP_OUT = 1.16;

/**
 * 沙灘不蓋到棋盤格：從島中心往每個頂點的方向走，走到碰到格子就停在那裡。
 * 這樣被格子擋到的那一側，沙灘邊緣會往內凹，貼著格子外緣。
 */
function avoidCells(
  points: readonly Point[],
  center: { readonly x: number; readonly z: number },
  cells: readonly { readonly x: number; readonly z: number }[],
): Point[] {
  return points.map(([x, z]): Point => {
    const reach = Math.hypot(x - center.x, z - center.z);
    const dx = (x - center.x) / (reach || 1);
    const dz = (z - center.z) / (reach || 1);
    for (let t = 0.4; t < reach; t += 0.08) {
      const px = center.x + dx * t;
      const pz = center.z + dz * t;
      if (cells.some((cell) => Math.hypot(px - cell.x, pz - cell.z) < KEEP_OUT)) {
        return [center.x + dx * (t - 0.08), center.z + dz * (t - 0.08)];
      }
    }
    return [x, z];
  });
}

export const ATLANTIS_ISLES: IsleLayout = {
  docks: SAFE_ISLES,
  camps: CAMPS,
  piers: PIERS.map((pier) => [pier]),
  shift: { x: 0, z: 0 },
};

/**
 * 不規則的瓣狀輪廓：半徑隨角度緩緩起伏（大弧、中弧、小弧疊在一起），再加一點手剪的抖動。
 * 兩層草紙用不同的 phase，交界的寬窄就不會一致。
 */
function lobed(
  cx: number,
  cz: number,
  rx: number,
  rz: number,
  rng: Rng,
  depth: number,
  sides = 72,
): Point[] {
  const phases = [rng() * 6.28, rng() * 6.28, rng() * 6.28, rng() * 6.28];
  const outline = Array.from({ length: sides }, (_, i): Point => {
    const angle = (i / sides) * Math.PI * 2;
    const wobble =
      1 +
      depth * 0.55 * Math.sin(2 * angle + phases[0]!) +
      depth * 0.45 * Math.sin(3 * angle + phases[1]!) +
      depth * 0.35 * Math.sin(5 * angle + phases[2]!) +
      depth * 0.22 * Math.sin(8 * angle + phases[3]!);
    return [cx + Math.cos(angle) * rx * wobble, cz + Math.sin(angle) * rz * wobble];
  });
  return jitter(outline, 0.05, rng, 1);
}

export function safeIsles(layout: IsleLayout = ATLANTIS_ISLES): THREE.BufferGeometry {
  const rng = createRng(layout.seed ?? 11);
  const { shift, organic = false } = layout;
  const parts: THREE.BufferGeometry[] = [];
  for (const [isle, docks] of layout.docks.entries()) {
    const sx = Math.sign(docks[0].c);
    const sz = Math.sign(docks[0].r);
    const blob = (x: number, z: number, rx: number, rz: number, keep = false) => {
      const center = { x: sx * (x + shift.x), z: sz * (z + shift.z) };
      const shape = jitter(ellipse(center.x, center.z, rx, rz, keep ? 36 : 18), 0.16, rng, 2);
      return keep && layout.keepOut ? avoidCells(shape, center, layout.keepOut) : shape;
    };
    const shallows = slab(
      blob(12.5, 10.2, 5.2, 4.6),
      PALETTE.seaLight,
      0.003,
      0.012,
      PALETTE.seaFoam,
    );
    parts.push(
      textured(shallows, 'water'),
      textured(slab(blob(12.5, 10.2, 4.7, 4.1, true), PALETTE.sand, 0.016, 0.044), 'sand'),
    );
    const camp = layout.camps[isle]!;
    const meadow = { x: sx * (13.8 + shift.x), z: sz * (11.3 + shift.z) };
    const outline = organic
      ? lobed(meadow.x, meadow.z, 3.3, 2.9, rng, 0.2)
      : jitter(ellipse(meadow.x, meadow.z, 3.1, 2.7, 48), 0.05, rng, 1);
    // 內圈（深綠）：Island 另剪一條輪廓，外圈露出的那道踩黃的草寬窄不一
    const inner = organic ? lobed(meadow.x, meadow.z, 2.7, 2.35, rng, 0.26) : outline;
    // 兩層草紙的灣一大一小：外圈露出一道踩黃的草，再往裡才是深綠
    const bay = (shape: readonly Point[], radius: number) =>
      jitter(carveBay(shape, camp, radius, meadow), organic ? 0.12 : 0.07, rng, 2);
    parts.push(
      textured(slab(bay(outline, CAMP_RADIUS * 0.96), PALETTE.grassDry, 0.058, 0.024), 'grass'),
      textured(slab(bay(inner, CAMP_RADIUS * 1.18), PALETTE.grass, 0.062, 0.07), 'grass'),
      ...tufts(camp, meadow, rng),
      ...campGround(camp.x, camp.z, rng),
    );
    if (organic) {
      // 交界散幾塊小草地，沙與草之間不是一條線，而是慢慢過渡
      for (let i = 0; i < 16; i++) {
        const angle = rng() * Math.PI * 2;
        const reach = between(rng, 0.8, 1.12);
        const size = between(rng, 0.14, 0.42);
        const at = {
          x: meadow.x + Math.cos(angle) * 3.3 * reach,
          z: meadow.z + Math.sin(angle) * 2.9 * reach,
        };
        // 離營地太近的不放，不蓋住火堆旁的空地
        if (Math.hypot(at.x - camp.x, at.z - camp.z) < CAMP_RADIUS * 1.3) continue;
        const patch = jitter(
          ellipse(at.x, at.z, size, size * between(rng, 0.6, 0.9), 8),
          size * 0.3,
          rng,
          1,
        );
        parts.push(
          textured(
            slab(patch, i % 3 ? PALETTE.grassDry : PALETTE.grass, 0.058, 0.026 + (i % 2) * 0.012),
            'grass',
          ),
        );
      }
    }
    // 樹往角落放，不擋營地
    for (let i = 0; i < 9; i++) {
      parts.push(
        place(
          (i % 2 === 0 ? tree : fruitTree)(between(rng, 0.9, 1.5), rng),
          sx * (between(rng, 13.6, 15.4) + shift.x),
          0.13,
          sz * (between(rng, 10.8, 12.6) + shift.z),
          rng() * Math.PI,
        ),
      );
    }

    for (const dock of docks) {
      const { x, z } = toWorld(dock);
      const corners = hexagon(HEX_RADIUS * 0.94);
      const inside = hexagon(HEX_RADIUS * 0.84);
      corners.forEach((a, i) => {
        const j = (i + 1) % corners.length;
        const edge: Point[] = [a, corners[j]!, inside[j]!, inside[i]!].map(([dx, dz]): Point => [
          x + dx,
          z + dz,
        ]);
        parts.push(slab(edge, PALETTE.cream, 0.062, 0.025));
      });
    }

    for (const hex of layout.piers[isle]!) {
      const pier = toWorld(hex);
      for (let i = 0; i < 6; i++) {
        const px = pier.x - sx * (i * 0.2 - 0.5);
        const pz = pier.z - sz * (i * 0.17 - 0.45);
        const plank: Point[] = [
          [px - 0.3, pz + sx * sz * 0.22],
          [px - 0.2, pz + sx * sz * 0.32],
          [px + 0.3, pz - sx * sz * 0.22],
          [px + 0.2, pz - sx * sz * 0.32],
        ];
        parts.push(slab(plank, i % 2 ? PALETTE.wood : PALETTE.woodDark, 0.09, 0.04));
      }
    }
  }
  return merge(parts);
}
