/**
 * 海裡的三種生物：鯊魚、鯨魚、海蛇。依使用者給的參考圖重做，都是完整的身體（頭、身、尾），朝 +x。
 * 座標是在放大 4 倍的參考圖上描的像素，再依參考線把水面移到 y=0：水面以上的露出來，
 * 水面以下被不透明的海面擋住；離開水面（躍出）時 `dry` 拿掉腳下的水紋圈。
 * 躍出水面、纏繞時再用 Bend 把整隻彎起來。
 */
import type * as THREE from 'three';
import { addBend, bendGeometry, densify, type Bend } from './bend';
import { clipBelow } from './clip';
import { card as rawCard, ellipse, merge, withWater, type Point } from './cut';
import { PALETTE } from './palette';
import { ribbon, ripple } from './pieces';

type Px = readonly [number, number];

/** 外框先切短，彎起來、上水下色才順 */
const card = (points: readonly Point[], color: string, thickness: number) =>
  rawCard(densify(points, 0.1), color, thickness);
/** 貼在紙片上的彩色線條：比底紙厚一點，切邊同色才不會發黑 */
const line = (
  path: readonly Point[],
  width: number,
  end: number,
  color: string,
  thickness: number,
) => rawCard(densify(ribbon(path, width, end), 0.1), color, thickness, color);

/** 貼在紙片上的彩色細條（身體紙片已經有同色切邊） */
const stripe = (points: readonly Point[], color: string, thickness: number) =>
  rawCard(densify(points, 0.1), color, thickness, color);

/** 整個生物往後仰了一點，才看得到紙片的正面 */
export function leanBack(figure: THREE.BufferGeometry, angle = 0.42): THREE.BufferGeometry {
  figure.rotateX(-angle);
  figure.translate(0, 0, 0.1);
  return figure;
}

/** Catmull-Rom：把折線抹順，身體彎曲才不會一節一節 */
function smooth(points: readonly Point[], per = 5): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)]!;
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p3 = points[Math.min(points.length - 1, i + 2)]!;
    for (let k = 0; k < per; k++) {
      const t = k / per;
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

/** 姿勢；dry 是整隻離開水面（躍出），這時腳下不墊水紋圈 */
export interface Dress extends Bend {
  readonly dry?: boolean;
  /** 再往水裡沉多少（和 raise 相反）：游動時只露出背 */
  readonly sink?: number;
  /** 尾巴上下拍：正的往上，越靠尾端幅度越大 */
  readonly flap?: number;
}

/** 以尾柄為軸，把尾端往上或往下推；身體其餘部分不動 */
function flapTail(figure: THREE.BufferGeometry, flap: number, hinge: number, reach: number) {
  const position = figure.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    const w = Math.min(1, Math.max(0, (hinge - position.getX(i)) / reach));
    position.setY(i, position.getY(i) + flap * w ** 1.5);
  }
  position.needsUpdate = true;
  figure.computeVertexNormals();
}

/**
 * 水面上下的比例照參考線：raise 是把身體往上抬多少（等於把水面往下移），
 * 彎好、縮到合適大小，平常在腳下接上水面的紙紋圈（水面不跟著彎，不透明，擋住水下的身體）。
 */
/** 水紋圈的橢圓半徑與圓心偏移（模型座標，+x 是游的方向、+z 朝鏡頭） */
export interface RingFit {
  readonly rx: number;
  readonly rz: number;
  readonly dx: number;
  readonly dz: number;
}
export const ringOf = ({ rx, rz, dx, dz }: RingFit) => ripple(rx, rz).translate(dx, 0, dz);
export const SHARK_RING: RingFit = { rx: 0.66, rz: 0.32, dx: -0.18, dz: 0.07 };
export const WHALE_RING: RingFit = { rx: 1.02, rz: 0.42, dx: 0.24, dz: 0.07 };
export const SERPENT_RING: RingFit = { rx: 0.93, rz: 0.42, dx: -0.14, dz: 0.08 };

