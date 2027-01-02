/**
 * Island 專用的棋子：怪獸與火山。造型放在 `designs.ts`。
 * 其餘棋子（人物、木筏、海蛇、鯊魚）直接用 `paper/` 現成的零件。
 */
import type * as THREE from 'three';
import { VOLCANO_DESIGNS, volcanoDesign } from './designs';
import { PLAIN_LOOK, type KaijuLook } from './kaijuLook';
import { facingParts, kaijuGeometry, type Facing } from './kaijuSea';

/** ring：所在海格的等高線圈數（0 最淺 … SEA_LEVELS-1 海中央）；水位跟著圈走 */
/** 遊戲裡怪獸的外觀（暫定素色；等使用者在 ?designs 比較後選定） */
export const KAIJU_LOOK: KaijuLook = PLAIN_LOOK;

/** facing：六角格的六個走向（右、右後、右前、左、左後、左前）；預設朝右 */
export const kaiju = (ring = 0, facing: Facing = 'right'): THREE.BufferGeometry => {
  const { yaw, mirror } = facingParts(facing);
  return kaijuGeometry(ring, undefined, mirror, yaw);
};

/** 三座火山各一種造型，依噴發（翻出）的順序：第 1、2、3 座 */
export const VOLCANO_VARIANTS = VOLCANO_DESIGNS.length;
export const volcano = (variant: number): THREE.BufferGeometry =>
  volcanoDesign(VOLCANO_DESIGNS[variant % VOLCANO_VARIANTS]!);
