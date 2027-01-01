/**
 * 怪獸造型方案（原創的紫色帆背怪，以脊龍為底）。
 * 身體用 `loft.ts` 沿一條脊線疊出來：頭、頸、身、尾巴是同一條線，粗細平滑變化；
 * 背上的帆沿著同一條線漸漸升高再漸漸降低，一路延伸到尾巴；四肢從身體裡長出來。
 * 選定之後，`pieces.ts` 的 `KAIJU_CHOSEN` 指向被選中的那一種，其餘方案刪掉。
 */
import type * as THREE from 'three';
import { card, ellipse, merge, place, type Point } from '../paper/cut';
import { PALETTE } from '../paper/palette';
import { onWater, type RingFit } from '../paper/seaBodies';
import { paperKaiju } from './kaijuPaper';
import { Spine, bellyOf, slicesOf, surfaceZ, type Sample, type Station } from './loft';

export const KAIJU_DESIGNS = ['paper', 'stand', 'chibi'] as const;
export type KaijuDesign = (typeof KAIJU_DESIGNS)[number];

const COLOR = {
  body: '#341e60',
  bodyLight: '#4d2d8a',
  far: '#281649',
  farLight: '#3a2268',
  belly: ['#7c47b8', '#9467cc', '#a87fd8'],
  sail: ['#8a5fcc', '#a984dc', '#c7aeea', '#e6d9f6'],
  rib: '#7b52bd',
  claw: '#f3ead2',
  mouth: '#5a1634',
  brow: '#1d0f38',
} as const;

/** 身體每層紙的厚度（臉上的貼紙要對齊這個高度） */
const STEP = 0.04;
const LIMB_STEP = 0.035;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// ───────────── 帆 ─────────────

export interface SailSpec {
  /** 帆從哪一站開始長高、到哪一站收掉（站點編號） */
  readonly from: number;
  readonly to: number;
  readonly peak: number;
  /** 最高點在 from→to 之間的位置（0~1） */
  readonly peakAt: number;
  /** 尾巴上一路延伸的低矮背鰭高度 */
  readonly fin: number;
  /** 帆緣的鋸齒數（每一站幾個） */
  readonly teeth: number;
}

/** 帆在某一站的高度：漸漸高起、漸漸低下，尾巴上留一道低低的背鰭 */
export function sailHeight(spec: SailSpec, index: number): number {
  const s = clamp((index - spec.from) / (spec.to - spec.from), 0, 1);
  const shape = Math.log(0.5) / Math.log(spec.peakAt);
  const bump = Math.sin(Math.PI * Math.pow(s, shape)) ** 1.5;
  const fin =
    spec.fin *
    smoothstep(0.2, spec.from, index) *
    (1 - smoothstep(spec.to - 0.6, spec.to + 0.3, index));
  return fin + spec.peak * bump;
}

const SAIL_SCALE = [1, 0.8, 0.6, 0.4];

function sailOf(spine: Spine, spec: SailSpec): THREE.BufferGeometry[] {
  const run = spine.samples(130).filter((s) => s.index >= 0.25 && s.index <= spec.to + 0.35);
  const heights = run.map((s) => sailHeight(spec, s.index));
  const outline = (k: number): Point[] => {
    const rim = run.map((s, i): Point => {
      const tooth = Math.abs(((s.index * spec.teeth) % 1) - 0.5) * 2;
      const saw = k === 0 ? tooth * Math.min(1, heights[i]! * 5) * 0.04 : 0;
      const top = s.r + heights[i]! * SAIL_SCALE[k]! + saw;
      return [s.x + s.nx * top, s.y + s.ny * top];
    });
    const base = run.map((s): Point => [s.x + s.nx * s.r * 0.5, s.y + s.ny * s.r * 0.5]);
    return [...rim, ...base.reverse()];
  };
  const layers = SAIL_SCALE.flatMap((_, k) => {
    const color = COLOR.sail[k]!;
    if (k === 0) return [card(outline(0), color, 0.035)];
    const z = 0.0235 + (k - 1) * 0.012;
    return [-z, z].map((side) => place(card(outline(k), color, 0.012), 0, 0, side));
  });
  // 骨條：從背脊放射到帆緣
  const ribs: THREE.BufferGeometry[] = [];
  for (let index = spec.from + 0.35; index < spec.to - 0.1; index += 0.5) {
    const s = spine.at(index);
    const h = sailHeight(spec, index);
    if (h < 0.18) continue;
    const root = s.r * 0.92;
    const tip = s.r + h * 0.93;
    const w = 0.013;
    const point = (along: number, width: number): Point => [
      s.x + s.nx * along + s.tx * width,
      s.y + s.ny * along + s.ty * width,
    ];
    const points = [point(root, -w), point(tip, -w * 0.45), point(tip, w * 0.45), point(root, w)];
    for (const side of [-0.056, 0.056]) ribs.push(place(card(points, COLOR.rib, 0.01), 0, 0, side));
  }
  return [...layers, ...ribs];
}

