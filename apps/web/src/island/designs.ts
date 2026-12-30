/**
 * Island 的怪獸與火山造型方案（開發比較用，網址加 `?designs`）。全部是原創造型，用紙片剪出來。
 * 選定之後，`pieces.ts` 的 `kaiju()`、`volcano()` 指向被選中的那一種，其餘方案刪掉。
 */
import type * as THREE from 'three';
import {
  card,
  ellipse,
  hexagon,
  jitter,
  merge,
  place,
  slab,
  textured,
  type Point,
} from '../paper/cut';
import { PALETTE } from '../paper/palette';
import { createRng } from '../paper/random';
import { onWater, type RingFit } from '../paper/seaBodies';

export const KAIJU_DESIGNS = ['spiny', 'crab', 'turtle', 'golem', 'fishface'] as const;
export type KaijuDesign = (typeof KAIJU_DESIGNS)[number];
export const VOLCANO_DESIGNS = ['contour', 'twin', 'tiers', 'caldera'] as const;
export type VolcanoDesign = (typeof VOLCANO_DESIGNS)[number];

const { kaiju: BODY, kaijuPlate: PLATE, kaijuBelly: BELLY } = PALETTE;

const spike = (x: number, y: number, w: number, h: number, lean = 0): Point[] => [
  [x - w / 2, y],
  [x + lean, y + h],
  [x + w / 2, y],
];
const eye = (x: number, y: number, r = 0.055): THREE.BufferGeometry =>
  merge([
    card(ellipse(x, y, r, r, 10), PALETTE.cream, 0.12),
    card(ellipse(x + r * 0.2, y, r * 0.55, r * 0.55, 8), PALETTE.ink, 0.13),
  ]);

