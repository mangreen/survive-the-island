/**
 * 紙雕脊龍：照使用者自己畫的脊龍（原創造型）剪成一片一片的紙，再依深度疊起來。
 * 輪廓座標取自使用者的原畫（像素座標）；原畫檔本身不進 repo。
 * 身體、頭、尾巴與近側的腿是同一個多邊形，所以接合處天生連續；
 * 背帆、腹帶、臉、手臂、遠側的腳各是一層，疊在不同的深度。
 */
import type * as THREE from 'three';
import { card, ellipse, merge, place, type Point } from '../paper/cut';
import type { RingFit } from '../paper/seaBodies';

/** 原畫 100 像素 = 1 單位；縮成遊戲裡一隻怪獸的大小 */
const SCALE = 0.29;
/** 原畫裡腳掌中央的 x（像素），放在原點 */
const ORIGIN_X = 640;
/** 原畫地面的 y（像素） */
const GROUND_Y = 785;
/** 一片紙的厚度（原畫 0.12 單位） */
const THICKNESS = 0.12 * SCALE;

const COLOR = {
  body: '#2c0f47',
  thigh: '#35145a',
  highlight: '#c09ae6',
  sail: '#d193f2',
  ribWide: '#a862dc',
  ribNarrow: '#5a1b9a',
  tail: '#a564d4',
  tailStripe: '#38115e',
  belly: '#5f2390',
  bellyBand: '#8b3dbf',
  farFoot: '#220a38',
  farArm: '#260c3e',
  nearArm: '#371659',
  white: '#fdf8ff',
  whiteEdge: '#cdb8de',
  eye: '#ffffff',
  pupil: '#14061f',
  ink: '#0d0416',
} as const;

// ───────────── 原畫的輪廓（像素座標） ─────────────

