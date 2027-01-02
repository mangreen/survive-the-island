/**
 * 怪獸站在海裡：後仰、水面以下切掉、腳下墊水紋圈。
 * 水紋圈的大小與怪獸在圈裡的位置每一圈（等高線）各有一組數字（`KAIJU_SEA`）：
 * 先由實際的幾何量出水面那一圈身體的橫切面，再由使用者在 `?designs` 的面板微調。
 * 圈是量「後仰之後」的身體：後仰會讓近鏡頭的腳往前、往上，解析式估算會漏掉。
 */
import type * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clipBelow } from '../paper/clip';
import { leanBack, ringOf } from '../paper/seaBodies';
import { paperKaiju } from './kaijuPaper';

/** 怪獸往後仰多少（讓鏡頭看得到紙片的正面） */
export const LEAN = 0.42;

/**
 * 水紋圈與怪獸的相對位置（模型座標：+x 是怪獸面向的方向、+z 朝鏡頭）。
 * rx、rz 是圈的半徑；kx、kz 是怪獸原點（腳掌中央、紙的正中）相對圈心的位置。
 */
export interface SeaFit {
  readonly rx: number;
  readonly rz: number;
  readonly kx: number;
  readonly kz: number;
}

/** 後仰、切掉水面以下的身體（沒有水紋圈），分紙、身體、腹帶三件 */
export interface KaijuBody {
  readonly paper: THREE.BufferGeometry;
  readonly body: THREE.BufferGeometry;
  readonly belly: THREE.BufferGeometry;
}

export const bodyGeometries = (body: KaijuBody): THREE.BufferGeometry[] => [
  body.paper,
  body.body,
  body.belly,
];

/**
 * 左右鏡像（x 反過來，三角形的繞向也跟著換，不然會被當成背面剔掉）。
 * 怪獸本來就有一點角度，為了看到遠側的前後肢；朝左時用鏡像而不是轉 180°，
 * 四肢才不會對不齊（使用者 01-02 決定）。
 */
export function mirrorX<G extends THREE.BufferGeometry>(geometry: G): G {
  geometry.scale(-1, 1, 1);
  const index = geometry.getIndex();
  if (index) {
    for (let i = 0; i < index.count; i += 3) {
      const b = index.getX(i + 1);
      index.setX(i + 1, index.getX(i + 2));
      index.setX(i + 2, b);
    }
    index.needsUpdate = true;
  } else {
    for (const name of Object.keys(geometry.attributes)) {
      const attribute = geometry.getAttribute(name);
      const size = attribute.itemSize;
      for (let v = 0; v + 2 < attribute.count; v += 3) {
        for (let k = 0; k < size; k++) {
          const t = attribute.getComponent(v + 1, k);
          attribute.setComponent(v + 1, k, attribute.getComponent(v + 2, k));
          attribute.setComponent(v + 2, k, t);
        }
      }
      attribute.needsUpdate = true;
    }
  }
  return geometry;
}

/**
 * 六角棋格只有六個走向（沒有正前、正後）：右（東）、右後（東北，往遠處）、右前（東南，往鏡頭）；
 * 左邊三個是它們的左右鏡像（使用者 01-02）。yaw 是把朝右的身體繞垂直軸轉幾度（正的往遠處轉）。
 */
export type Facing = 'right' | 'rightBack' | 'rightFront' | 'left' | 'leftBack' | 'leftFront';

export const FACINGS: readonly Facing[] = [
  'right',
  'rightBack',
  'rightFront',
  'left',
  'leftBack',
  'leftFront',
];

export const facingParts = (facing: Facing): { yaw: number; mirror: boolean } => {
  const mirror = facing.startsWith('left');
  const side = facing.replace(/^(right|left)/, '');
  return { yaw: side === 'Back' ? Math.PI / 3 : side === 'Front' ? -Math.PI / 3 : 0, mirror };
};

/**
 * mirror：朝左（左右鏡像）；yaw：先把身體轉幾度（右後／右前）。
 * 先轉向、後仰、切掉水面以下，最後才鏡像，後仰與水面都不受影響
 */
export function kaijuBody(level: number, mirror = false, yaw = 0): KaijuBody {
  const parts = paperKaiju(level);
  const finish = (g: THREE.BufferGeometry) => {
    if (yaw !== 0) g.rotateY(yaw);
    const done = clipBelow(leanBack(g, LEAN));
    return mirror ? mirrorX(done) : done;
  };
  return { paper: finish(parts.paper), body: finish(parts.body), belly: finish(parts.belly) };
}

/** 圈的外緣多留一圈紙的寬度 */
const MARGIN = 0.08;

