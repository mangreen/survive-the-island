/**
 * 紙雕脊龍（站姿）：照使用者自己畫、自己做成 three.js 的 v3 版分件剪成一片一片的紙。
 * 輪廓座標取自使用者的原畫（像素座標）；原畫與 v3 檔本身不進 repo。
 *
 * 分件（和 v3 一樣）：
 * - 身體三片疊起來：中間那片連著背帆（同一張紙），前後兩片是沒有帆的「殼」把帆根夾住。
 *   腹部從尾巴尖一路到胸口是同一塊印花，斜紋沿同一條中線排，所以接得起來。
 * - 臉：眼、眉、牙貼在殼的外面；嘴巴裡面是粉紅一片，下顎自己是三片疊的另一件。
 * - 四肢：前肢、後肢各是獨立的一片紙，爪子是肢體輪廓的一部分（同一張紙），只是爪面印白。
 * - 兩側都貼細節：怪獸會隨機轉向，從背面看也要有眼睛、骨條與斜紋。
 */
import * as THREE from 'three';
import { card, ellipse, merge, place, type Point } from '../paper/cut';
import type { SkinKind } from '../paper/skins';
import { SEA_LEVELS } from '../scene/seaStyles';

/** 原畫 100 像素 = 1 單位；縮成遊戲裡一隻怪獸的大小 */
const SCALE = 0.29;
/** 原畫裡腳掌中央的 x（像素），放在原點 */
const ORIGIN_X = 640;
/** 原畫地面的 y（像素） */
const GROUND_Y = 785;
/** 一片紙的厚度（原畫 0.12 單位） */
const THICKNESS = 0.12 * SCALE;
/** 前後殼離中間那片的距離（遊戲單位） */
const SHELL = 0.18 * SCALE;
/** 貼在紙面上的薄片：厚度與一層一層的間距（遊戲單位） */
const DECAL = 0.002;
const STEP = 0.0025;

const COLOR = {
  body: '#2c0f47',
  sailTip: '#8240b6',
  sailBands: ['#a05ccd', '#bd82df', '#dcb0ef'],
  rib: '#4a1590',
  belly: '#a564d4',
  bellyStripe: '#38115e',
  nearLimb: '#371659',
  farArm: '#260c3e',
  farLeg: '#220a38',
  mouth: '#5a0f38',
  tongue: '#c2457a',
  white: '#fdf8ff',
  eye: '#ffffff',
  pupil: '#14061f',
  ink: '#0d0416',
} as const;

// ───────────── 原畫的輪廓（像素座標） ─────────────

