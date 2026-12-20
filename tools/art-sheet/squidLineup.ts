/**
 * 烏賊配色比較：每一列是一個方案，烏賊旁邊依序站著海蛇、鯊魚、鯨魚、海豚、船、三個人物，
 * 看顏色在同一畫面裡能不能一眼分開。只在沙盒看。
 */
import type * as THREE from 'three';
import { merge } from '../../apps/web/src/paper/cut';
import { PLAYER_COLORS } from '../../apps/web/src/paper/palette';
import { boat, dolphin, explorer } from '../../apps/web/src/paper/pieces';
import { serpent, shark, whale } from '../../apps/web/src/paper/seaBodies';
import { SQUID_SCHEMES, squidWith, type Style, type Variant } from './squid';

const SLOT = 0.98;
const SCALE = 0.4;

function row(style: Style): THREE.BufferGeometry {
  const items: { g: THREE.BufferGeometry; shift?: number; k?: number }[] = [
    { g: squidWith(style), shift: -0.22 },
    { g: serpent() },
    { g: shark() },
    { g: whale() },
    { g: dolphin() },
    { g: boat() },
    { g: explorer(PLAYER_COLORS[0]), k: 1.6 },
    { g: explorer(PLAYER_COLORS[5]), k: 1.6 },
    { g: explorer(PLAYER_COLORS[4]), k: 1.6 },
  ];
  const mid = (items.length - 1) / 2;
  return merge(
    items.map(({ g, shift = 0, k = 1 }, i) => {
      g.translate(shift, 0, 0);
      g.scale(SCALE * k, SCALE * k, SCALE * k);
      g.translate((i - mid) * SLOT, 0, 0);
      return g;
    }),
  );
}

export const SQUID_LINEUP: readonly Variant[] = Object.entries(SQUID_SCHEMES).map(
  ([name, style]) => ({ name, build: () => row(style) }),
);
