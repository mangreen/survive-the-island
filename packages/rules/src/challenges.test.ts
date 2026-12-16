/** 挑戰 #2 撐到最後、#3 人數決勝、#4 全島沉沒（ADR-0011 M8-2）。 */
import { describe, expect, it } from 'vitest';
import { CELLS, hexKey, neighbors } from './board';
import { applyAction, legalActions } from './game';
import type { RulesSetting } from './rules';
import { finalResult } from './scoring';
import { act, scenario, type Scenario } from './testing';
import type { Explorer, GameState, Tile } from './types';

/** 直接擺盤面，再打開指定的規則 */
const withRules = (setup: Scenario, rules: RulesSetting): GameState => {
  const state = scenario(setup);
  return { ...state, settings: { ...state.settings, rules } };
};

const seaNextTo = (tiles: Record<string, Tile>, cell: string): string =>
  neighbors(cell).find((other) => !Object.hasOwn(tiles, other))!;

describe('CH-3 挑戰 #3 人數決勝', () => {
  const safe = (owner: number, value: number, id: number): Explorer => ({
    id,
    owner,
    color: owner,
    at: { kind: 'safe', isle: 0 },
    value,
  });
  /** 玩家 0、1、2 各自上岸的人物（值） */
  const result = (rules: RulesSetting | undefined, saved: number[][], turnCount = 9) => {
    const base = scenario({ explorers: [] });
    const explorers = saved.flatMap((values, owner) => values.map((v) => [owner, v] as const));
    const state: GameState = {
      ...base,
      settings: rules ? { ...base.settings, rules } : base.settings,
      explorers: explorers.map(([owner, value], id) => safe(owner, value, id)),
      turnCount,
    };
    return finalResult(state);
  };

  it('預設：分值高的贏，就算救出的人比較少', () => {
    const { winners, ranking } = result(undefined, [[6], [1, 1]]);
    expect(ranking).toBe('score');
    expect(winners).toEqual([0]);
  });

  it('開啟後：救出人數多的贏，就算分值低', () => {
    const { winners, ranking, standings } = result({ headcount: true }, [[6], [1, 1]]);
    expect(ranking).toBe('headcount');
    expect(winners).toEqual([1]);
    expect(standings.map((s) => s.player).slice(0, 2)).toEqual([1, 0]);
  });

  it('同樣人數：比分值總和（C3）', () => {
    const { winners } = result({ headcount: true }, [
      [1, 2],
      [5, 3],
      [1, 1],
    ]);
    expect(winners).toEqual([1]);
  });

  it('人數、分值都一樣：回合數少的贏；全部一樣才共享勝利', () => {
    // 這個盤面是 4 人局：進行 5 回合時玩家 0 有 2 回合、玩家 1 有 1 回合；4 回合時每人 1 回合
    expect(result({ headcount: true }, [[2], [2]], 5).winners).toEqual([1]);
    expect(result({ headcount: true }, [[2], [2]], 4).winners).toEqual([0, 1]);
  });
});

describe('CH-4 挑戰 #4 全島沉沒', () => {
  const last: Record<string, Tile> = { '-6,0': { terrain: 'beach', back: 'dolphin' } };
  const sinkStep = (rules: RulesSetting | undefined) => {
    const state = scenario({ explorers: [[0, { kind: 'safe', isle: 0 }]], tiles: last });
    const ready = { ...state, phase: { ...state.phase, step: 'sink' } } as GameState;
    return act(rules ? { ...ready, settings: { ...ready.settings, rules } } : ready, {
      type: 'sinkTile',
      player: 0,
      cell: '-6,0',
    });
  };

  it('最後一片板塊一移走，遊戲馬上結束', () => {
    const after = sinkStep({ sunkIsland: true });
    expect(after.phase).toMatchObject({ kind: 'over', cause: 'islandSunk' });
  });

  it('沒開的話照常：擲生物骰，遊戲繼續', () => {
    expect(sinkStep(undefined).phase).toMatchObject({ kind: 'turn', step: 'roll' });
  });

  it('結束時的事件有「結束原因」，板塊背面照樣翻給大家看', () => {
    const state = scenario({
      explorers: [[0, { kind: 'safe', isle: 0 }]],
      tiles: { '-6,0': { terrain: 'beach', back: 'volcano' } },
    });
    const ready = {
      ...state,
      settings: { ...state.settings, rules: { sunkIsland: true } },
      phase: { ...state.phase, step: 'sink' },
    } as GameState;
    const result = applyAction(ready, { type: 'sinkTile', player: 0, cell: '-6,0' });
    if (!result.ok) throw new Error(result.reason);
    expect(result.events).toContainEqual({
      type: 'tileRevealed',
      cause: 'sink',
      cell: '-6,0',
      back: 'volcano',
      asWhirlpool: true,
    });
    expect(result.events).toContainEqual({ type: 'gameEnded', cause: 'islandSunk' });
  });

  it('火山當作大漩渦：捲走附近的東西，遊戲繼續', () => {
    const tiles: Record<string, Tile> = {
      '-6,0': { terrain: 'mountain', back: 'volcano' },
      '-4,0': { terrain: 'mountain', back: 'dolphin' },
    };
    const sea = seaNextTo(tiles, '-6,0');
    const state = withRules(
      {
        explorers: [
          [0, { kind: 'safe', isle: 0 }],
          [1, { kind: 'sea', cell: sea }],
        ],
        tiles,
      },
      { sunkIsland: true },
    );
    const ready = { ...state, phase: { ...state.phase, step: 'sink' } } as GameState;
    const result = applyAction(ready, { type: 'sinkTile', player: 0, cell: '-6,0' });
    if (!result.ok) throw new Error(result.reason);
    expect(result.state.phase).toMatchObject({ kind: 'turn', step: 'roll' });
    expect(result.state.explorers[1]!.at).toEqual({ kind: 'lost' });
    expect(result.events.some((e) => e.type === 'gameEnded')).toBe(false);
    expect(result.events).toContainEqual(
      expect.objectContaining({ type: 'tileRevealed', back: 'volcano', asWhirlpool: true }),
    );
  });

  it('沒開 #2、#4：火山照樣爆發，遊戲結束', () => {
    const state = scenario({
      explorers: [[0, { kind: 'safe', isle: 0 }]],
      tiles: {
        '-6,0': { terrain: 'mountain', back: 'volcano' },
        '-4,0': { terrain: 'mountain', back: 'dolphin' },
      },
    });
    const ready = { ...state, phase: { ...state.phase, step: 'sink' } } as GameState;
    const after = act(ready, { type: 'sinkTile', player: 0, cell: '-6,0' });
    expect(after.phase).toMatchObject({ kind: 'over', cause: 'volcano' });
  });
});

