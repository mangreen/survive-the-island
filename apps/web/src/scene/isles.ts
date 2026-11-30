/** 四角的安全島：分層的剪紙沙灘與草地、碼頭、樹，以及可上岸格的框線。 */
import type * as THREE from 'three';
import { CAMPS, CAMP_RADIUS, HEX_RADIUS, PIERS, SAFE_ISLES, toWorld } from '../board/atlantis';
import { ellipse, hexagon, jitter, merge, place, slab, textured, type Point } from '../paper/cut';
import { PALETTE } from '../paper/palette';
import { tree } from '../paper/pieces';
import { between, createRng } from '../paper/random';

export const ISLE_TOP = 0.1;

/** 營地：踩平的空地、石頭圈和交叉的柴 */
function campGround(x: number, z: number): THREE.BufferGeometry[] {
  const clearing = textured(
    slab(ellipse(x, z, CAMP_RADIUS, CAMP_RADIUS * 0.9, 20), PALETTE.sandLight, 0.132, 0.012),
    'sand',
  );
  const stones = Array.from({ length: 9 }, (_, i) => {
    const angle = (i / 9) * Math.PI * 2;
    return slab(
      ellipse(x + Math.cos(angle) * 0.34, z + Math.sin(angle) * 0.3, 0.09, 0.08, 6),
      i % 2 ? PALETTE.rock : PALETTE.rockLight,
      0.144,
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
    return place(log, x, 0.146 + (turn > 0 ? 0.03 : 0), z, turn);
  });
  return [clearing, ...stones, ...logs];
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
      textured(slab(blob(13.8, 11.3, 3.1, 2.7), PALETTE.grass, 0.062, 0.07), 'grass'),
    );
    parts.push(...campGround(CAMPS[isle]!.x, CAMPS[isle]!.z));
    // 樹往角落放，不擋營地
    for (let i = 0; i < 9; i++) {
      parts.push(
        place(
          tree(between(rng, 0.9, 1.5), rng),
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
