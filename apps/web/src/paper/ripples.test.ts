import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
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
      // 允許尾鰭、背鰭尖端少量出圈
      expect(r.min, `${axis} 左`).toBeLessThanOrEqual(a.min + 0.06);
      expect(r.max, `${axis} 右`).toBeGreaterThanOrEqual(a.max - 0.06);
    }
  });

  it('圈不超過一格太多：長半徑乘上棋子倍率不超過外接圓半徑的 1.0 倍', () => {
    // 六角格外接圓半徑 1.155；圈的長邊中心偏移 + 半徑，乘上 layout 的 SEA_SIZE
    const reach = (figure: THREE.BufferGeometry, size: number) => {
      const ring = vertices(figure, 1, () => true);
      const x = range(ring, 'x');
      return Math.max(Math.abs(x.min), Math.abs(x.max)) * size;
    };
    expect(reach(serpent({}), 1.15)).toBeLessThanOrEqual(1.155);
    expect(reach(whale(), 1.05)).toBeLessThanOrEqual(1.155);
    expect(reach(shark(), 1.15)).toBeLessThanOrEqual(1.155);
    expect(reach(squid(), 1.1)).toBeLessThanOrEqual(1.155);
  });
});