/** 一隻怪獸：朝 +x 的側面剪影（原點在身體中段的水面），腳下墊和海蛇、鯊魚同一套水紋圈 */
const kaijuFigures: Record<KaijuDesign, () => { figure: THREE.BufferGeometry; ring: RingFit }> = {
  // A 尖刺獸：身體前傾，頭上兩支角，背上一排深色尖板
  spiny: () => {
    const body: Point[] = [
      [-0.86, 0.04],
      [-0.62, 0.2],
      [-0.4, 0.16],
      [-0.24, 0.34],
      [-0.16, 0.64],
      [0.0, 0.8],
      [0.16, 0.94],
      [0.42, 0.98],
      [0.62, 0.86],
      [0.72, 0.66],
      [0.6, 0.58],
      [0.66, 0.5],
      [0.4, 0.44],
      [0.3, 0.12],
      [0.12, 0.0],
      [-0.4, 0.0],
    ];
    const belly: Point[] = [
      [-0.2, 0.08],
      [0.16, 0.05],
      [0.26, 0.2],
      [0.3, 0.42],
      [0.1, 0.62],
      [-0.1, 0.48],
    ];
    const plates = [
      [-0.5, 0.2],
      [-0.36, 0.24],
      [-0.26, 0.38],
      [-0.2, 0.62],
      [-0.1, 0.76],
    ];
    const figure = merge([
      card(body, BODY, 0.06),
      card(belly, BELLY, 0.07),
      ...plates.map(([x, y]) => card(spike(x!, y!, 0.16, 0.2, 0.0), PLATE, 0.04)),
      card(spike(0.34, 0.9, 0.12, 0.3, 0.06), PLATE, 0.04),
      card(spike(0.5, 0.9, 0.12, 0.3, 0.06), PLATE, 0.04),
      card(
        [
          [0.22, 0.36],
          [0.46, 0.3],
          [0.5, 0.22],
          [0.4, 0.2],
          [0.26, 0.24],
        ],
        BODY,
        0.05,
      ),
      eye(0.5, 0.78),
    ]);
    return { figure, ring: { rx: 0.95, rz: 0.46, dx: -0.1, dz: 0.06 } };
  },
  // B 巨蟹怪：圓頂甲殼、兩隻舉起的大螯、眼柄、側面三對腳
  crab: () => {
    const shell: Point[] = [
      [-0.62, 0.2],
      [-0.56, 0.42],
      [-0.36, 0.6],
      [-0.05, 0.68],
      [0.28, 0.6],
      [0.5, 0.42],
      [0.56, 0.2],
      [0.3, 0.1],
      [-0.3, 0.1],
    ];
    const claw = (z: number): THREE.BufferGeometry => {
      const arm: Point[] = [
        [0.46, 0.3],
        [0.7, 0.46],
        [0.82, 0.74],
        [0.7, 0.78],
        [0.56, 0.5],
        [0.4, 0.4],
      ];
      const pincer: Point[] = [
        [0.62, 0.7],
        [0.74, 0.7],
        [0.84, 0.98],
        [0.78, 1.14],
        [0.72, 0.96],
        [0.66, 1.1],
        [0.58, 0.96],
      ];
      return place(merge([card(arm, BODY, 0.07), card(pincer, PLATE, 0.07)]), 0, 0, z);
    };
    const leg = (x: number, z: number, out: number): THREE.BufferGeometry =>
      place(
        card(
          [
            [x, 0.22],
            [x + out * 0.5, 0.36],
            [x + out, 0.02],
            [x + out - 0.05, 0.0],
            [x + out * 0.45, 0.24],
            [x + 0.06, 0.14],
          ],
          PLATE,
          0.05,
        ),
        0,
        0,
        z,
      );
    const figure = merge([
      card(shell, BODY, 0.06),
      ...[-0.45, -0.2, 0.05, 0.3].map((x) =>
        card(spike(x, 0.6 - Math.abs(x) * 0.15, 0.1, 0.16), PLATE, 0.04),
      ),
      card(
        [
          [-0.3, 0.1],
          [0.3, 0.1],
          [0.4, 0.3],
          [0.0, 0.4],
          [-0.4, 0.3],
        ],
        BELLY,
        0.1,
      ),
      claw(0.3),
      claw(-0.3),
      place(
        card(
          [
            [0.0, 0.0],
            [0.05, 0.0],
            [0.05, 0.26],
            [0.0, 0.26],
          ],
          PLATE,
          0.04,
        ),
        0.34,
        0.6,
        0.12,
      ),
      place(
        card(
          [
            [0.0, 0.0],
            [0.05, 0.0],
            [0.05, 0.26],
            [0.0, 0.26],
          ],
          PLATE,
          0.04,
        ),
        0.34,
        0.6,
        -0.12,
      ),
      place(eye(0.36, 0.0, 0.06), 0, 0.9, 0.12),
      place(eye(0.36, 0.0, 0.06), 0, 0.9, -0.12),
      ...[-0.35, -0.05, 0.25].flatMap((x) => [leg(x, 0.32, -0.36), leg(x, -0.32, -0.36)]),
    ]);
    return { figure, ring: { rx: 0.95, rz: 0.5, dx: 0.1, dz: 0.06 } };
  },
  // C 甲龜獸：長滿尖刺的圓殼，伸出的頭上有角，短腿、尾巴一根刺
  turtle: () => {
    const shell: Point[] = [
      [-0.78, 0.14],
      [-0.72, 0.42],
      [-0.5, 0.7],
      [-0.15, 0.84],
      [0.2, 0.78],
      [0.42, 0.55],
      [0.46, 0.16],
      [0.2, 0.08],
      [-0.5, 0.08],
    ];
    const rim: Point[] = [
      [-0.82, 0.1],
      [0.5, 0.1],
      [0.46, 0.22],
      [-0.78, 0.22],
    ];
    const head: Point[] = [
      [0.4, 0.2],
      [0.62, 0.42],
      [0.74, 0.62],
      [0.98, 0.66],
      [1.1, 0.52],
      [1.02, 0.36],
      [0.82, 0.3],
      [0.62, 0.14],
    ];
    const ribs = [-0.55, -0.3, -0.05, 0.2].map((x) =>
      card(
        [
          [x - 0.015, 0.14],
          [x + 0.015, 0.14],
          [x + 0.05, 0.74 - Math.abs(x) * 0.2],
          [x + 0.02, 0.76 - Math.abs(x) * 0.2],
        ],
        PLATE,
        0.1,
      ),
    );
    const leg = (x: number, z: number): THREE.BufferGeometry =>
      place(
        card(
          [
            [x - 0.1, 0.1],
            [x + 0.1, 0.1],
            [x + 0.08, -0.02],
            [x - 0.08, -0.02],
          ],
          BODY,
          0.1,
        ),
        0,
        0,
        z,
      );
    const figure = merge([
      card(shell, PLATE, 0.07),
      card(rim, BELLY, 0.5),
      ...ribs,
      card(head, BODY, 0.06),
      card(spike(0.84, 0.62, 0.1, 0.24, 0.08), BELLY, 0.04),
      card(spike(0.96, 0.62, 0.1, 0.22, 0.08), BELLY, 0.04),
      ...[-0.5, -0.22, 0.05, 0.28].map((x) =>
        card(spike(x, 0.7 - Math.abs(x) * 0.18, 0.13, 0.22), BELLY, 0.04),
      ),
      card(
        [
          [-0.78, 0.18],
          [-1.05, 0.12],
          [-0.78, 0.3],
        ],
        BODY,
        0.04,
      ),
      eye(1.0, 0.5, 0.045),
      leg(-0.5, 0.28),
      leg(-0.5, -0.28),
      leg(0.25, 0.28),
      leg(0.25, -0.28),
    ]);
    return { figure, ring: { rx: 1.02, rz: 0.5, dx: 0.05, dz: 0.06 } };
  },
  // D 獨眼岩怪：方方正正的岩塊身體、一顆大眼睛、粗壯手臂，肩上長水晶
  golem: () => {
    const torso: Point[] = [
      [-0.38, 0.12],
      [-0.42, 0.62],
      [-0.2, 0.78],
      [0.26, 0.78],
      [0.44, 0.6],
      [0.4, 0.12],
    ];
    const head: Point[] = [
      [-0.16, 0.76],
      [-0.2, 1.04],
      [0.0, 1.14],
      [0.3, 1.08],
      [0.34, 0.8],
    ];
    const arm = (z: number): THREE.BufferGeometry =>
      place(
        card(
          [
            [0.3, 0.7],
            [0.58, 0.6],
            [0.7, 0.2],
            [0.5, 0.12],
            [0.44, 0.4],
            [0.3, 0.46],
          ],
          BODY,
          0.12,
        ),
        0,
        0,
        z,
      );
    const leg = (z: number): THREE.BufferGeometry =>
      place(
        card(
          [
            [-0.28, 0.14],
            [0.28, 0.14],
            [0.3, 0.0],
            [-0.3, 0.0],
          ],
          PLATE,
          0.2,
        ),
        0,
        0,
        z,
      );
    const crystal = (x: number, y: number, h: number): THREE.BufferGeometry =>
      card(
        [
          [x - 0.07, y],
          [x - 0.03, y + h],
          [x + 0.03, y + h * 0.9],
          [x + 0.08, y],
        ],
        BELLY,
        0.04,
      );
    const figure = merge(
      [
        textured(card(torso, BODY, 0.1), 'rock'),
        textured(card(head, PLATE, 0.08), 'rock'),
        textured(
          card(
            [
              [-0.1, 0.5],
              [0.3, 0.5],
              [0.2, 0.2],
              [-0.1, 0.22],
            ],
            PLATE,
            0.11,
          ),
          'rock',
        ),
        textured(arm(0.26), 'rock'),
        textured(arm(-0.26), 'rock'),
        textured(leg(0.18), 'rock'),
        textured(leg(-0.18), 'rock'),
        crystal(-0.28, 0.72, 0.3),
        crystal(-0.1, 0.76, 0.4),
        crystal(0.3, 0.74, 0.26),
        place(eye(0.22, 0.0, 0.11), 0, 0.93, 0.08),
      ].map((part) => (part.getAttribute('surface') ? part : textured(part, 'rock'))),
    );
    return { figure, ring: { rx: 0.74, rz: 0.5, dx: 0.0, dz: 0.06 } };
  },
  // E 魚面獸：駝背的兩棲怪，大圓頭、張大的嘴、頭頂兩顆凸眼、背上一排扇形鰭
  fishface: () => {
    const body: Point[] = [
      [-0.8, 0.06],
      [-0.6, 0.3],
      [-0.4, 0.56],
      [-0.1, 0.74],
      [0.2, 0.78],
      [0.3, 0.5],
      [0.38, 0.2],
      [0.2, 0.06],
      [-0.4, 0.0],
    ];
    const head: Point[] = [
      [0.1, 0.5],
      [0.12, 0.86],
      [0.34, 1.04],
      [0.62, 1.02],
      [0.78, 0.84],
      [0.8, 0.62],
      [0.9, 0.5],
      [0.7, 0.4],
      [0.5, 0.46],
      [0.3, 0.38],
    ];
    const jaw: Point[] = [
      [0.5, 0.44],
      [0.9, 0.5],
      [0.84, 0.36],
      [0.6, 0.3],
    ];
    const mouth: Point[] = [
      [0.52, 0.46],
      [0.88, 0.52],
      [0.78, 0.44],
    ];
    const fin = (x: number, y: number, a: number): Point[] => [
      [x, y],
      [x - 0.04 + Math.sin(a) * 0.3, y + Math.cos(a) * 0.3],
      [x + 0.1 + Math.sin(a) * 0.3, y + Math.cos(a) * 0.3 - 0.02],
      [x + 0.12, y],
    ];
    const figure = merge([
      card(body, BODY, 0.06),
      card(head, BODY, 0.06),
      card(jaw, PLATE, 0.09),
      card(mouth, PALETTE.sharkMouth, 0.1),
      card(
        [
          [-0.1, 0.1],
          [0.24, 0.1],
          [0.3, 0.4],
          [0.1, 0.56],
          [-0.2, 0.4],
        ],
        BELLY,
        0.07,
      ),
      card(
        [
          [-0.8, 0.06],
          [-1.1, 0.34],
          [-1.0, 0.04],
          [-1.12, -0.04],
          [-0.8, -0.02],
        ],
        PLATE,
        0.04,
      ),
      ...[
        [-0.5, 0.5, -0.5],
        [-0.3, 0.66, -0.3],
        [-0.1, 0.76, -0.1],
        [0.12, 0.84, 0.1],
      ].map(([x, y, a]) => card(fin(x!, y!, a!), BELLY, 0.04)),
      card(
        [
          [0.3, 0.46],
          [0.56, 0.3],
          [0.62, 0.16],
          [0.5, 0.16],
          [0.36, 0.28],
        ],
        BODY,
        0.05,
      ),
      place(eye(0.44, 0.0, 0.065), 0, 0.98, 0.14),
      place(eye(0.44, 0.0, 0.065), 0, 0.98, -0.14),
    ]);
    return { figure, ring: { rx: 1.0, rz: 0.48, dx: -0.1, dz: 0.06 } };
  },
};

