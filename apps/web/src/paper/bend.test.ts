import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { bendGeometry, bendPoint, densify } from './bend';

describe('彎身體', () => {
  it('沒有彎就原封不動', () => {
    expect(bendPoint([1.2, 0.3, 0.05], {})).toEqual([1.2, 0.3, 0.05]);
  });

  it('拱起時中心不動、頭尾往下；高度（離弧線的距離）保持', () => {
    const arch = { arch: 0.5 };
    expect(bendPoint([0, 0, 0], arch)).toEqual([0, 0, 0]);
    const [hx, hy] = bendPoint([1, 0, 0], arch);
    const [tx, ty] = bendPoint([-1, 0, 0], arch);
    expect(hy).toBeLessThan(0);
    expect(ty).toBeCloseTo(hy);
    expect(hx).toBeCloseTo(-tx);
    // 背上 0.4 高的點，離弧線還是 0.4
    const [bx, by] = bendPoint([1, 0.4, 0], arch);
    expect(Math.hypot(bx - hx, by - hy)).toBeCloseTo(0.4);
  });

  it('水平彎得夠緊會盤成一圈：身體兩端靠近、都落在以 1/curl 為半徑的圓上', () => {
    const curl = { curl: 2 };
    const head = bendPoint([1.5, 0, 0], curl);
    const tail = bendPoint([-1.5, 0, 0], curl);
    for (const [x, , z] of [head, tail]) expect(Math.hypot(x, z - 0.5)).toBeCloseTo(0.5);
    expect(head[2]).toBeGreaterThan(0);
  });

  it('抬頭是繞中心轉', () => {
    const [x, y] = bendPoint([1, 0, 0], { pitch: Math.PI / 2 });
    expect([Math.round(x), Math.round(y)]).toEqual([0, 1]);
  });

  it('外框切短之後，每條邊都不超過步長', () => {
    const points = densify(
      [
        [0, 0],
        [1, 0],
        [1, 1],
      ],
      0.25,
    );
    expect(points.length).toBeGreaterThanOrEqual(8);
    points.forEach((p, i) => {
      const q = points[(i + 1) % points.length]!;
      expect(Math.hypot(q[0] - p[0], q[1] - p[1])).toBeLessThanOrEqual(1.5 * 0.25 + 1e-9);
    });
  });

  it('整個幾何一起彎，頂點數不變', () => {
    const geometry = new THREE.BoxGeometry(2, 0.2, 0.1, 8, 1, 1);
    const count = geometry.getAttribute('position').count;
    bendGeometry(geometry, { arch: 1 });
    expect(geometry.getAttribute('position').count).toBe(count);
    geometry.computeBoundingBox();
    expect(geometry.boundingBox!.min.y).toBeLessThan(-0.2);
  });
});
