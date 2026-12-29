import { describe, expect, it } from 'vitest';
import { createRandom } from '../random';
import { neighbors } from './board';
import { dolphinPaths, raftPaths } from './abilities';
import { applyIslandAction, createIslandGame, islandLegalActions } from './game';
import { isWater } from './queries';
import { DIE_FACES, type IslandAbilityKind, type IslandCreature } from './tiles';
import { startTurn } from './turn';
import type { AdventurerAt, IslandAction, IslandState } from './types';
import { islandView } from './view';

interface Spec {
  hand?: IslandAbilityKind[];
  creatures?: { kind: IslandCreature; cell: string }[];
  adventurers?: { owner: number; at: AdventurerAt }[];
  rafts?: string[];
  rng?: [number, number, number, number];
}

/** 3 人局、輪到玩家 0 的行動階段，玩家 0 手上有 spec.hand；每人在遠處留一個冒險者 */
function scene(spec: Spec = {}): IslandState {
  const base = createIslandGame({ playerCount: 3 }, [3, 1, 4, 1]);
  const given = [
    ...(spec.adventurers ?? []),
    ...[0, 1, 2].map((owner) => ({ owner, at: { kind: 'tile', cell: '8,0' } as AdventurerAt })),
  ];
  const state: IslandState = {
    ...base,
    rng: spec.rng ?? base.rng,
    adventurers: given.map((a, id) => ({ id, owner: a.owner, color: a.owner, value: 3, at: a.at })),
    creatures: (spec.creatures ?? []).map((c, i) => ({ id: 100 + i, ...c })),
    rafts: (spec.rafts ?? []).map((cell, id) => ({ id, cell })),
    supply: base.supply.map(() => []),
    raftsToPlace: base.raftsToPlace.map(() => 0),
    hands: base.hands.map((_, p) => (p === 0 ? (spec.hand ?? []) : [])),
    turnCount: 4,
    turnsTaken: [2, 1, 1],
  };
  return { ...state, phase: startTurn(state, 0) };
}

const ok = (state: IslandState, action: IslandAction) => {
  const result = applyIslandAction(state, action);
  if (!result.ok) throw new Error(`動作不合法：${result.reason}`);
  return result;
};
const refused = (state: IslandState, action: IslandAction) => {
  const result = applyIslandAction(state, action);
  if (result.ok) throw new Error('應該被拒絕');
  return result.reason;
};
const OUT = '-10,0';
const sea = (cell: string): AdventurerAt => ({ kind: 'sea', cell });
const waters = (state: IslandState, cell: string) =>
  neighbors(cell).filter((n) => isWater(state, n));
const stepOf = (state: IslandState) =>
  state.phase.kind === 'turn' ? state.phase.step : state.phase.kind;

function seedFor(face: IslandCreature): [number, number, number, number] {
  for (let n = 1; n < 500; n += 1) {
    const rng: [number, number, number, number] = [n, 2, 3, 4];
    if (DIE_FACES[createRandom.resume(rng).int(6)] === face) return rng;
  }
  throw new Error('找不到種子');
}

describe('Island 2024 能力板塊的共同規則', () => {
  it('沒有這種板塊、不在行動階段、不是你的回合都不能用；用掉就丟棄，且不用掉移動', () => {
    const state = scene({ hand: ['paddles'], rafts: [OUT] });
    const path = [waters(state, OUT)[0]!];
    expect(refused(scene({ rafts: [OUT] }), { type: 'usePaddles', player: 0, raft: 0, path })).toBe(
      'no-ability',
    );
    expect(refused(state, { type: 'usePaddles', player: 1, raft: 0, path })).toBe('not-your-turn');
    expect(
      refused(
        { ...state, phase: { ...startTurn(state, 0), step: 'sink', left: 1 } },
        { type: 'usePaddles', player: 0, raft: 0, path },
      ),
    ).toBe('wrong-phase');
    const result = ok(state, { type: 'usePaddles', player: 0, raft: 0, path });
    expect(result.state.hands[0]).toEqual([]);
    expect(result.state.phase).toMatchObject({ step: 'action', movesLeft: 3 });
    expect(result.events[0]).toEqual({ type: 'abilityUsed', player: 0, kind: 'paddles' });
  });

  it('同一種有兩片只用掉一片；合法動作只列出手上有的', () => {
    const state = scene({ hand: ['paddles', 'paddles', 'dive'], rafts: [OUT] });
    const kinds = new Set(islandLegalActions(state).map((a) => a.type));
    expect(kinds.has('usePaddles')).toBe(true);
    expect(kinds.has('useDive')).toBe(false); // 沒有生物可潛水
    expect(kinds.has('useDolphin')).toBe(false);
    const path = [waters(state, OUT)[0]!];
    expect(ok(state, { type: 'usePaddles', player: 0, raft: 0, path }).state.hands[0]).toEqual([
      'paddles',
      'dive',
    ]);
  });

  it('別人的手牌種類不外流：畫面只有張數', () => {
    const state = scene({ hand: ['paddles', 'dolphin'] });
    expect(islandView(state, 1).hand).toEqual([]);
    expect(islandView(state, 1).handCounts[0]).toBe(2);
    expect(islandView(state, 0).hand).toEqual(['paddles', 'dolphin']);
  });
});

