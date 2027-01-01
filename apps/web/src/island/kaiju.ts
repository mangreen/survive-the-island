/** 怪獸（原創的紫色帆背怪，以脊龍為底）：造型在 `kaijuPaper.ts`，這裡把它放進水裡。 */
import type * as THREE from 'three';
import { onWater } from '../paper/seaBodies';
import { paperKaiju } from './kaijuPaper';

/** depth：所在海格的深淺（0 登陸格、1 海中央）；水面以下整個切掉，腳下墊水紋圈 */
export function kaijuDesign(depth = 0): THREE.BufferGeometry {
  const { figure, ring, lean } = paperKaiju(depth);
  return onWater(figure, ring, lean, true);
}
