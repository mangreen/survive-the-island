import { describe, expect, it } from 'vitest';
import { SMOKE_PUFFS, VOLCANO_DESIGNS, volcanoDesign } from './designs';
import { KAIJU_DESIGNS, kaijuDesign } from './kaiju';

function box(geometry: ReturnType<typeof kaijuDesign>) {
  geometry.computeBoundingBox();
  return geometry.boundingBox!;
}

describe('怪獸與火山造型', () => {
  it.each(KAIJU_DESIGNS)('怪獸「%s」有水紋圈，和海蛇、鯊魚同一套材質分組', (design) => {
    const geometry = kaijuDesign(design);
    // 分組 0 是紙、1 是水紋圈；沒有水紋圈的話場景不會套水材質
    const materials = new Set(geometry.groups.map((group) => group.materialIndex));
    expect(materials).toEqual(new Set([0, 1]));
    const { min, max } = box(geometry);
    expect(max.y - min.y).toBeGreaterThan(0.5);
    // 一隻怪獸要放得進一格（格寬 2），不能比兩格還長
    expect(max.x - min.x).toBeLessThan(3.2);
  });

  it.each(VOLCANO_DESIGNS)('火山「%s」放得進一格，而且有好幾層高度', (design) => {
    const { min, max } = box(volcanoDesign(design));
    expect(Math.max(max.x, -min.x)).toBeLessThanOrEqual(1.05);
    expect(Math.max(max.z, -min.z)).toBeLessThanOrEqual(1.05);
    expect(max.y).toBeGreaterThan(0.6);
  });

  it('火山口的煙越往上越大（離火山口越遠、越散開）', () => {
    for (let i = 1; i < SMOKE_PUFFS.length; i++) {
      expect(SMOKE_PUFFS[i]![1]).toBeGreaterThan(SMOKE_PUFFS[i - 1]![1]);
      expect(SMOKE_PUFFS[i]![2]).toBeGreaterThan(SMOKE_PUFFS[i - 1]![2]);
    }
  });
});
