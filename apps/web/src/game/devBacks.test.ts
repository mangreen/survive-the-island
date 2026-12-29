import { createRoom } from '@sti/room';
import type { Action, GameSettings, TileKind } from '@sti/rules';
import { settings } from '@sti/rules/testing';
import { describe, expect, it } from 'vitest';
import { backChoices, onlyBack, type DevBacks } from './devBacks';
import { localPort } from './roomPort';

const sink = (cell: string): Action => ({ type: 'sinkTile', player: 0, cell });
const backs: DevBacks = { a: 'whale', b: 'shark', c: 'whale', d: 'volcano' };
const actions = [sink('a'), sink('b'), sink('c'), { type: 'skipPlay', player: 0 } as Action];

describe('開發者模式：翻板塊時指定背面', () => {
  it('依背面種類統計能沉的板塊，順序固定、沒有可沉的種類不列', () => {
    expect(backChoices(actions, backs)).toEqual([
      { kind: 'shark', count: 1 },
      { kind: 'whale', count: 2 },
    ]);
  });

  it('沒有背面資料（一般房間）或沒有沉板塊動作時，什麼都不列、不篩', () => {
    expect(backChoices(actions, undefined)).toEqual([]);
    expect(backChoices([{ type: 'skipPlay', player: 0 }], backs)).toEqual([]);
    expect(onlyBack(actions, undefined, 'whale')).toBe(actions);
  });

  it('選了背面之後只留下相符的板塊，其他動作原樣保留；不選就是全部', () => {
    expect(onlyBack(actions, backs, null)).toBe(actions);
    const kept = onlyBack(actions, backs, 'whale');
    expect(
      kept.filter((a) => a.type === 'sinkTile').map((a) => (a as { cell: string }).cell),
    ).toEqual(['a', 'c']);
    expect(kept.some((a) => a.type === 'skipPlay')).toBe(true);
  });

  it('只有開發者房間的狀態帶背面（HID）；背面和房間裡的板塊一一對得上', () => {
    const setup = (): Parameters<typeof createRoom>[0] => ({
      settings: settings(2) as GameSettings,
      seed: [1, 2, 3, 4],
      botSeed: 4,
      seats: ['human', 'bot'],
    });
    const plain = localPort(createRoom(setup()));
    const dev = localPort(createRoom(setup(), [], undefined, { dev: true }));
    return Promise.all([plain.state(0), dev.state(0)]).then(([a, b]) => {
      expect(a.devBacks).toBeUndefined();
      expect(JSON.stringify(a)).not.toContain('devBacks');
      const tiles = b.view.tiles.map((t) => t.cell).sort();
      expect(Object.keys(b.devBacks!).sort()).toEqual(tiles);
      const kinds: TileKind[] = Object.values(b.devBacks!);
      expect(kinds.length).toBe(tiles.length);
    });
  });
});
