import { describe, expect, it } from 'vitest';
import { SAFE_ISLES, SERPENT_STARTS, hexKey, isleOf, neighbors } from './board';
import { applyAction, legalActions } from './game';
import { createRandom } from './random';
import { moveRoutes, type Route } from './routes';
import { PLAYER_COUNTS, act, escapingAction, newGame, scenario, scrambleHidden } from './testing';
import type { ExplorerAt, GameState } from './types';

// 和 movement.test 相同的情境格子
const LAND = '-6,0';
const SEA = '-8,0';
// 最上面一排全是海：WEST 到 EAST 的最短路只有穿過 MIDDLE 一條
const WEST = '-4,-6';
const MIDDLE = '-2,-6';
const EAST = '0,-6';
const LANDING = hexKey(
  SAFE_ISLES[0]!.find((dock) => !SERPENT_STARTS.some((s) => hexKey(s) === hexKey(dock)))!,
);

const onTile = (cell: string): ExplorerAt => ({ kind: 'tile', cell });
const aboard = (boat: number): ExplorerAt => ({ kind: 'boat', boat });

const sailTo = (routes: readonly Route[], cell: string) =>
  routes.find(({ steps }) => {
    const last = steps.at(-1)!;
    return last.type === 'moveBoat' && last.cell === cell;
  });
const cellsOf = (route: Route) => route.steps.map((s) => (s.type === 'moveBoat' ? s.cell : null));

