/** 生物不可以比一格還長：格子一格寬 2（平邊到平邊），沿著水平方向量 */
import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DOLPHIN_SIZE, dolphin } from './pieces';
import { SHARK_REST, WHALE_REST, serpent, shark, whale } from './seaBodies';

const CELL = 2;
const length = (geometry: THREE.BufferGeometry, scale = 1) => {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  return (box.max.x - box.min.x) * scale;
};

describe('生物長度', () => {
  it.each([
    ['海豚', length(dolphin(), DOLPHIN_SIZE)],
    ['鯊魚', length(shark(0, { ...SHARK_REST, dry: true }))],
    ['鯨魚', length(whale(1, { ...WHALE_REST, dry: true }))],
    ['海蛇（吐舌）', length(serpent({ tongue: 1, dry: true }))],
  ])('%s不超過一格寬', (_, size) => {
    expect(size).toBeLessThanOrEqual(CELL);
  });
});