/** 把一個自畫的生物放進水裡：往後仰、腳下墊水紋圈（和海蛇、鯊魚、鯨魚完全同一套） */
export function onWater(
  figure: THREE.BufferGeometry,
  ring: RingFit,
  lean = 0.42,
  /** 水面以下的身體整個切掉（站在深水裡：只有一部分露出水面） */
  cutBelow = false,
): THREE.BufferGeometry {
  const leaned = leanBack(figure, lean);
  return withWater(cutBelow ? clipBelow(leaned) : leaned, ringOf(ring));
}

function finish(
  figure: THREE.BufferGeometry,
  { dry, sink = 0, flap = 0, ...bend }: Dress,
  size: number,
  water: THREE.BufferGeometry,
  center: number,
  raise: number,
  hinge = 0,
): THREE.BufferGeometry {
  if (flap) flapTail(figure, flap, hinge, 1.3);
  figure.translate(0, raise - sink, 0);
  bendGeometry(figure, bend);
  figure.translate(-center, 0, 0);
  figure.scale(size, size, size);
  return withWater(leanBack(figure), dry ? null : water);
}

// ───────────────────────── 鯊魚 ─────────────────────────

const SH = { x0: 480, y0: 235, s: 200 };
const sh = ([x, y]: Px): Point => [(x - SH.x0) / SH.s, (SH.y0 - y) / SH.s];
const shapeOf = (px: readonly Px[]) => px.map(sh);

/** 參考圖就是躍出水面的樣子：頭探出水面、身體彎成新月，所以平常的姿勢不再額外彎 */
export const SHARK_REST: Dress = { arch: 0, pivot: 0, pitch: 0, lift: 0 };
const SHARK_SIZE = 0.62;
/** 身體的中心（水平方向） */
const SHARK_CENTER = 0.1;

/** 上唇：從吻端 (588,122) 到嘴角 (452,212)，中段往頭裡內凹 */
const MOUTH_CURVE = 10;
function mouthLip(t: number): Px {
  const [ax, ay, bx, by] = [588, 122, 452, 212];
  const [dx, dy] = [bx - ax, by - ay];
  const len = Math.hypot(dx, dy);
  const bow = 4 * MOUTH_CURVE * t * (1 - t);
  return [ax + dx * t + (-dy / len) * bow, ay + dy * t + (dx / len) * bow];
}
const lipArc = (n = 8): Px[] => Array.from({ length: n + 1 }, (_, i) => mouthLip(i / n));
/** 嘴前緣：紅色內側的邊，中段也往內凹 */
const FRONT_DENT = MOUTH_CURVE * 0.8;
/** 嘴唇的厚度（外緣到紅色內緣的水平距離） */
const MOUTH_LIP = 9;
const mouthFront = (): Px[] => [
  [584, 128],
  [578 - FRONT_DENT * 0.4, 160],
  [574 - FRONT_DENT, 196],
  [578, 236],
];

