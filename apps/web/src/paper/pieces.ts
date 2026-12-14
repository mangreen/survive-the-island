/** 本遊戲的紙藝模型。全部由程式剪出，尺寸以六角格寬度 2 為準。原型品質，M6 再細做。 */
import type * as THREE from 'three';
import {
  card,
  cross,
  ellipse,
  hexagon,
  jitter,
  merge,
  place,
  slab,
  textured,
  type Point,
} from './cut';
import { PALETTE } from './palette';
import { PLAYER_SHAPES, marksEnabled } from './playerShapes';
import { between, type Rng } from './random';
import type { Surface } from './surfaces';
import { HEX_RADIUS, type Terrain } from '../board/atlantis';

/** 各地形板塊的紙層頂面高度，棋子站在這上面 */
export const TILE_TOP: Readonly<Record<Terrain, number>> = {
  beach: 0.24,
  forest: 0.4,
  mountain: 0.58,
};

/** 圓齒邊的樹冠輪廓 */
function scallop(cx: number, cy: number, r: number, lobes: number, rng: Rng): Point[] {
  return Array.from({ length: lobes * 3 }, (_, i): Point => {
    const angle = (i / (lobes * 3)) * Math.PI * 2;
    const bump = i % 3 === 0 ? 0.82 : 1.04;
    const radius = r * bump * between(rng, 0.95, 1.05);
    return [cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius * 1.1];
  });
}

export function tree(height: number, rng: Rng): THREE.BufferGeometry {
  const r = height * 0.34;
  const cy = height - r * 1.1;
  const trunk = cross(
    [
      [-0.05, 0],
      [0.05, 0],
      [0.03, cy],
      [-0.03, cy],
    ],
    PALETTE.trunk,
  );
  const crown = cross(scallop(0, cy, r, 7, rng), PALETTE.leafDark, 0.035);
  // 內層較亮、稍厚，兩面都露出來，形成疊紙感
  const inner = cross(scallop(0, cy + r * 0.12, r * 0.68, 6, rng), PALETTE.leaf, 0.055);
  return merge([trunk, textured(crown, 'grass'), textured(inner, 'grass')]);
}

/** 三層杉樹：森林板塊上用；height 同 tree，一樣站在原點 */
export function pine(height: number): THREE.BufferGeometry {
  const u = height; // 以高度 1 的形狀按比例縮放
  const trunk = cross(
    [
      [-0.05 * u, 0],
      [0.05 * u, 0],
      [0.04 * u, 0.3 * u],
      [-0.04 * u, 0.3 * u],
    ],
    PALETTE.trunk,
  );
  const layers = [
    { y: 0.2, w: 0.42, h: 0.42, c: PALETTE.leafDark },
    { y: 0.42, w: 0.33, h: 0.4, c: PALETTE.leaf },
    { y: 0.64, w: 0.23, h: 0.36, c: PALETTE.leafDark },
  ].map(({ y, w, h, c }, i) =>
    cross(
      (
        [
          [-w, y],
          [w, y],
          [w * 0.55, y + h * 0.35],
          [0, y + h],
          [-w * 0.55, y + h * 0.35],
        ] as Point[]
      ).map(([px, py]): Point => [px * u, py * u]),
      c,
      (0.035 + i * 0.01) * u,
    ),
  );
  return merge([trunk, ...layers]);
}

/** 圓冠樹加幾顆紅果子（安全島上和一般圓冠樹混著種） */
export function fruitTree(height: number, rng: Rng): THREE.BufferGeometry {
  const base = tree(height, rng);
  const u = height;
  const fruit = (
    [
      [-0.16, 0.62],
      [0.12, 0.7],
      [0.02, 0.5],
      [0.2, 0.58],
    ] as const
  ).map(([x, y]) => cross(ellipse(x * u, y * u, 0.035 * u, 0.035 * u, 7), PALETTE.flame, 0.06 * u));
  return merge([base, ...fruit]);
}

/**
 * 板塊不旋轉：人物站前半部（+z，靠鏡頭那側），樹和山固定在後半部。
 * 畫面變化靠多剪幾個版本。
 */
export const TILE_YAW = 0;

/** 人物站在板塊上的位置（相對板塊中心）與大小；yawRange 是左右轉動的最大角度 */
export const EXPLORER_ON_TILE = { offsetZ: 0.38, scale: 1.38, yawRange: 0.35 } as const;

