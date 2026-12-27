import { describe, expect, it } from 'vitest';
import { squid, SQUID_RING, SQUID_STYLE } from './squidBody';

const ys = (flare?: number, wriggle?: number) => {
  const g = squid(SQUID_STYLE, true, SQUID_RING, {
    ...(flare === undefined ? {} : { flare }),
    ...(wriggle === undefined ? {} : { wriggle }),
  });
  return Array.from(g.getAttribute('position').array as Float32Array).filter((_, i) => i % 3 === 1);
};
const spread = (values: number[]) => Math.max(...values) - Math.min(...values);

describe('烏賊的腕：開合與蠕動', () => {
  it('不給動作就是原本的樣子；收攏讓腕上下的範圍變小、張開變大', () => {
    expect(ys(0)).toEqual(ys());
    expect(spread(ys(-1))).toBeLessThan(spread(ys()));
    expect(spread(ys(1))).toBeGreaterThan(spread(ys()));
  });

  it('蠕動的相位不同，形狀就不同；頭和身體（x 在腕根之前的頂點）不動', () => {
    const verts = (wriggle?: number) => {
      const g = squid(SQUID_STYLE, true, SQUID_RING, wriggle === undefined ? {} : { wriggle });
      return Array.from(g.getAttribute('position').array as Float32Array);
    };
    const [a, b, rest] = [verts(0), verts(Math.PI), verts()];
    expect(a).not.toEqual(b);
    let still = 0;
    for (let i = 0; i < a.length; i += 3) {
      // 紙偶座標往前是 +x；平移縮放後腕根大約在 x = −0.02 以前都是頭和身體
      if (rest[i]! < -0.1) {
        expect(a[i + 1]).toBeCloseTo(rest[i + 1]!, 5);
        still++;
      }
    }
    expect(still).toBeGreaterThan(100);
  });
});