/** bite 是下顎往上合的程度：0 張最開，0.62 合起來 */
export function shark(
  bite = 0,
  pose: Dress = SHARK_REST,
  ring: RingFit = SHARK_RING,
): THREE.BufferGeometry {
  const gape = Math.max(0, 1 - bite / 0.62); // 1 全開、0 合起來
  const lip = (t: number): Px => mouthLip(t);
  const upperTeeth: Point[][] = Array.from({ length: 4 }, (_, i) => {
    const a = sh(lip(i / 4));
    const b = sh(lip((i + 1) / 4));
    const m = sh(lip((i + 0.5) / 4));
    return [a, [m[0] + 0.045, m[1] - 0.085], b];
  });
  const lowerTeeth: Point[][] = Array.from({ length: 4 }, (_, i) => {
    const x = 472 + i * 27;
    return [sh([x, 233]), sh([x + 13, 233 - 24 * gape - 6]), sh([x + 27, 233])];
  });
  const parts: THREE.BufferGeometry[] = [
    // 遠側的胸鰭（灰色，從肚子內側斜斜往右下伸出）
    card(
      shapeOf([
        [517, 342],
        [543, 352],
        [575, 378],
        [591, 437],
        [549, 412],
        [505, 401],
      ]),
      PALETTE.sharkFinDark,
      0.07,
    ),
    // 尾鰭
    card(
      shapeOf([
        [610, 585],
        [645, 560],
        [740, 470],
        [808, 397],
        [790, 470],
        [717, 556],
        [745, 640],
        [755, 712],
        [670, 640],
      ]),
      PALETTE.sharkFin,
      0.08,
    ),
    line(
      shapeOf([
        [648, 562],
        [730, 478],
        [804, 400],
      ]),
      0.04,
      0.012,
      PALETTE.sharkSheen,
      0.09,
    ),
    // 尾柄旁的小鰭
    card(
      shapeOf([
        [535, 497],
        [598, 490],
        [560, 522],
      ]),
      PALETTE.sharkFinDark,
      0.07,
    ),
    card(
      shapeOf([
        [528, 585],
        [568, 578],
        [578, 622],
      ]),
      PALETTE.sharkFinDark,
      0.07,
    ),
    // 彎成新月形的身體（背在外側）
    card(
      shapeOf([
        [332, 236],
        [300, 300],
        [292, 385],
        [318, 445],
        [380, 510],
        [465, 558],
        [560, 582],
        [652, 570],
        [560, 538],
        [505, 488],
        [490, 430],
        [500, 372],
        [542, 312],
        [588, 262],
        [598, 238],
      ]),
      PALETTE.shark,
      0.11,
    ),
    // 灰白肚子，沿著新月的內側
    card(
      shapeOf([
        [395, 245],
        [590, 250],
        [540, 310],
        [497, 378],
        [500, 442],
        [548, 505],
        [652, 568],
        [560, 575],
        [472, 552],
        [415, 498],
        [392, 420],
        [388, 320],
      ]),
      PALETTE.sharkBelly,
      0.115,
    ),
    // 背鰭（橫在水面上，朝左）
    card(
      shapeOf([
        [190, 184],
        [356, 210],
        [300, 292],
        [262, 240],
      ]),
      PALETTE.sharkBack,
      0.085,
    ),
    line(
      shapeOf([
        [196, 186],
        [270, 198],
        [352, 210],
      ]),
      0.035,
      0.015,
      PALETTE.sharkSheen,
      0.095,
    ),
    // 近側的大胸鰭：根在綠背和灰白肚子的交界（鰓的下方），往左下方掠；內側是灰白色
    card(
      shapeOf([
        [231, 420],
        [315, 367],
        [374, 338],
        [391, 350],
        [345, 396],
        [325, 411],
        [286, 413],
      ]),
      PALETTE.sharkBelly,
      0.122,
    ),
    card(
      shapeOf([
        [179, 446],
        [244, 376],
        [322, 328],
        [400, 314],
        [374, 338],
        [315, 367],
        [231, 420],
      ]),
      PALETTE.sharkFin,
      0.126,
    ),
    line(
      shapeOf([
        [186, 440],
        [248, 380],
        [322, 331],
        [392, 317],
      ]),
      0.035,
      0.015,
      PALETTE.sharkSheen,
      0.13,
    ),
    // 嘴裡面
    card(
      shapeOf([...lipArc().reverse(), ...mouthFront().slice(1), [455, 236]]),
      PALETTE.sharkMouth,
      0.1,
    ),
    // 嘴巴前緣：一條薄薄的嘴唇，外緣跟著紅色內側一起內凹
    card(
      shapeOf([
        ...mouthFront(),
        ...mouthFront()
          .map(([x, y]): Px => [x + MOUTH_LIP, y])
          .reverse(),
      ]),
      PALETTE.sharkBack,
      0.105,
    ),
    // 頭：跟身體同一種綠，才不會在脖子處斷色
    card(
      shapeOf([
        [340, 238],
        [362, 208],
        [398, 176],
        [445, 142],
        [500, 108],
        [560, 95],
        [601, 91],
        ...lipArc(),
        [440, 236],
      ]),
      PALETTE.shark,
      0.12,
    ),
    line(
      shapeOf([
        [362, 208],
        [405, 172],
        [445, 146],
      ]),
      0.04,
      0.02,
      PALETTE.sharkSheen,
      0.13,
    ),
    line(
      shapeOf([
        [520, 106],
        [565, 98],
        [596, 93],
      ]),
      0.03,
      0.01,
      PALETTE.sharkSheen,
      0.13,
    ),
    // 牙齒
    ...upperTeeth.map((t) => card(t, PALETTE.cream, 0.13)),
    ...lowerTeeth.map((t) => card(t, PALETTE.cream, 0.13)),
    // 眼睛和眉毛
    card(ellipse(...sh([492, 143]), 0.11, 0.11, 12), PALETTE.cream, 0.14),
    card(ellipse(...sh([498, 147]), 0.055, 0.055, 10), PALETTE.ink, 0.15),
    card(
      shapeOf([
        [456, 102],
        [520, 122],
        [522, 138],
        [458, 118],
      ]),
      PALETTE.ink,
      0.15,
    ),
    // 鰓
    ...[0, 1, 2].map((i) =>
      card(
        shapeOf([
          [372 + i * 17, 250],
          [385 + i * 17, 252],
          [404 + i * 17, 292],
          [391 + i * 17, 290],
        ]),
        PALETTE.sharkBack,
        0.12,
      ),
    ),
  ];
  return finish(merge(parts), pose, SHARK_SIZE, ringOf(ring), SHARK_CENTER, 0.32);
}