/** 正面朝鏡頭的疊層山形紙片（像立體書的一層層山景），不往前後延伸，才不會擋到人 */
function mountainPeak(height: number, rng: Rng): THREE.BufferGeometry {
  // 隨機左右鏡射：矮峰在其中一側
  const side = rng() < 0.5 ? -1 : 1;
  const shape = (points: readonly Point[]): Point[] =>
    points.map(([x, y]): Point => [side * x, y * height]);
  const layer = (points: Point[], color: string, thickness: number, z: number) => {
    const geometry = card(points, color, thickness);
    geometry.translate(0, 0, z);
    return geometry;
  };
  const ridge = shape([
    [0.02, 0],
    [0.74, 0],
    [0.44, 0.76],
    [0.3, 0.6],
    [0.2, 0.66],
  ]);
  const body = shape([
    [-0.7, 0],
    [0.5, 0],
    [0.24, 0.5],
    [0.12, 0.56],
    [-0.14, 1],
    [-0.36, 0.6],
    [-0.46, 0.62],
  ]);
  // 背光面讓兩座山峰分得開
  const shade = shape([
    [-0.14, 0.98],
    [0.12, 0.55],
    [0.24, 0.49],
    [0.49, 0.01],
    [0.08, 0.01],
    [-0.04, 0.5],
  ]);
  const snow = shape([
    [-0.14, 1.02],
    [0.07, 0.66],
    [-0.04, 0.73],
    [-0.13, 0.6],
    [-0.21, 0.74],
    [-0.33, 0.64],
  ]);
  const stone = (points: Point[], color: string, thickness: number, z: number) =>
    textured(layer(points, color, thickness, z), 'rock');
  return merge([
    stone(jitter(ridge, 0.02, rng, 2), PALETTE.rockDark, 0.05, -0.13),
    stone(jitter(body, 0.022, rng, 2), PALETTE.rock, 0.07, 0),
    stone(shade, PALETTE.rockShade, 0.02, 0.04),
    layer(snow, PALETTE.cream, 0.03, 0.065),
  ]);
}

export function tile(terrain: Terrain, rng: Rng): THREE.BufferGeometry {
  const layer = (radius: number, color: string, y: number, thickness: number, surface: Surface) =>
    textured(slab(jitter(hexagon(radius), 0.035, rng), color, y, thickness), surface);
  const parts = [layer(HEX_RADIUS * 0.93, PALETTE.sand, 0.02, 0.15, 'sand')];
  const scatter = (radius: number) => {
    const angle = rng() * Math.PI * 2;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius] as const;
  };

  if (terrain === 'beach') {
    parts.push(layer(HEX_RADIUS * 0.7, PALETTE.sandLight, 0.17, 0.07, 'sand'));
    for (let i = 0; i < 4; i++) {
      const [x, z] = scatter(between(rng, 0.55, 0.75));
      parts.push(slab(ellipse(x, z, 0.09, 0.05, 7), PALETTE.sandDark, 0.17, 0.03));
    }
  } else if (terrain === 'forest') {
    parts.push(layer(HEX_RADIUS * 0.82, PALETTE.grass, 0.17, 0.23, 'grass'));
    // 左後、正後、右後各一棵（俯視角度 270 度是正後方）
    for (const degrees of [200, 270, 340]) {
      const angle = ((degrees + between(rng, -8, 8)) * Math.PI) / 180;
      const radius = between(rng, 0.58, 0.66);
      parts.push(
        place(
          pine(between(rng, 0.62, 0.85) * 1.15),
          Math.cos(angle) * radius,
          TILE_TOP.forest,
          Math.sin(angle) * radius,
          rng() * Math.PI,
        ),
      );
    }
  } else {
    parts.push(layer(HEX_RADIUS * 0.84, PALETTE.grass, 0.17, 0.15, 'grass'));
    parts.push(layer(HEX_RADIUS * 0.68, PALETTE.rockLight, 0.32, 0.26, 'rock'));
    parts.push(
      place(
        mountainPeak(between(rng, 1, 1.15), rng),
        between(rng, -0.08, 0.08),
        TILE_TOP.mountain,
        between(rng, -0.4, -0.3),
        between(rng, -0.22, 0.22),
      ),
    );
  }
  return merge(parts);
}