/** 中間那片：背帆和身體是同一張紙 */
const TORSO: Point[] = [
  [720, 218],
  [714, 197],
  [688, 205],
  [678, 179],
  [650, 195],
  [638, 169],
  [615, 188],
  [598, 163],
  [580, 186],
  [564, 164],
  [545, 188],
  [522, 170],
  [518, 198],
  [494, 196],
  [498, 225],
  [472, 230],
  [480, 258],
  [454, 268],
  [456, 298],
  [430, 315],
  [442, 345],
  [420, 362],
  [434, 400],
  [418, 420],
  [430, 470],
  [410, 520],
  [375, 572],
  [320, 618],
  [260, 638],
  [207.05, 644.18],
  [172, 639],
  [148, 641],
  [140, 655],
  [153.63, 663.86],
  [145, 662],
  [210, 698],
  [290, 720],
  [380, 725],
  [470, 710],
  [540, 692],
  [600, 700],
  [654, 682],
  [700, 668],
  [740, 642],
  [770, 612],
  [800, 592],
  [815, 560],
  [812, 520],
  [826, 480],
  [835.3, 427.93],
  [840, 415],
  [830, 408],
  [818, 355],
  [870, 360],
  [915, 364],
  [946, 360],
  [962, 332],
  [980, 300],
  [967, 266],
  [937, 240],
  [892, 215],
  [842, 196],
  [780, 195],
  [752, 216.47],
  [752, 210],
];
/** 前後兩片殼：身體沒有帆；頭、頸、胸、尾巴一體，嘴巴張開的缺口讓下顎另外裝 */
const BODY: Point[] = [
  [153.63, 663.86],
  [145, 662],
  [210, 698],
  [290, 720],
  [380, 725],
  [470, 710],
  [540, 692],
  [600, 700],
  [654, 682],
  [700, 668],
  [740, 642],
  [770, 612],
  [800, 592],
  [815, 560],
  [812, 520],
  [826, 480],
  [835.3, 427.93],
  [840, 415],
  [830, 408],
  [818, 355],
  [870, 360],
  [915, 364],
  [946, 360],
  [962, 332],
  [980, 300],
  [967, 266],
  [937, 240],
  [892, 215],
  [842, 196],
  [780, 195],
  [750, 218],
  [700, 232],
  [640, 265],
  [575, 325],
  [520, 395],
  [480, 465],
  [440, 540],
  [390, 605],
  [330, 640],
  [260, 652],
  [172, 639],
  [148, 641],
  [140, 655],
];
export const SAIL: Point[] = [
  [200, 645],
  [260, 638],
  [320, 618],
  [375, 572],
  [410, 520],
  [430, 470],
  [418, 420],
  [434, 400],
  [420, 362],
  [442, 345],
  [430, 315],
  [456, 298],
  [454, 268],
  [480, 258],
  [472, 230],
  [498, 225],
  [494, 196],
  [518, 198],
  [522, 170],
  [545, 188],
  [564, 164],
  [580, 186],
  [598, 163],
  [615, 188],
  [638, 169],
  [650, 195],
  [678, 179],
  [688, 205],
  [714, 197],
  [720, 218],
  [752, 210],
  [752, 250],
  [600, 450],
  [470, 620],
  [330, 668],
  [210, 662],
];
/** 帆骨：[帆緣上的起點, 往背部的終點]，直直指向每個尖頂 */
const SAIL_RIBS: readonly (readonly [Point, Point])[] = [
  [
    [430, 470],
    [509, 438],
  ],
  [
    [260, 638],
    [399, 613],
  ],
  [
    [320, 618],
    [428, 579],
  ],
  [
    [375, 572],
    [467, 517],
  ],
  [
    [410, 520],
    [489, 471],
  ],
  [
    [418, 420],
    [531, 421],
  ],
  [
    [420, 362],
    [558, 395],
  ],
  [
    [430, 315],
    [573, 386],
  ],
  [
    [454, 268],
    [598, 359],
  ],
  [
    [472, 230],
    [612, 348],
  ],
  [
    [494, 196],
    [627, 338],
  ],
  [
    [522, 170],
    [647, 320],
  ],
  [
    [564, 164],
    [651, 306],
  ],
  [
    [598, 163],
    [650, 298],
  ],
  [
    [638, 169],
    [666, 280],
  ],
  [
    [678, 179],
    [675, 265],
  ],
  [
    [714, 197],
    [685, 249],
  ],
];
/** 帆上一層一層往背部變淺：每層是帆緣往背部挪的距離（像素）與方向 */
const BAND_SHIFT: Point = [26, 21.9];
/** 腹帶外緣 = 身體下緣（尾巴尖 → 肚子 → 胸口），和殼的輪廓齊平 */
const BELLY_OUTER: Point[] = [
  [145, 662],
  [210, 698],
  [290, 720],
  [380, 725],
  [470, 710],
  [540, 692],
  [600, 700],
  [654, 682],
  [700, 668],
  [740, 642],
  [770, 612],
  [800, 592],
  [815, 560],
  [812, 520],
  [826, 480],
  [835.3, 427.93],
];
/** 腹帶內緣的控制點：從尾巴尖的零寬度，平順地一路變寬到胸口（不是先一樣窄、到胸口才突然變寬） */
const BELLY_INNER: Point[] = [
  [145, 662],
  [215, 689],
  [300, 695],
  [390, 692],
  [480, 672],
  [555, 645],
  [615, 612],
  [668, 568],
  [706, 515],
  [734, 452],
  [748, 394],
];
const BELLY_SAMPLES = 120;