/** 游動時只露出背鰭：朝 +x 游，鰭尖往後掠 */
const FIN_SIZE = 0.72;
export function sharkFin(): THREE.BufferGeometry {
  const lead: Point[] = smooth(
    [
      [0.36, -0.5],
      [0.34, -0.05],
      [0.22, 0.3],
      [0.05, 0.58],
      [-0.08, 0.7],
    ],
    4,
  );
  const trail: Point[] = smooth(
    [
      [-0.08, 0.7],
      [-0.1, 0.45],
      [-0.22, 0.2],
      [-0.38, 0.04],
      [-0.5, -0.08],
      [-0.52, -0.5],
    ],
    4,
  );
  const fin = card([...lead, ...trail.slice(1)], PALETTE.sharkBack, 0.08);
  const sheen = line(lead.slice(2), 0.035, 0.015, PALETTE.sharkSheen, 0.095);
  return finish(merge([fin, sheen]), { dry: false }, FIN_SIZE, ripple(0.5, 0.26), 0, 0);
}

// ───────────────────────── 鯨魚 ─────────────────────────

const WH = { x0: 500, y0: 272, s: 250 };
const wh = ([x, y]: Px): Point => [(x - WH.x0) / WH.s, (WH.y0 - y) / WH.s];
const whapeOf = (px: readonly Px[]) => px.map(wh);

/** 背貼著水面，整隻身體都在水下 */
export const WHALE_REST: Dress = { arch: 0, pivot: 0, pitch: 0, lift: 0 };
const WHALE_SIZE = 0.75;
const WHALE_CENTER = -0.3;

