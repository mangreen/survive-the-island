import { describe, expect, it } from 'vitest';
import type { GameEvent, PlayerView } from '@sti/rules';
import { showFor, showMillis } from './shows';

const view = {
  explorers: [{ id: 3, owner: 0, color: 2, at: { kind: 'sea', cell: '2,0' } }],
  serpents: [],
  sharks: [{ id: 0, cell: '5,5' }],
  whales: [],
} as unknown as PlayerView;

const rolled = (die: 'serpent' | 'shark'): GameEvent => ({
  type: 'dieRolled',
  cause: 'die',
  player: 1,
  die,
});

describe('showFor', () => {
  it('擲骰會演出骰面；場上沒有那種生物時另外標記', () => {
    expect(showFor([rolled('shark')], view)).toEqual({
      kind: 'die',
      player: 1,
      die: 'shark',
      wasted: false,
    });
    expect(showFor([rolled('serpent')], view)).toMatchObject({ wasted: true });
  });

  it('海豚牌把整條路徑接起來', () => {
    const move = (from: string, to: string): GameEvent => ({
      type: 'explorerMoved',
      cause: 'tile',
      player: 0,
      explorerId: 3,
      from: { kind: 'sea', cell: from },
      to: { kind: 'sea', cell: to },
    });
    const show = showFor(
      [
        { type: 'tilePlayed', cause: 'tile', player: 0, tile: 'dolphin' },
        move('0,0', '1,0'),
        move('1,0', '2,0'),
      ],
      view,
    );
    expect(show).toEqual({ kind: 'dolphin', explorer: 3, color: 2, path: ['0,0', '1,0', '2,0'] });
    expect(showMillis(show, false)).toBe(700 + 600 * 2 + 700);
  });

  it('沒有要演的事情', () => {
    expect(showFor([{ type: 'playSkipped', cause: 'player', player: 0 }], view)).toBeNull();
    expect(showMillis(null, false)).toBe(0);
  });
});
