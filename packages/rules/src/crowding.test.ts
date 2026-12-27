/** 挑戰 #1 擁擠、#5 大擁擠（ADR-0011 M8-3，引擎部分）。 */
import { describe, expect, it } from 'vitest';
import { CELLS, hexKey, neighbors } from './board';
import { applyAction, createGame, legalActions } from './game';
import type { RulesSetting } from './rules';
import { act, scenario, settings, type Scenario } from './testing';
import type { GameSettings, GameState, Tile } from './types';

const withRules = (setup: Scenario, rules: RulesSetting): GameState => {
  const state = scenario(setup);
  return { ...state, settings: { ...state.settings, rules } };
};
const game = (players: number, rules: RulesSetting): GameState =>
  createGame({ ...settings(players), rules } as GameSettings, [1, 2, 3, 4]);

const SEA = CELLS.map(hexKey);

describe('CH-1 挑戰 #1 擁擠：開局的人物放置', () => {
  const state = game(4, { crowded: true });
  const coast = (cell: string) =>
    neighbors(cell).some((other) => !Object.hasOwn(state.tiles, other));
  const inland = Object.keys(state.tiles).find((cell) => !coast(cell))!;
  const shore = Object.keys(state.tiles).find(coast)!;
  const place = (from: GameState, player: number, cell: string, value = 1) =>
    applyAction(
      { ...from, phase: { kind: 'placeExplorers', player } },
      {
        type: 'placeExplorer',
        player,
        color: player,
        cell,
        value,
      },
    );

  it('內陸板塊可以放 2 個（不同顏色），第 3 個不行', () => {
    const first = act(state, {
      type: 'placeExplorer',
      player: 0,
      color: 0,
      cell: inland,
      value: 1,
    });
    const second = place(first, 1, inland);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(place(second.state, 2, inland)).toEqual({ ok: false, reason: 'tile-occupied' });
  });

  it('同一個顏色不能在同一格放 2 個', () => {
    const first = act(state, {
      type: 'placeExplorer',
      player: 0,
      color: 0,
      cell: inland,
      value: 1,
    });
    expect(place(first, 0, inland, 2)).toEqual({ ok: false, reason: 'own-color-on-tile' });
  });

  it('海岸板塊只能放 1 個，不用先放滿也能疊內陸', () => {
    const first = act(state, { type: 'placeExplorer', player: 0, color: 0, cell: shore, value: 1 });
    expect(place(first, 1, shore)).toEqual({ ok: false, reason: 'tile-occupied' });
    // 還有很多空板塊，內陸就已經可以疊
    const stacked = act(first, {
      type: 'placeExplorer',
      player: 1,
      color: 1,
      cell: inland,
      value: 1,
    });
    expect(place(stacked, 2, inland).ok).toBe(true);
  });

  it('沒開的話照舊：板塊還有空的就不能疊', () => {
    const base = game(4, {});
    const first = act(base, { type: 'placeExplorer', player: 0, color: 0, cell: inland, value: 1 });
    expect(place(first, 1, inland)).toEqual({ ok: false, reason: 'tile-occupied' });
  });

  it('合法動作和實際判斷一致：放完人物後每位玩家都有地方放', () => {
    let current = state;
    while (current.phase.kind === 'placeExplorers') {
      const options = legalActions(current);
      expect(options.length).toBeGreaterThan(0);
      current = act(current, options[options.length - 1]!);
    }
    expect(current.explorers).toHaveLength(40);
  });
});

describe('CH-5 挑戰 #5 大擁擠：開局', () => {
  it('5、6 人都是 10 個人物全上場、每人 2 艘船', () => {
    for (const players of [5, 6]) {
      const state = game(players, { packed: true });
      expect(state.supply.every((values) => values.length === 10)).toBe(true);
      expect(state.boatsToPlace).toEqual(Array(players).fill(2));
    }
    const normal = game(5, {});
    expect(normal.supply[0]).toHaveLength(8);
    expect(normal.boatsToPlace).toEqual([1, 1, 2, 2, 2]);
  });

  it('板塊放滿之後才能疊，每格最多 2 個，不能疊在自己顏色上', () => {
    let state = game(5, { packed: true });
    let placed = 0;
    while (placed < 40) {
      const action = legalActions(state)[0]!;
      expect(
        Object.keys(state.tiles).length >
          new Set(state.explorers.map((e) => (e.at as { cell: string }).cell)).size,
      ).toBe(true);
      state = act(state, action);
      placed++;
    }
    // 現在 40 片板塊各 1 個人物：只能疊在別人的板塊上
    const player = (state.phase as { player: number }).player;
    const options = legalActions(state);
    expect(options.length).toBeGreaterThan(0);
    for (const action of options) {
      if (action.type !== 'placeExplorer') throw new Error('應該只有放人物');
      const there = state.explorers.filter((e) => (e.at as { cell: string }).cell === action.cell);
      expect(there).toHaveLength(1);
      expect(there[0]!.owner).not.toBe(player);
    }
  });
});

