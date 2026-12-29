/**
 * Island 2024 畫棋盤用的資料。棋盤幾何在規則套件（`@sti/rules/island`）；
 * 格子的世界座標與 Atlantis 同一套（倍寬座標，一格寬 2），所以直接共用 `toWorld`。
 *
 * 救援島（12-29 裁定）：島在 149 格之外，旁邊各有 2 個登陸格（水格），
 * 從登陸格花 1 步上島——畫法與操作都比照 Atlantis 的安全島。
 */
import { ALL_CELLS, LANDING_CELLS, SPACES, TILE_CELLS, hexKey, type Hex } from '@sti/rules/island';
import { HEX_RADIUS, toWorld } from '../board/atlantis';

export { ALL_CELLS, HEX_RADIUS, LANDING_CELLS, SPACES, TILE_CELLS, hexKey, toWorld, type Hex };

/** Island 的登陸格比 Atlantis 的上岸格更靠外，島整個跟著往外挪這麼多（世界座標，取絕對值） */
export const ISLE_SHIFT = { x: 1, z: Math.sqrt(3) } as const;

/**
 * 每座救援島的營地中心（順序同 `LANDING_CELLS`）：兩個登陸格外側的空地。
 * 上岸的人圍著營火坐在這裡，點這一塊就是「花 1 步上島」。
 */
export const CAMPS = LANDING_CELLS.map(([dock]) => ({
  x: Math.sign(dock.c) * (11.55 + ISLE_SHIFT.x),
  z: Math.sign(dock.r) * (9.55 + ISLE_SHIFT.z),
}));

/** 每座島淺水區的中心（海面等高線的依據；與 `scene/isles.ts` 的淺灘同位置） */
export const ISLE_SHALLOWS = {
  centers: LANDING_CELLS.map(([dock]) => ({
    x: Math.sign(dock.c) * (12.5 + ISLE_SHIFT.x),
    z: Math.sign(dock.r) * (10.2 + ISLE_SHIFT.z),
  })),
  rx: 5.2,
  rz: 4.6,
} as const;

/** 鏡頭要框進畫面的點：每格的左右、上下四個角，加上營地往外的一圈 */
export function boardPoints(): { x: number; y: number; z: number }[] {
  const cells = ALL_CELLS.flatMap((hex) => {
    const { x, z } = toWorld(hex);
    return [
      { x: x - 1, y: 0, z },
      { x: x + 1, y: 0, z },
      { x, y: 0, z: z - HEX_RADIUS },
      { x, y: 0.6, z: z + HEX_RADIUS },
    ];
  });
  const isles = CAMPS.map(({ x, z }) => ({
    x: x + Math.sign(x) * 1.2,
    y: 0.3,
    z: z + Math.sign(z) * 1.2,
  }));
  return [...cells, ...isles];
}

/** 世界座標落在哪一格（離格心最近、且在格子範圍內）；不在棋盤上回傳 null */
export function cellAtPoint(x: number, z: number): string | null {
  let best: string | null = null;
  let bestDistance = HEX_RADIUS * 1.05;
  for (const hex of ALL_CELLS) {
    const center = toWorld(hex);
    const distance = Math.hypot(center.x - x, center.z - z);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = hexKey(hex);
    }
  }
  return best;
}
