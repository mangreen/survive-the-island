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

export const KAIJU_DESIGNS = ['sail'] as const;
export type KaijuDesign = (typeof KAIJU_DESIGNS)[number];
export const VOLCANO_DESIGNS = ['smoke', 'stack', 'cone'] as const;
export type VolcanoDesign = (typeof VOLCANO_DESIGNS)[number];

// ───────────── 怪獸：帆背怪（以脊龍為底的原創紫色怪獸） ─────────────

const KAIJU = {
  body: '#341e60',
  bodyLight: '#4a2c86',
  head: '#3d2370',
  belly: '#7c47b8',
  bellyBands: ['#8d5cc8', '#9e70d4', '#b08be0'],
  sail: ['#8a5fcc', '#a984dc', '#c7aeea', '#e6d9f6'],
  rib: '#7b52bd',
  claw: '#f3ead2',
  mouth: '#5a1634',
} as const;

const wave = (t: number, bumps: number, amount: number): number =>
  Math.sin(t * Math.PI * bumps) * amount;

/** 帆：從尾根拱過背，到脖子後面；fraction 越大越往身體收（越靠近身體越淺） */
function sailOutline(fraction: number): Point[] {
  const [x0, y0, x1, y1] = [-0.72, 0.6, 0.1, 0.98];
  const steps = 22;
  const top: Point[] = Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const arch = Math.pow(Math.sin(Math.PI * t), 0.75);
    const base = y0 + (y1 - y0) * t;
    const height = 0.86 * arch * (1 - 0.2 * fraction) + wave(t, 14, 0.028) * arch;
    return [x0 + (x1 - x0) * t, base + height];
  });
  // 底邊沿著背（躲在身體後面）
  return [...top, [x1, y1 - 0.18], [x0 + 0.08, y0 - 0.1]];
}

/** 帆上扇形的骨條：從背上放射到帆緣 */
function sailRibs(): THREE.BufferGeometry[] {
  const outline = sailOutline(0);
  return Array.from({ length: 11 }, (_, i) => {
    const t = (i + 0.7) / 12;
    const tip = outline[Math.round(t * 22)]!;
    const root: Point = [-0.72 + 0.82 * t, 0.6 + 0.38 * t - 0.04];
    const w = 0.014;
    return place(
      card(
        [
          [root[0] - w, root[1]],
          [tip[0] - w * 0.5, tip[1] - 0.05],
          [tip[0] + w * 0.5, tip[1] - 0.05],
          [root[0] + w, root[1]],
        ],
        KAIJU.rib,
        0.03,
      ),
      0,
      0,
      0.05,
    );
  });
}

const tooth = (x: number, y: number, size: number, down: boolean): Point[] =>
  down
    ? [
        [x - size * 0.5, y],
        [x + size * 0.5, y],
        [x, y - size],
      ]
    : [
        [x - size * 0.5, y],
        [x + size * 0.5, y],
        [x, y + size],
      ];