describe('CH-5 沉板塊後的迷你移動', () => {
  const tiles: Record<string, Tile> = {
    '-6,0': { terrain: 'beach', back: 'dolphin' },
    '-4,0': { terrain: 'beach', back: 'dolphin' },
  };
  const sinkStep = (state: GameState) =>
    ({ ...state, phase: { ...state.phase, step: 'sink' } }) as GameState;
  const sunk = (setup: Scenario, back: Tile['back'] = 'dolphin') => {
    const base = withRules(
      { ...setup, tiles: { ...tiles, '-6,0': { terrain: 'beach', back } } },
      { packed: true },
    );
    return act(sinkStep(base), { type: 'sinkTile', player: 0, cell: '-6,0' });
  };

  it('落水人物的主人依座位順序（翻板的人先）各有 1 點，只能動剛落水的人物', () => {
    const after = sunk({
      explorers: [
        [1, { kind: 'tile', cell: '-6,0' }],
        [0, { kind: 'tile', cell: '-6,0' }],
        [0, { kind: 'tile', cell: '-4,0' }],
      ],
    });
    expect(after.phase).toMatchObject({
      step: 'mini',
      player: 0,
      queue: [
        { player: 0, explorers: [1] },
        { player: 1, explorers: [0] },
      ],
    });
    const actions = legalActions(after);
    expect(actions.every((a) => a.player === 0)).toBe(true);
    const movers = new Set(actions.flatMap((a) => (a.type === 'moveExplorer' ? [a.explorer] : [])));
    expect([...movers]).toEqual([1]);
    expect(actions.some((a) => a.type === 'endMove')).toBe(true);
  });

  it('用掉移動或放棄之後換下一位，全部做完才擲生物骰（回合還是翻板的人）', () => {
    const after = sunk({
      explorers: [
        [1, { kind: 'tile', cell: '-6,0' }],
        [0, { kind: 'tile', cell: '-6,0' }],
      ],
    });
    const move = legalActions(after).find((a) => a.type === 'moveExplorer')!;
    const second = act(after, move);
    expect(second.phase).toMatchObject({ step: 'mini', queue: [{ player: 1, explorers: [0] }] });
    // 輪到玩家 1 時，玩家 0 不能動
    expect(applyAction(second, { type: 'endMove', player: 0 })).toEqual({
      ok: false,
      reason: 'not-your-turn',
    });
    const third = act(second, { type: 'endMove', player: 1 });
    expect(third.phase).toMatchObject({ step: 'roll', player: 0 });
    expect(third.pendingMini).toBeUndefined();
  });

  it('迷你移動只有 1 步：走過去就沒有了', () => {
    const after = sunk({ explorers: [[0, { kind: 'tile', cell: '-6,0' }]] });
    const move = legalActions(after).find((a) => a.type === 'moveExplorer')!;
    expect(act(after, move).phase).toMatchObject({ step: 'roll' });
  });

  it('板塊背面先處理：鯊魚吃掉落水的人，迷你移動就沒有了', () => {
    const asked = sunk({ explorers: [[1, { kind: 'tile', cell: '-6,0' }]] }, 'shark');
    expect(asked.phase).toMatchObject({ step: 'defend' });
    const after = act(asked, { type: 'declineDefense', player: 1 });
    expect(after.phase).toMatchObject({ step: 'roll' });
    expect(after.pendingMini).toBeUndefined();
    expect(after.explorers[0]!.at).toEqual({ kind: 'lost' });
  });

  it('鯊魚被防禦擋下之後，人還在，才有迷你移動', () => {
    const state = withRules(
      {
        explorers: [[1, { kind: 'tile', cell: '-6,0' }]],
        tiles: { ...tiles, '-6,0': { terrain: 'beach', back: 'shark' } },
        hands: [[], ['sharkDefense'], [], []],
      },
      { packed: true },
    );
    const asked = act(sinkStep(state), { type: 'sinkTile', player: 0, cell: '-6,0' });
    expect(asked.phase).toMatchObject({ step: 'defend' });
    const after = act(asked, { type: 'defend', player: 1 });
    expect(after.phase).toMatchObject({ step: 'mini', queue: [{ player: 1, explorers: [0] }] });
  });

  it('沒開 #5：沉板塊後照舊直接擲生物骰', () => {
    const base = scenario({
      explorers: [[1, { kind: 'tile', cell: '-6,0' }]],
      tiles,
    });
    expect(act(sinkStep(base), { type: 'sinkTile', player: 0, cell: '-6,0' }).phase).toMatchObject({
      step: 'roll',
    });
  });
});