/** 折線依弧長等距取點 */
function resample(points: readonly Point[], count: number): Point[] {
  const lengths = [0];
  for (let i = 1; i < points.length; i++) {
    lengths.push(
      lengths[i - 1]! +
        Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]),
    );
  }
  const total = lengths[lengths.length - 1]!;
  const out: Point[] = [];
  let seg = 1;
  for (let k = 0; k < count; k++) {
    const at = (total * k) / (count - 1);
    while (seg < points.length - 1 && lengths[seg]! < at) seg++;
    const t = (at - lengths[seg - 1]!) / (lengths[seg]! - lengths[seg - 1]! || 1);
    const [a, b] = [points[seg - 1]!, points[seg]!];
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}

/** 內緣：平滑曲線（Catmull-Rom）再依弧長等距取點 */
const innerCurve = (): Point[] => {
  const curve = new THREE.CatmullRomCurve3(
    BELLY_INNER.map(([x, y]) => new THREE.Vector3(x, y, 0)),
    false,
    'centripetal',
  );
  return curve.getSpacedPoints(BELLY_SAMPLES - 1).map((v): Point => [v.x, v.y]);
};

/** 腹部印花：外緣 + 內緣圍成的一條帶子，尾巴尖到胸口是同一塊 */
export const UNDER: Point[] = [...BELLY_OUTER, ...innerCurve().reverse().slice(0, -1)];

/** 腹帶的中線與每一處的寬度（外緣與內緣依弧長比例配對） */
export function bellyCentre(): { centre: Point[]; width: number[] } {
  const outer = resample(BELLY_OUTER, BELLY_SAMPLES);
  const inner = innerCurve();
  return {
    centre: outer.map((o, i): Point => [(o[0] + inner[i]![0]) / 2, (o[1] + inner[i]![1]) / 2]),
    width: outer.map((o, i) => Math.hypot(o[0] - inner[i]![0], o[1] - inner[i]![1])),
  };
}
const JAW: Point[] = [
  [812, 354],
  [870, 360],
  [915, 364],
  [944, 362],
  [940, 370],
  [924, 405],
  [885, 418],
  [840, 415],
  [800, 398],
];
const MOUTH: Point[] = [
  [815, 356],
  [938, 352],
  [935, 372],
  [880, 392],
  [828, 390],
];
const BROW: Point[] = [
  [834, 253],
  [880, 255],
  [900, 265],
  [895, 273],
  [870, 267],
  [838, 268],
];
const UPPER_TEETH: Point[][] = [
  [
    [871, 330],
    [893, 329],
    [882, 357],
  ],
  [
    [899, 328],
    [922, 328],
    [910, 363],
  ],
  [
    [927, 328],
    [951, 327],
    [937, 356],
  ],
];
const JAW_TEETH: Point[][] = [
  [
    [881, 380],
    [898, 380],
    [890, 360],
  ],
  [
    [910, 384],
    [926, 383],
    [918, 365],
  ],
];

