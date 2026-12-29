/** 四個角落的救援島：畫法與 Atlantis 的安全島同一套，位置往外挪、沙草交界改成不規則；登陸格一半是海一半是沙，連起海和島。 */
import type * as THREE from 'three';
import { safeIsles, type IsleLayout } from '../scene/isles';
import { CAMPS, ISLE_SHIFT, LANDING_CELLS } from './board';

export { ISLE_TOP } from '../scene/isles';

export const ISLAND_ISLES: IsleLayout = {
  docks: LANDING_CELLS,
  camps: CAMPS,
  // 每座島只留一座棧橋（跟 Atlantis 一樣），畫在外側那一格
  piers: LANDING_CELLS.map(([, outer]) => [outer]),
  shift: ISLE_SHIFT,
  organic: true,
  seed: 23,
};

export const rescueIslands = (): THREE.BufferGeometry => safeIsles(ISLAND_ISLES);