describe('CH-2 挑戰 #2 撐到最後', () => {
  const tiles: Record<string, Tile> = {
    '-6,0': { terrain: 'mountain', back: 'whirlpool' },
    '-4,0': { terrain: 'mountain', back: 'volcano' },
  };

  it('最後一個人物被漩渦捲走，遊戲馬上結束', () => {
    const sea = seaNextTo(tiles, '-6,0');
    const state = withRules(
      { explorers: [[1, { kind: 'sea', cell: sea }]], tiles },
      { lastStand: true },
    );
    const ready = { ...state, phase: { ...state.phase, step: 'sink' } } as GameState;
    const after = act(ready, { type: 'sinkTile', player: 0, cell: '-6,0' });
    expect(after.phase).toMatchObject({ kind: 'over', cause: 'lastExplorer' });
  });

  it('最後一個人物上岸，遊戲馬上結束，並計入分數', () => {
    const swimmerAt = (cell: string) =>
      withRules({ explorers: [[0, { kind: 'sea', cell }]], tiles }, { lastStand: true });
    const cell = CELLS.map(hexKey).find((c) =>
      legalActions(swimmerAt(c)).some((a) => a.type === 'moveExplorer' && a.to.kind === 'safe'),
    )!;
    const state = swimmerAt(cell);
    const landing = legalActions(state).find(
      (a) => a.type === 'moveExplorer' && a.to.kind === 'safe',
    )!;
    const after = act(state, landing);
    expect(after.phase).toMatchObject({ kind: 'over', cause: 'lastExplorer' });
    if (after.phase.kind === 'over') expect(after.phase.result.winners).toEqual([0]);
  });

  it('場上還有人時，火山當作大漩渦，遊戲繼續', () => {
    const state = withRules(
      {
        explorers: [
          [0, { kind: 'tile', cell: '-2,0' }],
          [0, { kind: 'safe', isle: 0 }],
        ],
        tiles: { ...tiles, '-2,0': { terrain: 'mountain', back: 'dolphin' } },
      },
      { lastStand: true },
    );
    const ready = { ...state, phase: { ...state.phase, step: 'sink' } } as GameState;
    const after = act(ready, { type: 'sinkTile', player: 0, cell: '-4,0' });
    expect(after.phase).toMatchObject({ kind: 'turn', step: 'roll' });
  });

  it('火山當作大漩渦捲走最後一個人物：以「最後一個人物離場」結束，不是火山爆發', () => {
    const sea = seaNextTo(tiles, '-4,0');
    const state = withRules(
      { explorers: [[1, { kind: 'sea', cell: sea }]], tiles },
      { lastStand: true },
    );
    const ready = { ...state, phase: { ...state.phase, step: 'sink' } } as GameState;
    const after = act(ready, { type: 'sinkTile', player: 0, cell: '-4,0' });
    expect(after.phase).toMatchObject({ kind: 'over', cause: 'lastExplorer' });
  });

  it('板塊都沉光、場上還有人：略過沉板塊這一步，直接擲生物骰（C2）', () => {
    const sea = '-6,0';
    const state = withRules(
      { explorers: [[0, { kind: 'sea', cell: sea }]], tiles: {} },
      { lastStand: true },
    );
    const after = act(state, { type: 'endMove', player: 0 });
    expect(after.phase).toMatchObject({ kind: 'turn', step: 'roll', player: 0 });
  });

  it('沒開 #2：板塊還沒沉光，照常要沉板塊', () => {
    const state = scenario({ explorers: [[0, { kind: 'sea', cell: '-6,0' }]], tiles });
    expect(act(state, { type: 'endMove', player: 0 }).phase).toMatchObject({ step: 'sink' });
  });
});