/** 四肢：爪子是輪廓的一部分（同一張紙），claws 是爪面要印白的三角形 */
interface Limb {
  readonly outline: Point[];
  readonly claws: Point[][];
}
const NEAR_ARM: Limb = {
  outline: [
    [694, 495],
    [718, 535],
    [754, 562],
    [787.166, 576.632],
    [795, 597],
    [799.309, 577.611],
    [807.814, 578.071],
    [818, 604],
    [822.489, 578.864],
    [825, 579],
    [829.378, 576.926],
    [841, 601],
    [843.724, 570.131],
    [844, 570],
    [843.822, 569.02],
    [844, 567],
    [841.592, 553.209],
    [840.98, 553.389],
    [840, 548],
    [814, 530],
    [776, 512],
    [736, 465],
    [700, 428],
    [684, 450],
  ],
  claws: [
    [
      [785, 571],
      [801, 570],
      [795, 597],
    ],
    [
      [807, 576],
      [823, 576],
      [818, 604],
    ],
    [
      [827, 572],
      [844, 567],
      [841, 601],
    ],
  ],
};
const FAR_ARM: Limb = {
  outline: [
    [764, 480],
    [788, 520],
    [824, 547],
    [857.166, 561.632],
    [865, 582],
    [869.309, 562.611],
    [877.814, 563.071],
    [888, 589],
    [892.489, 563.864],
    [895, 564],
    [899.378, 561.926],
    [911, 586],
    [913.724, 555.131],
    [914, 555],
    [913.822, 554.02],
    [914, 552],
    [911.592, 538.209],
    [910.98, 538.389],
    [910, 533],
    [884, 515],
    [846, 497],
    [806, 450],
    [770, 413],
    [754, 435],
  ],
  claws: [
    [
      [855, 556],
      [871, 555],
      [865, 582],
    ],
    [
      [877, 561],
      [893, 561],
      [888, 589],
    ],
    [
      [897, 557],
      [914, 552],
      [911, 586],
    ],
  ],
};
const NEAR_LEG: Limb = {
  outline: [
    [709.705, 769.084],
    [716, 764],
    [713.874, 757.621],
    [718, 756],
    [713.143, 755.429],
    [712, 752],
    [682, 744],
    [656, 732],
    [654, 712],
    [667, 688],
    [675, 660],
    [674, 624],
    [657, 592],
    [626, 558],
    [593, 546],
    [550, 558],
    [527, 582],
    [520, 610],
    [531, 636],
    [553, 668],
    [556, 694],
    [542, 725],
    [537, 745],
    [539, 784],
    [653.644, 784.759],
    [654.098, 790.649],
    [668, 789],
    [679.796, 784.932],
    [690, 785],
  ],
  claws: [
    [
      [684, 752],
      [718, 756],
      [690, 767],
    ],
    [
      [677, 765],
      [710, 769],
      [682, 777],
    ],
    [
      [667, 776],
      [697, 779],
      [668, 789],
    ],
  ],
};
const FAR_LEG: Limb = {
  outline: [
    [849.705, 719.084],
    [856, 714],
    [853.874, 707.621],
    [858, 706],
    [853.143, 705.429],
    [852, 702],
    [822, 694],
    [796, 682],
    [794, 662],
    [807, 638],
    [815, 610],
    [814, 574],
    [797, 542],
    [766, 508],
    [733, 496],
    [690, 508],
    [667, 532],
    [660, 560],
    [671, 586],
    [693, 618],
    [696, 644],
    [682, 675],
    [677, 695],
    [679, 734],
    [793.644, 734.759],
    [794.098, 740.649],
    [808, 739],
    [819.796, 734.932],
    [830, 735],
  ],
  claws: [
    [
      [824, 702],
      [858, 706],
      [830, 717],
    ],
    [
      [817, 715],
      [850, 719],
      [822, 727],
    ],
    [
      [807, 726],
      [837, 729],
      [808, 739],
    ],
  ],
};

// ───────────── 剪紙小工具 ─────────────

const toWorld = ([x, y]: Point, drop = 0): Point => [
  ((x - ORIGIN_X) / 100) * SCALE,
  ((GROUND_Y - y) / 100) * SCALE - drop * SCALE,
];

const areaOf = (points: readonly Point[]): number =>
  Math.abs(
    points.reduce((sum, [x, y], i) => {
      const [nx, ny] = points[(i + 1) % points.length]!;
      return sum + (x * ny - nx * y);
    }, 0) / 2,
  );

