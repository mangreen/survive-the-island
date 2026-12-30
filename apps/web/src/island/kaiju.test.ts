import { describe, expect, it } from 'vitest';
import { KAIJU_DESIGNS, kaijuDesign, kaijuSpec, sailHeight } from './kaiju';
import { Spine, runsAt } from './loft';

const lofted = KAIJU_DESIGNS.filter((design) => design !== 'paper');

describe('怪獸：立體疊層方案的連續性（頭、身、尾、四肢不能四分五裂）', () => {
  it.each(lofted)('「%s」脊線的粗細沿線平滑變化，沒有突然的斷層', (design) => {
    const samples = new Spine(kaijuSpec(design).body).samples(200);
    for (let i = 1; i < samples.length; i++) {
      expect(Math.abs(samples[i]!.r - samples[i - 1]!.r)).toBeLessThan(0.02);
      expect(Math.abs(samples[i]!.d - samples[i - 1]!.d)).toBeLessThan(0.02);
    }
  });

  it.each(lofted)('「%s」身體正中間那片紙是連成一整片的（頭、頸、身、尾同一個輪廓）', (design) => {
    const samples = new Spine(kaijuSpec(design).body).samples(120);
    expect(runsAt(samples, 0)).toHaveLength(1);
  });

  it.each(lofted)('「%s」尾巴往後延伸、尾尖微微上翹，不往下彎', (design) => {
    const { body } = kaijuSpec(design);
    // 站點 0 是尾尖；往身體方向 y 不會變高（尾尖最高、尾根較低）
    for (let i = 0; i < 3; i++) expect(body[i]!.y).toBeGreaterThanOrEqual(body[i + 1]!.y);
    // 只是「微微」上翹：尾尖比最低處高不到 0.25
    const lowest = Math.min(...body.slice(0, 4).map((s) => s.y));
    expect(body[0]!.y - lowest).toBeLessThanOrEqual(0.25);
  });

  it.each(lofted)('「%s」背帆漸漸高起再漸漸低下，並一路延伸到尾巴', (design) => {
    const { sail } = kaijuSpec(design);
    const heights = Array.from({ length: 200 }, (_, i) =>
      sailHeight(sail, 0.2 + (i / 199) * (sail.to + 0.6 - 0.2)),
    );
    const peak = heights.indexOf(Math.max(...heights));
    for (let i = 1; i <= peak; i++)
      expect(heights[i]!).toBeGreaterThanOrEqual(heights[i - 1]! - 1e-9);
    for (let i = peak + 1; i < heights.length; i++)
      expect(heights[i]!).toBeLessThanOrEqual(heights[i - 1]! + 1e-9);
    // 最高點遠高於尾巴上的背鰭，而且背鰭一路連到尾巴（不是突然冒出來）
    expect(Math.max(...heights)).toBeGreaterThan(sail.fin * 4);
    expect(sailHeight(sail, sail.from * 0.6)).toBeGreaterThan(0);
    expect(sailHeight(sail, sail.from * 0.6)).toBeLessThanOrEqual(sail.fin + 1e-9);
    // 到脖子就收乾淨
    expect(sailHeight(sail, sail.to + 0.5)).toBeLessThan(0.01);
  });

  it.each(lofted)('「%s」腿與手臂的上端埋在身體裡（從身上長出來，不是貼在旁邊）', (design) => {
    const spec = kaijuSpec(design);
    const samples = new Spine(spec.body).samples(300);
    for (const root of [spec.leg[0]!, spec.arm[0]!]) {
      const nearest = Math.min(...samples.map((s) => Math.hypot(s.x - root.x, s.y - root.y) - s.r));
      expect(nearest).toBeLessThan(0);
    }
  });
});

describe('怪獸：每個方案都是完整的一隻', () => {
  it.each(KAIJU_DESIGNS)('「%s」腳踩在水面上（最低點在 y≈0 附近）', (design) => {
    const geometry = kaijuDesign(design);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    expect(box.min.y).toBeGreaterThan(-0.2);
    expect(box.min.y).toBeLessThan(0.2);
  });
});
