import type { PlayerView } from '@sti/rules';
import { describe, expect, it } from 'vitest';
import { distance } from '../paper/colorDistance';
import { PLAYER_COLORS } from '../paper/palette';
import { MARK_COLORS } from '../scene/marks';
import type { Subject } from './choices';
import { TINTS, subjectTint } from './tint';

const view = { explorers: [{ id: 4, color: 2 }] } as unknown as PlayerView;

describe('subjectTint', () => {
  it('人物是玩家顏色', () => {
    const subject: Subject = { key: 'explorer:4', kind: 'explorer', id: 4, cell: null };
    expect(subjectTint(view, subject)).toBe(PLAYER_COLORS[2]);
  });

  it('烏賊有自己的代表色，不和鯨魚共用', () => {
    const subject: Subject = { key: 'squid:2', kind: 'squid', id: 2, cell: null };
    expect(subjectTint(view, subject)).toBe(TINTS.squid);
    expect(TINTS.squid).not.toBe(TINTS.whale);
  });

  it('三種生物各有自己的代表色，船是棕色，選格子沒有', () => {
    const tints = (['serpent', 'shark', 'whale'] as const).map((creature) =>
      subjectTint(view, { key: creature, kind: 'creature', creature, id: 0, cell: null }),
    );
    expect(tints).toEqual([TINTS.serpent, TINTS.shark, TINTS.whale]);
    expect(subjectTint(view, { key: 'boat:1', kind: 'boat', id: 1, cell: null })).toBe(TINTS.boat);
    expect(subjectTint(view, { key: 'cell', kind: 'cell', cell: null })).toBeNull();
  });
});

describe('代表色的辨識度（OKLab ×100）', () => {
  const others = Object.entries(TINTS);

  it.each(others)('%s 和六個玩家色至少差 17', (_name, tint) => {
    for (const player of PLAYER_COLORS) expect(distance(tint, player)).toBeGreaterThanOrEqual(17);
  });

  it('船和生物彼此至少差 17', () => {
    for (const [a, colorA] of others) {
      for (const [b, colorB] of others) {
        if (a < b) expect(distance(colorA, colorB)).toBeGreaterThanOrEqual(17);
      }
    }
  });

  it('鯊魚綠和可選框線的綠至少差 25（兩者常常疊在一起）', () => {
    expect(distance(TINTS.shark, MARK_COLORS.choosable)).toBeGreaterThanOrEqual(25);
  });

  it('海蛇紅和目標框線的紅至少差 10、其他代表色和框線色至少差 17', () => {
    expect(distance(TINTS.serpent, MARK_COLORS.target)).toBeGreaterThanOrEqual(10);
    for (const tint of [TINTS.boat, TINTS.shark, TINTS.whale, TINTS.squid]) {
      expect(distance(tint, MARK_COLORS.target)).toBeGreaterThanOrEqual(17);
      expect(distance(tint, MARK_COLORS.selected)).toBeGreaterThanOrEqual(17);
    }
  });
});
