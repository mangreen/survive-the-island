import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { clipBelow } from './clip';

/** 一個三角形，每個頂點帶一個「顏色」值（= 它的 y，好驗證內插） */
function triangle(ys: [number, number, number]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const xs = [0, 1, 0];
  g.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      ys.flatMap((y, i) => [xs[i]!, y, 0]),
      3,
    ),
  );
  g.setAttribute('heat', new THREE.Float32BufferAttribute(ys, 1));
  return g;
}

function area(g: THREE.BufferGeometry): number {
  const p = g.getAttribute('position');
  let total = 0;
  for (let i = 0; i + 2 < p.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(p, i + k));
    total += new THREE.Triangle(a!, b!, c!).getArea();
  }
  return total;
}

describe('clipBelow：切掉水面以下', () => {
  it('整個在水面上的三角形原封不動，整個在水面下的全部消失', () => {
    expect(area(clipBelow(triangle([1, 2, 3])))).toBeCloseTo(area(triangle([1, 2, 3])));
    expect(clipBelow(triangle([-1, -2, -3])).getAttribute('position').count).toBe(0);
  });

  it('跨過水面的三角形只留上半（面積等於水面以上的部分），切口剛好在水面', () => {
    // 頂點 y = -1、-1、1：切在 y=0 剩上面的小三角形，相似比 1/2，面積 1/4
    const full = triangle([-1, -1, 1]);
    const clipped = clipBelow(full);
    expect(area(clipped)).toBeCloseTo(area(full) / 4);
    const p = clipped.getAttribute('position');
    for (let i = 0; i < p.count; i++) expect(p.getY(i)).toBeGreaterThanOrEqual(-1e-6);
  });

  it('其他屬性線性內插：新的頂點拿到水面上那個高度的值', () => {
    const clipped = clipBelow(triangle([-1, -1, 1]));
    const heat = clipped.getAttribute('heat');
    const p = clipped.getAttribute('position');
    for (let i = 0; i < p.count; i++) expect(heat.getX(i)).toBeCloseTo(p.getY(i));
  });

  it('可以指定水面高度', () => {
    const clipped = clipBelow(triangle([0, 2, 4]), 3);
    const p = clipped.getAttribute('position');
    expect(p.count).toBeGreaterThan(0);
    for (let i = 0; i < p.count; i++) expect(p.getY(i)).toBeGreaterThanOrEqual(3 - 1e-6);
  });
});