/** 多邊形（可以是凹的）被一個凸多邊形裁出交集（Sutherland–Hodgman） */
export function intersect(subject: readonly Point[], convex: readonly Point[]): Point[] {
  const area = convex.reduce((sum, [x, y], i) => {
    const [nx, ny] = convex[(i + 1) % convex.length]!;
    return sum + (x * ny - nx * y);
  }, 0);
  const sign = area >= 0 ? 1 : -1;
  let out: Point[] = [...subject];
  for (let i = 0; i < convex.length && out.length > 0; i++) {
    const a = convex[i]!;
    const b = convex[(i + 1) % convex.length]!;
    const side = (p: Point) =>
      sign * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
    const cross = (p: Point, q: Point): Point => {
      const [sp, sq] = [side(p), side(q)];
      const t = sp / (sp - sq);
      return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    };
    const input = out;
    out = [];
    input.forEach((cur, j) => {
      const prev = input[(j + input.length - 1) % input.length]!;
      if (side(cur) >= 0) {
        if (side(prev) < 0) out.push(cross(prev, cur));
        out.push(cur);
      } else if (side(prev) >= 0) {
        out.push(cross(prev, cur));
      }
    });
  }
  return out;
}

/** 一條折線畫成有寬度的細帶 */
export function strip(points: readonly Point[], width: number): Point[] {
  const half = width / 2;
  const normal = (i: number): Point => {
    const a = points[Math.max(0, i - 1)]!;
    const b = points[Math.min(points.length - 1, i + 1)]!;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
  };
  const left = points.map((p, i): Point => [
    p[0] + normal(i)[0] * half,
    p[1] + normal(i)[1] * half,
  ]);
  const right = points.map((p, i): Point => [
    p[0] - normal(i)[0] * half,
    p[1] - normal(i)[1] * half,
  ]);
  return [...left, ...right.reverse()];
}

/** 兩個多邊形（都可以是凹的）的交集：先把裁框切成三角形，再逐塊裁，回傳好幾塊 */
export function clipTo(subject: readonly Point[], frame: readonly Point[]): Point[][] {
  const vectors = frame.map(([x, y]) => new THREE.Vector2(x, y));
  const pieces: Point[][] = [];
  for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(vectors, [])) {
    const piece = intersect(subject, [frame[a!]!, frame[b!]!, frame[c!]!]);
    if (piece.length >= 3 && areaOf(piece) > 0.05) pieces.push(piece);
  }
  return pieces;
}

/** 多角形的角削圓（二次曲線取中點），像手剪的圓角 */
export function smooth(points: readonly Point[], steps = 4): Point[] {
  const mid = (p: Point, q: Point): Point => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  return points.flatMap((c, i) => {
    const a = mid(points[(i + points.length - 1) % points.length]!, c);
    const b = mid(c, points[(i + 1) % points.length]!);
    return Array.from({ length: steps }, (_, k): Point => {
      const t = k / steps;
      const u = 1 - t;
      return [
        u * u * a[0] + 2 * u * t * c[0] + t * t * b[0],
        u * u * a[1] + 2 * u * t * c[1] + t * t * b[1],
      ];
    });
  });
}

/** 斜紋的間距與寬度（像素，和原畫同一套） */
const STRIPE_PERIOD = 40;
const STRIPE_WIDTH = 12;

/**
 * 腹部的斜紋：沿腹帶中線每隔固定弧長一條（所以間隔平均），斜斜地橫過整條腹帶，裁在 UNDER 裡。
 * 回傳每條斜紋的多邊形，順序由尾巴尖到胸口。
 */
