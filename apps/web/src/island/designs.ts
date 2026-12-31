/**
 * Island 的火山造型（開發比較用，網址加 `?designs`）。全部是原創造型，用紙片剪出來。
 * 怪獸的造型方案在 `kaiju.ts`。
 */
import type * as THREE from 'three';
import { card, ellipse, hexagon, jitter, merge, slab, textured } from '../paper/cut';
import { PALETTE } from '../paper/palette';
import { createRng } from '../paper/random';

export const VOLCANO_DESIGNS = ['smoke', 'stack', 'cone'] as const;
export type VolcanoDesign = (typeof VOLCANO_DESIGNS)[number];

// ───────────── 火山 ─────────────

/** 把紙片標成岩石紙紋；沒有紙紋屬性的零件合併會失敗，所以每一片都要標 */
const rock = <T extends THREE.BufferGeometry>(geometry: T): T => textured(geometry, 'rock');
const rocks = [PALETTE.volcanoRock, '#74503f', '#8f6650', '#a97d63', '#c49878'];

/** 一層不規則的岩石紙片（等高線那樣一層一層疊） */
function layer(
  cx: number,
  cz: number,
  rx: number,
  rz: number,
  y: number,
  thickness: number,
  color: string,
  seed: number,
): THREE.BufferGeometry {
  const outline = jitter(ellipse(cx, cz, rx, rz, 14), rx * 0.09, createRng(seed), 2);
  return rock(slab(outline, color, y, thickness));
}
const lavaSlab = (cx: number, cz: number, rx: number, rz: number, y: number, thickness = 0.03) =>
  rock(slab(ellipse(cx, cz, rx, rz, 12), PALETTE.lava, y, thickness));
/** 沿著階梯流下來的岩漿細條 */
function lavaStreaks(
  cx: number,
  cz: number,
  radii: readonly number[],
  rise: number,
  y0: number,
  angles: readonly number[],
): THREE.BufferGeometry[] {
  return angles.flatMap((angle) =>
    radii.slice(0, -1).map((outer, k) => {
      const inner = radii[k + 1]! - 0.02;
      const [dx, dz] = [Math.cos(angle), Math.sin(angle) * 0.92];
      const [px, pz] = [-dz * 0.075, dx * 0.075];
      return rock(
        slab(
          [
            [cx + dx * inner - px, cz + dz * inner - pz],
            [cx + dx * inner + px, cz + dz * inner + pz],
            [cx + dx * outer * 0.96 + px * 1.3, cz + dz * outer * 0.96 + pz * 1.3],
            [cx + dx * outer * 0.96 - px * 1.3, cz + dz * outer * 0.96 - pz * 1.3],
          ],
          PALETTE.lava,
          y0 + k * rise,
          0.03,
        ),
      );
    }),
  );
}
const base = (): THREE.BufferGeometry => rock(slab(hexagon(1.0), PALETTE.volcanoRock, 0, 0.12));

/** 火山口上方一串往上飄的煙：離火山口越遠越大（[x, 高於山頂, 半徑]，由下往上） */
export const SMOKE_PUFFS: readonly (readonly [number, number, number])[] = [
  [0.0, 0.22, 0.1],
  [0.08, 0.45, 0.14],
  [-0.04, 0.73, 0.19],
];

const smokeAbove = (top: number): THREE.BufferGeometry[] =>
  SMOKE_PUFFS.map(([x, rise, r]) =>
    rock(card(ellipse(x, top + rise, r, r * 0.8, 10), '#c3b3ab', 0.07)),
  );

/** 一疊由寬到窄的岩石層；回傳每層的半徑與頂面高度，給岩漿細條用 */
function stackOf(
  radii: readonly number[],
  y0: number,
  rise: number,
  seed: number,
  from = 0,
): THREE.BufferGeometry[] {
  return radii.map((r, k) =>
    layer(
      0,
      0,
      r,
      r * 0.9,
      y0 + k * rise,
      rise,
      rocks[Math.min(4, Math.floor((from + k) / 2))]!,
      seed + k,
    ),
  );
}

const volcanoFigures: Record<VolcanoDesign, () => THREE.BufferGeometry> = {
  // A 等高層疊冒煙：五層一層比一層小的岩石紙片，岩漿沿階梯流下，火山口冒煙
  smoke: () => {
    const radii = [0.92, 0.76, 0.6, 0.44, 0.28];
    const rise = 0.16;
    const top = 0.12 + radii.length * rise;
    return merge([
      base(),
      ...stackOf(radii, 0.12, rise, 11),
      lavaSlab(0, 0, 0.17, 0.15, top - 0.005),
      ...lavaStreaks(0, 0, [...radii, 0.17], rise, 0.12 + rise + 0.001, [0.5, 2.3, 4.2]),
      ...smokeAbove(top),
    ]);
  },
  // B 層疊接階梯錐冒煙：底下三層寬的等高層疊，上面接細密的階梯錐，山頂冒煙（比 A 高、頂更尖）
  stack: () => {
    const lower = [0.92, 0.77, 0.62];
    const upper = [0.48, 0.4, 0.33, 0.26, 0.2, 0.14];
    const [riseLow, riseUp] = [0.14, 0.12];
    const topLow = 0.12 + lower.length * riseLow;
    const top = topLow + upper.length * riseUp;
    return merge([
      base(),
      ...stackOf(lower, 0.12, riseLow, 21),
      ...stackOf(upper, topLow, riseUp, 31, 3),
      lavaSlab(0, 0, 0.1, 0.09, top - 0.005),
      ...lavaStreaks(
        0,
        0,
        [...lower, ...upper, 0.1],
        0.13,
        0.12 + riseLow + 0.001,
        [1.0, 3.4, 5.2],
      ),
      ...smokeAbove(top),
    ]);
  },
  // C 尖錐冒煙：九層又細又密的紙片疊成陡峭的錐，頂上岩漿口，一串煙往上飄
  cone: () => {
    const radii = [0.9, 0.78, 0.67, 0.57, 0.47, 0.38, 0.3, 0.22, 0.15];
    const rise = 0.14;
    const top = 0.12 + radii.length * rise;
    return merge([
      base(),
      ...stackOf(radii, 0.12, rise, 51),
      lavaSlab(0, 0, 0.1, 0.09, top - 0.005),
      ...lavaStreaks(0, 0, [...radii, 0.1], rise, 0.12 + rise + 0.001, [1.0, 3.4, 5.2]),
      ...smokeAbove(top),
    ]);
  },
};

export function volcanoDesign(design: VolcanoDesign): THREE.BufferGeometry {
  return volcanoFigures[design]();
}
