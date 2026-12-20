import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SEA_SHIFT, SEA_SIZE } from '../scene/layout';
import { serpent, shark, whale } from './seaBodies';
import { squid } from './squidBody';

/** 把幾何裡某一層材質（0 = 紙、1 = 水）的頂點抓出來 */
function vertices(
  geometry: THREE.BufferGeometry,
  layer: number,
  keep: (p: THREE.Vector3) => boolean,
) {
  const position = geometry.getAttribute('position');
  const out: THREE.Vector3[] = [];
  for (const group of geometry.groups.filter((g) => g.materialIndex === layer)) {
    for (let i = group.start; i < group.start + group.count; i++) {
      const j = geometry.index ? geometry.index.getX(i) : i;
      const p = new THREE.Vector3().fromBufferAttribute(position, j);
      if (keep(p)) out.push(p);
    }
  }
  return out;
}

const range = (points: readonly THREE.Vector3[], axis: 'x' | 'z') => {
  const values = points.map((p) => p[axis]);
  return { min: Math.min(...values), max: Math.max(...values) };
};

describe('水紋圈要像游泳圈：蓋得住露出水面的身體', () => {
  it.each([
    ['鯊魚', shark()],
    ['鯨魚', whale()],
    ['海蛇', serpent({})],
    ['烏賊', squid()],
  ])('%s', (_, figure) => {
    const body = vertices(figure, 0, (p) => p.y > 0);
    const ring = vertices(figure, 1, () => true);
    expect(body.length).toBeGreaterThan(0);
    expect(ring.length).toBeGreaterThan(0);
    for (const axis of ['x', 'z'] as const) {
      const [a, r] = [range(body, axis), range(ring, axis)];
      // 圈位置是使用者挑的：尾鰭、背鰭尖端可以出圈（x 方向最多 0.3），側向只容許一點點
      const slack = axis === 'x' ? 0.3 : 0.06;
      expect(r.min, `${axis} 左`).toBeLessThanOrEqual(a.min + slack);
      expect(r.max, `${axis} 右`).toBeGreaterThanOrEqual(a.max - slack);
    }
  });
});

describe('水紋圈和身體都留在自己的格子裡（單獨一隻、各種朝向）', () => {
  // 尖頂六角格：左右是平邊（內切圓半徑 1），上下是尖角
  const slack = (x: number, z: number) =>
    Math.min(
      ...[
        [1, 0],
        [0.5, Math.sqrt(3) / 2],
        [0.5, -Math.sqrt(3) / 2],
      ].map(([a, b]) => 1 - Math.abs(a! * x + b! * z)),
    );
  it.each([
    ['鯊魚', 'shark', shark()],
    ['鯨魚', 'whale', whale()],
    ['海蛇', 'serpent', serpent({})],
    ['烏賊', 'squid', squid()],
  ] as const)('%s', (_, type, figure) => {
    const points = [...vertices(figure, 0, (p) => p.y > 0), ...vertices(figure, 1, () => true)];
    const size = SEA_SIZE[type];
    const shift = SEA_SHIFT[type];
    let worst = Infinity;
    // layout 的朝向在 ±0.35 弧度內
    for (const yaw of [-0.35, -0.17, 0, 0.17, 0.35]) {
      const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
      for (const p of points) {
        const x = (c * p.x + s * p.z) * size + shift.x;
        const z = (-s * p.x + c * p.z) * size + shift.z;
        worst = Math.min(worst, slack(x, z));
      }
    }
    expect(worst).toBeGreaterThanOrEqual(0);
  });
});
