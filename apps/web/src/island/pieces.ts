/**
 * Island 專用的棋子：怪獸與火山。造型方案放在 `designs.ts`，使用者選定之後這裡指向被選中的那一種。
 * 其餘棋子（人物、木筏、海蛇、鯊魚）直接用 `paper/` 現成的零件。
 */
import type * as THREE from 'three';
import { kaijuDesign, volcanoDesign, type KaijuDesign, type VolcanoDesign } from './designs';

/** 目前採用的造型（暫定，等使用者從 `?designs` 比較後決定） */
export const KAIJU_CHOSEN: KaijuDesign = 'spiny';
export const VOLCANO_CHOSEN: VolcanoDesign = 'contour';

export const kaiju = (): THREE.BufferGeometry => kaijuDesign(KAIJU_CHOSEN);
export const volcano = (): THREE.BufferGeometry => volcanoDesign(VOLCANO_CHOSEN);
