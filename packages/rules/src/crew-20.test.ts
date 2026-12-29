/** SET-9：2 人局每人 10 或 20 個人物（一人一色）。 */
import { describe, expect, it } from 'vitest';
import { applyAction, createGame, legalActions } from './game';
import { act, playSetup, scenario, settings } from './testing';
import type { Action, GameState, RejectReason } from './types';
import { viewFor } from './view';

const twenty = { ...settings(2), explorersPerPlayer: 20 as const };
const newTwenty = (seed = 1): GameState => createGame(twenty, [seed, 2, 2, 2]);
const rejects = (state: GameState, action: Action, reason: RejectReason) =>
  expect(applyAction(state, action)).toEqual({ ok: false, reason });
const firstTile = (state: GameState) => Object.keys(state.tiles)[0]!;

describe('2 人每人 20 個人物', () => {
  it('只有 2 人能開；人物數只能是 10 或 20', () => {
    for (const players of [3, 4, 5, 6]) {
      expect(() =>
        createGame({ ...settings(players), explorersPerPlayer: 20 }, [1, 2, 3, 4]),
      ).toThrow();
    }
    const bad = { ...settings(2), explorersPerPlayer: 15 } as unknown as typeof twenty;
    expect(() => createGame(bad, [1, 2, 3, 4])).toThrow();
  });

  it('SET-9：一人一色，每人 20 個人物（分值組成放兩份）、4 艘船', () => {
    const state = newTwenty();
    expect(state.supply).toHaveLength(2);
    expect(state.supply.map((values) => values.length)).toEqual([20, 20]);
    expect(state.supply[0]!.filter((v) => v === 1)).toHaveLength(6);
    expect(state.boatsToPlace).toEqual([4, 4]);
    const view = viewFor(state, 1);
    expect(view.unplaced.map((u) => u.color)).toEqual([1]);
    expect(view.unplacedCounts).toEqual([20, 20]);
  });

  it('每人 10 個人物時維持 10 個人物、2 艘船', () => {
    const state = createGame(settings(2), [1, 2, 3, 4]);
    expect(state.supply.map((values) => values.length)).toEqual([10, 10]);
    expect(state.boatsToPlace).toEqual([2, 2]);
  });

  it('SET-9：兩人輪流每次放 1 人，只能用自己的顏色', () => {
    let state = newTwenty();
    const cell = firstTile(state);
    rejects(
      state,
      { type: 'placeExplorer', player: 0, color: 1, cell, value: 1 },
      'not-your-color',
    );
    const colors = new Set(
      legalActions(state).map((a) => (a.type === 'placeExplorer' ? a.color : -1)),
    );
    expect([...colors]).toEqual([0]);
    state = act(state, { type: 'placeExplorer', player: 0, color: 0, cell, value: 6 });
    expect(state.phase).toEqual({ kind: 'placeExplorers', player: 1 });
    expect(state.supply[0]).toHaveLength(19);
    expect(state.supply[1]).toHaveLength(20);
  });

  it('SET-9：放完後每人 20 個人物、每片板塊 1 人，再各放 4 艘船', () => {
    const placed = playSetup(newTwenty(), 'explorers').state;
    for (const player of [0, 1]) {
      expect(placed.explorers.filter((e) => e.owner === player)).toHaveLength(20);
    }
    expect(new Set(placed.explorers.map((e) => (e.at.kind === 'tile' ? e.at.cell : ''))).size).toBe(
      40,
    );
    expect(placed.boatsToPlace).toEqual([4, 4]);
    const { state, actions } = playSetup(placed, 'boats');
    expect(state.boats).toHaveLength(8);
    expect(actions.map((a) => a.player)).toEqual([0, 1, 0, 1, 0, 1, 0, 1]);
  });

  it('HID-3：只看得到自己還沒放的分值', () => {
    const state = newTwenty();
    const scrambled: GameState = {
      ...state,
      supply: state.supply.map((values, color) => (color >= 1 ? values.map(() => 99) : values)),
    };
    expect(viewFor(scrambled, 0)).toEqual(viewFor(state, 0));
  });

  it('一回合仍是 3 點移動，可以移不同的人物', () => {
    let { state } = playSetup(newTwenty(3), 'all');
    const moved = new Set<number>();
    for (let i = 0; i < 3; i++) {
      const next = legalActions(state).find(
        (a) => a.type === 'moveExplorer' && !moved.has(a.explorer),
      );
      if (next?.type !== 'moveExplorer') throw new Error('應該可以移動');
      moved.add(next.explorer);
      state = act(state, next);
    }
    expect(moved.size).toBe(3);
    expect(state.phase).toMatchObject({ player: 0, step: 'sink' });
  });

  it('END-2：獲救人物的分數合計', () => {
    const base = playSetup(newTwenty(), 'all').state;
    const [a, b] = base.explorers.filter((e) => e.owner === 0);
    const cell = Object.keys(base.tiles)[0]!;
    const state: GameState = {
      ...base,
      tiles: { [cell]: { terrain: 'mountain', back: 'volcano' } },
      explorers: base.explorers.map((e) =>
        e.id === a!.id || e.id === b!.id ? { ...e, at: { kind: 'safe', isle: 0 } } : e,
      ),
      phase: { kind: 'turn', player: 0, step: 'sink', movesLeft: 0, spent: [] },
    };
    const over = act(state, { type: 'sinkTile', player: 0, cell });
    if (over.phase.kind !== 'over') throw new Error('應該結束');
    expect(over.phase.result.standings[0]).toMatchObject({
      player: 0,
      rescued: 2,
      score: a!.value + b!.value,
    });
  });
});

// 控制船的人數合併（原兩色用）改看 owner：同一位玩家的人物本來就合併計算
describe('控制船看玩家人數', () => {
  it('玩家 1 有 2 人、玩家 0 有 1 人：玩家 1 控制', () => {
    const base = scenario({
      explorers: [
        [0, { kind: 'boat', boat: 0 }],
        [1, { kind: 'boat', boat: 0 }],
        [1, { kind: 'boat', boat: 0 }],
      ],
      boats: ['-8,0'],
    });
    const state = (player: number): GameState => ({
      ...base,
      phase: { kind: 'turn', player, step: 'move', movesLeft: 3, spent: [] },
    });
    const sail = (player: number): Action => ({ type: 'moveBoat', player, boat: 0, cell: '-9,-1' });
    rejects(state(0), sail(0), 'not-controller');
    expect(applyAction(state(1), sail(1)).ok).toBe(true);
  });
});
