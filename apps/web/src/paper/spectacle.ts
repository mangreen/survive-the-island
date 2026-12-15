/** 翻出大漩渦和火山爆發時演出用的紙藝模型。 */
import type * as THREE from 'three';
import { card, cross, ellipse, jitter, merge, place, slab, textured, type Point } from './cut';
import { PALETTE } from './palette';
import { ribbon } from './pieces';
import { createRng } from './random';

/** 火山從海面到火山口的高度 */
export const VOLCANO_HEIGHT = 2.1;

const LAYERS = 7;
const BASE_RADIUS = 1.75;
const TOP_RADIUS = 0.55;

/** 一層層往上疊的紙雕火山，原點在海面 */
export function volcano(): THREE.BufferGeometry {
  const rng = createRng(41);
  const parts: THREE.BufferGeometry[] = [];
  const thickness = VOLCANO_HEIGHT / LAYERS;
  for (let i = 0; i < LAYERS; i++) {
    const t = i / (LAYERS - 1);
    // 山腳斜、山頂陡
    const radius = BASE_RADIUS + (TOP_RADIUS - BASE_RADIUS) * t ** 0.75;
    const color = i % 2 ? PALETTE.volcanoRockLight : PALETTE.volcanoRock;
    const outline = jitter(ellipse(0, 0, radius, radius * 0.94, 11), radius * 0.07, rng, 2);
    parts.push(textured(slab(outline, color, i * thickness, thickness), 'rock'));
  }
  // 往三個方向流下來的岩漿：每一層露出一小段，連起來就是一條
  for (const [angle, reach] of [
    [0.9, 0],
    [2.35, 2],
    [4.3, 3],
    [5.6, 1],
  ] as const) {
    for (let i = reach; i < LAYERS; i++) {
      const t = i / (LAYERS - 1);
      const radius = BASE_RADIUS + (TOP_RADIUS - BASE_RADIUS) * t ** 0.75;
      const bend = angle + Math.sin(i * 1.9 + angle) * 0.09;
      const at = (r: number, a: number): Point => [Math.cos(a) * r, Math.sin(a) * r * 0.94];
      const wide = 0.13 + (1 - t) * 0.03;
      parts.push(
        slab(
          [
            at(0.3, bend - 0.2),
            at(radius * 1.07, bend - wide),
            at(radius * 1.07, bend + wide),
            at(0.3, bend + 0.2),
          ],
          i % 2 ? PALETTE.flame : PALETTE.lava,
          i * thickness + 0.02,
          thickness,
        ),
      );
    }
  }
  const top = VOLCANO_HEIGHT;
  parts.push(
    slab(ellipse(0, 0, TOP_RADIUS * 0.92, TOP_RADIUS * 0.86, 11), PALETTE.lava, top, 0.05),
    slab(ellipse(0, 0, TOP_RADIUS * 0.6, TOP_RADIUS * 0.56, 10), PALETTE.flame, top, 0.09),
    slab(ellipse(0, 0, TOP_RADIUS * 0.3, TOP_RADIUS * 0.28, 8), PALETTE.flameCore, top, 0.12),
  );
  // 火山口一圈鋸齒狀的岩片
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    parts.push(
      place(
        card(
          [
            [-0.09, 0],
            [0.09, 0],
            [0.04, 0.17],
            [-0.04, 0.17],
          ],
          PALETTE.volcanoRock,
          0.08,
        ),
        Math.cos(a) * TOP_RADIUS * 0.9,
        top,
        Math.sin(a) * TOP_RADIUS * 0.86,
        -a + Math.PI / 2,
      ),
    );
  }
  return merge(parts);
}

/** 從火山口往上噴的岩漿柱，底部在原點 */
export function lavaPlume(): THREE.BufferGeometry {
  const tongue = (width: number, height: number): Point[] => [
    [-width * 0.55, 0],
    [width * 0.55, 0],
    [width * 0.8, height * 0.34],
    [width * 0.42, height * 0.42],
    [width * 0.95, height * 0.72],
    [width * 0.28, height * 0.68],
    [width * 0.14, height],
    [-width * 0.18, height * 0.74],
    [-width * 0.66, height * 0.9],
    [-width * 0.5, height * 0.52],
    [-width, height * 0.5],
  ];
  return merge([
    cross(tongue(0.6, 1.9), PALETTE.lava, 0.04),
    cross(tongue(0.4, 1.45), PALETTE.flame, 0.07),
    cross(tongue(0.22, 1), PALETTE.flameCore, 0.1),
  ]);
}

