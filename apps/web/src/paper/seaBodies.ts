/**
 * 海裡的三種生物：鯊魚、鯨魚、海蛇。都做成完整的身體（頭、身、尾），朝 +x。
 * 平常姿勢是「浮出水面」：背和頭露在水面上，尾巴沉在水下；
 * 躍出水面時再用 Bend 把整隻彎起來，所以不會只剩上半身。
 */
import type * as THREE from 'three';
import { addBend, bendGeometry, bendPoint, densify, type Bend } from './bend';
import { card, edgeOf, ellipse, merge, type Point } from './cut';
import { PALETTE } from './palette';
import { ribbon, ripple } from './pieces';

/** 外框先切短，彎起來才會順 */
const part = (points: readonly Point[], color: string, thickness: number, edge?: string) =>
  card(densify(points, 0.12), color, thickness, edge);
/** 貼在紙片上的彩色線條：比底紙厚一點，切邊同色才不會發黑 */
const line = (points: readonly Point[], color: string, thickness: number) =>
  card(densify(points, 0.1), color, thickness, color);

/** 整個生物往後仰了一點，才看得到紙片的正面 */
function leanBack(figure: THREE.BufferGeometry): THREE.BufferGeometry {
  figure.rotateX(-0.42);
  figure.translate(0, 0, 0.1);
  return figure;
}

/** 身體彎好、縮到合適大小，再接上水面的紙紋圈（水面不跟著彎） */
function finish(
  figure: THREE.BufferGeometry,
  bend: Bend,
  size: number,
  water: THREE.BufferGeometry,
  extra: Point = [0, 0],
): THREE.BufferGeometry {
  bendGeometry(figure, bend);
  figure.scale(size, size, size);
  figure.translate(extra[0], extra[1], 0);
  return merge([water, leanBack(figure)]);
}

// ───────────────────────── 鯊魚 ─────────────────────────

/** 浮在水面的姿勢：頭微微抬起，背鰭和背露出來，尾鰭沉在水下 */
export const SHARK_REST: Bend = { arch: 0.35, pivot: 0.1, pitch: 0.25, lift: 0.12 };
const SHARK_SIZE = 0.8;
/** 嘴角，下顎繞著這裡開合 */
const HINGE: Point = [0.5, -0.1];
/** 下顎最多張開的角度 */
const GAPE = 0.62;

const turn = ([x, y]: Point, angle: number, about: Point = HINGE): Point => {
  const [dx, dy] = [x - about[0], y - about[1]];
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return [about[0] + dx * c - dy * s, about[1] + dx * s + dy * c];
};

/** 沿著一條邊排一列尖牙，朝 depth 方向 */
function teeth(from: Point, to: Point, count: number, depth: Point): Point[][] {
  const at = (t: number): Point => [
    from[0] + (to[0] - from[0]) * t,
    from[1] + (to[1] - from[1]) * t,
  ];
  return Array.from({ length: count }, (_, i) => {
    const tip = at((i + 0.5) / count);
    return [at(i / count), [tip[0] + depth[0], tip[1] + depth[1]], at((i + 1) / count)];
  });
}

