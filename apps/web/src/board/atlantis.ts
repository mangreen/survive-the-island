/** 畫棋盤用的資料。棋盤幾何本身在規則套件，這裡只加上和畫面有關的部分。 */
import { SAFE_ISLES, SERPENT_STARTS, hexKey, type Hex } from '@sti/rules';

export {
  CELLS,
  ISLAND_CELLS,
  SAFE_ISLES,
  SERPENT_STARTS,
  TERRAIN_COUNTS,
  hexKey,
  type Hex,
  type Terrain,
} from '@sti/rules';

/** 棧橋畫在每座安全島沒有海蛇的那一格（順序同 SAFE_ISLES） */
export const PIERS: readonly Hex[] = SAFE_ISLES.map((docks) =>
  docks.find((dock) => !SERPENT_STARTS.some((s) => hexKey(s) === hexKey(dock)))!,
);

/**
 * 每座安全島的營地中心（順序同 SAFE_ISLES）：兩個上岸格內側的空地。
 * 獲救的人圍著營火坐在這裡，點這一塊也等於「上這座島」。
 */
export const CAMPS = SAFE_ISLES.map(([dock]) => ({
  x: Math.sign(dock.c) * 11.55,
  z: Math.sign(dock.r) * 9.55,
}));
/** 營地空地的半徑；不和任何棋盤格重疊 */
export const CAMP_RADIUS = 1.5;

/** 世界座標：六角格寬度為 2，x 向右、z 向下（靠近鏡頭） */
export const HEX_RADIUS = 2 / Math.sqrt(3);
export const toWorld = ({ c, r }: Hex): { x: number; z: number } => ({
  x: c,
  z: r * Math.sqrt(3),
});
