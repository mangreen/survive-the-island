import { describe, expect, it } from 'vitest';
import { neighbors } from './board';
import { paths } from './path';

const START = '-8,0';

describe('PATH 走法：不能停在出發格', () => {
  const all = () => true;
  const never = () => false;

  it('可以經過出發格，但任何走法的終點都不是出發格', () => {
    const found = paths(START, all, never, 3);
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((path) => path.at(-1) !== START)).toBe(true);
    // 走出去又走回來再往外走（經過原格）是允許的
    expect(found.some((path) => path.slice(0, -1).includes(START))).toBe(true);
  });

  it('走一步的走法就是相鄰格，不含出發格', () => {
    const one = paths(START, all, never, 1);
    expect(new Set(one.map((p) => p[0]))).toEqual(new Set(neighbors(START)));
  });
});
