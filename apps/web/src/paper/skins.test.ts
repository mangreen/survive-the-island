import { describe, expect, it } from 'vitest';
import { SKIN_PATTERNS, SKIN_SIZE, skinHeights } from './skins';

const stats = (values: Float32Array) => {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length;
  return { mean, deviation: Math.sqrt(variance) };
};

describe('怪獸皮膚紋理（程式原創，不用任何外部圖片）', () => {
  it.each(SKIN_PATTERNS)('「%s」數值在 0..1，有明顯的凹凸起伏', (kind) => {
    const heights = skinHeights(kind);
    expect(heights).toHaveLength(SKIN_SIZE * SKIN_SIZE);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...heights)).toBeLessThanOrEqual(1);
    const { mean, deviation } = stats(heights);
    expect(deviation).toBeGreaterThan(0.15);
    expect(mean).toBeGreaterThan(0.3);
    expect(mean).toBeLessThan(0.9);
  });

  it.each(SKIN_PATTERNS)('「%s」可以無縫平鋪：邊緣接起來的差異不比內部相鄰像素大很多', (kind) => {
    const size = 128;
    const heights = skinHeights(kind, size);
    const at = (x: number, y: number) => heights[y * size + x]!;
    let inner = 0;
    let seam = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size - 1; x++) inner += Math.abs(at(x + 1, y) - at(x, y));
      seam += Math.abs(at(0, y) - at(size - 1, y));
    }
    // 接縫處的平均差異和內部相鄰像素同一個量級（沒有接縫就不會差很多）
    expect(seam / size).toBeLessThan((inner / (size * (size - 1))) * 3 + 0.05);
  });

  it('兩種皮膚長得不一樣，而且每次產生的結果一樣（沒有隨機）', () => {
    const [a, b] = [skinHeights('lizard', 64), skinHeights('pebble', 64)];
    expect(Array.from(a)).not.toEqual(Array.from(b));
    expect(Array.from(skinHeights('lizard', 64))).toEqual(Array.from(a));
  });
});