/** bite 是下顎往上合的弧度：0 張最開，0.62 合起來 */
export function shark(bite = 0, pose: Bend = SHARK_REST): THREE.BufferGeometry {
  const gape = Math.max(0, GAPE - bite);
  const lip: Point = [0.9, -0.065];
  const jawTip = turn([0.9, -0.07], -gape);
  const jaw = [HINGE, [0.9, -0.07], [0.86, -0.15], [0.68, -0.23], [0.46, -0.24]].map((p) =>
    turn(p as Point, -gape),
  );
  const toothDown: Point = [0, -0.07];
  const toothUp = turn([0, 0.06], -gape, [0, 0]);
  const figure = merge([
    // 嘴內：只從張開的缺口露出來
    part([HINGE, lip, jawTip], PALETTE.sharkMouth, 0.06),
    part(
      [
        [0.97, -0.03],
        [0.82, 0.1],
        [0.55, 0.22],
        [0.2, 0.3],
        [-0.2, 0.28],
        [-0.6, 0.18],
        [-0.95, 0.07],
        [-0.95, -0.06],
        [-0.6, -0.14],
        [-0.2, -0.24],
        [0.2, -0.27],
        [0.45, -0.22],
        HINGE,
        lip,
      ],
      PALETTE.shark,
      0.12,
    ),
    // 淺色的下顎
    part(jaw, PALETTE.sharkBelly, 0.125),
    // 淺色腹部
    part(
      [
        [0.45, -0.22],
        [0.2, -0.27],
        [-0.2, -0.24],
        [-0.6, -0.14],
        [-0.95, -0.06],
        [-0.95, 0],
        [-0.6, -0.06],
        [-0.2, -0.1],
        [0.2, -0.12],
        HINGE,
      ],
      PALETTE.sharkBelly,
      0.13,
    ),
    // 深色的背
    part(
      [
        [0.82, 0.1],
        [0.55, 0.22],
        [0.2, 0.3],
        [-0.2, 0.28],
        [-0.6, 0.18],
        [-0.95, 0.07],
        [-0.95, 0],
        [-0.6, 0.08],
        [-0.2, 0.14],
        [0.2, 0.15],
        [0.55, 0.11],
      ],
      PALETTE.sharkBack,
      0.13,
    ),
    // 鰭維持身體原色
    part(
      [
        [0.18, 0.29],
        [0.0, 0.62],
        [-0.14, 0.86],
        [-0.4, 0.26],
      ],
      PALETTE.shark,
      0.06,
    ),
    part(
      [
        [-0.92, 0.06],
        [-1.1, 0.3],
        [-1.34, 0.64],
        [-1.26, 0.24],
        [-1.22, 0],
        [-1.36, -0.3],
        [-1.1, -0.18],
        [-0.92, -0.06],
      ],
      PALETTE.shark,
      0.08,
    ),
    part(
      [
        [0.22, -0.2],
        [0.02, -0.58],
        [-0.06, -0.22],
      ],
      PALETTE.shark,
      0.1,
    ),
    // 牙齒：上排朝下、下排跟著下顎朝上
    ...teeth(HINGE, lip, 5, toothDown).map((tooth) => part(tooth, PALETTE.cream, 0.14)),
    ...teeth(jaw[0]!, jaw[1]!, 5, toothUp).map((tooth) => part(tooth, PALETTE.cream, 0.14)),
    // 眼睛、鰓裂
    part(ellipse(0.68, 0.075, 0.032, 0.034, 10), PALETTE.ink, 0.14),
    ...[0.3, 0.22, 0.14].map((x) =>
      line(
        ribbon(
          [
            [x, 0.12],
            [x - 0.03, -0.02],
            [x - 0.01, -0.16],
          ],
          0.016,
          0.016,
        ),
        PALETTE.ink,
        0.135,
      ),
    ),
    // 皮膚上的亮綠細反光
    ...(
      [
        [
          [
            [0.7, 0.16],
            [0.4, 0.25],
            [0.0, 0.27],
            [-0.4, 0.22],
            [-0.8, 0.12],
          ],
          0.04,
        ],
        [
          [
            [0.3, -0.03],
            [-0.1, -0.02],
            [-0.5, -0.02],
            [-0.85, 0.0],
          ],
          0.03,
        ],
      ] as [Point[], number][]
    ).map(([path, width]) => line(ribbon(path, width, 0.008), PALETTE.sharkSheen, 0.135)),
  ]);
  return finish(figure, pose, SHARK_SIZE, ripple(0.85, 0.42));
}

// ───────────────────────── 鯨魚 ─────────────────────────

/** 浮在水面：頭和背露出來，尾鰭在水下 */
export const WHALE_REST: Bend = { arch: 0.3, pivot: 0, pitch: 0.06, lift: 0.1 };
const WHALE_SIZE = 0.78;
/** 噴氣孔在身體上的位置 */
const BLOWHOLE: Point = [0.25, 0.45];

