/**
 * 人物、船、海豚、樹、火山的樣張版本：現況（A）加兩個改良版（B、C）。
 * 只在沙盒看，不進遊戲；挑定的版本再整合進 paper/pieces.ts 與 paper/spectacle.ts。
 */
import type * as THREE from 'three';
import { card, cross, ellipse, merge, place, slab, type Point } from '../../apps/web/src/paper/cut';
import { PALETTE } from '../../apps/web/src/paper/palette';
import { boat, dolphin, explorer, ribbon, tree } from '../../apps/web/src/paper/pieces';
import { createRng } from '../../apps/web/src/paper/random';
import { smokePuff, volcano } from '../../apps/web/src/paper/spectacle';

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
function pine(): THREE.BufferGeometry {
  const trunk = cross(poly([-0.05, 0], [0.05, 0], [0.04, 0.3], [-0.04, 0.3]), PALETTE.trunk);
  const layers = [
    { y: 0.2, w: 0.42, h: 0.42, c: PALETTE.leafDark },
    { y: 0.42, w: 0.33, h: 0.4, c: PALETTE.leaf },
    { y: 0.64, w: 0.23, h: 0.36, c: PALETTE.leafDark },
  ].map(({ y, w, h, c }, i) =>
    cross(
      poly([-w, y], [w, y], [w * 0.55, y + h * 0.35], [0, y + h], [-w * 0.55, y + h * 0.35]),
      c,
      0.035 + i * 0.01,
    ),
  );
  return merge([trunk, ...layers]);
}

function fruitTree(): THREE.BufferGeometry {
  const base = tree(1.0, rng());
  const fruit = [
    [-0.16, 0.62],
    [0.12, 0.7],
    [0.02, 0.5],
    [0.2, 0.58],
  ].map(([x, y]) => cross(ellipse(x!, y!, 0.035, 0.035, 7), PALETTE.flame, 0.06));
  const roots = cross(poly([-0.1, 0], [0.1, 0], [0.04, 0.08], [-0.04, 0.08]), PALETTE.trunk, 0.1);
  return merge([base, ...fruit, roots]);
}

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

function boatSail(): THREE.BufferGeometry {
  const mast = card(
    poly([-0.015, 0], [0.015, 0], [0.015, 0.95], [-0.015, 0.95]),
    PALETTE.woodDark,
    0.04,
  );
  const sail = card(poly([0, 0.25], [0.5, 0.3], [0, 0.9]), PALETTE.cream, 0.025);
  const stripe = card(
    poly([0.02, 0.4], [0.3, 0.42], [0.2, 0.55], [0.02, 0.55]),
    PALETTE.flame,
    0.03,
  );
  const flag = card(poly([0, 0.95], [0.18, 0.9], [0, 0.85]), PALETTE.lava, 0.02);
  return merge([
    boat(),
    place(mast, 0.05, 0.1, 0),
    place(sail, 0.07, 0.1, 0.0),
    place(stripe, 0.07, 0.1, 0.02),
    place(flag, 0.05, 0.1, 0),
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
function volcanoSmoke(): THREE.BufferGeometry {
  const puffs = [0, 1, 2].map((i) =>
    smokePuff(i % 2 ? PALETTE.smokeLight : PALETTE.smoke)
      .scale(0.5 + i * 0.25, 0.5 + i * 0.25, 0.5 + i * 0.25)
      .translate(i * 0.12, 2.3 + i * 0.55, -i * 0.05),
  );
  const rim = Array.from({ length: 7 }, (_, i) => {
    const a = (i / 7) * Math.PI * 2;
    return place(
      card(poly([-0.09, 0], [0.09, 0], [0.04, 0.17], [-0.04, 0.17]), PALETTE.volcanoRock, 0.08),
      Math.cos(a) * 0.5,
      2.05,
      Math.sin(a) * 0.46,
      -a + Math.PI / 2,
    );
  });
  return merge([volcano(), ...rim, ...puffs]);
}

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
    { name: 'B 三層杉樹', build: pine },
    { name: 'C 圓冠・果子', build: fruitTree },
  ],
  boat: [
    { name: 'A 現況', build: () => boat() },
    { name: 'B 船首尾翹起・奶油滾邊・雙槳', build: boatProw },
    { name: 'C 桅杆與帆', build: boatSail },
  ],
  dolphin: [
    { name: 'A 現況', build: () => dolphin() },
    { name: 'B 雙層背鰭・斑點・鰭尖', build: dolphinLayered },
    { name: 'C 圓胖', build: dolphinChubby },
  ],
  volcano: [
    { name: 'A 現況', build: () => volcano() },
    { name: 'B 火山口鋸齒・煙', build: volcanoSmoke },
    { name: 'C 更陡・岩漿河', build: volcanoSteep },
  ],
};
