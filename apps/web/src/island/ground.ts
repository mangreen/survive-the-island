/** Island 的底紙：等高線海面、島嶼板塊區的淺灘和格線。全部由程式繪製。 */
import type * as THREE from 'three';
import { PALETTE } from '../paper/palette';
import { GROUND_SIZE, canvas2d, hexPath, toTexture } from '../scene/ground';
import { paintContours, type Shallows } from '../scene/seaStyles';
import { HEX_RADIUS, ISLE_SHALLOWS, SPACES, TILE_CELLS } from './board';

export { GROUND_SIZE };

/** 海面深淺的依據：四座救援島的淺水區 */
export const ISLAND_SHALLOWS: Shallows = ISLE_SHALLOWS;

export function createIslandSeaTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = canvas2d();
  paintContours(ctx, { pixels: canvas.width, world: GROUND_SIZE }, ISLAND_SHALLOWS);
  // 板塊區的淺灘：板塊沉掉後仍看得出原本的範圍
  ctx.fillStyle = 'rgba(207,226,214,0.14)';
  for (const hex of TILE_CELLS) {
    hexPath(ctx, hex, HEX_RADIUS);
    ctx.fill();
  }
  // 格線畫全部 149 格（含登陸格）；救援島在格外，島上沒有格線
  ctx.strokeStyle = PALETTE.gridLine;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 0.065;
  for (const hex of SPACES) {
    hexPath(ctx, hex, HEX_RADIUS);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  return toTexture(canvas);
}