// ───────────── 臉 ─────────────

export interface FaceSpec {
  /** 眼睛在哪一站 */
  readonly eye: number;
  /** 嘴巴從哪一站到哪一站 */
  readonly mouth: readonly [number, number];
}

const along = (s: Sample, forward: number, up: number): Point => [
  s.x + s.tx * forward + s.nx * up,
  s.y + s.ty * forward + s.ny * up,
];

function faceOf(spine: Spine, face: FaceSpec): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const both = (make: (z: number) => THREE.BufferGeometry, z: number) => {
    out.push(make(z), make(-z));
  };
  // 眼睛：奶油色眼白、黑瞳孔、斜斜的眉
  const eye = spine.at(face.eye);
  const lift = 0.34;
  const e = eye.r * 0.36;
  const eyeZ = surfaceZ(eye, lift, STEP);
  const [cx, cy] = along(eye, 0, eye.r * lift);
  const [px, py] = along(eye, e * 0.28, eye.r * lift);
  both((z) => place(card(ellipse(cx, cy, e, e, 14), PALETTE.cream, 0.03), 0, 0, z), eyeZ);
  both(
    (z) => place(card(ellipse(px, py, e * 0.52, e * 0.52, 10), PALETTE.ink, 0.03), 0, 0, z),
    eyeZ + 0.005,
  );
  const up = eye.r * lift;
  const brow = [
    along(eye, -e * 1.35, up + e * 1.05),
    along(eye, e * 1.5, up + e * 0.5),
    along(eye, e * 1.5, up + e * 0.85),
    along(eye, -e * 1.35, up + e * 1.5),
  ];
  both((z) => place(card(brow, COLOR.brow, 0.03), 0, 0, z), eyeZ + 0.003);

  // 嘴：後面合著、往前張開的一個楔形，上下各一排牙
  const [from, to] = face.mouth;
  const N = 7;
  const upperOff = -0.2;
  const sample = (f: number) => spine.at(from + (to - from) * f);
  const upper = Array.from({ length: N + 1 }, (_, i) => {
    const s = sample(i / N);
    return along(s, 0, s.r * upperOff);
  });
  const lower = Array.from({ length: N + 1 }, (_, i) => {
    const f = i / N;
    const s = sample(f);
    return along(s, 0, s.r * (upperOff - 0.5 * Math.pow(f, 1.3)));
  });
  const mouthZ = surfaceZ(sample(0.5), upperOff, STEP);
  both((z) => place(card([...upper, ...lower.reverse()], COLOR.mouth, 0.03), 0, 0, z), mouthZ);
  const tooth = (s: Sample, offset: number, pointing: 1 | -1): Point[] => {
    const w = s.r * 0.3;
    const h = s.r * 0.46;
    return [
      along(s, -w / 2, s.r * offset),
      along(s, w / 2, s.r * offset),
      along(s, 0, s.r * offset + pointing * h),
    ];
  };
  for (const f of [0.3, 0.5, 0.7, 0.9]) {
    const s = sample(f);
    both((z) => place(card(tooth(s, upperOff, -1), COLOR.claw, 0.03), 0, 0, z), mouthZ + 0.006);
  }
  for (const f of [0.4, 0.6, 0.8]) {
    const s = sample(f);
    const offset = upperOff - 0.5 * Math.pow(f, 1.3);
    both((z) => place(card(tooth(s, offset, 1), COLOR.claw, 0.03), 0, 0, z), mouthZ + 0.006);
  }
  return out;
}

