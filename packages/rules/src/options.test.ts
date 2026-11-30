/** 房間設定的玩家模式，和遊戲結束條件。 */
import { describe, expect, it } from 'vitest';
import { applyAction, legalActions } from './game';
import { act, scenario } from './testing';
import type { Action, GameState, Tile } from './types';

const rejected = (state: GameState, action: Action) => applyAction(state, action).ok === false;

describe('玩家控制模式（預設）', () => {
  const state: GameState = {
    ...scenario({ explorers: [], sharks: ['-8,0'] }),
    phase: { kind: 'turn', player: 2, step: 'creature', die: 'shark', movesLeft: 0, spent: [] },
  };

  it('ROOM-3：由當回合玩家決定生物怎麼走，也可以不移動', () => {
    const options = legalActions(state);
    expect(options.every((o) => o.player === 2)).toBe(true);
    expect(options.map((o) => o.type)).toContain('skipCreature');
    expect(options.map((o) => o.type)).toContain('moveCreature');
    expect(rejected(state, { type: 'skipCreature', player: 1 })).toBe(true);
    expect(act(state, { type: 'skipCreature', player: 2 }).sharks).toEqual(state.sharks);
  });

  it('ROOM-5：由當回合玩家從合法板塊裡挑', () => {
    const sinking: GameState = {
      ...scenario({ explorers: [] }),
      phase: { kind: 'turn', player: 3, step: 'sink', movesLeft: 0, spent: [] },
    };
    const options = legalActions(sinking);
    expect(options.length).toBeGreaterThan(1);
    expect(options.every((o) => o.type === 'sinkTile' && o.player === 3)).toBe(true);
    const first = options[0]!;
    expect(rejected(sinking, { ...first, player: 0 } as Action)).toBe(true);
  });
});

describe('場上沒有人', () => {
  it('END-4：照樣一回合接一回合，直到火山翻出', () => {
    const tiles: Record<string, Tile> = {
      '-6,0': { terrain: 'beach', back: 'dolphin' },
      '-4,0': { terrain: 'forest', back: 'dolphin' },
      '-2,0': { terrain: 'mountain', back: 'volcano' },
    };
    let state = scenario({ explorers: [[0, { kind: 'safe', isle: 0 }]], tiles });
    const turns: number[] = [];
    for (let step = 0; state.phase.kind === 'turn'; step++) {
      expect(step).toBeLessThan(100);
      // 有生物可動就不動，手上有牌就不打，其餘取唯一或第一個選擇
      const options = legalActions(state);
      const next =
        options.find((o) => o.type === 'skipPlay' || o.type === 'skipCreature') ?? options[0]!;
      if (next.type === 'sinkTile') turns.push(next.player);
      state = act(state, next);
    }
    expect(turns).toEqual([0, 1, 2]);
    expect(state.phase.kind).toBe('over');
  });
});
