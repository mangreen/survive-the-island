import { describe, expect, it } from 'vitest';
import { act, newGame, playSetup, scenario, type Scenario } from './testing';
import type { ExplorerAt, GameResult, GameState, PlayerId, Tile } from './types';
import { viewFor } from './view';

const LAND = '-6,0';
const safe: ExplorerAt = { kind: 'safe', isle: 0 };
const volcano: Record<string, Tile> = { [LAND]: { terrain: 'mountain', back: 'volcano' } };

/** 依序給 [擁有者, 分值, 位置]，在第 turnCount 個回合翻出火山 */
function finish(
  people: readonly (readonly [PlayerId, number, ExplorerAt])[],
  turnCount = 8,
  extra: Partial<Scenario> = {},
): GameState {
  const base = scenario({
    explorers: people.map(([owner, , at]) => [owner, at] as const),
    tiles: volcano,
    ...extra,
  });
  const player = (turnCount - 1) % 4;
  const ready: GameState = {
    ...base,
    explorers: base.explorers.map((e, i) => ({ ...e, value: people[i]![1] })),
    turnCount,
    phase: { kind: 'turn', player, step: 'sink', movesLeft: 0, spent: [] },
  };
  return act(ready, { type: 'sinkTile', player, cell: LAND });
}

function result(state: GameState): GameResult {
  if (state.phase.kind !== 'over') throw new Error('還沒結束');
  return state.phase.result;
}

describe('回合數', () => {
  it('布置完是第 1 回合，每換一位加 1', () => {
    expect(newGame(4).turnCount).toBe(0);
    let { state } = playSetup(newGame(4), 'all');
    expect(state.turnCount).toBe(1);
    state = act(state, { type: 'endMove', player: 0 });
    state = {
      ...state,
      phase: { kind: 'turn', player: 0, step: 'roll', movesLeft: 0, spent: [] },
    };
    state = act(state, { type: 'rollDie', player: 0 });
    if (state.phase.kind === 'turn' && state.phase.step === 'creature') {
      state = act(state, { type: 'skipCreature', player: 0 });
    }
    expect(state.turnCount).toBe(2);
  });
});

describe('終局計分', () => {
  it('END-1、END-2：只算獲救者的分值，分數高的贏', () => {
    const state = finish([
      [0, 6, safe],
      [0, 5, { kind: 'tile', cell: LAND }],
      [1, 3, safe],
      [1, 4, safe],
      [2, 5, { kind: 'lost' }],
      [3, 4, { kind: 'sea', cell: '8,0' }],
    ]);
    expect(result(state).standings.map((s) => [s.player, s.score, s.rescued])).toEqual([
      [1, 7, 2],
      [0, 6, 1],
      [2, 0, 0],
      [3, 0, 0],
    ]);
    expect(result(state).winners).toEqual([1]);
  });

  it('END-3：同分時獲救人數多的贏', () => {
    const state = finish([
      [0, 6, safe],
      [1, 3, safe],
      [1, 3, safe],
    ]);
    expect(result(state).winners).toEqual([1]);
  });

  it('END-3：人數也相同時，進行過的回合少的贏', () => {
    // 第 6 回合結束：玩家 0、1 各進行 2 回合，玩家 2、3 各 1 回合
    const state = finish(
      [
        [0, 4, safe],
        [2, 4, safe],
      ],
      6,
    );
    expect(
      result(state)
        .standings.slice(0, 2)
        .map((s) => [s.player, s.turns]),
    ).toEqual([
      [2, 1],
      [0, 2],
    ]);
    expect(result(state).winners).toEqual([2]);
  });

  it('END-3：翻出火山的那一回合算進行過', () => {
    const state = finish([], 5);
    const turns = Object.fromEntries(result(state).standings.map((s) => [s.player, s.turns]));
    expect(turns).toEqual({ 0: 2, 1: 1, 2: 1, 3: 1 });
  });

  it('END-3：三項都相同就共享勝利', () => {
    const state = finish(
      [
        [1, 4, safe],
        [3, 4, safe],
        [0, 1, safe],
      ],
      8,
    );
    expect(result(state).winners).toEqual([1, 3]);
  });

  it('HID-3：終局只公開獲救者的分值', () => {
    const state = finish([
      [0, 6, safe],
      [0, 5, { kind: 'lost' }],
      [1, 3, safe],
    ]);
    for (const viewer of [0, 1, 2]) {
      expect(viewFor(state, viewer).explorers.map((e) => e.value)).toEqual([6, undefined, 3]);
    }
  });

  it('HID-3：還沒結束時，獲救者的分值照樣看不到', () => {
    const state = scenario({ explorers: [[0, safe]] });
    expect(viewFor(state, 0).explorers[0]).not.toHaveProperty('value');
  });

  it('改畫面資料的名次不會改到遊戲狀態', () => {
    const state = finish([[0, 6, safe]]);
    const view = viewFor(state, 0);
    if (view.phase.kind !== 'over') throw new Error('還沒結束');
    (view.phase.result.winners as number[]).push(9);
    expect(result(state).winners).toEqual([0]);
  });
});