describe('CH-5 船用完了：翻出船板塊改拿場上的空船', () => {
  const tiles: Record<string, Tile> = {
    '-6,0': { terrain: 'beach', back: 'boat' },
    '-4,0': { terrain: 'beach', back: 'dolphin' },
  };
  const far = SEA.filter((cell) => !Object.hasOwn(tiles, cell)).slice(-4);
  const make = (setup: Scenario) => {
    const state = withRules({ ...setup, tiles }, { packed: true });
    const used = { ...state, nextIds: { ...state.nextIds, boat: 12 } };
    return { ...used, phase: { ...used.phase, step: 'sink' } } as GameState;
  };
  const sinkIt = (state: GameState) =>
    applyAction(state, { type: 'sinkTile', player: 0, cell: '-6,0' });

  it('有好幾艘空船：翻板的人選一艘，漂到剛沉的格子，泳者自動上船', () => {
    const state = make({
      explorers: [
        [1, { kind: 'tile', cell: '-6,0' }],
        [2, { kind: 'boat', boat: 2 }],
      ],
      boats: [far[0]!, far[1]!, far[2]!],
    });
    const result = sinkIt(state);
    if (!result.ok) throw new Error(result.reason);
    expect(result.state.phase).toMatchObject({ step: 'drift', cell: '-6,0', player: 0 });
    // 載了人的 2 號船不能選
    const options = legalActions(result.state);
    expect(options.map((a) => (a.type === 'driftBoat' ? a.boat : -1)).sort()).toEqual([0, 1]);
    expect(applyAction(result.state, { type: 'driftBoat', player: 0, boat: 2 })).toEqual({
      ok: false,
      reason: 'bad-drift-boat',
    });
    const after = act(result.state, { type: 'driftBoat', player: 0, boat: 1 });
    expect(after.boats.find((b) => b.id === 1)!.cell).toBe('-6,0');
    expect(after.explorers[0]!.at).toEqual({ kind: 'boat', boat: 1 });
    expect(after.phase).toMatchObject({ step: 'mini' });
  });

  it('只有一艘空船：直接放過來；沒有空船：不放，紀錄寫明', () => {
    const one = sinkIt(
      make({ explorers: [[1, { kind: 'tile', cell: '-6,0' }]], boats: [far[0]!] }),
    );
    if (!one.ok) throw new Error(one.reason);
    expect(one.state.boats[0]!.cell).toBe('-6,0');
    expect(one.events).toContainEqual(
      expect.objectContaining({ type: 'boatMoved', cause: 'tile' }),
    );

    const none = sinkIt(make({ explorers: [[1, { kind: 'tile', cell: '-6,0' }]], boats: [] }));
    if (!none.ok) throw new Error(none.reason);
    expect(none.state.boats).toHaveLength(0);
    expect(none.events).toContainEqual({ type: 'boatMissing', cause: 'sink', cell: '-6,0' });
    expect(none.state.explorers[0]!.at).toEqual({ kind: 'sea', cell: '-6,0' });
  });

  it('泳者超過 3 個：照舊由翻板的人選誰上船', () => {
    const swimmers = [0, 1, 2, 3].map((i) => [i % 4, { kind: 'tile', cell: '-6,0' }] as const);
    const result = sinkIt(make({ explorers: swimmers, boats: [far[0]!] }));
    if (!result.ok) throw new Error(result.reason);
    expect(result.state.phase).toMatchObject({ step: 'board', boat: 0 });
  });

  it('船還有備用的時候照舊放新船', () => {
    const state = make({ explorers: [[1, { kind: 'tile', cell: '-6,0' }]], boats: [far[0]!] });
    const fresh = { ...state, nextIds: { ...state.nextIds, boat: 5 } };
    const result = sinkIt(fresh);
    if (!result.ok) throw new Error(result.reason);
    expect(result.state.boats).toHaveLength(2);
    expect(result.state.nextIds.boat).toBe(6);
  });
});
