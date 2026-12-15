/** 四角的安全島：分層的剪紙沙灘與草地、碼頭、樹，以及可上岸格的框線。 */
import type * as THREE from 'three';
import { CAMPS, CAMP_RADIUS, HEX_RADIUS, PIERS, SAFE_ISLES, toWorld } from '../board/atlantis';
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
function campGround(x: number, z: number, rng: Rng): THREE.BufferGeometry[] {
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
function tufts(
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

export function safeIsles(): THREE.BufferGeometry {
  const rng = createRng(11);
  const parts: THREE.BufferGeometry[] = [];
  for (const [isle, docks] of SAFE_ISLES.entries()) {
    const sx = Math.sign(docks[0].c);
    const sz = Math.sign(docks[0].r);
    const blob = (x: number, z: number, rx: number, rz: number) =>
      jitter(ellipse(sx * x, sz * z, rx, rz, 18), 0.16, rng, 2);
    const shallows = slab(
      blob(12.5, 10.2, 5.2, 4.6),
      PALETTE.seaLight,
      0.003,
      0.012,
      PALETTE.seaFoam,
    );
    parts.push(
      textured(shallows, 'water'),
      textured(slab(blob(12.5, 10.2, 4.7, 4.1), PALETTE.sand, 0.016, 0.044), 'sand'),
    );
    const camp = CAMPS[isle]!;
    const meadow = { x: sx * 13.8, z: sz * 11.3 };
    const outline = jitter(ellipse(meadow.x, meadow.z, 3.1, 2.7, 48), 0.05, rng, 1);
    // 兩層草紙的灣一大一小：外圈露出一道踩黃的草，再往裡才是深綠
    const bay = (radius: number) => jitter(carveBay(outline, camp, radius, meadow), 0.07, rng, 2);
    parts.push(
      textured(slab(bay(CAMP_RADIUS * 0.96), PALETTE.grassDry, 0.058, 0.024), 'grass'),
      textured(slab(bay(CAMP_RADIUS * 1.18), PALETTE.grass, 0.062, 0.07), 'grass'),
      ...tufts(camp, meadow, rng),
      ...campGround(camp.x, camp.z, rng),
    );
    // 樹往角落放，不擋營地
    for (let i = 0; i < 9; i++) {
      parts.push(
        place(
          (i % 2 === 0 ? tree : fruitTree)(between(rng, 0.9, 1.5), rng),
          sx * between(rng, 13.6, 15.4),
          0.13,
          sz * between(rng, 10.8, 12.6),
          rng() * Math.PI,
        ),
      );
    }

    for (const dock of docks) {
      const { x, z } = toWorld(dock);
      const corners = hexagon(HEX_RADIUS * 0.94);
      const inner = hexagon(HEX_RADIUS * 0.84);
      corners.forEach((a, i) => {
        const j = (i + 1) % corners.length;
        const edge: Point[] = [a, corners[j]!, inner[j]!, inner[i]!].map(([dx, dz]): Point => [
          x + dx,
          z + dz,
        ]);
        parts.push(slab(edge, PALETTE.cream, 0.062, 0.025));
      });
    }

    const pier = toWorld(PIERS[isle]!);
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
  return merge(parts);
}
