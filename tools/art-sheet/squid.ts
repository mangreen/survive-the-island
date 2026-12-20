/**
 * 巨型烏賊紙偶的樣張（M8-7）：照使用者 12-20 提供的參考圖（低面數、珊瑚紅、洋紅領圈、
 * 腕往上扇開、水面切過身體下半）畫的原創版本，三種配色／細節。只在沙盒看，不進遊戲；
 * 使用者挑定後再整合進 paper/pieces.ts。參考圖不進 repo。
 * 朝 +x（腕朝前、外套膜在後）；水面在 y = 0。
 */
import type * as THREE from 'three';
import { card, ellipse, merge, withWater, type Point } from '../../apps/web/src/paper/cut';
import { PALETTE } from '../../apps/web/src/paper/palette';
import { ripple } from '../../apps/web/src/paper/pieces';

export interface Variant {
  readonly name: string;
  readonly build: () => THREE.BufferGeometry;
}

/** 參考圖的像素座標 → 紙偶座標（眼睛在 x = 0、參考圖的水平線在 y = 0） */
const K = 0.0024;
const m = ([px, py]: Point): Point => [(px - 520) * K, (611 - py) * K];
const face = (...pts: Point[]): Point[] => pts.map(m);

/** Catmull-Rom 曲線（每段取 steps 點；點數少＝低面數） */
function curve(points: readonly Point[], steps: number): Point[] {
  const p = [points[0]!, ...points, points[points.length - 1]!];
  const out: Point[] = [];
  for (let i = 1; i < p.length - 2; i++) {
    const [p0, p1, p2, p3] = [p[i - 1]!, p[i]!, p[i + 1]!, p[i + 2]!];
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const [t2, t3] = [t * t, t * t * t];
      const f = (a: number, b: number, c: number, d: number) =>
        0.5 *
        (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(points[points.length - 1]!);
  return out;
}

/** 沿中線畫一條由粗到細的紙帶（腕）；club 讓尾端鼓起來（觸腕的掌部） */
function arm(center: readonly Point[], w0: number, w1: number, club = 0): Point[] {
  const line = curve(center.map(m), 3);
  const n = line.length;
  const left: Point[] = [];
  const right: Point[] = [];
  line.forEach(([x, y], i) => {
    const a = line[Math.max(0, i - 1)]!;
    const b = line[Math.min(n - 1, i + 1)]!;
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const len = Math.hypot(dx, dy) || 1;
    const t = i / (n - 1);
    const bulge = club > 0 ? club * Math.exp(-(((t - 0.88) / 0.08) ** 2)) : 0;
    const w = (w0 + (w1 - w0) * t + bulge) / 2;
    left.push([x - (dy / len) * w, y + (dx / len) * w]);
    right.push([x + (dy / len) * w, y - (dx / len) * w]);
  });
  return [...left, ...right.reverse()];
}

export interface Style {
  readonly coral: string;
  readonly coralDark: string;
  readonly coralLight: string;
  readonly collar: string;
  readonly armDark: string;
  readonly eye: string;
  readonly spots?: string;
  readonly longTentacles?: boolean;
  /** 腕的顏色（沒給就跟身體一樣）：磚紅褐／靛紫身體配珊瑚紅腕時用 */
  readonly arm?: string;
  readonly armAlt?: string;
  readonly tentacle?: string;
  /** 水下（較低）那條長觸腕的顏色；沒給就跟 tentacle 一樣 */
  readonly tentacleLow?: string;
  /** 腳下的水紋圈（和其他海中生物一樣） */
  readonly ring?: boolean;
  /** 身體上的亮白光澤（紙面反光的小色片） */
  readonly sheen?: boolean;
}

/** 八隻腕：根在頭前方，往上扇開，最下面兩隻垂進水裡 */
const ARMS: readonly (readonly Point[])[] = [
  [
    [570, 520],
    [588, 400],
    [635, 265],
  ],
  [
    [600, 530],
    [680, 420],
    [745, 262],
  ],
  [
    [610, 520],
    [700, 450],
    [822, 372],
  ],
  [
    [620, 528],
    [730, 470],
    [842, 407],
  ],
  [
    [620, 545],
    [760, 520],
    [908, 495],
  ],
  [
    [600, 575],
    [700, 560],
    [810, 566],
    [895, 607],
  ],
  [
    [575, 592],
    [660, 612],
    [760, 628],
  ],
  [
    [560, 584],
    [620, 604],
    [700, 634],
  ],
];

function squid(style: Style): THREE.BufferGeometry {
  const { coral, coralDark, coralLight, collar, armDark, eye } = style;
  const upper = card(
    face([130, 645], [250, 585], [365, 525], [465, 490], [488, 492], [498, 600], [380, 624]),
    coral,
    0.2,
  );
  const lower = card(
    face([130, 645], [380, 624], [498, 600], [515, 640], [495, 656], [400, 672], [290, 655]),
    coralDark,
    0.2,
  );
  const ridge = card(face([130, 645], [365, 525], [420, 520], [380, 600]), coralLight, 0.205);
  const band = card(face([455, 488], [488, 490], [516, 642], [486, 650]), collar, 0.215);
  const head = card(
    face(
      [488, 492],
      [560, 494],
      [602, 520],
      [612, 560],
      [585, 604],
      [520, 644],
      [514, 640],
      [500, 520],
    ),
    coral,
    0.215,
  );
  const fins = [
    card(face([140, 638], [262, 520], [312, 548], [258, 592]), coralDark, 0.13),
    card(face([132, 650], [270, 717], [324, 656], [252, 626]), coralDark, 0.13),
  ];
  const spots = style.spots
    ? [
        [250, 600],
        [310, 575],
        [370, 556],
        [420, 545],
        [330, 628],
        [405, 620],
      ].map(([x, y]) => {
        const [cx, cy] = m([x!, y!]);
        return card(ellipse(cx, cy, 0.03, 0.03, 8), style.spots!, 0.208);
      })
    : [];
  const arms = ARMS.map((center, i) =>
    card(
      arm(center, 0.115, 0.014),
      i % 3 === 1 ? armDark : i % 2 === 0 ? (style.arm ?? coral) : (style.armAlt ?? coralLight),
      0.1 + (i % 4) * 0.012,
    ),
  );
  const TENTACLES = [
    {
      center: [
        [590, 545],
        [740, 540],
        [900, 440],
        [1010, 360],
      ] as Point[],
      thickness: 0.16,
      color: style.tentacle ?? armDark,
    },
    {
      center: [
        [585, 555],
        [740, 580],
        [920, 540],
        [1040, 470],
      ] as Point[],
      thickness: 0.15,
      color: style.tentacleLow ?? style.tentacle ?? armDark,
    },
  ];
  const tentacles = style.longTentacles
    ? TENTACLES.map(({ center, thickness, color }) =>
        card(arm(center, 0.06, 0.02, 0.1), color, thickness),
      )
    : [];
  const SHEEN_T = '#fffaf2';
  const tentacleGlints =
    style.longTentacles && style.sheen
      ? TENTACLES.map(({ center, thickness }) =>
          card(arm(center, 0.022, 0.008), SHEEN_T, thickness + 0.008),
        )
      : [];
  const [ex, ey] = m([524, 568]);
  const eyes = [
    card(ellipse(ex, ey, 0.074, 0.074, 8), eye, 0.24),
    card(ellipse(ex + 0.004, ey - 0.002, 0.046, 0.046, 8), PALETTE.ink, 0.252),
  ];
  const SHEEN = '#fffaf2';
  const glints = style.sheen
    ? [
        // 外套背脊的長亮線＋下方一小段（要在水面之上，所以貼著背脊的上緣）
        card(
          face([270, 586], [365, 538], [452, 505], [458, 514], [372, 551], [276, 597]),
          SHEEN,
          0.212,
        ),
        card(face([300, 604], [385, 566], [392, 574], [306, 612]), SHEEN, 0.212),
        // 幾隻腕的中線也各補一條細亮線（厚度比該隻腕多一點，才不會被蓋住）
        ...ARMS.flatMap((center, i) =>
          i % 3 === 0 ? [card(arm(center, 0.03, 0.008), SHEEN, 0.1 + (i % 4) * 0.012 + 0.008)] : [],
        ),
        // 頭頂
        card(face([522, 506], [566, 508], [592, 526], [578, 528], [556, 518]), SHEEN, 0.222),
      ]
    : [];
  const body = merge([
    ...arms,
    ...tentacles,
    ...fins,
    upper,
    lower,
    ridge,
    band,
    head,
    ...spots,
    ...glints,
    ...tentacleGlints,
    ...eyes,
  ]);
  const water = style.ring ? ripple(1.1, 0.46).translate(0.15, 0, 0) : null;
  return water ? withWater(body, water) : body;
}

/** 縮到和海豚差不多大、水平置中 */
const fit = (style: Style) => () => {
  const g = squid(style);
  g.translate(-0.22, 0, 0);
  g.scale(0.85, 0.85, 0.85);
  return g;
};

const SPOT = PALETTE.cream;
const CORAL = '#ff6f5a';

/** 所有方案都是使用者選的 B 形狀（十腕＋兩條長觸腕＋斑點），只換配色 */
export const SQUID_SCHEMES: Record<string, Style> = {
  '12 單色珊瑚紅（定案）': {
    coral: '#f2644f',
    coralDark: '#c9503e',
    coralLight: '#ff917c',
    collar: '#d4513f',
    armDark: '#d4513f',
    arm: '#ff6f5a',
    armAlt: '#ff917c',
    tentacle: '#ff7f6b',
    tentacleLow: '#d9523f',
    eye: PALETTE.cream,
    spots: SPOT,
    longTentacles: true,
    ring: true,
    sheen: true,
  },
};

export const squidWith = (style: Style): THREE.BufferGeometry => squid(style);

export const SQUID_VARIANTS: readonly Variant[] = Object.entries(SQUID_SCHEMES).map(
  ([name, style]) => ({ name, build: fit(style) }),
);
