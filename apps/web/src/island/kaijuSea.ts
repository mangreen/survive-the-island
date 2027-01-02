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
 * yaw：先讓站直的紙偶轉向，再往鏡頭這邊後仰、切掉水面以下。
 * 這樣不管朝哪裡，後仰都是朝鏡頭（轉向後再後仰，不是後仰後再轉）。
 */
export function kaijuBody(level: number, yaw = 0): KaijuBody {
  const parts = paperKaiju(level);
  const finish = (g: THREE.BufferGeometry) => clipBelow(leanBack(g.rotateY(yaw), LEAN));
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
 * 數字是使用者 01-01 在 ?designs 調出來的（原本是 measureFit 量出來的初值）。
 */
export const KAIJU_SEA: readonly SeaFit[] = [
  { rx: 0.9, rz: 0.55, kx: 0.2, kz: 0.1 }, // 第 0 圈：登陸格，水只蓋腳掌
  { rx: 1.1, rz: 0.55, kx: 0.4, kz: 0.04 }, // 第 1 圈
  { rx: 1.2, rz: 0.55, kx: 0.48, kz: 0.04 }, // 第 2 圈
  { rx: 1.1, rz: 0.5, kx: 0.42, kz: -0.04 }, // 第 3 圈
  { rx: 0.84, rz: 0.46, kx: 0.22, kz: -0.01 }, // 第 4 圈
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

/**
 * 這個朝向用哪一組圈：朝右（yaw 0）用使用者調好的表；其他方向身體的切口形狀不同
 * （表是照朝右量的，轉過去只蓋得住一半），改用實際量測（`measureFit`）。
 */
export const fitAt = (
  level: number,
  yaw: number,
  body: KaijuBody,
  table: readonly SeaFit[] = KAIJU_SEA,
): SeaFit => (yaw === 0 ? table[level]! : measureFit(bodyGeometries(body)));

/** 遊戲用：身體（紙、水紋圈、身體、腹帶）合成一個幾何；groups：0 紙、1 水、2 身體、3 腹帶 */
export function kaijuGeometry(level: number, fit?: SeaFit, yaw = 0): THREE.BufferGeometry {
  const made = kaijuBody(level, yaw);
  const { paper, body, belly } = made;
  const parts = [paper, ringGeometry(fit ?? fitAt(level, yaw, made)), body, belly];
  const merged = mergeGeometries(parts, true);
  if (!merged) throw new Error('紙片幾何的屬性不一致，無法合併');
  for (const part of parts) part.dispose();
  return merged;
}