export function kaijuDesign(design: KaijuDesign): THREE.BufferGeometry {
  const { figure, ring } = kaijuFigures[design]();
  return onWater(figure, ring);
}

// ───────────── 火山 ─────────────

/** 把紙片標成岩石紙紋；沒有紙紋屬性的零件合併會失敗，所以每一片都要標 */
const rock = <T extends THREE.BufferGeometry>(geometry: T): T => textured(geometry, 'rock');
const rocks = [PALETTE.volcanoRock, '#74503f', '#8f6650', '#a97d63', '#c49878'];

/** 一層不規則的岩石紙片（等高線那樣一層一層疊） */
function layer(
  cx: number,
  cz: number,
  rx: number,
  rz: number,
  y: number,
  thickness: number,
  color: string,
  seed: number,
): THREE.BufferGeometry {
  const outline = jitter(ellipse(cx, cz, rx, rz, 14), rx * 0.09, createRng(seed), 2);
  return rock(slab(outline, color, y, thickness));
}
const lavaSlab = (cx: number, cz: number, rx: number, rz: number, y: number, thickness = 0.03) =>
  rock(slab(ellipse(cx, cz, rx, rz, 12), PALETTE.lava, y, thickness));
/** 沿著階梯流下來的岩漿細條 */
function lavaStreaks(
  cx: number,
  cz: number,
  radii: readonly number[],
  rise: number,
  y0: number,
  angles: readonly number[],
): THREE.BufferGeometry[] {
  return angles.flatMap((angle) =>
    radii.slice(0, -1).map((outer, k) => {
      const inner = radii[k + 1]! - 0.02;
      const [dx, dz] = [Math.cos(angle), Math.sin(angle) * 0.92];
      const [px, pz] = [-dz * 0.075, dx * 0.075];
      return rock(
        slab(
          [
            [cx + dx * inner - px, cz + dz * inner - pz],
            [cx + dx * inner + px, cz + dz * inner + pz],
            [cx + dx * outer * 0.96 + px * 1.3, cz + dz * outer * 0.96 + pz * 1.3],
            [cx + dx * outer * 0.96 - px * 1.3, cz + dz * outer * 0.96 - pz * 1.3],
          ],
          PALETTE.lava,
          y0 + k * rise,
          0.03,
        ),
      );
    }),
  );
}
const base = (): THREE.BufferGeometry => rock(slab(hexagon(1.0), PALETTE.volcanoRock, 0, 0.12));

