/**
 * 人物、船、海豚、樹、火山的樣張版本：現況（A）加兩個改良版（B、C）。
 * 只在沙盒看，不進遊戲；挑定的版本再整合進 paper/pieces.ts 與 paper/spectacle.ts。
 */
import type * as THREE from 'three';
import { card, ellipse, merge, place, slab, type Point } from '../../apps/web/src/paper/cut';
import { PALETTE } from '../../apps/web/src/paper/palette';
import {
  boat,
  boatWithSail,
  dolphin,
  explorer,
  fruitTree,
  pine,
  ribbon,
  tree,
} from '../../apps/web/src/paper/pieces';
import { createRng } from '../../apps/web/src/paper/random';
import { volcano } from '../../apps/web/src/paper/spectacle';

export interface Variant {
  readonly name: string;
  readonly build: () => THREE.BufferGeometry;
}

const COLOR = '#e0703a';
const rng = () => createRng(3);
const scaled = (g: THREE.BufferGeometry, x: number, y: number, z: number) => g.scale(x, y, z);
const poly = (...points: Point[]): Point[] => points;

// ───── 人物 ─────
function explorerPack(): THREE.BufferGeometry {
  const pack = card(poly([-0.09, 0.08], [0.09, 0.08], [0.1, 0.3], [-0.1, 0.3]), PALETTE.wood, 0.07);
  const roll = card(
    poly([-0.1, 0.3], [0.1, 0.3], [0.08, 0.36], [-0.08, 0.36]),
    PALETTE.cream,
    0.08,
  );
  const scarf = card(
    poly([-0.11, 0.38], [0.11, 0.38], [0.1, 0.43], [-0.1, 0.43]),
    PALETTE.cream,
    0.1,
  );
  const tail = card(
    poly([0.05, 0.38], [0.12, 0.38], [0.14, 0.2], [0.09, 0.2]),
    PALETTE.cream,
    0.04,
  );
  return merge([
    explorer(COLOR),
    place(pack, 0, 0.06, -0.09),
    place(roll, 0, 0.06, -0.09),
    scarf.translate(0, 0.06, 0.02),
    tail.translate(0, 0.06, 0.07),
  ]);
}

function explorerHat(): THREE.BufferGeometry {
  // 帽簷墊在玩家色的帽子底下，帽頂仍是玩家色（身分辨識不變）
  const brim = slab(ellipse(0, 0, 0.17, 0.15, 12), PALETTE.sandDark, 0.585, 0.025);
  const belt = card(
    poly([-0.115, 0.2], [0.115, 0.2], [0.115, 0.25], [-0.115, 0.25]),
    PALETTE.ink,
    0.07,
  );
  const boots = [-0.06, 0.06].map((x) =>
    place(
      card(poly([-0.045, 0], [0.045, 0], [0.045, 0.1], [-0.045, 0.1]), PALETTE.woodDark, 0.07),
      x,
      0.06,
      0.02,
    ),
  );
  return merge([explorer(COLOR), brim, belt.translate(0, 0.06, 0.005), ...boots]);
}

// ───── 樹 ─────
// ───── 船 ─────
function boatProw(): THREE.BufferGeometry {
  const stem = card(poly([0, 0], [0.16, 0.34], [0.2, 0.34], [0.12, 0]), PALETTE.woodDark, 0.07);
  const stern = card(
    poly([0, 0], [-0.12, 0.28], [-0.18, 0.28], [-0.12, 0]),
    PALETTE.woodDark,
    0.07,
  );
  const trim = [
    [-0.72, -0.2, -0.45, -0.34],
    [-0.45, -0.34, 0.3, -0.34],
    [0.3, -0.34, 0.76, 0],
    [0.76, 0, 0.3, 0.34],
    [0.3, 0.34, -0.45, 0.34],
    [-0.45, 0.34, -0.72, 0.2],
  ].map(([x1, z1, x2, z2]) => {
    const length = Math.hypot(x2! - x1!, z2! - z1!);
    const strip = card(
      poly([-length / 2, 0], [length / 2, 0], [length / 2, 0.05], [-length / 2, 0.05]),
      PALETTE.cream,
      0.05,
    );
    return place(strip, (x1! + x2!) / 2, 0.26, (z1! + z2!) / 2, -Math.atan2(z2! - z1!, x2! - x1!));
  });
  const oar = (z: number) =>
    place(
      card(poly([-0.3, 0], [0.3, 0], [0.34, 0.03], [-0.3, 0.03]), PALETTE.sandDark, 0.03),
      0,
      0.3,
      z,
      0.25 * Math.sign(z),
    );
  return merge([
    boat(),
    place(stem, 0.74, 0.08, 0.02),
    place(stern, -0.7, 0.08, 0),
    ...trim,
    oar(0.3),
    oar(-0.3),
  ]);
}

// ───── 海豚 ─────
function dolphinLayered(): THREE.BufferGeometry {
  const dorsal2 = card(
    poly([-0.18, 0.46], [-0.3, 0.7], [-0.08, 0.6], [0.02, 0.5]),
    PALETTE.seaLight,
    0.1,
  );
  const spots = [-0.5, -0.3, -0.1, 0.1].map((x, i) =>
    card(ellipse(x, 0.2 + (i % 2) * 0.1, 0.03, 0.02, 6), PALETTE.seaLight, 0.215),
  );
  const finTip = card(
    poly([0.12, 0.02], [0.2, 0.0], [0.04, -0.2], [-0.02, -0.18]),
    PALETTE.dolphinBelly,
    0.27,
  );
  return merge([dolphin(), dorsal2, ...spots, finTip]);
}

function dolphinChubby(): THREE.BufferGeometry {
  const body = dolphin();
  scaled(body, 1, 1.18, 1.25);
  return merge([body]);
}

// ───── 火山 ─────
function volcanoSteep(): THREE.BufferGeometry {
  const cone = volcano();
  scaled(cone, 0.82, 1.3, 0.82);
  const ribbonFlow = card(
    ribbon(
      [
        [0, 2.7],
        [0.12, 1.9],
        [0.3, 0.9],
        [0.34, 0.1],
      ],
      0.24,
      0.1,
    ),
    PALETTE.lava,
    0.05,
  );
  return merge([cone, place(ribbonFlow, 0, 0, 0.62)]);
}

export const FIGURES: Record<string, readonly Variant[]> = {
  explorer: [
    { name: 'A 現況', build: () => explorer(COLOR) },
    { name: 'B 背包・圍巾', build: explorerPack },
    { name: 'C 探險帽・腰帶・靴', build: explorerHat },
  ],
  tree: [
    { name: 'A 現況', build: () => tree(1.0, rng()) },
    { name: 'B 三層杉樹', build: () => pine(1) },
    { name: 'C 圓冠・果子', build: () => fruitTree(1, rng()) },
  ],
  boat: [
    { name: 'A 現況', build: () => boat() },
    { name: 'B 船首尾翹起・奶油滾邊・雙槳', build: boatProw },
    { name: 'C 桅杆與帆', build: boatWithSail },
  ],
  dolphin: [
    { name: 'A 現況', build: () => dolphin() },
    { name: 'B 雙層背鰭・斑點・鰭尖', build: dolphinLayered },
    { name: 'C 圓胖', build: dolphinChubby },
  ],
  volcano: [
    { name: 'A 現況', build: () => volcano() },
    { name: 'B 火山口鋸齒（已採用，煙在噴發演出裡）', build: volcano },
    { name: 'C 更陡・岩漿河', build: volcanoSteep },
  ],
};
