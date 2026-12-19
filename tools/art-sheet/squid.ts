/**
 * 巨型烏賊紙偶的樣張（M8-7）：A、B、C 三種風格。只在沙盒看，不進遊戲；
 * 使用者挑定後再整合進 paper/pieces.ts。朝 +x（腕朝前、外套膜在後）；水面在 y = 0。
 */
import type * as THREE from 'three';
import { card, ellipse, merge, type Point } from '../../apps/web/src/paper/cut';
import { PALETTE } from '../../apps/web/src/paper/palette';

export interface Variant {
  readonly name: string;
  readonly build: () => THREE.BufferGeometry;
}

/** Catmull-Rom 曲線（每段取 steps 點） */
function curve(points: readonly Point[], steps = 6): Point[] {
  const p = [points[0]!, ...points, points[points.length - 1]!];
  const out: Point[] = [];
  for (let i = 1; i < p.length - 2; i++) {
    const [p0, p1, p2, p3] = [p[i - 1]!, p[i]!, p[i + 1]!, p[i + 2]!];
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) =>
        0.5 *
        (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(points[points.length - 1]!);
  return out;
}

/** 沿中線畫一條由粗到細的紙帶（腕）；club 讓尾端再鼓起來（觸腕的掌部） */
function arm(center: readonly Point[], w0: number, w1: number, club = 0): Point[] {
  const line = curve(center);
  const n = line.length;
  const left: Point[] = [];
  const right: Point[] = [];
  line.forEach(([x, y], i) => {
    const a = line[Math.max(0, i - 1)]!;
    const b = line[Math.min(n - 1, i + 1)]!;
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const len = Math.hypot(dx, dy) || 1;
    const t = i / (n - 1);
    const bulge = club > 0 ? club * Math.exp(-(((t - 0.9) / 0.07) ** 2)) : 0;
    const w = (w0 + (w1 - w0) * t + bulge) / 2;
    left.push([x - (dy / len) * w, y + (dx / len) * w]);
    right.push([x + (dy / len) * w, y - (dx / len) * w]);
  });
  return [...left, ...right.reverse()];
}

const poly = (...points: Point[]): Point[] => points;
const mirrorY = (points: readonly Point[], axis: number): Point[] =>
  points.map(([x, y]) => [x, 2 * axis - y]);

/** 眼睛：奶油色眼白＋深色瞳孔，疊在身體前面 */
function eye(
  x: number,
  y: number,
  r: number,
  z: number,
  iris = PALETTE.ink,
): THREE.BufferGeometry[] {
  return [
    card(ellipse(x, y, r, r, 14), PALETTE.cream, z),
    card(ellipse(x + r * 0.15, y - r * 0.05, r * 0.55, r * 0.55, 12), iris, z + 0.012),
  ];
}

// ───── A 經典：磚紅褐、尖尾菱形鰭、十隻腕（兩條長觸腕）─────
function squidClassic(): THREE.BufferGeometry {
  const red = '#b4533a';
  const redDark = '#8a3b2a';
  const redLight = '#d98563';
  const mantle = card(
    curve([
      [-1.0, 0.3],
      [-0.78, 0.44],
      [-0.45, 0.54],
      [-0.12, 0.54],
      [0.1, 0.46],
      [0.14, 0.3],
      [0.1, 0.16],
      [-0.12, 0.08],
      [-0.45, 0.08],
      [-0.78, 0.18],
    ]),
    red,
    0.2,
  );
  const belly = card(
    curve([
      [-0.7, 0.18],
      [-0.4, 0.12],
      [-0.1, 0.12],
      [0.08, 0.2],
      [0.0, 0.2],
      [-0.4, 0.2],
    ]),
    redLight,
    0.21,
  );
  const finTop = card(
    poly([-1.0, 0.3], [-0.9, 0.66], [-0.62, 0.62], [-0.52, 0.5], [-0.8, 0.4]),
    redDark,
    0.12,
  );
  const finBottom = card(
    mirrorY(poly([-1.0, 0.3], [-0.9, 0.66], [-0.62, 0.62], [-0.52, 0.5], [-0.8, 0.4]), 0.3).map(
      ([x, y]): Point => [x, y * 0.7 + 0.09],
    ),
    redDark,
    0.12,
  );
  const head = card(ellipse(0.2, 0.3, 0.17, 0.2, 14), redDark, 0.22);
  const spots = [-0.62, -0.46, -0.3, -0.16].map((x, i) =>
    card(ellipse(x, 0.38 + (i % 2) * 0.05, 0.028, 0.02, 6), PALETTE.cream, 0.205),
  );
  const arms = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
    // 從頭前方扇形散開：上面的腕往前微揚，下面的腕垂進水裡
    const spread = 0.5 - i * 0.17;
    const reach = 0.62 + (i % 3) * 0.06;
    const [ex, ey] = [0.3 + Math.cos(spread) * reach, 0.28 + Math.sin(spread) * reach];
    return card(
      arm(
        [
          [0.3, 0.2 + i * 0.02],
          [0.3 + (ex - 0.3) * 0.5, 0.26 + (ey - 0.28) * 0.5 + (i % 2 ? -0.03 : 0.03)],
          [ex, ey],
        ],
        0.075,
        0.012,
      ),
      i % 2 === 0 ? red : redDark,
      0.1 + (i % 3) * 0.015,
    );
  });
  const tentacles = [0.34, 0.2].map((y, i) =>
    card(
      arm(
        [
          [0.3, y],
          [0.7, y + 0.12 - i * 0.06],
          [1.1, y + 0.02],
          [1.42, y - 0.12 - i * 0.05],
        ],
        0.05,
        0.02,
        0.09,
      ),
      redLight,
      0.15,
    ),
  );
  return merge([
    ...arms,
    ...tentacles,
    finTop,
    finBottom,
    mantle,
    belly,
    ...spots,
    head,
    ...eye(0.22, 0.34, 0.085, 0.235),
  ]);
}