/** 從水面（y=0）那一圈的頂點量出最小的橢圓：圈心在外框中央，剛好蓋住每一個切口點 */
export function measureFit(body: readonly THREE.BufferGeometry[]): SeaFit {
  const points: [number, number][] = [];
  for (const geometry of body) {
    const position = geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++)
      if (Math.abs(position.getY(i)) < 1e-3) points.push([position.getX(i), position.getZ(i)]);
  }
  if (points.length === 0) return { rx: 0.6, rz: 0.4, kx: 0, kz: 0 };
  const xs = points.map((p) => p[0]);
  const zs = points.map((p) => p[1]);
  const [cx, cz] = [
    (Math.min(...xs) + Math.max(...xs)) / 2,
    (Math.min(...zs) + Math.max(...zs)) / 2,
  ];
  // 圈心在外框中央；試幾種橢圓的扁度（rz / rx），挑面積最小、又蓋得住每個切口點的那一種
  let best = { rx: Infinity, rz: Infinity, area: Infinity };
  for (let ratio = 0.3; ratio <= 1; ratio += 0.05) {
    const reach = Math.max(...points.map(([x, z]) => Math.hypot(x - cx, (z - cz) / ratio)));
    const [rx, rz] = [reach + MARGIN, reach * ratio + MARGIN];
    if (rx * rz < best.area) best = { rx, rz, area: rx * rz };
  }
  return { rx: best.rx, rz: best.rz, kx: -cx, kz: -cz };
}

export const ringGeometry = ({ rx, rz, kx, kz }: SeaFit): THREE.BufferGeometry =>
  ringOf({ rx, rz, dx: -kx, dz: -kz });

/**
 * 每一圈（0 登陸格 … 11 海中央）的水紋圈與位置。
 * 數字是使用者 01-01 在 ?designs 調出來的（原本是 measureFit 量出來的初值）；
 * 01-02 四肢改貼身體，只有第 4 圈被前爪蓋不住，所以只把它的 rx 加寬。
 */
export const KAIJU_SEA: readonly SeaFit[] = [
  { rx: 0.9, rz: 0.55, kx: 0.2, kz: 0.1 }, // 第 0 圈：登陸格，水只蓋腳掌
  { rx: 1.1, rz: 0.55, kx: 0.4, kz: 0.04 }, // 第 1 圈
  { rx: 1.2, rz: 0.55, kx: 0.48, kz: 0.04 }, // 第 2 圈
  { rx: 1.1, rz: 0.5, kx: 0.42, kz: -0.04 }, // 第 3 圈
  { rx: 0.96, rz: 0.46, kx: 0.22, kz: -0.01 }, // 第 4 圈（01-02 四肢貼身後，前爪在水面那圈多露一點：rx 0.84→0.96，圈心不動）
  { rx: 1.02, rz: 0.36, kx: 0, kz: -0.1 }, // 第 5 圈
  { rx: 0.97, rz: 0.35, kx: -0.03, kz: -0.1 }, // 第 6 圈
  { rx: 0.88, rz: 0.32, kx: 0.01, kz: -0.1 }, // 第 7 圈
  { rx: 0.83, rz: 0.31, kx: 0.04, kz: -0.1 }, // 第 8 圈
  { rx: 0.81, rz: 0.3, kx: 0.03, kz: -0.1 }, // 第 9 圈
  { rx: 0.91, rz: 0.33, kx: -0.06, kz: -0.1 }, // 第 10 圈
  { rx: 0.85, rz: 0.31, kx: -0.12, kz: -0.1 }, // 第 11 圈：海中央，只露頭和帆
];

/** 參數表的文字：可以直接貼回上面的 `KAIJU_SEA`（面板的「複製」用這個） */
export function seaTable(fits: readonly SeaFit[]): string {
  const r = (value: number) => Math.round(value * 100) / 100 || 0;
  const lines = fits.map(
    (f, level) =>
      `  { rx: ${r(f.rx)}, rz: ${r(f.rz)}, kx: ${r(f.kx)}, kz: ${r(f.kz)} }, // 第 ${level} 圈`,
  );
  return `KAIJU_SEA = [\n${lines.join('\n')}\n];`;
}

/** 朝左時圈也鏡像：圈心的前後（kx）反過來，圈本身左右對稱 */
export const fitFor = (fit: SeaFit, mirror: boolean): SeaFit =>
  mirror ? { ...fit, kx: -fit.kx } : fit;

/** 遊戲用：身體（紙、水紋圈、身體、腹帶）合成一個幾何；groups：0 紙、1 水、2 身體、3 腹帶 */
export function kaijuGeometry(
  level: number,
  fit: SeaFit = KAIJU_SEA[level]!,
  mirror = false,
  yaw = 0,
): THREE.BufferGeometry {
  const { paper, body, belly } = kaijuBody(level, mirror, yaw);
  // 正右／正左用調好的數字；斜著走的圈由身體量出來（量的是鏡像後的身體，不必再 fitFor）
  const ring = yaw === 0 ? fitFor(fit, mirror) : measureFit(bodyGeometries({ paper, body, belly }));
  const parts = [paper, ringGeometry(ring), body, belly];
  const merged = mergeGeometries(parts, true);
  if (!merged) throw new Error('紙片幾何的屬性不一致，無法合併');
  for (const part of parts) part.dispose();
  return merged;
}