/** 頭和帽子；陸上和海中是同一個人，只差高度 */
function headAndHat(color: string, headY: number): THREE.BufferGeometry[] {
  const head = cross(ellipse(0, headY, 0.11, 0.11, 10), PALETTE.skin, 0.05);
  const brim: readonly Point[] = [
    [-0.15, 0.06],
    [0.15, 0.06],
    [0.07, 0.1],
    [0.04, 0.17],
    [-0.04, 0.17],
    [-0.07, 0.1],
  ];
  const hat = cross(
    brim.map(([x, y]): Point => [x, headY + y]),
    color,
    0.07,
  );
  return [head, hat];
}

/** 舉起來揮的右手；angle 是手臂從正上方往外張開的角度 */
function wavingArm(color: string, angle: number): THREE.BufferGeometry {
  const shoulder: Point = [0.085, 0.31];
  const reach = (length: number): Point => [
    shoulder[0] + Math.sin(angle) * length,
    shoulder[1] + Math.cos(angle) * length,
  ];
  const hand = reach(0.25);
  return merge([
    card(ribbon([shoulder, reach(0.12), hand], 0.085, 0.065), color, 0.06),
    cross(ellipse(hand[0], hand[1], 0.055, 0.055, 8), PALETTE.skin, 0.05),
  ]);
}

/** wave 有值時右手舉起來揮 */
export function explorer(color: string, wave?: number): THREE.BufferGeometry {
  // 奶油色外圈讓棋子在任何地形上都看得出來
  const base = merge([
    slab(ellipse(0, 0, 0.23, 0.23, 14), PALETTE.cream, 0, 0.035, PALETTE.ink),
    slab(ellipse(0, 0, 0.17, 0.17, 14), color, 0.035, 0.03),
  ]);
  const body = cross(
    [
      [-0.12, 0],
      [-0.03, 0],
      [0, 0.1],
      [0.03, 0],
      [0.12, 0],
      [0.09, 0.2],
      ...(wave === undefined ? ([[0.18, 0.2]] as const) : []),
      [0.1, 0.36],
      [-0.1, 0.36],
      [-0.18, 0.2],
      [-0.09, 0.2],
    ],
    color,
    0.05,
  );
  body.translate(0, 0.06, 0);
  const arm = wave === undefined ? [] : [wavingArm(color, wave).translate(0, 0.04, 0)];
  return merge([base, body, ...arm, ...headAndHat(color, 0.52)]);
}

/** 頭頂飄一個和玩家色配對的形狀（奶油底、深色框），色弱也分得出是誰 */
export function withMark(figure: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  const shape = PLAYER_SHAPES[color];
  if (!shape || !marksEnabled()) return figure;
  figure.computeBoundingBox();
  const top = figure.boundingBox!.max.y;
  const position = figure.getAttribute('position');
  // 頭頂最高處附近的頂點取平均，標誌就飄在那個位置正上方
  let [sumX, sumZ, count] = [0, 0, 0];
  for (let i = 0; i < position.count; i++) {
    if (position.getY(i) < top - 0.12) continue;
    sumX += position.getX(i);
    sumZ += position.getZ(i);
    count++;
  }
  const lift = (points: Point[]): Point[] => points.map(([x, y]): Point => [x, y + 0.2]);
  const outline = card(lift(shape(0.15)), PALETTE.ink, 0.05);
  const face = card(lift(shape(0.115)), PALETTE.cream, 0.06);
  return merge([figure, place(merge([outline, face]), sumX / count, top, sumZ / count)]);
}

/** 水面高度，和海中人物歪向左邊的角度 */
const WATERLINE = 0.02;
const SWIM_TILT = 0.34;

/** 直立時的座標換成歪著漂的座標（xy 平面） */
function tilted([x, y]: Point): Point {
  const [cos, sin] = [Math.cos(SWIM_TILT), Math.sin(SWIM_TILT)];
  return [x * cos - y * sin + 0.03, x * sin + y * cos - 0.02];
}

/** 剪掉多邊形在水線以下的部分 */
function cutAtWater(points: readonly Point[]): Point[] {
  return points.flatMap((a, i): Point[] => {
    const b = points[(i + 1) % points.length]!;
    const kept: Point[] = a[1] >= WATERLINE ? [a] : [];
    if (a[1] >= WATERLINE !== b[1] >= WATERLINE) {
      const t = (WATERLINE - a[1]) / (b[1] - a[1]);
      kept.push([a[0] + (b[0] - a[0]) * t, WATERLINE]);
    }
    return kept;
  });
}

