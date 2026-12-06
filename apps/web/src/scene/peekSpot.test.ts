import { describe, expect, it } from 'vitest';
import { nearestCenter, peekSpot } from './peekSpot';

const center = { x: 4, z: 3.46 };

describe('探頭的位置', () => {
  it('在被選的人後方，離鏡頭比人遠', () => {
    for (const person of [
      { x: 4, z: 3.46 },
      { x: 4.5, z: 3.8 },
      { x: 3.5, z: 3.1 },
    ]) {
      const spot = peekSpot(person, center);
      expect(spot.z).toBeLessThanOrEqual(person.z - 0.2);
    }
  });

  it('不超出這一格的後方範圍，也往人物的另一側靠一點', () => {
    const spot = peekSpot({ x: 4.6, z: 3.0 }, center);
    expect(spot.z).toBeGreaterThanOrEqual(center.z - 0.6);
    expect(spot.x).toBeLessThan(center.x);
    expect(spot.face).toBe(1);
    expect(peekSpot({ x: 3.4, z: 3.5 }, center)).toMatchObject({ face: -1 });
  });

  it('找最近的格子中心；太遠就不算在格子裡', () => {
    const centers = [center, { x: 6, z: 3.46 }];
    expect(nearestCenter({ x: 5.4, z: 3.5 }, centers)).toBe(centers[1]);
    expect(nearestCenter({ x: 20, z: 20 }, centers)).toBeNull();
    expect(peekSpot({ x: 20, z: 20 }, null).z).toBeCloseTo(19.48, 2);
  });
});
