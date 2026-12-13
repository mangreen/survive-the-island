/**
 * 色弱辨識 demo：六位玩家的棋子，換幾種「顏色以外的第二種辨識方式」並排比較。
 * 只在沙盒看，不進遊戲。
 */
import type * as THREE from 'three';
import { card, ellipse, merge, place, slab, type Point } from '../../apps/web/src/paper/cut';
import { PALETTE, PLAYER_COLORS } from '../../apps/web/src/paper/palette';
import { explorer } from '../../apps/web/src/paper/pieces';

const poly = (sides: number, r: number, turn = Math.PI / 2): Point[] =>
  Array.from({ length: sides }, (_, i): Point => {
    const a = turn + (i / sides) * Math.PI * 2;
    return [Math.cos(a) * r, Math.sin(a) * r];
  });
const star = (r: number): Point[] =>
  Array.from({ length: 10 }, (_, i): Point => {
    const a = Math.PI / 2 + (i / 10) * Math.PI * 2;
    const k = i % 2 === 0 ? r : r * 0.45;
    return [Math.cos(a) * k, Math.sin(a) * k];
  });
const plus = (r: number): Point[] => {
  const t = r * 0.38;
  return [
    [-t, r],
    [t, r],
    [t, t],
    [r, t],
    [r, -t],
    [t, -t],
    [t, -r],
    [-t, -r],
    [-t, -t],
    [-r, -t],
    [-r, t],
    [-t, t],
  ];
};

/** 六種好分辨的形狀：圓、三角、方、星、菱形、十字 */
export const SHAPES: readonly ((r: number) => Point[])[] = [
  (r) => ellipse(0, 0, r, r, 16),
  (r) => poly(3, r * 1.2, Math.PI / 2),
  (r) => poly(4, r * 1.25, Math.PI / 4),
  star,
  (r) => poly(4, r * 1.3, Math.PI / 2),
  plus,
];

const pips = (n: number): Point[] =>
  (
    [
      [[0, 0]],
      [
        [-1, 1],
        [1, -1],
      ],
      [
        [-1, 1],
        [0, 0],
        [1, -1],
      ],
      [
        [-1, 1],
        [1, 1],
        [-1, -1],
        [1, -1],
      ],
      [
        [-1, 1],
        [1, 1],
        [0, 0],
        [-1, -1],
        [1, -1],
      ],
      [
        [-1, 1],
        [1, 1],
        [-1, 0],
        [1, 0],
        [-1, -1],
        [1, -1],
      ],
    ] as Point[][]
  )[n - 1]!;

type Mark = (i: number) => THREE.BufferGeometry[];

const NONE: Mark = () => [];

/** A：頭頂飄一個形狀（奶油底、深色輪廓） */
const headMark: Mark = (i) => {
  const shape = SHAPES[i]!;
  const lift = (p: Point[], y: number): Point[] => p.map(([x, z]): Point => [x, z + y]);
  return [
    card(lift(shape(0.15), 0.88), PALETTE.ink, 0.05),
    card(lift(shape(0.115), 0.88), PALETTE.cream, 0.06),
  ];
};

/** B：底座換形狀（比人大，從上往下看得出輪廓） */
const baseShape: Mark = (i) => {
  const shape = SHAPES[i]!;
  return [
    slab(shape(0.3), PALETTE.ink, -0.01, 0.01),
    slab(shape(0.27), PALETTE.cream, 0, 0.035, PALETTE.ink),
  ];
};

/** C：背後插一面旗，旗上是骰子點數（1–6 點 = 座位順序） */
const flagMark: Mark = (i) => {
  const pole = card(
    [
      [-0.012, 0],
      [0.012, 0],
      [0.012, 0.78],
      [-0.012, 0.78],
    ],
    PALETTE.ink,
    0.03,
  );
  const flag = card(
    [
      [-0.17, 0.5],
      [0.17, 0.5],
      [0.17, 0.82],
      [-0.17, 0.82],
    ],
    PALETTE.cream,
    0.04,
    PALETTE.ink,
  );
  const dots = pips(i + 1).map(([x, y]) =>
    card(ellipse(x * 0.075, 0.66 + y * 0.08, 0.038, 0.038, 8), PALETTE.ink, 0.05),
  );
  return [pole, flag, ...dots].map((g) => place(g, 0.3, 0, -0.1, -0.5));
};

/** D：組合——頭頂小形狀＋底座形狀（最保險，但畫面最滿） */
const both: Mark = (i) => [...headMark(i), ...baseShape(i)];

const row = (
  mark: Mark,
  color: (i: number) => string = (i) => PLAYER_COLORS[i]!,
): THREE.BufferGeometry => {
  const parts = PLAYER_COLORS.flatMap((_, i) => {
    const x = ((i % 3) - 1) * 0.8;
    const z = (Math.floor(i / 3) - 0.5) * 0.98;
    return [explorer(color(i)), ...mark(i)].map((g) => place(g, x, 0, z));
  });
  return merge(parts).scale(0.88, 0.88, 0.88);
};

export const PLAYER_VARIANTS = [
  { name: '現況：只有顏色', build: () => row(NONE) },
  { name: 'A 頭頂形狀', build: () => row(headMark) },
  { name: 'B 底座形狀', build: () => row(baseShape) },
  { name: 'C 背旗點數', build: () => row(flagMark) },
  { name: 'D 頭頂＋底座', build: () => row(both) },
] as const;