/** 浮圈：和陸上底座一樣的奶油色細圈，中間是水 */
export function floatRing(): THREE.BufferGeometry {
  const ring = slab(ellipse(0, 0, 0.26, 0.26, 16), PALETTE.cream, 0, 0.025, PALETTE.ink);
  const water = slab(ellipse(0, 0, 0.22, 0.22, 16), PALETTE.seaLight, 0.025, 0.012);
  return merge([ring, textured(water, 'water')]);
}

/** 胸前的一片浪：站在身體前面並往後斜，俯視時才會蓋住胸口下緣 */
function chestWave(): THREE.BufferGeometry {
  const wave = card(
    [
      [-0.165, 0],
      [0.165, 0],
      [0.125, 0.079],
      [0.06, 0.054],
      [0, 0.108],
      [-0.06, 0.058],
      [-0.125, 0.087],
    ],
    PALETTE.seaFoam,
    0.025,
    PALETTE.seaFoam,
  );
  wave.rotateX(-0.5);
  wave.translate(0, 0.025, 0.11);
  return textured(wave, 'water');
}

/**
 * 海中的人物：和陸上同一個人，手臂以下沉在水裡，胸前一片浪，歪著漂在浮圈中、舉起一隻手。
 * y = 0 是水面。
 */
function swimmer(color: string): THREE.BufferGeometry {
  // 左邊是陸上人物的短手臂；右邊那隻舉起來了。身體往下多畫一段，歪了以後再沿水線剪掉
  const chest: readonly Point[] = [
    [-0.18, 0.02],
    [-0.1, 0.18],
    [0.1, 0.18],
    [0.13, 0.02],
    [0.12, -0.1],
    [-0.12, -0.1],
  ];
  const front = card(cutAtWater(chest.map(tilted)), color, 0.05);
  // 前後向的紙片剪窄，從上面看才不會像一根棍子伸出水面，也不會穿過胸前的浪
  const side = card(
    [
      [-0.055, 0.02],
      [0.055, 0.02],
      [0.035, 0.18],
      [-0.035, 0.18],
    ],
    color,
    0.05,
  ).rotateY(Math.PI / 2);
  const arm = card(
    [
      [0.07, 0.07],
      [0.15, 0.04],
      [0.3, 0.3],
      [0.22, 0.34],
    ],
    color,
    0.05,
  );
  const hand = card(ellipse(0.27, 0.35, 0.05, 0.05, 8), PALETTE.skin, 0.06);
  const leaning = merge([side, arm, hand, ...headAndHat(color, 0.34)]);
  leaning.rotateZ(SWIM_TILT);
  leaning.translate(...tilted([0, 0]), 0);
  return merge([floatRing(), front, leaning, chestWave()]);
}

/** 坐在營火旁的人：坐在一截木頭上，腿伸向前 */
function sitter(color: string): THREE.BufferGeometry {
  const seat = slab(ellipse(0, -0.04, 0.2, 0.13, 10), PALETTE.woodDark, 0, 0.09);
  const torso = cross(
    [
      [-0.13, 0.09],
      [0.13, 0.09],
      [0.16, 0.2],
      [0.09, 0.34],
      [-0.09, 0.34],
      [-0.16, 0.2],
    ],
    color,
    0.05,
  );
  const legs = [-0.08, 0.08].map((x) => {
    const leg = slab(
      [
        [x - 0.045, 0.02],
        [x + 0.045, 0.02],
        [x + 0.055, 0.25],
        [x - 0.055, 0.25],
      ],
      color,
      0.075,
      0.05,
    );
    return leg;
  });
  return merge([seat, torso, ...legs, ...headAndHat(color, 0.48)]);
}

/** 營火的火焰（柴堆和石頭圈固定在安全島上） */
export function flame(): THREE.BufferGeometry {
  const outer = cross(
    [
      [-0.2, 0.08],
      [0.2, 0.08],
      [0.24, 0.26],
      [0.11, 0.38],
      [0.14, 0.5],
      [0.02, 0.66],
      [-0.07, 0.44],
      [-0.16, 0.52],
      [-0.23, 0.28],
    ],
    PALETTE.flame,
    0.03,
  );
  const inner = cross(
    [
      [-0.1, 0.09],
      [0.1, 0.09],
      [0.11, 0.24],
      [0.01, 0.42],
      [-0.11, 0.25],
    ],
    PALETTE.flameCore,
    0.045,
  );
  return merge([outer, inner]);
}