// 胸鰭的形狀（兩側同一個形狀，只有大小和位置不同）
const FIN_FACE: readonly Px[] = [
  [441, 455],
  [497, 455],
  [453, 542],
  [400, 598],
  [334, 640],
  [293, 633],
  [330, 594],
  [375, 539],
  [416, 489],
];
const FIN_DARK: readonly Px[] = [
  [502, 451],
  [500, 467],
  [453, 549],
  [400, 605],
  [343, 642],
  [385, 646],
  [441, 603],
  [474, 547],
  [492, 482],
];
const FIN_SHEEN: readonly Px[] = [
  [457, 465],
  [425, 528],
  [367, 594],
];
const FIN_ROOT: Px = [470, 454];
/** 以鰭根為中心縮放，再把鰭根搬到 to */
const finAt = (pts: readonly Px[], scale: number, to: Px): Px[] =>
  pts.map(([x, y]): Px => [to[0] + (x - FIN_ROOT[0]) * scale, to[1] + (y - FIN_ROOT[1]) * scale]);

/** 噴水：base 是噴氣孔的位置 */
function spoutOf(spray = 1, base: Point = [0.25, 0.52]): THREE.BufferGeometry {
  const fountain = card(
    [
      [0.18, 0.52],
      [0.32, 0.52],
      [0.33, 0.77],
      [0.44, 0.88],
      [0.55, 0.87],
      [0.62, 0.74],
      [0.68, 0.91],
      [0.57, 1.03],
      [0.42, 1.03],
      [0.34, 0.95],
      [0.36, 1.07],
      [0.25, 1.19],
      [0.14, 1.07],
      [0.16, 0.95],
      [0.08, 1.03],
      [-0.07, 1.03],
      [-0.18, 0.91],
      [-0.12, 0.74],
      [-0.05, 0.87],
      [0.06, 0.88],
      [0.17, 0.77],
    ],
    PALETTE.finWhite,
    0.07,
  );
  // 水流線從噴氣孔往三個方向散開
  const flows = (
    [
      [
        [0.25, 0.55],
        [0.25, 0.85],
        [0.25, 1.15],
      ],
      [
        [0.27, 0.62],
        [0.31, 0.83],
        [0.43, 0.955],
        [0.56, 0.955],
        [0.625, 0.84],
      ],
      [
        [0.23, 0.62],
        [0.19, 0.83],
        [0.07, 0.955],
        [-0.06, 0.955],
        [-0.125, 0.84],
      ],
    ] as Point[][]
  ).map((path) => stripe(ribbon(path, 0.052, 0.022), PALETTE.whaleStripe, 0.086));
  const spout = merge([fountain, ...flows]);
  // 以噴氣孔為中心放大，遠看才認得出藍色線條
  spout
    .translate(-0.25, -0.52, 0)
    .scale(1.25 * (0.5 + spray / 2), 1.25 * spray, 1)
    .translate(0.25, 0.52, 0);
  return spout.translate(base[0] - 0.25, base[1] - 0.52, 0);
}