describe('一次走到底的路線', () => {
  it('陸上的人最多走到 3 步遠，步數就是路線長度', () => {
    const routes = moveRoutes(scenario({ explorers: [[0, onTile(LAND)]] }));
    const walks = routes.filter(({ steps }) => {
      const last = steps.at(-1)!;
      return last.type === 'moveExplorer' && last.to.kind === 'tile';
    });
    expect(Math.max(...walks.map((route) => route.steps.length))).toBe(3);
    for (const route of walks.filter((r) => r.steps.length === 1)) {
      const last = route.steps[0]!;
      if (last.type === 'moveExplorer' && last.to.kind === 'tile') {
        expect(neighbors(LAND)).toContain(last.to.cell);
      }
    }
  });

  it('泳者這回合只有一步；下水之後也不能接著走', () => {
    const swimmer = moveRoutes(scenario({ explorers: [[0, { kind: 'sea', cell: SEA }]] }));
    expect(swimmer.length).toBeGreaterThan(0);
    expect(swimmer.every((route) => route.steps.length === 1)).toBe(true);

    for (const { steps } of moveRoutes(scenario({ explorers: [[0, onTile(LAND)]] }))) {
      const wet = steps.slice(0, -1);
      expect(wet.some((s) => s.type === 'moveExplorer' && s.to.kind === 'sea')).toBe(false);
    }
  });

  it('載人的船繞開海蛇：不會穿過去，也不能開進那一格', () => {
    const state = scenario({
      explorers: [[0, aboard(0)]],
      boats: [WEST],
      serpents: [MIDDLE],
    });
    const around = sailTo(moveRoutes(state), EAST)!;
    expect(around.steps).toHaveLength(3);
    expect(cellsOf(around)).not.toContain(MIDDLE);
    // 開進海蛇那一格不再是合法終點（使用者 12-26 禁止自殺移動）
    expect(sailTo(moveRoutes(state), MIDDLE)).toBeUndefined();
  });

  it('空船不受海蛇影響，直接穿過去', () => {
    const state = scenario({ explorers: [[0, onTile(LAND)]], boats: [WEST], serpents: [MIDDLE] });
    expect(cellsOf(sailTo(moveRoutes(state), EAST)!)).toEqual([MIDDLE, EAST]);
  });

  it('換到旁邊的船再上岸是 2 步，並指出是哪一座島', () => {
    const behind = neighbors(LANDING).find(
      (cell) => isleOf(cell) === undefined && !SERPENT_STARTS.some((s) => hexKey(s) === cell),
    )!;
    const state = scenario({ explorers: [[0, aboard(0)]], boats: [behind, LANDING] });
    const rescue = moveRoutes(state).find((route) => route.isle !== undefined)!;
    expect(rescue.isle).toBe(isleOf(LANDING));
    expect(rescue.steps.map((s) => (s.type === 'moveExplorer' ? s.to : null))).toEqual([
      { kind: 'boat', boat: 1 },
      { kind: 'safe' },
    ]);
    expect(rescue.steps.reduce(act, state).explorers[0]!.at).toEqual({
      kind: 'safe',
      isle: isleOf(LANDING),
    });
  });

  it('受海豚保護的泳者：帶著海豚游和把海豚留下是兩條不同的路線', () => {
    const base = scenario({ explorers: [[0, { kind: 'sea', cell: '-8,0' }]] });
    const state: GameState = {
      ...base,
      settings: { ...base.settings, rules: { dolphins: true } },
      dolphins: [{ id: 0, cell: '-8,0', protects: 0 }],
      dolphinsPlaced: 1,
    };
    const routes = moveRoutes(state).filter(({ steps }) => {
      const last = steps.at(-1)!;
      return last.type === 'moveExplorer' && last.to.kind === 'sea' && last.to.cell === '-9,-1';
    });
    const carries = routes.map(({ steps }) => {
      const last = steps.at(-1)!;
      return last.type === 'moveExplorer' && last.dolphin === true;
    });
    expect(carries.sort()).toEqual([false, true]);
  });

  it('受海豚保護的泳者：帶著海豚可以一次走到有海蛇或鯊魚的格子，不帶就不行', () => {
    const base = scenario({
      explorers: [[0, { kind: 'sea', cell: '-8,0' }]],
      sharks: ['-9,-1'],
      serpents: ['-9,1'],
    });
    const state: GameState = {
      ...base,
      settings: { ...base.settings, rules: { dolphins: true } },
      dolphins: [{ id: 0, cell: '-8,0', protects: 0 }],
      dolphinsPlaced: 1,
    };
    const ends = moveRoutes(state).flatMap(({ steps }) => {
      const last = steps.at(-1)!;
      return steps.length === 1 && last.type === 'moveExplorer' && last.to.kind === 'sea'
        ? [`${last.to.cell} ${last.dolphin === true ? '帶' : '不帶'}`]
        : [];
    });
    expect(ends).toContain('-9,-1 帶');
    expect(ends).toContain('-9,1 帶');
    expect(ends).not.toContain('-9,-1 不帶');
    expect(ends).not.toContain('-9,1 不帶');
  });

  it('不是移動步驟就沒有路線', () => {
    expect(moveRoutes(newGame(4))).toEqual([]);
  });

  it.each(PLAYER_COUNTS)(
    '%i 人整局：每條路線都走得通，只穿過沒有後果的格子，也不含看不到的資訊',
    (players) => {
      let state: GameState = newGame(players, [players, 3, 1, 4]);
      const random = createRandom([players, 6, 6, 6]);
      let longest = 0;
      while (state.phase.kind !== 'over') {
        const { phase } = state;
        if (phase.kind === 'turn' && phase.step === 'move') {
          const before = JSON.stringify(state);
          const routes = moveRoutes(state);
          expect(JSON.stringify(state)).toBe(before);
          expect(moveRoutes(scrambleHidden(state, phase.player))).toEqual(routes);

          // 每個合法的單步移動都是一條 1 步的路線
          const singles = routes.filter((r) => r.steps.length === 1).map((r) => r.steps[0]);
          const legal = legalActions(state).filter((a) => a.type !== 'endMove');
          expect(new Set(singles.map((s) => JSON.stringify(s)))).toEqual(
            new Set(legal.map((a) => JSON.stringify(a))),
          );

          for (const { steps } of routes) {
            longest = Math.max(longest, steps.length);
            expect(steps.length).toBeLessThanOrEqual(phase.movesLeft);
            let walked = state;
            for (const [i, step] of steps.entries()) {
              const result = applyAction(walked, step);
              if (!result.ok) throw new Error(result.reason);
              if (i < steps.length - 1) expect(result.events).toHaveLength(1);
              walked = result.state;
            }
          }
        }
        state = act(state, escapingAction(state, random));
      }
      expect(longest).toBe(3);
    },
    120_000,
  );
});
