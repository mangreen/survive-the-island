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
import { PLAIN_LOOK, paperKaiju, type KaijuLook } from './kaijuPaper';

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

/** 後仰、切掉水面以下的身體（沒有水紋圈）；有皮膚時 skin 是另一個幾何 */
export interface KaijuBody {
  readonly paper: THREE.BufferGeometry;
  readonly skin: THREE.BufferGeometry | null;
}

export function kaijuBody(level: number, look: KaijuLook = PLAIN_LOOK): KaijuBody {
  const { paper, skin } = paperKaiju(level, look);
  const finish = (g: THREE.BufferGeometry) => clipBelow(leanBack(g, LEAN));
  return { paper: finish(paper), skin: skin ? finish(skin) : null };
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
 * 初值是 measureFit 量出來的；測試保證圈蓋得住水面那一圈的身體。
 */
export const KAIJU_SEA: readonly SeaFit[] = [
  { rx: 1.17, rz: 0.46, kx: 0.29, kz: -0.01 }, // 第 0 圈：登陸格，水只蓋腳掌
  { rx: 1.35, rz: 0.46, kx: 0.41, kz: -0.01 }, // 第 1 圈
  { rx: 1.38, rz: 0.47, kx: 0.48, kz: -0.01 }, // 第 2 圈
  { rx: 1.35, rz: 0.47, kx: 0.49, kz: -0.01 }, // 第 3 圈
  { rx: 0.84, rz: 0.46, kx: 0.22, kz: -0.01 }, // 第 4 圈
  { rx: 1.02, rz: 0.36, kx: 0, kz: -0.15 }, // 第 5 圈
  { rx: 0.97, rz: 0.35, kx: -0.03, kz: -0.15 }, // 第 6 圈
  { rx: 0.88, rz: 0.32, kx: 0.01, kz: -0.15 }, // 第 7 圈
  { rx: 0.84, rz: 0.31, kx: 0.04, kz: -0.15 }, // 第 8 圈
  { rx: 0.82, rz: 0.3, kx: 0.03, kz: -0.15 }, // 第 9 圈
  { rx: 0.92, rz: 0.33, kx: -0.06, kz: -0.16 }, // 第 10 圈
  { rx: 0.86, rz: 0.32, kx: -0.12, kz: -0.1 }, // 第 11 圈：海中央，只露頭和帆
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

/** 遊戲用：身體＋水紋圈（＋皮膚）合成一個幾何；groups：0 紙、1 水、2 皮膚 */
export function kaijuGeometry(
  level: number,
  look: KaijuLook = PLAIN_LOOK,
  fit: SeaFit = KAIJU_SEA[level]!,
): THREE.BufferGeometry {
  const body = kaijuBody(level, look);
  const parts = [body.paper, ringGeometry(fit), ...(body.skin ? [body.skin] : [])];
  const merged = mergeGeometries(parts, true);
  if (!merged) throw new Error('紙片幾何的屬性不一致，無法合併');
  for (const part of parts) part.dispose();
  return merged;
}