/** spray 是水柱噴出的大小，1 是平常的樣子 */
export function whale(
  spray = 1,
  pose: Dress = WHALE_REST,
  ring: RingFit = WHALE_RING,
): THREE.BufferGeometry {
  const pleats: Px[][] = [
    [
      [610, 415],
      [600, 470],
      [585, 532],
    ],
    [
      [645, 400],
      [640, 455],
      [630, 520],
    ],
    [
      [680, 385],
      [680, 440],
      [672, 505],
    ],
    [
      [715, 368],
      [722, 425],
      [712, 485],
    ],
    [
      [560, 440],
      [530, 480],
      [500, 505],
    ],
    [
      [500, 458],
      [470, 482],
      [440, 492],
    ],
  ];
  const parts: THREE.BufferGeometry[] = [
    // 尾柄、尾鰭和身體合成一塊：背貼著水面，尾巴往左上翹
    card(
      whapeOf([
        [748, 392],
        [738, 345],
        [700, 306],
        [645, 282],
        [560, 277],
        [470, 282],
        [400, 292],
        [350, 305],
        [300, 300],
        [262, 288],
        [246, 262],
        [228, 238],
        [205, 230],
        [190, 262],
        [155, 282],
        [92, 283],
        [120, 302],
        [200, 308],
        [250, 330],
        [300, 372],
        [325, 430],
        [385, 470],
        [470, 512],
        [560, 548],
        [640, 545],
        [700, 520],
        [735, 470],
      ]),
      PALETTE.whale,
      0.2,
    ),
    // 白色喉腹褶
    card(
      whapeOf([
        [325, 430],
        [395, 455],
        [480, 462],
        [560, 430],
        [640, 388],
        [742, 345],
        [748, 392],
        [738, 460],
        [700, 520],
        [640, 545],
        [560, 548],
        [490, 515],
        [400, 478],
      ]),
      PALETTE.whaleBelly,
      0.215,
    ),
    ...pleats.map((p) => line(smooth(p.map(wh), 4), 0.028, 0.02, PALETTE.whalePleat, 0.222)),
    // 遠側的胸鰭：同一個形狀、縮小，只在肚子下露一截
    card(whapeOf(finAt(FIN_FACE, 0.55, [612, 506])), PALETTE.whaleFlipperDark, 0.1),
    // 近側的胸鰭：根在藍背和白肚子的交界、身體中間偏後，往後下方掠成一片修長的葉形
    card(whapeOf(finAt(FIN_DARK, 0.72, FIN_ROOT)), PALETTE.whaleFlipperDark, 0.222),
    card(whapeOf(finAt(FIN_FACE, 0.72, FIN_ROOT)), PALETTE.whaleFlipper, 0.23),
    line(whapeOf(finAt(FIN_SHEEN, 0.72, FIN_ROOT)), 0.03, 0.015, PALETTE.whaleFlipperSheen, 0.235),
    // 眼睛
    card(ellipse(...wh([574, 380]), 0.085, 0.085, 12), PALETTE.cream, 0.25),
    card(ellipse(...wh([579, 382]), 0.042, 0.042, 10), PALETTE.ink, 0.26),
    // 背上噴水；spray 是 0 就不噴（游動時）
    ...(spray > 0 ? [spoutOf(spray, wh([505, 270]))] : []),
  ];
  return finish(merge(parts), pose, WHALE_SIZE, ringOf(ring), WHALE_CENTER, 0.53, -0.35);
}

/** 鯨魚在海中游動：不噴水，水面比例照參考線（約四分之一露出），頭微低、尾鰭翹起並上下拍（flap） */
export const WHALE_CRUISE: Dress = { arch: 0, pivot: 0, pitch: -0.12, lift: 0, sink: 0 };
export const whaleCruise = (flap = 0) => whale(0, { ...WHALE_CRUISE, flap });

// ───────────────────────── 海蛇 ─────────────────────────

const SE = { x0: 600, y0: 215, s: 250 };
const se = ([x, y]: Px): Point => [(x - SE.x0) / SE.s, (SE.y0 - y) / SE.s];
const seapeOf = (px: readonly Px[]) => px.map(se);

export interface SerpentPose {
  /** 身體蠕動的相位；沒給就是靜止 */
  readonly wave?: number;
  /** 舌頭伸出多少，0 到 1 */
  readonly tongue?: number;
  /** 水平彎多緊（曲率）；纏繞時越來越大，沒給就是靜靜浮在水面 */
  readonly curl?: number;
  /** 整隻離開水面時不墊水紋圈 */
  readonly dry?: boolean;
  /** 水紋圈的大小與位置；樣張比較用 */
  readonly ring?: RingFit;
}

export const SERPENT_REST_CURL = 0;
export const SERPENT_SIZE = 0.66;
/** 身體的中心：彎的時候繞著這裡，圓心就在它的 +z 側 */
const SERPENT_PIVOT = -0.9;
/** 參考線：水面在身體下緣上面一點，背上的隆起大半露出水面 */
const SERPENT_RAISE = 0.62;