/** spray 是水柱噴出的大小，1 是平常的樣子 */
export function whale(spray = 1, pose: Bend = WHALE_REST): THREE.BufferGeometry {
  const body = part(
    [
      [0.8, 0.02],
      [0.74, 0.26],
      [0.5, 0.42],
      [0.1, 0.46],
      [-0.4, 0.36],
      [-0.9, 0.17],
      [-1.28, 0.07],
      [-1.28, -0.06],
      [-0.9, -0.14],
      [-0.4, -0.26],
      [0.1, -0.33],
      [0.5, -0.3],
      [0.76, -0.14],
    ],
    PALETTE.whale,
    0.2,
    edgeOf(PALETTE.whale),
  );
  const flukes = part(
    [
      [-1.24, 0.04],
      [-1.42, 0.28],
      [-1.66, 0.4],
      [-1.56, 0.1],
      [-1.68, -0.2],
      [-1.42, -0.2],
      [-1.24, -0.04],
    ],
    PALETTE.whale,
    0.1,
    edgeOf(PALETTE.whale),
  );
  const flipper = part(
    [
      [0.25, -0.2],
      [0.0, -0.52],
      [-0.18, -0.3],
    ],
    PALETTE.whale,
    0.12,
    edgeOf(PALETTE.whale),
  );
  const belly = part(
    [
      [0.76, -0.14],
      [0.5, -0.3],
      [0.1, -0.33],
      [-0.4, -0.26],
      [-0.9, -0.14],
      [-0.9, -0.05],
      [-0.4, -0.1],
      [0.1, -0.12],
      [0.5, -0.1],
      [0.77, -0.03],
    ],
    PALETTE.belly,
    0.215,
  );
  const eye = merge([
    part(ellipse(0.5, 0.2, 0.065, 0.065, 12), PALETTE.cream, 0.25),
    part(ellipse(0.52, 0.195, 0.032, 0.032, 8), PALETTE.ink, 0.27),
  ]);
  const mouth = part(
    [
      [0.3, 0.0],
      [0.78, 0.04],
      [0.77, 0],
      [0.3, -0.04],
    ],
    PALETTE.cream,
    0.22,
  );
  const figure = merge([body, flukes, flipper, belly, eye, mouth]);
  const spout = whaleSpout(spray);
  // 水柱立在噴氣孔上，不跟著身體彎，只跟著噴氣孔移動
  const [hx, hy] = bendPoint([BLOWHOLE[0], BLOWHOLE[1], 0], pose);
  spout.translate(hx - BLOWHOLE[0], hy - BLOWHOLE[1] - 0.05, 0);
  bendGeometry(figure, pose);
  const merged = merge([figure, spout]);
  merged.scale(WHALE_SIZE, WHALE_SIZE, WHALE_SIZE);
  return merge([ripple(0.9, 0.45), leanBack(merged)]);
}

/** 以噴氣孔為中心放大的水柱：白底加藍色水流線 */
function whaleSpout(spray: number): THREE.BufferGeometry {
  const fountain = part(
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
  ).map((path) => line(ribbon(path, 0.052, 0.022), PALETTE.whaleStripe, 0.086));
  const spout = merge([fountain, ...flows]);
  spout
    .translate(-0.25, -0.52, 0)
    .scale(1.25 * (0.5 + spray / 2), 1.25 * spray, 1)
    .translate(0.25, 0.52, 0);
  return spout;
}

// ───────────────────────── 海蛇 ─────────────────────────

export interface SerpentPose {
  /** 身體蠕動的相位；沒給就是靜止 */
  readonly wave?: number;
  /** 舌頭伸出多少，0 到 1 */
  readonly tongue?: number;
  /** 水平彎多緊（曲率）；纏繞時越來越大，沒給就是浮在水面的輕輕一彎 */
  readonly curl?: number;
}

export const SERPENT_REST_CURL = 0.3;
export const SERPENT_SIZE = 0.72;
/** 身體的中心：彎的時候繞著這裡，圓心就在它的 +z 側 */
const SERPENT_PIVOT = -0.35;

/** 分岔的紅舌，從嘴尖往前伸 */
function forkedTongue(length: number): THREE.BufferGeometry {
  const root = 0.78;
  const split = root + 0.22 * length;
  const tip = split + 0.13 * length;
  return part(
    [
      [root, 0.755],
      [split, 0.755],
      [tip, 0.83],
      [split + 0.045 * length, 0.737],
      [tip, 0.65],
      [split, 0.72],
      [root, 0.72],
    ],
    PALETTE.serpentStripe,
    0.07,
  );
}