/** 棋子所在的環境 */
export type Habitat = 'land' | 'sea';

/**
 * 能在陸上也能在海裡的棋子，兩種外形各做一個，擺放時依所在格子挑。
 * 之後的兩棲生物也用這個型別。
 */
export type AmphibiousForms = Readonly<Record<Habitat, THREE.BufferGeometry>>;

export function explorerForms(
  color: string,
  index: number,
): AmphibiousForms & { camp: THREE.BufferGeometry } {
  return {
    land: withMark(explorer(color), index),
    sea: withMark(swimmer(color), index),
    camp: withMark(sitter(color), index),
  };
}

const HULL: readonly Point[] = [
  [-0.72, -0.2],
  [-0.45, -0.34],
  [0.3, -0.34],
  [0.76, 0],
  [0.3, 0.34],
  [-0.45, 0.34],
  [-0.72, 0.2],
];

export function boat(): THREE.BufferGeometry {
  const bottom = slab(HULL, PALETTE.woodDark, 0, 0.08);
  const parts = [bottom];
  // 船舷：沿船身輪廓立起一圈紙片
  HULL.forEach((a, i) => {
    const b = HULL[(i + 1) % HULL.length]!;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const wall = card(
      [
        [-length / 2, 0],
        [length / 2, 0],
        [length / 2, 0.22],
        [-length / 2, 0.22],
      ],
      PALETTE.wood,
    );
    parts.push(
      place(
        wall,
        (a[0] + b[0]) / 2,
        0.04,
        (a[1] + b[1]) / 2,
        -Math.atan2(b[1] - a[1], b[0] - a[0]),
      ),
    );
  });
  for (const x of [-0.42, -0.04, 0.34]) {
    parts.push(
      slab(
        [
          [x - 0.07, -0.31],
          [x + 0.07, -0.31],
          [x + 0.07, 0.31],
          [x - 0.07, 0.31],
        ],
        PALETTE.sandDark,
        0.13,
        0.05,
      ),
    );
  }
  return merge(parts);
}

/** 航行中的船：加桅杆、帆和小旗（停著時不升帆） */
export function boatWithSail(): THREE.BufferGeometry {
  const mast = card(
    [
      [-0.015, 0],
      [0.015, 0],
      [0.015, 0.95],
      [-0.015, 0.95],
    ],
    PALETTE.woodDark,
    0.04,
  );
  const sail = card(
    [
      [0, 0.25],
      [0.5, 0.3],
      [0, 0.9],
    ],
    PALETTE.cream,
    0.025,
  );
  const stripe = card(
    [
      [0.02, 0.4],
      [0.3, 0.42],
      [0.2, 0.55],
      [0.02, 0.55],
    ],
    PALETTE.flame,
    0.03,
  );
  const flag = card(
    [
      [0, 0.95],
      [0.18, 0.9],
      [0, 0.85],
    ],
    PALETTE.lava,
    0.02,
  );
  // 桅杆立在船頭那側，帆放大，才不會被船上的人擋住
  const rig = merge([
    place(mast, 0.05, 0, 0),
    place(sail, 0.07, 0, 0),
    place(stripe, 0.07, 0, 0.02),
    place(flag, 0.05, 0, 0),
  ]);
  rig.scale(1.3, 1.3, 1.3);
  return merge([boat(), place(rig, 0.26, 0.1, 0)]);
}

/** 沿折線剪出一條紙條，寬度從起點到終點漸漸收窄 */
export function ribbon(path: readonly Point[], width: number, endWidth = width * 0.35): Point[] {
  const sides = path.map(([x, y], i) => {
    const before = path[Math.max(0, i - 1)]!;
    const after = path[Math.min(path.length - 1, i + 1)]!;
    const length = Math.hypot(after[0] - before[0], after[1] - before[1]);
    const half = (width + (endWidth - width) * (i / (path.length - 1))) / 2;
    const nx = (-(after[1] - before[1]) / length) * half;
    const ny = ((after[0] - before[0]) / length) * half;
    return { left: [x + nx, y + ny] as Point, right: [x - nx, y - ny] as Point };
  });
  return [...sides.map((side) => side.left), ...sides.map((side) => side.right).reverse()];
}