export function serpent({
  wave,
  tongue = 0,
  curl = SERPENT_REST_CURL,
  dry = false,
  ring = SERPENT_RING,
}: SerpentPose = {}): THREE.BufferGeometry {
  const centre = smooth(
    seapeOf([
      [590, 175],
      [585, 260],
      [580, 340],
      [560, 395],
      [520, 408],
      [485, 388],
      [470, 352],
      [440, 330],
      [405, 345],
      [390, 390],
      [370, 402],
      [340, 362],
      [305, 335],
      [268, 350],
      [250, 395],
      [225, 412],
      [190, 388],
      [150, 372],
    ]),
    5,
  );
  const thick = 0.23;
  // 身體：一條粗粗的帶子，頭那端稍微細一點，尾端收尖
  const widths = centre.map(
    (_, i) =>
      thick *
      (i < 8 ? 1 : 1 - 0.55 * Math.max(0, (i - centre.length * 0.7) / (centre.length * 0.3))),
  );
  const left: Point[] = [];
  const right: Point[] = [];
  centre.forEach(([x, y], i) => {
    const a = centre[Math.max(0, i - 1)]!;
    const b = centre[Math.min(centre.length - 1, i + 1)]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [nx, ny] = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
    left.push([x + (nx * widths[i]!) / 2, y + (ny * widths[i]!) / 2]);
    right.push([x - (nx * widths[i]!) / 2, y - (ny * widths[i]!) / 2]);
  });
  /** 背上的尖刺：白底、紅線 */
  const spike = (tip: Px, base: Px, half: number): THREE.BufferGeometry[] => {
    const [t, b] = [se(tip), se(base)];
    const [dx, dy] = [t[0] - b[0], t[1] - b[1]];
    const len = Math.hypot(dx, dy) || 1;
    const [nx, ny] = [-dy / len, dx / len];
    const a: Point = [b[0] + nx * half, b[1] + ny * half];
    const c: Point = [b[0] - nx * half, b[1] - ny * half];
    return [
      card([a, t, c], PALETTE.finWhite, 0.09),
      card(
        [
          [b[0] + nx * half * 0.5, b[1] + ny * half * 0.5],
          t,
          [b[0] - nx * half * 0.5, b[1] - ny * half * 0.5],
        ],
        PALETTE.serpentStripe,
        0.1,
      ),
    ];
  };
  const spikes = (
    [
      [
        [257, 285],
        [262, 336],
      ],
      [
        [300, 262],
        [300, 325],
      ],
      [
        [352, 283],
        [335, 338],
      ],
      [
        [380, 290],
        [385, 340],
      ],
      [
        [437, 262],
        [437, 325],
      ],
      [
        [500, 285],
        [482, 340],
      ],
    ] as const
  ).flatMap(([t, b]) => spike(t, b, 0.09));
  // 尾鰭：白底紅線的扇形
  const fanTips: Px[] = [
    [105, 286],
    [60, 330],
    [40, 362],
    [70, 420],
    [130, 437],
  ];
  const fan = card(seapeOf([[165, 372], ...fanTips]), PALETTE.finWhite, 0.08);
  const fanRays = fanTips.map((t) =>
    line([se([160, 374]), se(t)], 0.05, 0.02, PALETTE.serpentStripe, 0.09),
  );
  // 頭、脖子後面的扇形頭冠、分岔的舌頭
  const crestTips: Px[] = [
    [502, 100],
    [478, 160],
    [478, 205],
    [530, 235],
  ];
  const crest = card(
    seapeOf([[573, 128], [530, 104], ...crestTips, [573, 240]]),
    PALETTE.finWhite,
    0.07,
  );
  const crestRays = crestTips
    .slice(0, 3)
    .map((t) => line([se([572, 180]), se(t)], 0.05, 0.02, PALETTE.serpentStripe, 0.08));
  // 頭跟身體同一種紅，才不會在脖子處斷色
  const head = card(
    seapeOf([
      [548, 142],
      [578, 112],
      [586, 100],
      [600, 105],
      [612, 128],
      [675, 152],
      [692, 168],
      [662, 190],
      [612, 196],
      [590, 214],
      [560, 214],
    ]),
    PALETTE.serpent,
    0.12,
  );
  const tongueParts =
    tongue > 0
      ? [
          card(
            seapeOf([
              [682, 160],
              [740, 162],
              [774, 142],
              [760, 168],
              [776, 192],
              [736, 174],
              [682, 172],
            ]),
            PALETTE.serpentStripe,
            0.07,
          ),
        ]
      : [];
  const eye = [
    card(ellipse(...se([630, 152]), 0.06, 0.06, 12), PALETTE.serpentEye, 0.14),
    card(ellipse(...se([633, 154]), 0.03, 0.03, 8), PALETTE.ink, 0.15),
  ];
  const extras: THREE.BufferGeometry[] = [];
  // 脖子前緣一格一格的白色腹帶：沿著身體前緣、不超出身體
  const neckEnd = se([590, 352])[1];
  for (let i = 2; i + 2 < centre.length && centre[i]![1] > neckEnd; i += 2) {
    const inner = (k: number): Point => [
      left[k]![0] + (right[k]![0] - left[k]![0]) * 0.4,
      left[k]![1] + (right[k]![1] - left[k]![1]) * 0.4,
    ];
    extras.push(stripe([left[i]!, left[i + 1]!, inner(i + 1), inner(i)], PALETTE.cream, 0.109));
  }
  // 頭上兩支角
  extras.push(
    card([se([578, 114]), se([584, 66]), se([600, 108])], PALETTE.serpent, 0.125),
    card([se([602, 108]), se([626, 74]), se([620, 134])], PALETTE.serpent, 0.125),
    // 鼻孔和眉
    card(ellipse(...se([676, 160]), 0.022, 0.022, 8), PALETTE.ink, 0.14),
    stripe([se([606, 138]), se([650, 126]), se([652, 136]), se([608, 148])], '#6c1523', 0.135),
  );
  // 身上的暗紋（隔一段一道）和背上的亮邊
  for (let i = 4; i < centre.length - 8; i += 7) {
    if (centre[i]![1] > neckEnd) continue; // 脖子上是白色腹帶
    extras.push(stripe([left[i]!, left[i + 2]!, right[i + 2]!, right[i]!], '#7c1b29', 0.104));
  }
  extras.push(line(left.slice(0, -6), 0.03, 0.015, '#c24457', 0.113));
  // 尾巴上的小刺
  for (const [t, b] of [
    [
      [158, 338],
      [165, 372],
    ],
    [
      [196, 352],
      [198, 386],
    ],
    [
      [232, 372],
      [228, 404],
    ],
  ] as const) {
    extras.push(...spike(t, b, 0.06));
  }
  const figure = merge([
    ...extras,
    crest,
    ...crestRays,
    ...spikes,
    card([...left, ...right.reverse()], PALETTE.serpent, 0.1),
    fan,
    ...fanRays,
    head,
    ...tongueParts,
    ...eye,
  ]);
  // 身體蠕動：沿著身體一路起伏，頭那一端不動
  if (wave !== undefined) {
    const position = figure.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i);
      const sway = Math.min(1, Math.max(0, (0.15 - x) / 1.2));
      position.setY(i, position.getY(i) + Math.sin(wave - x * 3.4) * 0.07 * sway);
    }
  }
  figure.translate(0, SERPENT_RAISE, 0);
  bendGeometry(figure, { curl, pivot: SERPENT_PIVOT });
  figure.translate(-SERPENT_PIVOT, 0, 0);
  figure.scale(SERPENT_SIZE, SERPENT_SIZE, SERPENT_SIZE);
  return withWater(leanBack(figure), dry ? null : ringOf(ring));
}

export { addBend };