describe('Island 2024 划槳（ISL-A1）', () => {
  it('移動空筏 1～2 格；泳者自動上筏', () => {
    const state = scene({ hand: ['paddles'], rafts: [OUT] });
    const paths = raftPaths(state, 0);
    expect(paths.some((p) => p.length === 1)).toBe(true);
    const two = paths.find((p) => p.length === 2)!;
    expect(two).toBeDefined();
    const withSwimmer: IslandState = {
      ...state,
      adventurers: [
        { ...state.adventurers[0]!, owner: 0, at: sea(two[1]!) },
        ...state.adventurers.slice(1),
      ],
    };
    const result = ok(withSwimmer, { type: 'usePaddles', player: 0, raft: 0, path: two });
    expect(result.state.rafts).toEqual([{ id: 0, cell: two[1] }]);
    expect(result.state.adventurers[0]!.at).toEqual({ kind: 'raft', raft: 0 });
    expect(result.events).toContainEqual(
      expect.objectContaining({ type: 'raftMoved', cause: 'paddles', via: [two[0]] }),
    );
  });

  it('有人的筏只有控制的人能划；路徑必須合法', () => {
    const base = scene({
      hand: ['paddles'],
      rafts: [OUT],
      adventurers: [{ owner: 1, at: { kind: 'raft', raft: 0 } }],
    });
    const path = [waters(base, OUT)[0]!];
    expect(refused(base, { type: 'usePaddles', player: 0, raft: 0, path })).toBe('not-controller');
    const free = scene({ hand: ['paddles'], rafts: [OUT] });
    expect(refused(free, { type: 'usePaddles', player: 0, raft: 0, path: ['0,0'] })).toBe(
      'bad-path',
    );
    expect(refused(free, { type: 'usePaddles', player: 0, raft: 0, path: [] })).toBe('bad-path');
    expect(refused(free, { type: 'usePaddles', player: 0, raft: 7, path })).toBe('unknown-raft');
  });

  it('空筏走進海蛇的格子被吃掉，只能當最後一步；有人的筏不能走進去', () => {
    const base = scene({ hand: ['paddles'], rafts: [OUT] });
    const first = waters(base, OUT)[0]!;
    const withSerpent: IslandState = {
      ...base,
      creatures: [{ id: 100, kind: 'serpent', cell: first }],
    };
    const paths = raftPaths(withSerpent, 0);
    expect(paths).toContainEqual([first]);
    expect(paths.some((p) => p[0] === first && p.length === 2)).toBe(false);
    const eaten = ok(withSerpent, { type: 'usePaddles', player: 0, raft: 0, path: [first] });
    expect(eaten.state.rafts).toEqual([]);
    const manned: IslandState = {
      ...withSerpent,
      adventurers: [
        { ...withSerpent.adventurers[0]!, at: { kind: 'raft', raft: 0 } },
        ...withSerpent.adventurers.slice(1),
      ],
    };
    expect(raftPaths(manned, 0).some((p) => p.includes(first))).toBe(false);
  });
});

