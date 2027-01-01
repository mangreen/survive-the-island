/**
 * Island 專用的棋子：怪獸與火山。造型放在 `designs.ts`。
 * 其餘棋子（人物、木筏、海蛇、鯊魚）直接用 `paper/` 現成的零件。
 */
import type * as THREE from 'three';
import { VOLCANO_DESIGNS, volcanoDesign } from './designs';
import { SEA_LEVELS } from '../scene/seaStyles';
import { kaijuDesign, type KaijuDesign } from './kaiju';

/** 目前採用的怪獸造型（暫定；等使用者在 ?designs 選定） */
export const KAIJU_CHOSEN: KaijuDesign = 'paper';

/** ring：所在海格的等高線圈數（0 最淺 … SEA_LEVELS-1 海中央）；水位跟著圈走 */
export const kaiju = (ring = 0): THREE.BufferGeometry =>
  kaijuDesign(KAIJU_CHOSEN, ring / (SEA_LEVELS - 1));

/** 三座火山各一種造型，依噴發（翻出）的順序：第 1、2、3 座 */
export const VOLCANO_VARIANTS = VOLCANO_DESIGNS.length;
export const volcano = (variant: number): THREE.BufferGeometry =>
  volcanoDesign(VOLCANO_DESIGNS[variant % VOLCANO_VARIANTS]!);