/** 貼在紙片上的彩色線條：比底紙厚一點，兩面都看得到；切邊同色才不會發黑 */
const stripe = (points: readonly Point[], color: string, thickness: number) =>
  card(points, color, thickness, color);

export function ripple(rx: number, rz: number): THREE.BufferGeometry {
  const water = slab(ellipse(0, 0, rx, rz, 16), PALETTE.seaLight, 0, 0.025, PALETTE.seaFoam);
  return textured(water, 'water');
}

/**
 * 海豚身體拉長 22%、尾巴拉長 40%：頭（x ≥ 0.3）不動，身體往後延伸，尾柄和尾鰭再多延伸一些。
 * 外框先在 dolphin() 裡畫好，這裡只改 x。
 */
const DOLPHIN_BODY = 1.22;
const DOLPHIN_TAIL = 1.4;
function stretched(figure: THREE.BufferGeometry): THREE.BufferGeometry {
  const [pivot, knee] = [0.3, -0.7];
  const map = (x: number) =>
    x >= pivot
      ? x
      : x >= knee
        ? pivot + (x - pivot) * DOLPHIN_BODY
        : pivot + (knee - pivot) * DOLPHIN_BODY + (x - knee) * DOLPHIN_TAIL;
  const position = figure.getAttribute('position');
  for (let i = 0; i < position.count; i++) position.setX(i, map(position.getX(i)));
  position.needsUpdate = true;
  figure.computeBoundingBox();
  figure.computeBoundingSphere();
  return figure;
}

/** 海豚：圓圓的額頭、短嘴、白肚一路爬到臉頰，尾巴細長。朝 +x；原點在身體中間的水面高度 */
export function dolphin(): THREE.BufferGeometry {
  const body = card(
    [
      [-0.88, 0.0],
      [-0.64, 0.17],
      [-0.32, 0.37],
      [0.0, 0.48],
      [0.28, 0.52],
      [0.5, 0.46],
      [0.64, 0.34],
      [0.71, 0.23],
      [0.88, 0.18],
      [0.91, 0.13],
      [0.85, 0.09],
      [0.66, 0.06],
      [0.42, -0.06],
      [0.08, -0.12],
      [-0.32, -0.06],
      [-0.7, -0.07],
    ],
    PALETTE.dolphin,
    0.2,
  );
  const belly = card(
    [
      [-0.42, -0.03],
      [-0.1, 0.06],
      [0.2, 0.16],
      [0.47, 0.2],
      [0.62, 0.14],
      [0.85, 0.12],
      [0.85, 0.09],
      [0.66, 0.06],
      [0.42, -0.06],
      [0.08, -0.12],
      [-0.32, -0.06],
    ],
    PALETTE.dolphinBelly,
    0.215,
  );
  // 背鰭矮一點
  const dorsal = card(
    [
      [-0.22, 0.42],
      [-0.27, 0.54],
      [-0.42, 0.62],
      [-0.08, 0.58],
      [0.1, 0.47],
    ],
    PALETTE.dolphin,
    0.08,
  );
  // 尾柄拉長，尾鰭撐到跟以前一樣遠
  const tail = card(
    [
      [-0.8, 0.03],
      [-1.06, 0.3],
      [-0.98, 0.05],
      [-1.08, -0.2],
      [-0.78, -0.07],
    ],
    PALETTE.dolphin,
    0.08,
  );
  const flipper = card(
    [
      [0.12, 0.02],
      [0.28, 0.06],
      [0.06, -0.26],
      [-0.06, -0.22],
    ],
    PALETTE.dolphin,
    0.25,
  );
  // 小圓眼加一點反光；笑意靠圓圓的臉和腮紅，不畫嘴線
  const eye = stripe(ellipse(0.55, 0.29, 0.032, 0.038, 14), PALETTE.ink, 0.25);
  const sparkle = stripe(ellipse(0.561, 0.303, 0.011, 0.013, 8), PALETTE.dolphinBelly, 0.255);
  const blush = stripe(ellipse(0.5, 0.2, 0.065, 0.04, 12), PALETTE.blush, 0.235);
  return stretched(merge([body, belly, dorsal, tail, flipper, eye, sparkle, blush]));
}

/** 游動時海豚的倍率：加長後約 2.4 長，乘上它整隻不超過一格寬（2） */
export const DOLPHIN_SIZE = 0.84;

/** 浮出和潛下時的水花圈 */
export const splash = (): THREE.BufferGeometry => ripple(0.9, 0.55);
