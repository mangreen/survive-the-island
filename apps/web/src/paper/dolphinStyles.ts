/** 海豚的幾種紙偶造型：先做出來給人挑，挑定後只留一種。朝 +x；原點在身體中間的水面高度 */
import type * as THREE from 'three';
import { card, ellipse, merge, type Point } from './cut';
import { PALETTE } from './palette';
import { ribbon } from './pieces';

export const DOLPHIN_STYLES = ['plain', 'blush', 'round', 'crescent', 'open', 'chibi'] as const;
export type DolphinStyle = (typeof DOLPHIN_STYLES)[number];

/** 貼在紙片上的彩色線條：比底紙厚一點，兩面都看得到 */
const stripe = (points: readonly Point[], color: string, thickness: number) =>
  card(points, color, thickness, color);

interface Eye {
  readonly at: Point;
  readonly rx: number;
  readonly ry: number;
  /** 反光的位置與大小（相對眼睛中心） */
  readonly shine: readonly [number, number, number][];
}

interface Parts {
  readonly body: Point[];
  readonly belly: Point[];
  readonly dorsal: Point[];
  readonly tail: Point[];
  readonly flipper: Point[];
  readonly eye: Eye;
  /** 嘴線：沿著下顎從嘴尖往後，到嘴角往上勾 */
  readonly smile?: { readonly path: Point[]; readonly width: readonly [number, number] };
  readonly blush?: { readonly at: Point; readonly rx: number; readonly ry: number };
  /** 張開的嘴：嘴裡的紅色和往下開的下顎 */
  readonly open?: { readonly inside: Point[]; readonly jaw: Point[] };
}

const THICK = 0.2;

const PLAIN: Parts = {
  body: [
    [-0.78, 0.02],
    [-0.52, 0.16],
    [-0.26, 0.34],
    [0.08, 0.42],
    [0.4, 0.36],
    [0.58, 0.24],
    [0.9, 0.17],
    [0.91, 0.11],
    [0.6, 0.08],
    [0.36, -0.04],
    [0.02, -0.08],
    [-0.34, -0.02],
    [-0.62, -0.06],
  ],
  belly: [
    [-0.38, 0.0],
    [0.0, 0.1],
    [0.36, 0.12],
    [0.6, 0.12],
    [0.36, -0.03],
    [0.02, -0.07],
  ],
  dorsal: [
    [-0.2, 0.34],
    [-0.2, 0.52],
    [-0.34, 0.66],
    [-0.04, 0.58],
    [0.08, 0.4],
  ],
  tail: [
    [-0.72, 0.04],
    [-1.04, 0.26],
    [-0.92, 0.04],
    [-1.06, -0.18],
    [-0.7, -0.06],
  ],
  flipper: [
    [0.08, 0.04],
    [0.22, 0.06],
    [0.0, -0.22],
    [-0.1, -0.2],
  ],
  eye: { at: [0.5, 0.225], rx: 0.03, ry: 0.036, shine: [[0.012, 0.015, 0.011]] },
  smile: {
    path: [
      [0.895, 0.128],
      [0.79, 0.108],
      [0.68, 0.097],
      [0.58, 0.102],
      [0.51, 0.125],
      [0.475, 0.165],
    ],
    // 比上一版細
    width: [0.008, 0.014],
  },
};

/** 圓頭款：額頭鼓鼓的、嘴短、白肚一路爬到臉頰，眼睛大一點（像藍色卡通海豚） */
const ROUND_BODY: Point[] = [
  [-0.8, 0.0],
  [-0.6, 0.18],
  [-0.3, 0.37],
  [0.0, 0.48],
  [0.3, 0.52],
  [0.54, 0.46],
  [0.68, 0.34],
  [0.76, 0.23],
  [0.93, 0.18],
  [0.97, 0.13],
  [0.9, 0.09],
  [0.7, 0.06],
  [0.45, -0.06],
  [0.1, -0.12],
  [-0.3, -0.06],
  [-0.62, -0.07],
];

const ROUND: Parts = {
  body: ROUND_BODY,
  belly: [
    [-0.42, -0.03],
    [-0.1, 0.06],
    [0.22, 0.16],
    [0.5, 0.2],
    [0.66, 0.14],
    [0.9, 0.12],
    [0.9, 0.09],
    [0.7, 0.06],
    [0.45, -0.06],
    [0.1, -0.12],
    [-0.3, -0.06],
  ],
  dorsal: [
    [-0.22, 0.4],
    [-0.28, 0.58],
    [-0.46, 0.72],
    [-0.08, 0.66],
    [0.1, 0.46],
  ],
  tail: [
    [-0.72, 0.03],
    [-1.0, 0.3],
    [-0.9, 0.05],
    [-1.02, -0.2],
    [-0.7, -0.07],
  ],
  flipper: [
    [0.14, 0.02],
    [0.3, 0.06],
    [0.08, -0.26],
    [-0.04, -0.22],
  ],
  eye: {
    at: [0.55, 0.3],
    rx: 0.043,
    ry: 0.05,
    shine: [[0.014, 0.018, 0.015]],
  },
  smile: {
    path: [
      [0.935, 0.118],
      [0.84, 0.104],
      [0.74, 0.1],
      [0.64, 0.112],
      [0.585, 0.15],
      [0.575, 0.188],
    ],
    width: [0.008, 0.013],
  },
};

