/** 生物離水（被打飛、潛行）的幾何也要標材質分組，否則用兩種材質畫時整隻不畫 */
import { describe, expect, it } from 'vitest';
import { squid } from './squidBody';

describe('烏賊的材質分組', () => {
  for (const [name, swim] of [
    ['在水面', true],
    ['離水（打飛、潛行）', false],
  ] as const) {
    it(`${name}：分組涵蓋整個幾何`, () => {
      const geometry = squid(undefined, swim);
      expect(geometry.groups.length).toBeGreaterThan(0);
      const count = geometry.index ? geometry.index.count : geometry.getAttribute('position').count;
      const covered = geometry.groups.reduce((sum, g) => sum + g.count, 0);
      expect(covered).toBe(count);
    });
  }
});
