import type { PlayerView } from '@sti/rules';
import { describe, expect, it } from 'vitest';
import { PALETTE, PLAYER_COLORS } from '../paper/palette';
import type { Subject } from './choices';
import { subjectTint } from './tint';

const view = { explorers: [{ id: 4, color: 2 }] } as unknown as PlayerView;

describe('subjectTint', () => {
  it('人物是玩家顏色', () => {
    const subject: Subject = { key: 'explorer:4', kind: 'explorer', id: 4, cell: null };
    expect(subjectTint(view, subject)).toBe(PLAYER_COLORS[2]);
  });

  it('三種生物各有自己的代表色，彼此不同', () => {
    const tints = (['serpent', 'shark', 'whale'] as const).map((creature) =>
      subjectTint(view, { key: creature, kind: 'creature', creature, id: 0, cell: null }),
    );
    expect(tints).toEqual([PALETTE.serpentStripe, PALETTE.sharkSheen, PALETTE.whaleStripe]);
  });

  it('船有棕色、選格子沒有代表色', () => {
    expect(subjectTint(view, { key: 'boat:1', kind: 'boat', id: 1, cell: null })).not.toBeNull();
    expect(subjectTint(view, { key: 'cell', kind: 'cell', cell: null })).toBeNull();
  });
});