export function bellyStripes(): Point[][] {
  const { centre, width } = bellyCentre();
  const out: Point[][] = [];
  let walked = 0;
  let next = STRIPE_PERIOD / 2;
  for (let i = 1; i < centre.length; i++) {
    const [a, b] = [centre[i - 1]!, centre[i]!];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    while (next <= walked + length) {
      const t = (next - walked) / length;
      const [x, y] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      // 前進方向（畫面 y 朝下）；斜紋朝身體內側偏 0.35 個前進方向
      const [ux, uy] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
      const [dx, dy] = [uy + ux * 0.35, -ux + uy * 0.35];
      const norm = Math.hypot(dx, dy);
      const reach = width[i]! * 0.62 + 8;
      const [rx, ry] = [(dx / norm) * reach, (dy / norm) * reach];
      const piece = intersect(
        UNDER,
        strip(
          [
            [x - rx, y - ry],
            [x + rx, y + ry],
          ],
          STRIPE_WIDTH,
        ),
      );
      if (piece.length >= 3 && areaOf(piece) > 1) out.push(piece);
      next += STRIPE_PERIOD;
    }
    walked += length;
  }
  return out;
}

/** 外觀選項（使用者可在 ?designs 開關比較）：紙厚亮邊的強度、皮膚紋理 */
export interface KaijuLook {
  /** 0 關、1 淡、2 亮：背線（頭到尾）與四肢輪廓的紙厚打一點光 */
  readonly rim: 0 | 1 | 2;
  /** 皮膚貼紋理（身體殼、下顎、四肢）；null 是素色紙 */
  readonly skin: SkinKind | null;
}
export const PLAIN_LOOK: KaijuLook = { rim: 0, skin: null };

/** 亮邊的顏色與每一檔往亮色靠多少（0..1） */
export const RIM_LIGHT = '#dcbcff';
export const RIM_STRENGTH = [0, 0.38, 0.72] as const;

/** 貼皮膚的紙：底色提亮，紋理的明暗（乘在底色上）才看得出來 */
export const SKIN_BOOST = 1.8;
function brighten(geometry: THREE.BufferGeometry, factor: number): void {
  const color = geometry.getAttribute('color') as THREE.BufferAttribute;
  for (let i = 0; i < color.count; i++)
    color.setXYZ(
      i,
      Math.min(1, color.getX(i) * factor),
      Math.min(1, color.getY(i) * factor),
      Math.min(1, color.getZ(i) * factor),
    );
}

/**
 * 把紙的厚度（側面）染亮：'back' 只染朝上的側面（背線、頭頂、尾巴上緣），
 * 'outline' 染整圈輪廓（四肢），朝下的腳底不染。
 */
export function glowEdges(
  geometry: THREE.BufferGeometry,
  where: 'back' | 'outline',
  strength: number,
): void {
  const color = geometry.getAttribute('color') as THREE.BufferAttribute;
  const normal = geometry.getAttribute('normal') as THREE.BufferAttribute;
  const target = new THREE.Color(RIM_LIGHT);
  const current = new THREE.Color();
  for (let i = 0; i < color.count; i++) {
    // 正反面（法線沿 z）不染，只染側面
    if (Math.abs(normal.getZ(i)) > 0.5) continue;
    const ny = normal.getY(i);
    const weight =
      where === 'back'
        ? THREE.MathUtils.smoothstep(ny, 0.15, 0.55)
        : THREE.MathUtils.smoothstep(ny, -0.6, 0);
    if (weight <= 0) continue;
    current.fromBufferAttribute(color, i).lerp(target, weight * strength);
    color.setXYZ(i, current.r, current.g, current.b);
  }
}

interface Cut {
  /** 深度（原畫單位，往前為正） */
  readonly z: number;
  /** 往下挪（原畫單位） */
  readonly drop?: number;
}

function cut(points: readonly Point[], color: string, o: Cut): THREE.BufferGeometry {
  const world = points.map((p) => toWorld(p, o.drop));
  return place(card(world, color, THICKNESS), 0, 0, o.z * SCALE);
}

/** 貼在紙面上的薄片（邊與面同色，才不會在拼縫露出深色細線）；z 是遊戲單位 */
const decal = (points: readonly Point[], color: string, z: number, drop = 0) =>
  place(
    card(
      points.map((p) => toWorld(p, drop)),
      color,
      DECAL,
      color,
    ),
    0,
    0,
    z,
  );

