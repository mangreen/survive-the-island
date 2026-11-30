/** SET-9：2 人各執兩色。 */
import { describe, expect, it } from 'vitest';
import { applyAction, createGame, legalActions } from './game';
import { act, playSetup, scenario, settings } from './testing';
import type { Action, GameState, RejectReason } from './types';
import { viewFor } from './view';

const two = { ...settings(2), twoColors: true };
const newTwo = (seed = 1): GameState => createGame(two, [seed, 2, 2, 2]);
const rejects = (state: GameState, action: Action, reason: RejectReason) =>
  expect(applyAction(state, action)).toEqual({ ok: false, reason });
const firstTile = (state: GameState) => Object.keys(state.tiles)[0]!;

describe('2 人各執兩色', () => {
  it('只有 2 人能開', () => {
    for (const players of [3, 4, 5, 6]) {
      expect(() => createGame({ ...settings(players), twoColors: true }, [1, 2, 3, 4])).toThrow();
    }
  });

  it('SET-9：四個顏色各 10 人，玩家 0 拿 0、1，玩家 1 拿 2、3', () => {
    const state = newTwo();
    expect(state.supply.map((values) => values.length)).toEqual([10, 10, 10, 10]);
    const view = viewFor(state, 1);
    expect(view.unplaced.map((u) => u.color)).toEqual([2, 3]);
    expect(view.unplacedCounts).toEqual([10, 10, 10, 10]);
  });

  it('沒開兩色時，2 人各一色', () => {
    const state = createGame(settings(2), [1, 2, 3, 4]);
    expect(state.supply).toHaveLength(2);
    expect(state.boatsToPlace).toEqual([2, 2]);
  });

  it('SET-9：兩人輪流，每次放 1 人，顏色在自己的兩色裡選', () => {
    let state = newTwo();
    const cell = firstTile(state);
    rejects(
      state,
      { type: 'placeExplorer', player: 0, color: 2, cell, value: 1 },
      'not-your-color',
    );
    rejects(
      state,
      { type: 'placeExplorer', player: 0, color: 9, cell, value: 1 },
      'not-your-color',
    );
    const colors = new Set(
      legalActions(state).map((a) => (a.type === 'placeExplorer' ? a.color : -1)),
    );
    expect([...colors]).toEqual([0, 1]);
    state = act(state, { type: 'placeExplorer', player: 0, color: 1, cell, value: 6 });
    expect(state.phase).toEqual({ kind: 'placeExplorers', player: 1 });
    expect(state.explorers[0]).toMatchObject({ owner: 0, color: 1 });
    expect(state.supply[1]).toHaveLength(9);
    expect(state.supply[0]).toHaveLength(10);
  });

  it('SET-9：放完後每色 10 人、每片板塊 1 人，再各放 4 艘船', () => {
    const placed = playSetup(newTwo(), 'explorers').state;
    for (const color of [0, 1, 2, 3]) {
      const mine = placed.explorers.filter((e) => e.color === color);
      expect(mine).toHaveLength(10);
      expect(mine.every((e) => e.owner === Math.floor(color / 2))).toBe(true);
    }
    expect(new Set(placed.explorers.map((e) => (e.at.kind === 'tile' ? e.at.cell : ''))).size).toBe(
      40,
    );
    expect(placed.boatsToPlace).toEqual([4, 4]);
    const { state, actions } = playSetup(placed, 'boats');
    expect(state.boats).toHaveLength(8);
    expect(actions.map((a) => a.player)).toEqual([0, 1, 0, 1, 0, 1, 0, 1]);
  });

  it('SET-9：控制船時兩色人數合併', () => {
    // 玩家 1 兩色各 1 人，玩家 0 一人。分色算是三方平手，合併算是玩家 1 控制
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
      settings: two,
      explorers: base.explorers.map((e, i) => ({ ...e, color: [0, 2, 3][i]! })),
      phase: { kind: 'turn', player, step: 'move', movesLeft: 3, spent: [] },
    });
    const sail = (player: number): Action => ({
      type: 'moveBoat',
      player,
      boat: 0,
      cell: '-9,-1',
    });
    rejects(state(0), sail(0), 'not-controller');
    expect(applyAction(state(1), sail(1)).ok).toBe(true);
  });

  it('HID-3：只看得到自己兩個顏色還沒放的分值', () => {
    const state = newTwo();
    const scrambled: GameState = {
      ...state,
      supply: state.supply.map((values, color) => (color >= 2 ? values.map(() => 99) : values)),
    };
    expect(viewFor(scrambled, 0)).toEqual(viewFor(state, 0));
  });

  it('SET-9：一回合可以混用兩色，仍是 3 點移動', () => {
    let { state } = playSetup(newTwo(3), 'all');
    const used = new Set<number>();
    for (let i = 0; i < 3; i++) {
      const next =
        legalActions(state).find(
          (a) => a.type === 'moveExplorer' && !used.has(state.explorers[a.explorer]!.color),
        ) ?? legalActions(state).find((a) => a.type === 'moveExplorer')!;
      if (next.type !== 'moveExplorer') throw new Error('應該可以移動');
      used.add(state.explorers[next.explorer]!.color);
      state = act(state, next);
    }
    expect([...used].sort()).toEqual([0, 1]);
    expect(state.phase).toMatchObject({ player: 0, step: 'sink' });
  });

  it('END-2：兩色分數合計', () => {
    const base = playSetup(newTwo(), 'all').state;
    const [a, b] = [0, 1].map((color) => base.explorers.find((e) => e.color === color)!);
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
