import { describe, expect, it } from 'vitest';
import { CAMPS, CAMP_RADIUS } from '../board/atlantis';
import { ellipse } from '../paper/cut';
import { carveBay } from './bay';

describe('carveBay', () => {
  it('草地讓出營地：沒有任何頂點留在圓裡，圓外的頂點不動', () => {
    for (const camp of CAMPS) {
      const meadow = { x: Math.sign(camp.x) * 13.8, z: Math.sign(camp.z) * 11.3 };
      const outline = ellipse(meadow.x, meadow.z, 3.1, 2.7, 48);
      const radius = CAMP_RADIUS * 1.18;
      const carved = carveBay(outline, camp, radius, meadow);
      carved.forEach(([x, z], i) => {
        expect(Math.hypot(x - camp.x, z - camp.z)).toBeGreaterThanOrEqual(radius - 1e-3);
        const [ox, oz] = outline[i]!;
        if (Math.hypot(ox - camp.x, oz - camp.z) >= radius) expect([x, z]).toEqual([ox, oz]);
      });
    }
  });
});