describe('Island 2024 海豚（ISL-A2）', () => {
  it('泳者走 1～2 個水格，最後可以上岸；不算游泳次數、不用掉移動', () => {
    const base = scene({ hand: ['dolphin'] });
    const start = '-8,0';
    const state: IslandState = {
      ...base,
      adventurers: [
        { ...base.adventurers[0]!, owner: 0, at: sea(start) },
        ...base.adventurers.slice(1),
      ],
    };
    const paths = dolphinPaths(state, state.adventurers[0]!);
    const toLand = paths.find(
      (p) => p.length === 2 && p[1]!.kind === 'cell' && state.tiles[p[1]!.cell],
    );
    const stay = paths.find(
      (p) => p.length === 2 && p[1]!.kind === 'cell' && !state.tiles[p[1]!.cell],
    );
    expect(stay).toBeDefined();
    const result = ok(state, { type: 'useDolphin', player: 0, adventurer: 0, path: stay! });
    expect(result.state.adventurers[0]!.at).toEqual(sea((stay![1] as { cell: string }).cell));
    expect(result.state.phase).toMatchObject({ movesLeft: 3, swum: [] });
    if (toLand) {
      const landed = ok(state, { type: 'useDolphin', player: 0, adventurer: 0, path: toLand });
      expect(landed.state.adventurers[0]!.at.kind).toBe('tile');
    }
  });

  it('只能用在自己的泳者身上；不能停在海蛇或鯊魚的格子；可以上筏、上救援島', () => {
    const base = scene({ hand: ['dolphin'], adventurers: [{ owner: 1, at: sea(OUT) }] });
    const near = waters(base, OUT)[0]!;
    expect(
      refused(base, {
        type: 'useDolphin',
        player: 0,
        adventurer: 0,
        path: [{ kind: 'cell', cell: near }],
      }),
    ).toBe('not-your-adventurer');
    expect(
      refused(base, {
        type: 'useDolphin',
        player: 0,
        adventurer: 99,
        path: [{ kind: 'cell', cell: near }],
      }),
    ).toBe('unknown-adventurer');
    const mine: IslandState = {
      ...base,
      adventurers: base.adventurers.map((a) => (a.id === 0 ? { ...a, owner: 0 } : a)),
      creatures: [
        { id: 100, kind: 'shark', cell: near },
        { id: 101, kind: 'serpent', cell: waters(base, OUT)[1] ?? near },
      ],
    };
    expect(
      refused(mine, {
        type: 'useDolphin',
        player: 0,
        adventurer: 0,
        path: [{ kind: 'cell', cell: near }],
      }),
    ).toBe('bad-path');
    // 遠處板塊上的人不是泳者
    expect(
      refused(mine, {
        type: 'useDolphin',
        player: 0,
        adventurer: 1,
        path: [{ kind: 'cell', cell: '6,0' }],
      }),
    ).toBe('bad-pick');
    // 筏在相鄰格：上筏
    const boat = scene({
      hand: ['dolphin'],
      rafts: [near],
      adventurers: [{ owner: 0, at: sea(OUT) }],
    });
    const boarded = ok(boat, {
      type: 'useDolphin',
      player: 0,
      adventurer: 0,
      path: [{ kind: 'cell', cell: near }],
    });
    expect(boarded.state.adventurers[0]!.at).toEqual({ kind: 'raft', raft: 0 });
    expect(boarded.events).toContainEqual({ type: 'boarded', adventurerId: 0, raftId: 0 });
  });

  it('旁邊就是救援島：泳者可以直接上島獲救', () => {
    const state = scene({ hand: ['dolphin'], adventurers: [{ owner: 0, at: sea('-8,-6') }] });
    const rescue = dolphinPaths(state, state.adventurers[0]!).find((p) => p[0]!.kind === 'rescue');
    expect(rescue).toBeDefined();
    const result = ok(state, { type: 'useDolphin', player: 0, adventurer: 0, path: rescue! });
    expect(result.state.adventurers[0]!.at.kind).toBe('rescued');
  });
});