export function lavaRock(): THREE.BufferGeometry {
  return merge([
    cross(ellipse(0, 0, 0.17, 0.15, 6), PALETTE.volcanoRock, 0.05),
    cross(ellipse(0.02, -0.01, 0.1, 0.09, 5), PALETTE.flame, 0.08),
  ]);
}

/** 圓齒邊的一團煙 */
export function smokePuff(color: string = PALETTE.smoke): THREE.BufferGeometry {
  // 五個圓瓣
  const outline = Array.from({ length: 40 }, (_, i): Point => {
    const angle = (i / 40) * Math.PI * 2;
    const radius = 0.4 + 0.1 * Math.sqrt(Math.abs(Math.sin(angle * 2.5)));
    return [Math.cos(angle) * radius, Math.sin(angle) * radius * 0.8];
  });
  return merge([cross(outline, color, 0.06)]);
}

export interface WhirlpoolShape {
  /** 外、中、內三圈，各轉各的 */
  readonly rings: readonly THREE.BufferGeometry[];
}

/** 半徑蓋到相鄰海格；陸地比水面高，自然會蓋住漩渦 */
export function whirlpoolRings(): WhirlpoolShape {
  const ring = (
    radius: number,
    inner: number,
    arms: number,
    color: string,
    y: number,
  ): THREE.BufferGeometry => {
    const parts = [textured(slab(ellipse(0, 0, radius, radius, 30), color, y, 0.016), 'water')];
    for (let arm = 0; arm < arms; arm++) {
      const from = (arm / arms) * Math.PI * 2;
      const path = Array.from({ length: 14 }, (_, i): Point => {
        const t = i / 13;
        const r = radius * 0.95 + (inner - radius * 0.95) * t;
        const angle = from + t * 2.5;
        return [Math.cos(angle) * r, Math.sin(angle) * r];
      });
      const foam = ribbon(path, 0.05, radius * 0.1);
      parts.push(
        slab(foam, arm % 2 ? PALETTE.seaLight : PALETTE.seaFoam, y + 0.014, 0.012, PALETTE.seaFoam),
      );
    }
    return merge(parts);
  };
  const core = ring(0.95, 0.12, 3, PALETTE.whirlCore, 0.11);
  const eye = slab(ellipse(0, 0, 0.24, 0.24, 14), PALETTE.ink, 0.135, 0.012);
  return {
    rings: [
      ring(2.85, 1.95, 7, PALETTE.whirlOuter, 0.035),
      ring(1.9, 0.95, 5, PALETTE.whirlMiddle, 0.072),
      merge([core, eye]),
    ],
  };
}

/** 往外擴的一圈水紋 */
export function foamRing(): THREE.BufferGeometry {
  const parts = Array.from({ length: 18 }, (_, i) => {
    const a = (i / 18) * Math.PI * 2;
    const path = Array.from({ length: 4 }, (_, k): Point => {
      const angle = a + (k / 3) * 0.26;
      return [Math.cos(angle), Math.sin(angle)];
    });
    return card(ribbon(path, 0.07, 0.03), PALETTE.seaFoam, 0.01, PALETTE.seaFoam);
  });
  const flat = merge(parts);
  flat.rotateX(-Math.PI / 2);
  return flat;
}

/** 船被打碎飛出去的木板 */
export function plank(): THREE.BufferGeometry {
  return merge([
    card(
      [
        [-0.2, -0.05],
        [0.2, -0.07],
        [0.22, 0.05],
        [-0.18, 0.07],
      ],
      PALETTE.wood,
      0.035,
    ),
    card(
      [
        [-0.2, -0.05],
        [-0.06, -0.06],
        [-0.08, 0.06],
        [-0.18, 0.07],
      ],
      PALETTE.woodDark,
      0.045,
    ),
  ]);
}

/** 擊退時炸開的紙星星：外層白、內層黃，平躺在水面上 */
export function starBurst(): THREE.BufferGeometry {
  const star = (outer: number, inner: number, color: string, thickness: number) =>
    card(
      Array.from({ length: 16 }, (_, i): Point => {
        const angle = (i / 16) * Math.PI * 2;
        const radius = i % 2 ? inner : outer;
        return [Math.cos(angle) * radius, Math.sin(angle) * radius];
      }),
      color,
      thickness,
    );
  const flat = merge([
    star(0.9, 0.42, PALETTE.seaFoam, 0.03),
    star(0.6, 0.28, PALETTE.flame, 0.05),
  ]);
  flat.rotateX(-Math.PI / 2);
  return flat;
}