/** 第 k 層薄片離紙面的高度 */
const lift = (k: number) => THICKNESS / 2 + DECAL * 0.75 + STEP * k;

// ───────────── 水位與水紋圈 ─────────────

/** 四肢紙片的深度（原畫單位，往前為正）與遠側後腿往下挪的量 */
const LIMB_Z = { farLeg: -1.04, farArm: -0.24, nearLeg: 0.48, nearArm: 0.56 } as const;
const FAR_LEG_DROP = 0.52;

/**
 * 怪獸站在海裡，水位（原畫單位，從腳底算起）隨海的深淺變：
 * 最淺（登陸格）水只蓋住腳掌，最深（海中央）只露出頭（v4 的第 1 段與第 9 段）。
 */
export const WATERLINE = { feet: 0.6, head: 3.925 } as const;

/** depth：0 最淺、1 最深；回傳水面離腳底多高（原畫單位） */
export const waterlineAt = (depth: number): number =>
  WATERLINE.feet + (WATERLINE.head - WATERLINE.feet) * Math.min(1, Math.max(0, depth));

/** 第 level 圈（0 登陸格 … SEA_LEVELS-1 海中央）的水位（原畫單位） */
export const levelWaterline = (level: number): number => waterlineAt(level / (SEA_LEVELS - 1));

// ───────────── 組起來 ─────────────

/**
 * level：所在海格的等高線圈數，0 是登陸格（水蓋腳掌）、SEA_LEVELS-1 是海中央（只露頭）。
 * 回傳沒有後仰、沒有水紋圈的身體（水面在 y=0）；有皮膚紋理時身體殼與四肢另成一個幾何（用皮膚材質）。
 */