describe('Island 2024 潛水（ISL-A3）', () => {
  it('把任一隻生物（含怪獸）移到空水格；有東西的格子、板塊都不行；不會觸發互動', () => {
    const state = scene({
      hand: ['dive'],
      creatures: [
        { kind: 'kaiju', cell: '4,0' },
        { kind: 'shark', cell: OUT },
      ],
      adventurers: [{ owner: 1, at: sea('10,0') }],
    });
    const free = waters(state, OUT)[0]!;
    const moved = ok(state, { type: 'useDive', player: 0, creature: 100, to: free });
    expect(moved.state.creatures.find((c) => c.id === 100)!.cell).toBe(free);
    expect(moved.state.hands[0]).toEqual([]);
    expect(refused(state, { type: 'useDive', player: 0, creature: 100, to: '10,0' })).toBe(
      'bad-path',
    ); // 有泳者
    expect(refused(state, { type: 'useDive', player: 0, creature: 100, to: OUT })).toBe('bad-path'); // 有鯊魚
    expect(refused(state, { type: 'useDive', player: 0, creature: 100, to: '2,0' })).toBe(
      'bad-path',
    ); // 板塊
    expect(refused(state, { type: 'useDive', player: 0, creature: 55, to: free })).toBe('bad-pick');
    expect(stepOf(moved.state)).toBe('action');
  });
});

describe('Island 2024 生物骰（ISL-A4）', () => {
  it('額外擲一次並移動對應的生物，走完回到行動階段；回合結束的生物階段照常再擲', () => {
    const state = scene({
      hand: ['creatureDie'],
      rng: seedFor('shark'),
      creatures: [{ kind: 'shark', cell: OUT }],
    });
    const rolled = ok(state, { type: 'useCreatureDie', player: 0 });
    expect(rolled.events).toEqual([
      { type: 'abilityUsed', player: 0, kind: 'creatureDie' },
      { type: 'dieRolled', player: 0, face: 'shark' },
    ]);
    expect(rolled.state.phase).toMatchObject({ step: 'creatureMove', face: 'shark' });
    expect(rolled.state.hands[0]).toEqual([]);
    const move = islandLegalActions(rolled.state)[0]!;
    const after = ok(rolled.state, move);
    expect(after.state.phase).toMatchObject({ step: 'action', player: 0, movesLeft: 3 });
    const end = ok(after.state, { type: 'endActions', player: 0 });
    expect(stepOf(end.state)).not.toBe('action');
  });

  it('骰到的生物不在場：什麼都不發生，板塊還是用掉了', () => {
    const state = scene({
      hand: ['creatureDie'],
      rng: seedFor('kaiju'),
      creatures: [{ kind: 'shark', cell: OUT }],
    });
    const result = ok(state, { type: 'useCreatureDie', player: 0 });
    expect(result.state.phase).toEqual(state.phase);
    expect(result.state.hands[0]).toEqual([]);
  });
});

describe('Island 2024 驅趕主動使用（ISL-A5）', () => {
  it('自己的冒險者和鯊魚或怪獸同格時，可以在自己的行動階段把牠移出棋盤', () => {
    const state = scene({
      hand: ['repellent'],
      creatures: [{ kind: 'shark', cell: OUT }],
      adventurers: [{ owner: 0, at: sea(OUT) }],
    });
    expect(islandLegalActions(state)).toContainEqual({
      type: 'useRepel',
      player: 0,
      creature: 100,
    });
    const result = ok(state, { type: 'useRepel', player: 0, creature: 100 });
    expect(result.state.creatures).toEqual([]);
    expect(result.state.hands[0]).toEqual([]);
    expect(result.events).toContainEqual(
      expect.objectContaining({ type: 'creatureRemoved', cause: 'repellent' }),
    );
  });

  it('沒有同格的冒險者、或對海蛇，都不能用', () => {
    const away = scene({ hand: ['repellent'], creatures: [{ kind: 'shark', cell: OUT }] });
    expect(refused(away, { type: 'useRepel', player: 0, creature: 100 })).toBe('bad-pick');
    const serpent = scene({
      hand: ['repellent'],
      creatures: [{ kind: 'serpent', cell: OUT }],
      adventurers: [{ owner: 0, at: sea(OUT) }],
    });
    expect(refused(serpent, { type: 'useRepel', player: 0, creature: 100 })).toBe('bad-pick');
    const others = scene({
      hand: ['repellent'],
      creatures: [{ kind: 'shark', cell: OUT }],
      adventurers: [{ owner: 1, at: sea(OUT) }],
    });
    expect(refused(others, { type: 'useRepel', player: 0, creature: 100 })).toBe('bad-pick');
  });
});