// ───────────── 四肢 ─────────────

/** 後腿：大腿埋在身體裡，往下漸細到腳踝，再順著腳掌伸向前方（同一條脊線，沒有關節縫） */
const legAt = (x: number, hipY: number, thigh: number): Station[] => [
  { x, y: hipY, r: thigh, d: 0.11 },
  { x: x + 0.03, y: hipY * 0.58, r: thigh * 0.8, d: 0.1 },
  { x: x + 0.04, y: hipY * 0.3, r: thigh * 0.58, d: 0.1 },
  { x: x + 0.16, y: 0.075, r: 0.075, d: 0.105 },
  { x: x + 0.36, y: 0.04, r: 0.035, d: 0.06 },
];

/** 前臂：肩膀埋在胸口，斜斜往前下方 */
const armAt = (x: number, y: number, size: number): Station[] => [
  { x, y, r: 0.09 * size, d: 0.06 },
  { x: x + 0.12, y: y - 0.14, r: 0.062 * size, d: 0.05 },
  { x: x + 0.26, y: y - 0.25, r: 0.05 * size, d: 0.05 },
];

/** 一排三根爪子，沿著 z 排開 */
function claws(x: number, y: number, angle: number, length: number, zc: number, spread: number) {
  const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
  const [px, py] = [-dy, dx];
  const w = length * 0.34;
  return [-1, 0, 1].map((k) =>
    place(
      card(
        [
          [x + px * w, y + py * w],
          [x - px * w, y - py * w],
          [x + dx * length, y + dy * length],
        ],
        COLOR.claw,
        0.03,
      ),
      0,
      0,
      zc + k * spread,
    ),
  );
}

function limbOf(
  stations: readonly Station[],
  zc: number,
  colors: readonly [string, string],
  clawsAt: { angle: number; length: number; spread: number },
): THREE.BufferGeometry[] {
  const spine = new Spine(stations);
  const tip = stations[stations.length - 1]!;
  return [
    ...slicesOf(spine, { step: LIMB_STEP, zc, colors, count: 40 }),
    ...claws(tip.x - 0.005, tip.y, clawsAt.angle, clawsAt.length, zc, clawsAt.spread),
  ];
}

// ───────────── 組起來 ─────────────

interface KaijuSpec {
  /** 脊線：尾巴尖 → 身體 → 吻尖，朝 +x（臉朝右） */
  readonly body: readonly Station[];
  readonly sail: SailSpec;
  readonly belly: readonly [number, number];
  readonly leg: readonly Station[];
  readonly legZ: number;
  /** 遠側的腿往前挪多少，兩腳才不會疊在一起 */
  readonly farShift: number;
  readonly arm: readonly Station[];
  readonly armZ: number;
  readonly face: FaceSpec;
  readonly ring: RingFit;
  readonly lean: number;
}

function build(spec: KaijuSpec): { figure: THREE.BufferGeometry; ring: RingFit; lean: number } {
  const spine = new Spine(spec.body);
  const shiftedFar = spec.leg.map((s) => ({ ...s, x: s.x + spec.farShift }));
  const farArm = spec.arm.map((s) => ({ ...s, x: s.x + 0.04 }));
  const nearColors = [COLOR.body, COLOR.bodyLight] as const;
  const farColors = [COLOR.far, COLOR.farLight] as const;
  const figure = merge([
    // 身體：頭、頸、身、尾巴一條脊線
    ...slicesOf(spine, { step: STEP, colors: nearColors }),
    ...bellyOf(spine, {
      step: STEP,
      from: spec.belly[0],
      to: spec.belly[1],
      width: 0.52,
      band: 0.15,
      colors: COLOR.belly,
    }),
    ...sailOf(spine, spec.sail),
    ...faceOf(spine, spec.face),
    // 腿與手臂：遠側的深一點
    ...limbOf(shiftedFar, -spec.legZ, farColors, { angle: -0.12, length: 0.1, spread: 0.045 }),
    ...limbOf(farArm, -spec.armZ, farColors, { angle: -1.05, length: 0.09, spread: 0.03 }),
    ...limbOf(spec.leg, spec.legZ, nearColors, { angle: -0.12, length: 0.1, spread: 0.045 }),
    ...limbOf(spec.arm, spec.armZ, nearColors, { angle: -1.05, length: 0.09, spread: 0.03 }),
  ]);
  return { figure, ring: spec.ring, lean: spec.lean };
}

