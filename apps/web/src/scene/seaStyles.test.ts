import { describe, expect, it } from 'vitest';
import { distance } from '../paper/colorDistance';
import { seaReport } from './seaReport';
import { SEA_LEVELS, depthAt, levelColors, levelOf } from './seaStyles';

describe('等高線海面', () => {
  it('越靠近安全島越淺、海中央最深，而且每一圈都用得到', () => {
    // 淺水區中心（12.5, 10.2）在最淺的一圈；整片海的正中央最深
    expect(depthAt(12.5, 10.2)).toBe(0);
    expect(depthAt(0, 0)).toBeGreaterThan(depthAt(8, 6));
    expect(depthAt(8, 6)).toBeGreaterThan(depthAt(11, 8));
    const used = new Set<number>();
    for (let x = -16; x <= 16; x += 0.25) {
      for (let z = -11; z <= 11; z += 0.25) used.add(levelOf(depthAt(x, z)));
    }
    expect(used.size).toBe(SEA_LEVELS);
  });

  it('四座島對稱：四個島中心都一樣淺', () => {
    for (const [sx, sz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ] as const) {
      expect(depthAt(sx * 12.5, sz * 10.2)).toBe(0);
    }
  });

  it('由淺到深一圈比一圈暗', () => {
    const colors = levelColors();
    expect(colors).toHaveLength(SEA_LEVELS);
    const brightness = (hex: string) =>
      parseInt(hex.slice(1, 3), 16) + parseInt(hex.slice(3, 5), 16);
    colors
      .slice(1)
      .forEach((c, i) => expect(brightness(c)).toBeLessThanOrEqual(brightness(colors[i]!)));
  });
});

/** 色差（OKLab×100，跟 paper/palette.test 同一把尺）。數字記在 docs/sea-colors.md */
describe('海面配色和棋子、淺水區的色差', () => {
  const report = seaReport();

  it('最淺的一圈要和島的淺水區／水紋圈分得開（≥ 3.5），否則淺水區會消失', () => {
    expect(report.surfaces['島的淺水區／水紋圈']).toBeGreaterThanOrEqual(3.5);
  });

  it('鯨魚（深藍）和任何一圈都分得開：不小於舊海面的七成', () => {
    const baseline = Math.min(distance('#478290', '#2b46a5'), distance('#376e7f', '#2b46a5'));
    expect(report.pieces['鯨魚身體']).toBeGreaterThanOrEqual(baseline * 0.7);
  });

  it('所有棋子（玩家、生物、船）和任何一圈的色差都 ≥ 8', () => {
    for (const [name, value] of Object.entries(report.pieces)) {
      expect(value, name).toBeGreaterThanOrEqual(8);
    }
  });

  it('相鄰兩圈看得出來（≥ 1.5），但不跳太大（≤ 12）', () => {
    expect(report.step.min).toBeGreaterThanOrEqual(1.5);
    expect(report.step.max).toBeLessThanOrEqual(12);
  });
});
