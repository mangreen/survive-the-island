/** 四個角落的救援島：畫法與 Atlantis 的安全島同一套，位置往外挪、沙草交界改成不規則。 */
import type * as THREE from 'three';
import { safeIsles, type IsleLayout } from '../scene/isles';
import { ALL_CELLS, CAMPS, ISLE_SHIFT, LANDING_CELLS, toWorld } from './board';

export { ISLE_TOP } from '../scene/isles';

export const ISLAND_ISLES: IsleLayout = {
  docks: LANDING_CELLS,
  camps: CAMPS,
  // 兩個登陸格都是碼頭：兩格都能靠岸
  piers: LANDING_CELLS.map((pair) => [...pair]),
  shift: ISLE_SHIFT,
  organic: true,
  seed: 23,
  // 沙灘不蓋到任何棋盤格（含登陸格）
  keepOut: ALL_CELLS.map(toWorld),
};

export const rescueIslands = (): THREE.BufferGeometry => safeIsles(ISLAND_ISLES);
