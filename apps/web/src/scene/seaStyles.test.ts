import { describe, expect, it } from 'vitest';
import { distance } from '../paper/colorDistance';
import { allReports } from './seaReport';
import {
  SEA_LEVELS,
  SEA_PALETTES,
  SEA_STYLES,
  depthAt,
  levelColors,
  levelOf,
  parseSeaStyle,
  seaStyleFrom,
} from './seaStyles';

describe('等高線海面', () => {
  it('?sea= 認得每個候選，不認得就維持目前的海面', () => {
    for (const style of SEA_STYLES) expect(seaStyleFrom(`?sea=${style}`)).toBe(style);
    expect(seaStyleFrom('')).toBe('classic');
    expect(seaStyleFrom('?sea=nope')).toBe('classic');
    expect(parseSeaStyle('slate-8')).toEqual(['slate', 8, 'stack']);
    expect(parseSeaStyle('lagoon-12-seam')).toEqual(['lagoon', 12, 'seam']);
    expect(parseSeaStyle('current-5-flat')).toEqual(['current', 5, 'flat']);
    expect(SEA_STYLES).toHaveLength(1 + 3 * 3 * 3);
    expect(parseSeaStyle('classic')).toBeNull();
  });

  it('越靠近安全島越淺、海中央最深，而且圈數都用得到', () => {
    // 淺水區中心（12.5, 10.2）在最淺的一圈；整片海的正中央最深
    expect(depthAt(12.5, 10.2)).toBe(0);
    expect(depthAt(0, 0)).toBeGreaterThan(depthAt(8, 6));
    expect(depthAt(8, 6)).toBeGreaterThan(depthAt(11, 8));
    for (const levels of SEA_LEVELS) {
      const used = new Set<number>();
      for (let x = -16; x <= 16; x += 0.25) {
        for (let z = -11; z <= 11; z += 0.25) used.add(levelOf(depthAt(x, z), levels));
      }
      expect(used.size, `圈數 ${levels}`).toBe(levels);
    }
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

  it.each(SEA_PALETTES)('%s：由淺到深一圈比一圈暗', (palette) => {
    for (const levels of SEA_LEVELS) {
      const colors = levelColors(palette, levels);
      expect(colors).toHaveLength(levels);
      const brightness = (hex: string) =>
        parseInt(hex.slice(1, 3), 16) + parseInt(hex.slice(3, 5), 16);
      colors
        .slice(1)
        .forEach((c, i) => expect(brightness(c)).toBeLessThanOrEqual(brightness(colors[i]!)));
    }
  });
});

/** 色差（OKLab×100，跟 paper/palette.test 同一把尺）。數字記在 docs/sea-colors.md */
describe('海面配色和棋子、淺水區的色差', () => {
  const reports = allReports([...SEA_LEVELS]);

  it('最淺的一圈要和島的淺水區／水紋圈分得開（≥ 3.5），否則淺水區會消失', () => {
    for (const r of reports) {
      expect(r.surfaces['島的淺水區／水紋圈'], `${r.palette}-${r.levels}`).toBeGreaterThanOrEqual(
        3.5,
      );
    }
  });

  it('鯨魚（深藍）和任何一圈都分得開：不小於目前海面的七成', () => {
    const baseline = Math.min(distance('#478290', '#2b46a5'), distance('#376e7f', '#2b46a5'));
    for (const r of reports) {
      expect(r.pieces['鯨魚身體'], `${r.palette}-${r.levels}`).toBeGreaterThanOrEqual(
        baseline * 0.7,
      );
    }
  });

  it('所有棋子（玩家、生物、船）和任何一圈的色差都 ≥ 8', () => {
    for (const r of reports) {
      for (const [name, value] of Object.entries(r.pieces)) {
        expect(value, `${r.palette}-${r.levels} ${name}`).toBeGreaterThanOrEqual(8);
      }
    }
  });

  it('相鄰兩圈看得出來（≥ 1.5），但不跳太大（≤ 12）', () => {
    for (const r of reports) {
      expect(r.step.min, `${r.palette}-${r.levels}`).toBeGreaterThanOrEqual(1.5);
      expect(r.step.max, `${r.palette}-${r.levels}`).toBeLessThanOrEqual(12);
    }
  });
});