const BODY: Point[] = [
  [140, 655],
  [148, 641],
  [172, 639],
  [260, 652],
  [330, 640],
  [390, 605],
  [440, 540],
  [480, 465],
  [520, 395],
  [575, 325],
  [640, 265],
  [700, 232],
  [750, 218],
  [780, 195],
  [842, 196],
  [892, 215],
  [937, 240],
  [967, 266],
  [980, 300],
  [962, 332],
  [940, 370],
  [924, 405],
  [885, 418],
  [840, 415],
  [820, 470],
  [800, 540],
  [770, 600],
  [720, 650],
  [660, 680],
  [650, 718],
  [682, 744],
  [712, 752],
  [716, 764],
  [690, 785],
  [542, 779],
  [535, 740],
  [524, 690],
  [520, 655],
  [450, 674],
  [380, 694],
  [300, 694],
  [210, 680],
  [160, 668],
];
const SAIL: Point[] = [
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
/** 帆上的骨條：[起點 x, y, 終點 x, y]，起點在帆緣 */
const SAIL_RIBS: readonly (readonly [number, number, number, number])[] = [
  [245, 636, 270, 680],
  [290, 628, 315, 675],
  [335, 608, 375, 665],
  [375, 572, 430, 645],
  [405, 528, 475, 600],
  [427, 470, 505, 550],
  [420, 400, 520, 505],
  [432, 325, 540, 450],
  [456, 280, 560, 420],
  [486, 232, 590, 390],
  [522, 180, 615, 360],
  [563, 170, 645, 330],
  [598, 172, 668, 300],
  [640, 176, 690, 280],
  [680, 186, 712, 260],
  [714, 202, 730, 245],
];
const TAIL: Point[] = [
  [145, 662],
  [200, 668],
  [300, 682],
  [420, 676],
  [530, 648],
  [532, 686],
  [470, 710],
  [380, 725],
  [290, 720],
  [210, 698],
];
const THIGH: Point[] = [
  [558, 655],
  [640, 610],
  [662, 672],
  [640, 715],
  [590, 740],
  [545, 728],
];
const BELLY: Point[] = [
  [748, 394],
  [792, 410],
  [836, 424],
  [826, 480],
  [812, 520],
  [815, 560],
  [800, 592],
  [770, 612],
  [740, 642],
  [700, 666],
  [654, 673],
  [668, 620],
  [680, 560],
  [696, 508],
  [730, 440],
];
const BROW: Point[] = [
  [834, 253],
  [880, 255],
  [900, 265],
  [895, 273],
  [870, 267],
  [838, 268],
];
const FAR_FOOT: Point[] = [
  [650, 560],
  [775, 570],
  [800, 600],
  [790, 665],
  [802, 690],
  [845, 700],
  [862, 706],
  [855, 718],
  [825, 734],
  [697, 723],
  [694, 695],
  [660, 660],
];
const FAR_ARM: Point[] = [
  [825, 418],
  [872, 440],
  [902, 462],
  [928, 478],
  [940, 494],
  [934, 508],
  [900, 510],
  [868, 498],
  [828, 478],
];
const NEAR_ARM: Point[] = [
  [700, 428],
  [736, 465],
  [776, 512],
  [814, 530],
  [840, 548],
  [844, 570],
  [825, 579],
  [788, 577],
  [754, 562],
  [718, 535],
  [694, 495],
  [684, 450],
];
const FACE_TEETH: Point[][] = [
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
const FOOT_CLAWS: Point[][] = [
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
];
const FAR_FOOT_CLAWS: Point[][] = [
  [
    [828, 701],
    [866, 708],
    [832, 715],
  ],
  [
    [826, 715],
    [854, 722],
    [826, 731],
  ],
];
const FAR_ARM_CLAWS: Point[][] = [
  [
    [893, 504],
    [907, 505],
    [902, 524],
  ],
  [
    [909, 507],
    [922, 506],
    [919, 525],
  ],
  [
    [925, 501],
    [940, 498],
    [938, 521],
  ],
];
const NEAR_ARM_CLAWS: Point[][] = [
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
];
const HEAD_LINES: readonly { points: Point[]; width: number }[] = [
  {
    points: [
      [752, 222],
      [792, 208],
      [846, 205],
      [896, 221],
      [941, 250],
      [969, 284],
      [978, 304],
    ],
    width: 7,
  },
  {
    points: [
      [760, 235],
      [800, 221],
      [848, 219],
      [892, 233],
      [934, 260],
      [961, 292],
      [970, 312],
    ],
    width: 6,
  },
];

// ───────────── 剪紙小工具 ─────────────

const toWorld = ([x, y]: Point, drop = 0): Point => [
  ((x - ORIGIN_X) / 100) * SCALE,
  ((GROUND_Y - y) / 100) * SCALE - drop * SCALE,
];

interface Cut {
  /** 深度（原畫單位，往前為正） */
  readonly z: number;
  /** 往下挪（原畫單位） */
  readonly drop?: number;
  /** 厚度（遊戲單位） */
  readonly thickness?: number;
  readonly edge?: string;
}

function cut(points: readonly Point[], color: string, o: Cut): THREE.BufferGeometry {
  const world = points.map((p) => toWorld(p, o.drop));
  return place(card(world, color, o.thickness ?? THICKNESS, o.edge), 0, 0, o.z * SCALE);
}

/** 貼在紙面上的薄片：z 是遊戲單位 */
const decal = (points: readonly Point[], color: string, z: number, drop = 0, edge?: string) =>
  place(
    card(
      points.map((p) => toWorld(p, drop)),
      color,
      0.008,
      edge,
    ),
    0,
    0,
    z,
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

// ───────────── 組起來 ─────────────

export function paperKaiju(): { figure: THREE.BufferGeometry; ring: RingFit; lean: number } {
  const parts: THREE.BufferGeometry[] = [];
  const add = (...geometries: THREE.BufferGeometry[]) => parts.push(...geometries);
  const white = (list: Point[][], z: number, drop = 0) =>
    list.map((tooth) =>
      cut(tooth, COLOR.white, { z, drop, thickness: 0.02, edge: COLOR.whiteEdge }),
    );
  /** 蓋在紙面上的細節比紙面再往前一點 */
  const front = THICKNESS / 2 + 0.006;

  // 紙面上的細節兩面都貼（怪獸會隨機轉向，從背面看也要有骨條與橫紋）
  const bothSides = (
    center: number,
    gap: number,
    make: (z: number) => THREE.BufferGeometry | null,
  ) => {
    for (const side of [1, -1]) {
      const geometry = make(center + side * (THICKNESS / 2 + gap));
      if (geometry) add(geometry);
    }
  };

  // 背帆（最後面）＋ 骨條
  const sailZ = -0.18 * SCALE;
  add(cut(SAIL, COLOR.sail, { z: -0.18 }));
  for (const [x0, y0, x1, y1] of SAIL_RIBS) {
    // 骨條從帆緣稍微往內縮一點開始，才不會戳出帆緣
    const root: Point = [x0 + (x1 - x0) * 0.04, y0 + (y1 - y0) * 0.04];
    const wide = intersect(
      SAIL,
      strip(
        [
          [root[0] + 15, root[1] + 3],
          [x1 + 17, y1],
        ],
        17,
      ),
    );
    const narrow = intersect(
      SAIL,
      strip(
        [
          [root[0], root[1]],
          [x1, y1],
        ],
        9,
      ),
    );
    bothSides(sailZ, 0.004, (z) => decal(wide, COLOR.ribWide, z));
    bothSides(sailZ, 0.009, (z) => decal(narrow, COLOR.ribNarrow, z));
  }

  // 尾巴下緣＋深色橫紋
  const tailZ = -0.05 * SCALE;
  add(cut(TAIL, COLOR.tail, { z: -0.05 }));
  for (let x = 195; x < 520; x += 44) {
    const stripe = intersect(
      TAIL,
      strip(
        [
          [x, 660],
          [x + 34, 732],
        ],
        11,
      ),
    );
    if (stripe.length >= 3) bothSides(tailZ, 0.004, (z) => decal(stripe, COLOR.tailStripe, z));
  }

  // 遠側的腳與手臂（比身體更靠後，落在地面上）
  add(cut(FAR_FOOT, COLOR.farFoot, { z: -1.1, drop: 0.52 }));
  add(...white(FAR_FOOT_CLAWS, -0.96, 0.52));
  add(cut(FAR_ARM, COLOR.farArm, { z: -0.6, drop: 0.2 }));
  add(...white(FAR_ARM_CLAWS, -0.46, 0.2));

  // 身體：頭、頸、背、尾、近側的腿是同一片
  add(cut(BODY, COLOR.body, { z: 0 }));
  const thigh = intersect(BODY, THIGH);
  bothSides(0, 0.006, (z) => decal(thigh, COLOR.thigh, z));
  for (const line of HEAD_LINES) {
    const band = strip(line.points, line.width);
    bothSides(0, 0.01, (z) => decal(band, COLOR.highlight, z));
  }

  // 肚皮與一條一條的腹帶
  add(cut(BELLY, COLOR.belly, { z: 0.14 }));
  const bellyFront = 0.14 * SCALE + THICKNESS / 2;
  for (let y = 420; y < 660; y += 46) {
    const left: Point[] = [
      [630, y + 18],
      [735, y],
      [735, y + 23],
      [630, y + 40],
    ];
    const right: Point[] = [
      [735, y],
      [860, y + 18],
      [860, y + 40],
      [735, y + 23],
    ];
    for (const half of [left, right]) {
      const band = intersect(BELLY, half);
      if (band.length >= 3) add(decal(band, COLOR.bellyBand, bellyFront + 0.004));
    }
  }

  // 臉：眼睛、眉、牙
  const eyeZ = 0.15 * SCALE;
  const eye = (cx: number, cy: number, r: number, color: string, z: number) => {
    const ring = ellipse(cx, cy, r, r, 18).map((p): Point => [p[0], p[1]]);
    add(place(card(ring, color, 0.014), 0, 0, z));
  };
  const [ex, ey] = toWorld([860, 285]);
  eye(ex, ey, 0.21 * SCALE, COLOR.eye, eyeZ);
  const [px, py] = toWorld([866, 285]);
  eye(px, py, 0.1 * SCALE, COLOR.pupil, eyeZ + 0.012);
  const [hx, hy] = toWorld([863, 281]);
  eye(hx, hy, 0.03 * SCALE, COLOR.eye, eyeZ + 0.022);
  add(cut(BROW, COLOR.ink, { z: 0.16, thickness: 0.012 }));
  add(...white(FACE_TEETH, 0.15));
  const [nx, ny] = toWorld([948, 303]);
  eye(nx, ny, 0.06 * SCALE, COLOR.ink, front);

  // 近側的腳趾與手臂
  add(...white(FOOT_CLAWS, 0.14));
  add(cut(NEAR_ARM, COLOR.nearArm, { z: 0.3 }));
  add(...white(NEAR_ARM_CLAWS, 0.44));

  return {
    figure: merge(parts),
    ring: { rx: 0.62, rz: 0.42, dx: 0.1, dz: -0.08 },
    lean: 0.42,
  };
}