export function serpent({
  wave,
  tongue = 0,
  curl = SERPENT_REST_CURL,
}: SerpentPose = {}): THREE.BufferGeometry {
  // 每一段依序起伏，看起來像在往前蠕動
  const rise = (index: number) => (wave === undefined ? 0 : Math.sin(wave - index * 1.7) * 0.085);
  const lifted = (index: number, shapes: THREE.BufferGeometry[]) =>
    shapes.map((shape) => shape.translate(0, rise(index), 0));
  const hump = (x: number, r: number) => {
    const points: Point[] = [];
    for (let i = 0; i <= 8; i++) {
      const a = (i / 8) * Math.PI;
      points.push([x + Math.cos(a) * r, Math.sin(a) * r]);
    }
    for (let i = 8; i >= 0; i--) {
      const a = (i / 8) * Math.PI;
      points.push([x + Math.cos(a) * r * 0.45, Math.sin(a) * r * 0.45]);
    }
    return part(points, PALETTE.serpent, 0.1);
  };
  const neck: Point[] = [
    [0.32, 0],
    [0.55, 0],
    [0.52, 0.45],
    [0.62, 0.66],
    [0.82, 0.68],
    [0.8, 0.8],
    [0.58, 0.86],
    [0.54, 1],
    [0.46, 0.85],
    [0.34, 0.74],
    [0.3, 0.45],
  ];
  /** 白底背鰭：在海面上最顯眼；紅線順著鰭的方向，一眼看出是紅色生物 */
  const fin = (points: Point[]) => part(points, PALETTE.finWhite, 0.06);
  const ray = (points: Point[]) => line(points, PALETTE.serpentStripe, 0.078);
  const humpSpikes = (x: number, r: number) =>
    [55, 90, 125].flatMap((degrees) => {
      const at = (offset: number, radius: number): Point => {
        const a = ((degrees + offset) * Math.PI) / 180;
        return [x + Math.cos(a) * radius, Math.sin(a) * radius];
      };
      return [
        fin([at(-15, r * 0.94), at(0, r + 0.17 * (r / 0.32)), at(15, r * 0.94)]),
        ray([at(-6.5, r * 0.94), at(0, r + 0.165 * (r / 0.32)), at(6.5, r * 0.94)]),
      ];
    });
  const neckParts = [
    // 頸後的扇形鰭
    fin([
      [0.33, 0.34],
      [0.07, 0.52],
      [0.21, 0.57],
      [0.05, 0.76],
      [0.22, 0.76],
      [0.15, 0.99],
      [0.43, 0.82],
      [0.33, 0.6],
    ]),
    ...(
      [
        [
          [0.32, 0.44],
          [0.085, 0.52],
        ],
        [
          [0.32, 0.6],
          [0.065, 0.755],
        ],
        [
          [0.35, 0.745],
          [0.165, 0.968],
        ],
      ] as Point[][]
    ).map((path) => ray(ribbon(path, 0.065, 0.014))),
    // 頸：兩片交叉的紙，從側面和前面看都有厚度
    part(neck, PALETTE.serpent, 0.1),
    part(ellipse(0.62, 0.76, 0.055, 0.055, 10), PALETTE.serpentEye, 0.13),
    part(ellipse(0.635, 0.76, 0.027, 0.027, 8), PALETTE.ink, 0.15),
    ...(tongue > 0 ? [forkedTongue(tongue)] : []),
  ];
  // 四節身體，越靠尾巴越細
  const humps: [number, number][] = [
    [-1.55, 0.14],
    [-1.15, 0.2],
    [-0.7, 0.26],
    [-0.2, 0.32],
  ];
  const figure = merge([
    ...humps.flatMap(([x, r], i) => lifted(i, [...humpSpikes(x, r), hump(x, r)])),
    ...lifted(humps.length, neckParts),
  ]);
  // 圓心在身體中心的 +z 側；整隻平移讓身體中心回到原點，方便放在畫面上
  const bent = bendGeometry(figure, { curl, pivot: SERPENT_PIVOT });
  bent.translate(-SERPENT_PIVOT, 0, 0);
  bent.scale(SERPENT_SIZE, SERPENT_SIZE, SERPENT_SIZE);
  return merge([ripple(0.9, 0.45), leanBack(bent)]);
}

export { addBend };