const sail = (): { figure: THREE.BufferGeometry; ring: RingFit; lean: number } => {
  const torso = ellipse(-0.06, 0.64, 0.52, 0.6, 20);
  const head: Point[] = [
    [0.12, 0.84],
    [0.2, 1.06],
    [0.46, 1.16],
    [0.74, 1.1],
    [0.9, 0.98],
    [0.94, 0.86],
    [0.88, 0.8],
    [0.7, 0.78],
    [0.5, 0.76],
    [0.3, 0.72],
  ];
  const jaw: Point[] = [
    [0.42, 0.78],
    [0.86, 0.8],
    [0.84, 0.7],
    [0.72, 0.64],
    [0.5, 0.64],
    [0.36, 0.7],
  ];
  const mouth: Point[] = [
    [0.46, 0.8],
    [0.9, 0.86],
    [0.86, 0.78],
    [0.6, 0.72],
  ];
  const teeth = [0.56, 0.64, 0.72, 0.8, 0.88].flatMap((x, i) => [
    place(
      card(tooth(x, 0.865 - (x - 0.46) * 0.09 - 0.002, 0.07, true), KAIJU.claw, 0.04),
      0,
      0,
      0.118,
    ),
    ...(i < 4
      ? [
          place(
            card(tooth(x - 0.04, 0.745 + (i % 2) * 0.01, 0.06, false), KAIJU.claw, 0.04),
            0,
            0,
            0.118,
          ),
        ]
      : []),
  ]);
  const legNear: Point[] = [
    [-0.26, 0.5],
    [0.24, 0.5],
    [0.3, 0.2],
    [0.24, 0.1],
    [0.4, 0.04],
    [0.4, -0.02],
    [-0.06, -0.02],
    [-0.1, 0.16],
  ];
  const legFar = legNear.map(([x, y]): Point => [x - 0.12, y]);
  const toes = (x: number, z: number): THREE.BufferGeometry[] =>
    [0.0, 0.07, 0.14].map((d) =>
      place(
        card(
          [
            [x + d - 0.03, 0.02],
            [x + d + 0.07, 0.0],
            [x + d + 0.02, -0.04],
          ],
          KAIJU.claw,
          0.05,
        ),
        0,
        0,
        z,
      ),
    );
  const arm: Point[] = [
    [0.3, 0.78],
    [0.5, 0.78],
    [0.66, 0.62],
    [0.72, 0.5],
    [0.64, 0.47],
    [0.52, 0.58],
    [0.34, 0.62],
  ];
  const armClaws = [0, 1, 2].map((i) =>
    place(
      card(
        [
          [0.62 + i * 0.045, 0.5],
          [0.7 + i * 0.045, 0.46],
          [0.68 + i * 0.045 - 0.02, 0.4],
        ],
        KAIJU.claw,
        0.05,
      ),
      0,
      0,
      0.22,
    ),
  );
  const tail: Point[] = [
    [-0.44, 0.74],
    [-0.84, 0.58],
    [-1.28, 0.24],
    [-1.4, 0.12],
    [-1.26, 0.1],
    [-0.84, 0.3],
    [-0.44, 0.2],
  ];
  const tailFin: Point[] = [
    [-0.6, 0.62],
    [-0.9, 0.56],
    [-1.28, 0.3],
    [-1.3, 0.26],
    [-0.9, 0.46],
    [-0.6, 0.5],
  ];
  const figure = merge([
    // 帆：由大到小疊四層，越靠身體越淺；骨條壓在上面
    ...[0, 1, 2, 3].map((k) =>
      place(card(sailOutline(k), KAIJU.sail[k]!, 0.04), 0, 0, -0.02 + k * 0.012),
    ),
    ...sailRibs(),
    // 尾巴與尾鰭
    place(card(tail, KAIJU.body, 0.12), 0, 0, 0),
    place(card(tailFin, KAIJU.sail[0]!, 0.05), 0, 0, 0.04),
    // 遠側的腿和手臂（深一點）
    place(card(legFar, KAIJU.head, 0.1), 0, 0, -0.17),
    // 身體與頭
    card(torso, KAIJU.body, 0.2),
    place(card(ellipse(-0.2, 0.5, 0.2, 0.2, 14), KAIJU.bodyLight, 0.06), 0, 0, 0.11),
    ...[0, 1, 2, 3].map((i) =>
      place(
        card(ellipse(-0.42 + i * 0.03, 0.84 - i * 0.12, 0.07, 0.03, 6), KAIJU.bodyLight, 0.05),
        0,
        0,
        0.11,
      ),
    ),
    card(head, KAIJU.head, 0.2),
    place(card(jaw, KAIJU.bodyLight, 0.2), 0, 0, 0),
    place(card(mouth, KAIJU.mouth, 0.04), 0, 0, 0.108),
    ...teeth,
    // 眼睛：奶油色眼白、黑瞳孔，上面一道眉
    place(card(ellipse(0.62, 1.0, 0.075, 0.075, 12), PALETTE.cream, 0.04), 0, 0, 0.108),
    place(card(ellipse(0.645, 1.0, 0.04, 0.04, 8), PALETTE.ink, 0.04), 0, 0, 0.114),
    place(
      card(
        [
          [0.5, 1.09],
          [0.74, 1.06],
          [0.74, 1.075],
          [0.5, 1.12],
        ],
        KAIJU.body,
        0.23,
      ),
      0,
      0,
      0,
    ),
    // 肚子：一圈深紫、疊幾條漸亮的橫帶
    place(card(ellipse(0.16, 0.5, 0.24, 0.36, 16), KAIJU.belly, 0.04), 0, 0, 0.11),
    ...KAIJU.bellyBands.map((color, i) =>
      place(
        card(ellipse(0.16, 0.68 - i * 0.16, 0.21 - i * 0.015, 0.065, 10), color, 0.045),
        0,
        0,
        0.125 + i * 0.004,
      ),
    ),
    // 近側的腿、腳趾、手臂
    place(card(legNear, KAIJU.body, 0.1), 0, 0, 0.17),
    place(card(ellipse(0.04, 0.38, 0.12, 0.12, 10), KAIJU.bodyLight, 0.04), 0, 0, 0.23),
    ...toes(0.26, 0.17),
    ...toes(0.14, -0.17),
    place(card(arm, KAIJU.body, 0.09), 0, 0, 0.21),
    ...armClaws,
  ]);
  // 站得直的高個子：鏡頭從上往下看，高度會被壓扁，所以先拉高再往後仰一點
  figure.scale(1, 1.4, 1);
  return { figure, ring: { rx: 0.7, rz: 0.46, dx: -0.02, dz: 0.06 }, lean: 0.32 };
};