export function paperKaiju(
  level = 0,
  look: KaijuLook = PLAIN_LOOK,
): { paper: THREE.BufferGeometry; skin: THREE.BufferGeometry | null } {
  const waterline = levelWaterline(level);
  const parts: THREE.BufferGeometry[] = [];
  const skinParts: THREE.BufferGeometry[] = [];
  /** 身體殼、下顎、四肢：可以亮邊、可以貼皮膚 */
  const surface = (geometry: THREE.BufferGeometry, rim: 'back' | 'outline' | null) => {
    if (look.skin) brighten(geometry, SKIN_BOOST);
    if (rim && look.rim > 0) glowEdges(geometry, rim, RIM_STRENGTH[look.rim]);
    (look.skin ? skinParts : parts).push(geometry);
  };
  const add = (...geometries: THREE.BufferGeometry[]) => parts.push(...geometries);

  /** 一片紙的兩面都貼上細節：centre 是紙的中心 z，k 是第幾層 */
  const bothFaces = (centre: number, k: number, make: (z: number) => THREE.BufferGeometry[]) => {
    for (const side of [1, -1]) add(...make(centre + side * lift(k)));
  };
  /** 前後殼只貼外面那一面 */
  const shellFaces = (k: number, make: (z: number) => THREE.BufferGeometry[]) => {
    add(...make(SHELL + lift(k)), ...make(-SHELL - lift(k)));
  };
  const each =
    (polygons: readonly (readonly Point[])[], color: string, drop = 0) =>
    (z: number) =>
      polygons.map((polygon) => decal(polygon, color, z, drop));

  // 遠側的腿與手臂：比身體更靠後
  const limb = (shape: Limb, color: string, z: number, drop = 0) => {
    surface(cut(shape.outline, color, { z, drop }), 'outline');
    const centre = z * SCALE;
    // 爪面印白：只留爪子與肢體重疊的部分，所以邊緣和肢體輪廓齊平
    const clawFaces = shape.claws.flatMap((claw) => {
      const piece = intersect(shape.outline, claw);
      return piece.length >= 3 ? [piece] : [];
    });
    bothFaces(centre, 0, each(clawFaces, COLOR.white, drop));
  };
  limb(FAR_LEG, COLOR.farLeg, LIMB_Z.farLeg, FAR_LEG_DROP);
  limb(FAR_ARM, COLOR.farArm, LIMB_Z.farArm);

  // 身體：中間一片（連著背帆）＋前後兩片殼
  add(cut(TORSO, COLOR.body, { z: 0 }));
  for (const z of [0.18, -0.18]) surface(cut(BODY, COLOR.body, { z }), 'back');

  // 背帆：尖端深、往背部一層層變淺；帆骨直直指向每個尖頂。貼在中間那片的兩面，帆根被殼蓋住
  bothFaces(0, 0, each([SAIL], COLOR.sailTip));
  COLOR.sailBands.forEach((color, i) => {
    const shifted = smooth(
      SAIL.map(([x, y]): Point => [x + BAND_SHIFT[0] * (i + 1), y + BAND_SHIFT[1] * (i + 1)]),
    );
    bothFaces(0, i + 1, each(clipTo(shifted, SAIL), color));
  });
  const ribs = SAIL_RIBS.flatMap(([a, b]) => {
    const piece = intersect(SAIL, strip([a, b], 9));
    return piece.length >= 3 ? [piece] : [];
  });
  bothFaces(0, COLOR.sailBands.length + 1, each(ribs, COLOR.rib));

  // 腹部：尾巴尖到胸口同一塊印花、同一套斜紋，貼在殼的外面
  shellFaces(0, each([UNDER], COLOR.belly));
  shellFaces(1, each(bellyStripes(), COLOR.bellyStripe));

  // 嘴巴裡面（粉紅＋舌頭）夾在中間，下顎是三片疊起來的另一件
  add(
    place(
      card(
        MOUTH.map((p) => toWorld(p)),
        COLOR.mouth,
        0.012,
        COLOR.mouth,
      ),
      0,
      0,
      0,
    ),
  );
  const [tx, ty] = toWorld([875, 380]);
  add(
    place(
      card(ellipse(tx, ty, 0.45 * SCALE, 0.15 * SCALE, 14), COLOR.tongue, 0.016, COLOR.tongue),
      0,
      0,
      0,
    ),
  );
  for (const z of [-0.18, 0, 0.18]) surface(cut(JAW, COLOR.body, { z }), null);
  shellFaces(1, each(JAW_TEETH, COLOR.white));

  // 臉：眼睛（白、瞳、反光）、眉、牙、鼻孔，兩側都有
  const disc = (cx: number, cy: number, r: number, color: string) => (z: number) => {
    const [x, y] = toWorld([cx, cy]);
    return [place(card(ellipse(x, y, r * SCALE, r * SCALE, 18), color, DECAL, color), 0, 0, z)];
  };
  shellFaces(0, disc(860, 285, 0.21, COLOR.eye));
  shellFaces(1, disc(866, 285, 0.1, COLOR.pupil));
  shellFaces(2, disc(863, 281, 0.03, COLOR.eye));
  shellFaces(0, each([BROW], COLOR.ink));
  shellFaces(1, each(UPPER_TEETH, COLOR.white));
  shellFaces(0, disc(948, 303, 0.06, COLOR.ink));

  // 近側的腿與手臂：獨立的紙片，疊在殼的前面
  limb(NEAR_LEG, COLOR.nearLimb, LIMB_Z.nearLeg);
  limb(NEAR_ARM, COLOR.nearLimb, LIMB_Z.nearArm);

  // 水面在 y=0：整隻往下沉到水位那麼深（水面以下被海面擋住）
  const paper = merge(parts);
  paper.translate(0, -waterline * SCALE, 0);
  const skin = skinParts.length > 0 ? merge(skinParts) : null;
  skin?.translate(0, -waterline * SCALE, 0);
  return { paper, skin };
}