const SPECS: Record<Exclude<KaijuDesign, 'paper'>, KaijuSpec> = {
  // 穩站：最貼近參考圖，圓滾滾的身體、頭接在身體前上方，尾巴從臀部平順地往後、尾尖微微上翹
  stand: {
    body: [
      { x: -1.55, y: 0.6, r: 0.01, d: 0.01 },
      { x: -1.25, y: 0.5, r: 0.055, d: 0.05 },
      { x: -0.95, y: 0.44, r: 0.11, d: 0.09 },
      { x: -0.62, y: 0.44, r: 0.19, d: 0.14 },
      { x: -0.28, y: 0.52, r: 0.32, d: 0.19 },
      { x: 0.06, y: 0.66, r: 0.42, d: 0.22 },
      { x: 0.38, y: 0.82, r: 0.33, d: 0.2 },
      { x: 0.62, y: 1.02, r: 0.22, d: 0.17 },
      { x: 0.86, y: 1.06, r: 0.17, d: 0.155 },
      { x: 1.06, y: 1.02, r: 0.095, d: 0.12 },
      { x: 1.17, y: 0.97, r: 0.015, d: 0.03 },
    ],
    sail: { from: 2, to: 7.4, peak: 0.78, peakAt: 0.55, fin: 0.07, teeth: 2.2 },
    belly: [0.8, 7.2],
    leg: legAt(-0.1, 0.44, 0.2),
    legZ: 0.16,
    farShift: 0.17,
    arm: armAt(0.36, 0.76, 1),
    armZ: 0.2,
    face: { eye: 8.1, mouth: [8, 9.55] },
    ring: { rx: 0.82, rz: 0.5, dx: 0.12, dz: 0.04 },
    lean: 0.3,
  },
  // Q 版矮胖：大頭、圓肚子、短短的尾巴往上翹
  chibi: {
    body: [
      { x: -1.15, y: 0.62, r: 0.012, d: 0.012 },
      { x: -0.92, y: 0.57, r: 0.06, d: 0.05 },
      { x: -0.62, y: 0.52, r: 0.15, d: 0.11 },
      { x: -0.28, y: 0.52, r: 0.3, d: 0.19 },
      { x: 0.05, y: 0.66, r: 0.42, d: 0.24 },
      { x: 0.38, y: 0.84, r: 0.33, d: 0.22 },
      { x: 0.62, y: 1.02, r: 0.27, d: 0.2 },
      { x: 0.86, y: 1.04, r: 0.23, d: 0.19 },
      { x: 1.08, y: 1.0, r: 0.13, d: 0.14 },
      { x: 1.2, y: 0.96, r: 0.02, d: 0.04 },
    ],
    sail: { from: 1.4, to: 6.2, peak: 0.72, peakAt: 0.55, fin: 0.08, teeth: 2 },
    belly: [0.8, 6.2],
    leg: legAt(-0.08, 0.4, 0.2),
    legZ: 0.17,
    farShift: 0.15,
    arm: armAt(0.4, 0.78, 1.1),
    armZ: 0.22,
    face: { eye: 7.1, mouth: [7, 8.5] },
    ring: { rx: 0.78, rz: 0.5, dx: 0.1, dz: 0.04 },
    lean: 0.3,
  },
};

/** 供測試檢查脊線、帆與四肢的接合 */
export const kaijuSpec = (design: Exclude<KaijuDesign, 'paper'>): KaijuSpec => SPECS[design];

/** 怪獸：朝 +x 的側面（原點在腳下的水面），腳下墊和海蛇、鯊魚同一套水紋圈 */
/** depth：所在海格的深淺（0 登陸格、1 海中央）；只有紙雕版會依水深調整露出多少 */
export function kaijuDesign(design: KaijuDesign, depth = 0): THREE.BufferGeometry {
  const { figure, ring, lean } = design === 'paper' ? paperKaiju(depth) : build(SPECS[design]);
  // 紙雕版站在海裡，水面以下整個切掉；立體疊層方案照舊
  return onWater(figure, ring, lean, design === 'paper');
}