/** 怪獸：朝 +x 的側面剪影（原點在腳下的水面），腳下墊和海蛇、鯊魚同一套水紋圈 */
const kaijuFigures: Record<
  KaijuDesign,
  () => { figure: THREE.BufferGeometry; ring: RingFit; lean?: number }
> = {
  sail,
};

export function kaijuDesign(design: KaijuDesign): THREE.BufferGeometry {
  const { figure, ring, lean } = kaijuFigures[design]();
  return onWater(figure, ring, lean);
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

/** 火山口上方一串往上飄的煙 */
const smokeAbove = (top: number): THREE.BufferGeometry[] =>
  [
    [0.0, top + 0.26, 0.17],
    [0.1, top + 0.48, 0.14],
    [-0.02, top + 0.68, 0.11],
  ].map(([x, y, r]) => rock(card(ellipse(x!, y!, r!, r! * 0.8, 10), '#c3b3ab', 0.07)));

/** 一疊由寬到窄的岩石層；回傳每層的半徑與頂面高度，給岩漿細條用 */
function stackOf(
  radii: readonly number[],
  y0: number,
  rise: number,
  seed: number,
  from = 0,
): THREE.BufferGeometry[] {
  return radii.map((r, k) =>
    layer(
      0,
      0,
      r,
      r * 0.9,
      y0 + k * rise,
      rise,
      rocks[Math.min(4, Math.floor((from + k) / 2))]!,
      seed + k,
    ),
  );
}

const volcanoFigures: Record<VolcanoDesign, () => THREE.BufferGeometry> = {
  // A 等高層疊冒煙：五層一層比一層小的岩石紙片，岩漿沿階梯流下，火山口冒煙
  smoke: () => {
    const radii = [0.92, 0.76, 0.6, 0.44, 0.28];
    const rise = 0.16;
    const top = 0.12 + radii.length * rise;
    return merge([
      base(),
      ...stackOf(radii, 0.12, rise, 11),
      lavaSlab(0, 0, 0.17, 0.15, top - 0.005),
      ...lavaStreaks(0, 0, [...radii, 0.17], rise, 0.12 + rise + 0.001, [0.5, 2.3, 4.2]),
      ...smokeAbove(top),
    ]);
  },
  // B 層疊接階梯錐冒煙：底下三層寬的等高層疊，上面接細密的階梯錐，山頂冒煙（比 A 高、頂更尖）
  stack: () => {
    const lower = [0.92, 0.77, 0.62];
    const upper = [0.48, 0.4, 0.33, 0.26, 0.2, 0.14];
    const [riseLow, riseUp] = [0.14, 0.12];
    const topLow = 0.12 + lower.length * riseLow;
    const top = topLow + upper.length * riseUp;
    return merge([
      base(),
      ...stackOf(lower, 0.12, riseLow, 21),
      ...stackOf(upper, topLow, riseUp, 31, 3),
      lavaSlab(0, 0, 0.1, 0.09, top - 0.005),
      ...lavaStreaks(
        0,
        0,
        [...lower, ...upper, 0.1],
        0.13,
        0.12 + riseLow + 0.001,
        [1.0, 3.4, 5.2],
      ),
      ...smokeAbove(top),
    ]);
  },
  // C 尖錐冒煙：九層又細又密的紙片疊成陡峭的錐，頂上岩漿口，一串煙往上飄
  cone: () => {
    const radii = [0.9, 0.78, 0.67, 0.57, 0.47, 0.38, 0.3, 0.22, 0.15];
    const rise = 0.14;
    const top = 0.12 + radii.length * rise;
    return merge([
      base(),
      ...stackOf(radii, 0.12, rise, 51),
      lavaSlab(0, 0, 0.1, 0.09, top - 0.005),
      ...lavaStreaks(0, 0, [...radii, 0.1], rise, 0.12 + rise + 0.001, [1.0, 3.4, 5.2]),
      ...smokeAbove(top),
    ]);
  },
};

export function volcanoDesign(design: VolcanoDesign): THREE.BufferGeometry {
  return volcanoFigures[design]();
}
