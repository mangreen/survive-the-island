import { describe, expect, it } from 'vitest';
import type { GameEvent, PlayerView } from '@sti/rules';
import { holdMillis, showFor, showMillis } from './shows';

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
    expect(show).toEqual({
      kind: 'dolphin',
      player: 0,
      explorer: 3,
      color: 2,
      path: ['0,0', '1,0', '2,0'],
    });
    expect(showMillis(show, false)).toBe(700 + 600 * 2 + 700);
  });

  it('沒有要演的事情', () => {
    expect(showFor([{ type: 'playSkipped', cause: 'player', player: 0 }], view)).toBeNull();
    expect(showMillis(null, false)).toBe(0);
  });
});

describe('翻開板塊的大場面', () => {
  const sunk: GameEvent = {
    type: 'tileSunk',
    cause: 'sink',
    player: 2,
    cell: '3,3',
    terrain: 'beach',
  };
  const fell: GameEvent = { type: 'explorerFellIn', cause: 'sink', explorerId: 3, cell: '3,3' };
  const reveal = (back: 'whirlpool' | 'volcano' | 'whale'): GameEvent => ({
    type: 'tileRevealed',
    cause: 'sink',
    cell: '3,3',
    back,
  });

  it('大漩渦列出所有被捲走的船、人物、生物', () => {
    const show = showFor(
      [
        sunk,
        fell,
        reveal('whirlpool'),
        { type: 'boatDestroyed', cause: 'whirlpool', boatId: 1, cell: '5,3' },
        { type: 'explorerLost', cause: 'whirlpool', explorerId: 3, cell: '3,3' },
        { type: 'creatureRemoved', cause: 'whirlpool', creature: 'shark', id: 0, cell: '4,2' },
      ],
      view,
    );
    expect(show).toEqual({
      kind: 'whirlpool',
      player: 2,
      cell: '3,3',
      swallowed: ['boat:1', 'explorer:3', 'creature:shark:0'],
    });
    expect(showMillis(show, false)).toBe(800 + 2200 + 1200);
    expect(showMillis(show, true)).toBeLessThan(showMillis(show, false));
  });

  it('火山記下翻出的人和原本站在上面的人物；演完才揭曉結果', () => {
    const show = showFor(
      [sunk, fell, reveal('volcano'), { type: 'gameEnded', cause: 'volcano' }],
      view,
    );
    expect(show).toEqual({ kind: 'volcano', player: 2, cell: '3,3', caught: ['explorer:3'] });
    expect(holdMillis(show, false)).toBe(showMillis(show, false));
  });

  it('其他板塊沒有大場面；骰子停下就能操作', () => {
    expect(showFor([sunk, reveal('whale')], view)).toBeNull();
    const die = showFor([rolled('shark')], view);
    expect(holdMillis(die, false)).toBe(1200);
    expect(showMillis(die, false)).toBeGreaterThan(1200);
  });
});