const volcanoFigures: Record<VolcanoDesign, () => THREE.BufferGeometry> = {
  // A 等高層疊：五層一層比一層小的岩石紙片，頂上岩漿口，岩漿沿階梯流下
  contour: () => {
    const radii = [0.92, 0.76, 0.6, 0.44, 0.28];
    const rise = 0.16;
    const layers = radii.map((r, k) =>
      layer(0, 0, r, r * 0.9, 0.12 + k * rise, rise, rocks[k]!, 11 + k),
    );
    return merge([
      base(),
      ...layers,
      lavaSlab(0, 0, 0.17, 0.15, 0.12 + 5 * rise - 0.005),
      ...lavaStreaks(0, 0, [...radii, 0.17], rise, 0.12 + rise + 0.001, [0.5, 2.3, 4.2]),
    ]);
  },
  // B 雙峰：一座大的加一座小的並排，大山頂冒岩漿，小山是熄掉的灰頂
  twin: () => {
    const big = [0.66, 0.52, 0.38, 0.24].map((r, k) =>
      layer(-0.22, -0.04, r, r * 0.9, 0.12 + k * 0.17, 0.17, rocks[k]!, 31 + k),
    );
    const small = [0.44, 0.32, 0.2].map((r, k) =>
      layer(0.5, 0.18, r, r * 0.9, 0.12 + k * 0.15, 0.15, rocks[k + 1]!, 41 + k),
    );
    return merge([
      base(),
      ...big,
      ...small,
      lavaSlab(-0.22, -0.04, 0.13, 0.12, 0.12 + 4 * 0.17 - 0.005),
      rock(
        slab(ellipse(0.5, 0.18, 0.11, 0.1, 10), PALETTE.volcanoRock, 0.12 + 3 * 0.15 - 0.005, 0.03),
      ),
      ...lavaStreaks(
        -0.22,
        -0.04,
        [0.66, 0.52, 0.38, 0.24, 0.13],
        0.17,
        0.12 + 0.17 + 0.001,
        [0.8, 3.6],
      ),
    ]);
  },
  // C 尖錐冒煙：九層又細又密的紙片疊成陡峭的錐，頂上岩漿口，一串煙往上飄
  tiers: () => {
    const radii = [0.9, 0.78, 0.67, 0.57, 0.47, 0.38, 0.3, 0.22, 0.15];
    const rise = 0.14;
    const layers = radii.map((r, k) =>
      layer(
        0,
        0,
        r,
        r * 0.9,
        0.12 + k * rise,
        rise,
        rocks[Math.min(4, Math.floor(k / 2))]!,
        51 + k,
      ),
    );
    const top = 0.12 + radii.length * rise;
    const smoke = [
      [0.0, top + 0.28, 0.17],
      [0.1, top + 0.5, 0.14],
      [-0.02, top + 0.7, 0.11],
    ].map(([x, y, r]) => rock(card(ellipse(x!, y!, r!, r! * 0.8, 10), '#c3b3ab', 0.07)));
    return merge([
      base(),
      ...layers,
      lavaSlab(0, 0, 0.1, 0.09, top - 0.005),
      ...lavaStreaks(0, 0, [...radii, 0.1], rise, 0.12 + rise + 0.001, [1.0, 3.4, 5.2]),
      ...smoke,
    ]);
  },
  // D 破火山口：低而寬的火山，山頂是一圈岩石環包著岩漿湖
  caldera: () => {
    const layers = [0.94, 0.8].map((r, k) =>
      layer(0, 0, r, r * 0.9, 0.12 + k * 0.14, 0.14, rocks[k]!, 61 + k),
    );
    const top = 0.12 + 2 * 0.14;
    const rim = Array.from({ length: 10 }, (_, i) => {
      const a = (i / 10) * Math.PI * 2;
      return layer(
        Math.cos(a) * 0.55,
        Math.sin(a) * 0.5,
        0.2,
        0.17,
        top,
        0.14 + (i % 3) * 0.03,
        rocks[(i % 3) + 1]!,
        70 + i,
      );
    });
    return merge([base(), ...layers, lavaSlab(0, 0, 0.5, 0.45, top - 0.002, 0.045), ...rim]);
  },
};

export function volcanoDesign(design: VolcanoDesign): THREE.BufferGeometry {
  return volcanoFigures[design]();
}