// ───── B 深海：靛紫、長魚雷身體、大三角鰭、發光斑點、捲曲的腕 ─────
function squidDeep(): THREE.BufferGeometry {
  const body = '#4b3b94';
  const dark = '#33266e';
  const glow = '#8fe3f2';
  const mantle = card(
    curve([
      [-1.2, 0.3],
      [-0.9, 0.4],
      [-0.5, 0.46],
      [-0.1, 0.46],
      [0.14, 0.4],
      [0.18, 0.3],
      [0.14, 0.2],
      [-0.1, 0.14],
      [-0.5, 0.14],
      [-0.9, 0.2],
    ]),
    body,
    0.2,
  );
  const fin = card(
    poly([-1.2, 0.3], [-0.98, 0.74], [-0.6, 0.64], [-0.46, 0.46], [-0.9, 0.4]),
    dark,
    0.12,
  );
  const fin2 = card(
    poly([-1.2, 0.3], [-0.98, -0.04], [-0.62, 0.0], [-0.5, 0.14], [-0.9, 0.2]),
    dark,
    0.12,
  );
  const lights = [-1.0, -0.82, -0.64, -0.46, -0.28, -0.1].map((x, i) =>
    card(ellipse(x, 0.3 + (i % 2 ? 0.06 : -0.05), 0.032, 0.032, 8), glow, 0.208),
  );
  const head = card(ellipse(0.24, 0.3, 0.16, 0.17, 14), dark, 0.22);
  const arms = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
    // 扇形散開，尾端各自捲一圈
    const spread = 0.55 - i * 0.16;
    const reach = 0.55 + (i % 3) * 0.06;
    const [mx, my] = [0.34 + Math.cos(spread) * reach * 0.6, 0.3 + Math.sin(spread) * reach * 0.6];
    const [ex, ey] = [0.34 + Math.cos(spread) * reach, 0.3 + Math.sin(spread) * reach];
    return card(
      arm(
        [
          [0.34, 0.22 + i * 0.015],
          [mx, my],
          [ex, ey],
          [ex + 0.06, ey + 0.1],
          [ex, ey + 0.15],
          [ex - 0.05, ey + 0.1],
        ],
        0.07,
        0.012,
      ),
      i % 2 === 0 ? body : dark,
      0.1 + (i % 3) * 0.015,
    );
  });
  return merge([
    ...arms,
    fin,
    fin2,
    mantle,
    ...lights,
    head,
    ...eye(0.28, 0.34, 0.08, 0.235, glow),
  ]);
}

// ───── C 圓胖可愛：珊瑚色、大圓頭、兩顆大眼、短短的腕 ─────
function squidChubby(): THREE.BufferGeometry {
  const coral = '#e5705a';
  const coralDark = '#c24f3f';
  const blush = '#f7b3a0';
  const mantle = card(
    curve([
      [-0.78, 0.34],
      [-0.55, 0.62],
      [-0.2, 0.72],
      [0.12, 0.62],
      [0.26, 0.4],
      [0.2, 0.18],
      [-0.05, 0.06],
      [-0.4, 0.06],
      [-0.7, 0.16],
    ]),
    coral,
    0.2,
  );
  const fins = [
    card(poly([-0.74, 0.4], [-0.9, 0.62], [-0.66, 0.66], [-0.56, 0.56]), coralDark, 0.12),
    card(poly([-0.72, 0.22], [-0.9, 0.08], [-0.66, 0.04], [-0.56, 0.12]), coralDark, 0.12),
  ];
  const belly = card(
    curve([
      [-0.5, 0.08],
      [-0.2, 0.1],
      [0.1, 0.2],
      [0.18, 0.3],
      [0.06, 0.22],
      [-0.3, 0.16],
    ]),
    blush,
    0.21,
  );
  const arms = [0, 1, 2, 3, 4, 5].map((i) => {
    const y0 = 0.1 + i * 0.05;
    return card(
      arm(
        [
          [0.2, y0],
          [0.42, y0 - 0.04],
          [0.6, y0 - 0.12 - i * 0.01],
        ],
        0.1,
        0.035,
      ),
      i % 2 === 0 ? coral : coralDark,
      0.1 + (i % 3) * 0.015,
    );
  });
  const eyes = [...eye(0.1, 0.42, 0.12, 0.235), ...eye(0.02, 0.5, 0.09, 0.215)];
  const cheeks = [card(ellipse(0.22, 0.24, 0.045, 0.03, 8), blush, 0.225)];
  return merge([...arms, ...fins, mantle, belly, ...eyes, ...cheeks]);
}

/** 縮到和海豚差不多大、水平置中、下半身泡在水裡 */
const fit = (build: () => THREE.BufferGeometry, center: number) => () => {
  const g = build();
  g.translate(-center, -0.08, 0);
  g.scale(0.75, 0.75, 0.75);
  return g;
};

export const SQUID_VARIANTS: readonly Variant[] = [
  { name: 'A 經典磚紅褐（十腕、菱形尾鰭）', build: fit(squidClassic, 0.2) },
  { name: 'B 深海靛紫（發光斑點、捲腕）', build: fit(squidDeep, 0.1) },
  { name: 'C 圓胖珊瑚（大圓頭、短腕）', build: fit(squidChubby, -0.1) },
];