/** 張嘴笑款：嘴巴張開，裡面是紅色，下顎往下開一點（像最後一張參考圖） */
const OPEN: Parts = {
  dorsal: ROUND.dorsal,
  tail: ROUND.tail,
  flipper: ROUND.flipper,
  eye: ROUND.eye,
  body: [
    ...ROUND_BODY.slice(0, 8),
    [0.93, 0.18],
    [0.97, 0.145],
    [0.93, 0.115],
    [0.62, 0.1],
    [0.56, 0.0],
    [0.46, -0.1],
    [0.1, -0.12],
    [-0.3, -0.06],
    [-0.62, -0.07],
  ],
  belly: [
    [-0.42, -0.03],
    [-0.1, 0.06],
    [0.22, 0.14],
    [0.5, 0.04],
    [0.5, -0.06],
    [0.1, -0.12],
    [-0.3, -0.06],
  ],
  open: {
    inside: [
      [0.6, 0.1],
      [0.93, 0.113],
      [0.96, -0.1],
      [0.58, -0.01],
    ],
    jaw: [
      [0.5, -0.06],
      [0.58, -0.01],
      [0.96, -0.1],
      [0.98, -0.15],
      [0.6, -0.15],
      [0.46, -0.1],
    ],
  },
};

/** Q 版：矮矮胖胖，眼睛特別大，兩頰紅紅的 */
const CHIBI: Parts = {
  body: [
    [-0.62, 0.0],
    [-0.5, 0.26],
    [-0.2, 0.5],
    [0.2, 0.6],
    [0.56, 0.5],
    [0.76, 0.3],
    [0.9, 0.2],
    [0.93, 0.13],
    [0.8, 0.07],
    [0.55, -0.1],
    [0.1, -0.2],
    [-0.3, -0.13],
  ],
  belly: [
    [-0.28, -0.08],
    [0.1, 0.0],
    [0.45, 0.1],
    [0.78, 0.12],
    [0.8, 0.07],
    [0.55, -0.1],
    [0.1, -0.2],
  ],
  dorsal: [
    [-0.2, 0.46],
    [-0.28, 0.66],
    [-0.46, 0.76],
    [-0.04, 0.72],
    [0.12, 0.56],
  ],
  tail: [
    [-0.55, 0.04],
    [-0.82, 0.24],
    [-0.74, 0.04],
    [-0.84, -0.16],
    [-0.55, -0.06],
  ],
  flipper: [
    [0.16, 0.0],
    [0.32, 0.04],
    [0.1, -0.3],
    [-0.02, -0.26],
  ],
  eye: {
    at: [0.52, 0.34],
    rx: 0.065,
    ry: 0.075,
    shine: [
      [0.02, 0.026, 0.02],
      [-0.016, -0.026, 0.009],
    ],
  },
  smile: {
    path: [
      [0.9, 0.122],
      [0.82, 0.1],
      [0.74, 0.1],
      [0.67, 0.12],
      [0.64, 0.15],
    ],
    width: [0.008, 0.013],
  },
  blush: { at: [0.58, 0.19], rx: 0.07, ry: 0.045 },
};

const PARTS: Readonly<Record<DolphinStyle, Parts>> = {
  plain: PLAIN,
  blush: { ...PLAIN, blush: { at: [0.4, 0.165], rx: 0.065, ry: 0.04 } },
  round: ROUND,
  crescent: ROUND,
  open: OPEN,
  chibi: CHIBI,
};

/** 彎月款：整隻身體彎成一道拱形，像剛躍出水面 */
const arch = ([x, y]: Point): Point => [x, y + 0.28 * x * x - 0.1];

const bend = (points: readonly Point[]): Point[] => points.map(arch);

export function dolphinStyle(style: DolphinStyle): THREE.BufferGeometry {
  const parts = PARTS[style];
  const arched = style === 'crescent';
  const shape = (points: Point[]) => (arched ? bend(points) : points);
  const around = (center: Point, rx: number, ry: number, sides: number) =>
    shape(ellipse(center[0], center[1], rx, ry, sides));
  const pieces: THREE.BufferGeometry[] = [
    card(shape(parts.body), PALETTE.dolphin, THICK),
    card(shape(parts.belly), PALETTE.dolphinBelly, THICK + 0.015),
    card(shape(parts.dorsal), PALETTE.dolphin, 0.08),
    card(shape(parts.tail), PALETTE.dolphin, 0.08),
    card(shape(parts.flipper), PALETTE.dolphin, 0.25),
  ];
  const { eye } = parts;
  const [ex, ey] = eye.at;
  pieces.push(stripe(around([ex, ey], eye.rx, eye.ry, 14), PALETTE.ink, 0.25));
  for (const [dx, dy, size] of eye.shine) {
    pieces.push(
      stripe(around([ex + dx, ey + dy], size, size * 1.15, 8), PALETTE.dolphinBelly, 0.255),
    );
  }
  if (parts.blush) {
    const { at, rx, ry } = parts.blush;
    pieces.push(stripe(around(at, rx, ry, 12), PALETTE.blush, 0.235));
  }
  if (parts.smile) {
    const { path, width } = parts.smile;
    pieces.push(stripe(ribbon(arched ? bend(path) : path, width[0], width[1]), PALETTE.ink, 0.235));
  }
  if (parts.open) {
    pieces.push(
      stripe(shape(parts.open.inside), PALETTE.mouth, 0.23),
      card(shape(parts.open.jaw), PALETTE.dolphinBelly, THICK),
    );
  }
  return merge(pieces);
}
