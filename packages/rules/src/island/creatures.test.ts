import { describe, expect, it } from 'vitest';
import { createRandom } from '../random';
import { neighbors } from './board';
import { creaturePaths } from './creatures';
import { applyIslandAction, createIslandGame, islandLegalActions } from './game';
import { isWater } from './queries';
import { DIE_FACES, type IslandCreature } from './tiles';
import { startTurn } from './turn';
import type { AdventurerAt, IslandAction, IslandState } from './types';

interface Spec {
  creatures?: { kind: IslandCreature; cell: string }[];
  adventurers?: { owner: number; at: AdventurerAt }[];
  rafts?: string[];
  player?: number;
  rng?: [number, number, number, number];
  step?: 'creatures' | 'sink';
}

/** 3 人局、輪到 player 擲生物骰；預設沒有海蛇，每人在遠處各留一個冒險者 */
function scene(spec: Spec = {}): IslandState {
  const base = createIslandGame({ playerCount: 3 }, [3, 1, 4, 1]);
  const player = spec.player ?? 0;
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
    turnCount: 4,
    turnsTaken: [2, 1, 1],
  };
  return {
    ...state,
    phase: { ...startTurn(state, player), step: spec.step ?? 'creatures' } as never,
  };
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
const roll = (player = 0): IslandAction => ({ type: 'rollDie', player });
const stepOf = (state: IslandState) =>
  state.phase.kind === 'turn' ? state.phase.step : state.phase.kind;
const OUT = '-10,0';
const waters = (state: IslandState, cell: string) =>
  neighbors(cell).filter((n) => isWater(state, n));
const sea = (cell: string): AdventurerAt => ({ kind: 'sea', cell });

/** 找一個種子，使擲出指定的面 */
function seedFor(face: IslandCreature): [number, number, number, number] {
  for (let n = 1; n < 500; n += 1) {
    const rng: [number, number, number, number] = [n, 2, 3, 4];
    if (DIE_FACES[createRandom.resume(rng).int(6)] === face) return rng;
  }
  throw new Error('找不到種子');
}

describe('Island 2024 生物階段（ISL-C1）', () => {
  it('rollDie 只能在生物階段由當回合玩家擲；結果由狀態裡的亂數決定，之後亂數往前走', () => {
    const state = scene({ step: 'sink' });
    expect(refused(state, roll())).toBe('wrong-phase');
    const turn = scene();
    expect(refused(turn, roll(1))).toBe('not-your-turn');
    const a = ok(turn, roll());
    const b = ok(turn, roll());
    expect(a.events).toEqual(b.events);
    expect(a.state.rng).not.toEqual(turn.rng);
    expect(a.events[0]).toMatchObject({ type: 'dieRolled', player: 0 });
  });

  it('骰子六面：海蛇、鯊魚、怪獸各佔 2/6', () => {
    const counts = { serpent: 0, shark: 0, kaiju: 0 };
    let state = scene();
    for (let i = 0; i < 600; i += 1) {
      const result = ok(state, roll());
      const rolled = result.events.find((e) => e.type === 'dieRolled');
      if (rolled?.type === 'dieRolled') counts[rolled.face] += 1;
      state = { ...state, rng: result.state.rng };
    }
    for (const n of Object.values(counts)) expect(n).toBeGreaterThan(150);
  });

  it('骰到的那種生物不在場上，什麼都不做，直接換下一位', () => {
    const state = scene({ rng: seedFor('kaiju'), creatures: [{ kind: 'shark', cell: OUT }] });
    const result = ok(state, roll());
    expect(result.events).toEqual([
      { type: 'dieRolled', player: 0, face: 'kaiju' },
      { type: 'turnStarted', player: 1, turn: 5 },
    ]);
    expect(result.state.phase).toMatchObject({ player: 1, step: 'action', movesLeft: 3 });
    expect(result.state.turnCount).toBe(5);
    expect(result.state.turnsTaken).toEqual([2, 2, 1]);
  });

  it('骰到的生物在場上但沒有地方能走，也直接換人', () => {
    const state = scene({ rng: seedFor('serpent'), creatures: [{ kind: 'serpent', cell: '0,0' }] });
    expect(creaturePaths(state, state.creatures[0]!)).toEqual([]);
    const result = ok(state, roll());
    expect(stepOf(result.state)).toBe('action');
  });

  it('ISL-C2 海蛇只走 1 個水格；走進去就吃掉筏和所有冒險者（含泳者）', () => {
    const state = scene({ rng: seedFor('serpent'), creatures: [{ kind: 'serpent', cell: OUT }] });
    const [first] = waters(state, OUT);
    const prey = scene({
      rng: seedFor('serpent'),
      creatures: [{ kind: 'serpent', cell: OUT }],
      adventurers: [
        { owner: 1, at: sea(first!) },
        { owner: 2, at: sea(first!) },
      ],
      rafts: [first!],
    });
    const rolled = ok(prey, roll()).state;
    expect(rolled.phase).toMatchObject({ step: 'creatureMove', face: 'serpent' });
    const legal = islandLegalActions(rolled);
    expect(legal.length).toBe(waters(prey, OUT).length);
    expect(legal.every((a) => a.type === 'moveCreature' && a.path.length === 1)).toBe(true);
    const result = ok(rolled, { type: 'moveCreature', player: 0, creature: 100, path: [first!] });
    expect(result.state.rafts).toEqual([]);
    expect(
      result.state.adventurers.filter((a) => a.at.kind === 'lost').map((a) => a.owner),
    ).toEqual([1, 2]);
    expect(result.state.creatures[0]!.cell).toBe(first);
    expect(stepOf(result.state)).toBe('action');
    expect(result.state.phase).toMatchObject({ player: 1 });
    expect(result.events.some((e) => e.type === 'turnStarted' && e.player === 1)).toBe(true);
  });

  it('ISL-C3 鯊魚走 1～2 格，碰到泳者就停；其他生物與筏不是目標', () => {
    const state = scene({ creatures: [{ kind: 'shark', cell: OUT }] });
    const shark = state.creatures[0]!;
    const near = waters(state, OUT)[0]!;
    const open = creaturePaths(state, shark);
    expect(open).toContainEqual([near]);
    const two = open.find((p) => p[0] === near && p.length === 2);
    expect(two).toBeDefined();
    const far = two![1]!;
    expect(open.every((p) => p.length <= 2)).toBe(true);
    // 第一格有泳者：必須停在那格，不能繼續走
    const blocked = scene({
      creatures: [{ kind: 'shark', cell: OUT }],
      adventurers: [{ owner: 1, at: sea(near) }],
    });
    const paths = creaturePaths(blocked, blocked.creatures[0]!);
    expect(paths).toContainEqual([near]);
    expect(paths.some((p) => p[0] === near && p.length === 2)).toBe(false);
    // 筏上的人和板塊上的人鯊魚吃不到，所以不算碰到
    const raft = scene({
      creatures: [{ kind: 'shark', cell: OUT }],
      adventurers: [{ owner: 1, at: { kind: 'raft', raft: 0 } }],
      rafts: [near],
    });
    expect(creaturePaths(raft, raft.creatures[0]!)).toContainEqual([near, far]);
  });

  it('鯊魚吃掉泳者要先詢問驅趕；走進去的是當回合玩家選的那一隻', () => {
    const state = scene({
      rng: seedFor('shark'),
      creatures: [
        { kind: 'shark', cell: OUT },
        { kind: 'shark', cell: '10,0' },
      ],
    });
    const near = waters(state, OUT)[0]!;
    const withSwimmer: IslandState = {
      ...state,
      adventurers: [
        { ...state.adventurers[0]!, owner: 1, at: sea(near) },
        ...state.adventurers.slice(1),
      ],
    };
    const rolled = ok(withSwimmer, roll()).state;
    // 兩隻鯊魚都能選
    const movers = new Set(
      islandLegalActions(rolled).map((a) => (a.type === 'moveCreature' ? a.creature : -1)),
    );
    expect(movers).toEqual(new Set([100, 101]));
    const asked = ok(rolled, { type: 'moveCreature', player: 0, creature: 100, path: [near] });
    expect(asked.state.phase).toMatchObject({ step: 'repellent', ask: [1], creature: 100 });
    const done = ok(asked.state, { type: 'declineRepellent', player: 1 });
    expect(done.state.adventurers[0]!.at).toEqual({ kind: 'lost' });
    expect(done.state.phase).toMatchObject({ step: 'action', player: 1 });
  });

  it('不合法的走法：不是骰到的那種生物、不是合法路徑、不是你的回合', () => {
    const state = scene({
      rng: seedFor('shark'),
      creatures: [
        { kind: 'shark', cell: OUT },
        { kind: 'serpent', cell: '10,0' },
      ],
    });
    const rolled = ok(state, roll()).state;
    const near = waters(state, OUT)[0]!;
    expect(
      refused(rolled, {
        type: 'moveCreature',
        player: 0,
        creature: 101,
        path: [waters(state, '10,0')[0]!],
      }),
    ).toBe('bad-pick');
    expect(refused(rolled, { type: 'moveCreature', player: 0, creature: 100, path: ['0,0'] })).toBe(
      'bad-path',
    );
    expect(refused(rolled, { type: 'moveCreature', player: 0, creature: 100, path: [] })).toBe(
      'bad-path',
    );
    expect(refused(rolled, { type: 'moveCreature', player: 1, creature: 100, path: [near] })).toBe(
      'not-your-turn',
    );
    expect(refused(state, { type: 'moveCreature', player: 0, creature: 100, path: [near] })).toBe(
      'wrong-phase',
    );
  });

  it('ISL-C3 怪獸水陸都能走，碰到筏、冒險者或其他生物才停；其他生物不能進怪獸的格子', () => {
    const state = scene({
      creatures: [{ kind: 'kaiju', cell: '4,0' }],
    });
    const kaiju = state.creatures[0]!;
    const paths = creaturePaths(state, kaiju);
    expect(paths.some((p) => p[0] === '2,0')).toBe(true); // 走上板塊
    expect(paths.some((p) => p.length === 2)).toBe(true);
    // 鯊魚不能進怪獸所在的格子
    const water = waters(state, OUT)[0]!;
    const crowded = scene({
      creatures: [
        { kind: 'kaiju', cell: water },
        { kind: 'shark', cell: OUT },
      ],
    });
    expect(creaturePaths(crowded, crowded.creatures[1]!).some((p) => p.includes(water))).toBe(
      false,
    );
    // 碰到板塊上的冒險者就停：怪獸把他推開
    const hit = scene({
      rng: seedFor('kaiju'),
      creatures: [{ kind: 'kaiju', cell: '4,0' }],
      adventurers: [{ owner: 1, at: { kind: 'tile', cell: '2,0' } }],
    });
    expect(creaturePaths(hit, hit.creatures[0]!)).toContainEqual(['2,0']);
    expect(
      creaturePaths(hit, hit.creatures[0]!).some((p) => p[0] === '2,0' && p.length === 2),
    ).toBe(false);
  });

  it('怪獸走進冒險者的格子：問驅趕、再由當回合玩家選推去哪，最後換人', () => {
    const state = scene({
      rng: seedFor('kaiju'),
      creatures: [{ kind: 'kaiju', cell: '4,0' }],
      adventurers: [{ owner: 1, at: { kind: 'tile', cell: '2,0' } }],
    });
    let run = ok(state, roll()).state;
    run = ok(run, { type: 'moveCreature', player: 0, creature: 100, path: ['2,0'] }).state;
    expect(run.phase).toMatchObject({ step: 'repellent', ask: [1] });
    run = ok(run, { type: 'declineRepellent', player: 1 }).state;
    expect(run.phase).toMatchObject({ step: 'push', player: 0 });
    const options = islandLegalActions(run);
    expect(options.length).toBeGreaterThan(1);
    run = ok(run, options[0]!).state;
    expect(run.phase).toMatchObject({ step: 'action', player: 1 });
  });
});

describe('Island 2024 回合交接（ISL-T1）', () => {
  it('依座位順序輪流，最後一位之後回到第一位；回合數與各人回合數累計', () => {
    let state = scene({
      player: 2,
      creatures: [{ kind: 'shark', cell: OUT }],
      rng: seedFor('kaiju'),
    });
    state = ok(state, roll(2)).state;
    expect(state.phase).toMatchObject({ player: 0, step: 'action' });
    expect(state.turnCount).toBe(5);
    expect(state.turnsTaken).toEqual([3, 1, 1]);
  });

  it('沒有冒險者可救的玩家照樣輪到，但沒有移動、要拆 2 片', () => {
    const base = scene({
      player: 0,
      creatures: [{ kind: 'shark', cell: OUT }],
      rng: seedFor('kaiju'),
    });
    const lost: IslandState = {
      ...base,
      adventurers: base.adventurers.map((a) =>
        a.owner === 1 ? { ...a, at: { kind: 'lost' } as AdventurerAt } : a,
      ),
    };
    const result = ok(lost, roll());
    expect(result.state.phase).toMatchObject({ player: 1, step: 'action', movesLeft: 0, sinks: 2 });
  });

  it('最後一個冒險者離場就結束，不再換人', () => {
    const base = scene({
      rng: seedFor('shark'),
      creatures: [{ kind: 'shark', cell: OUT }],
      adventurers: [],
    });
    const near = waters(base, OUT)[0]!;
    const lastOne: IslandState = {
      ...base,
      adventurers: [{ id: 0, owner: 1, color: 1, value: 4, at: sea(near) }],
    };
    let run = ok(lastOne, roll()).state;
    run = ok(run, { type: 'moveCreature', player: 0, creature: 100, path: [near] }).state;
    run = ok(run, { type: 'declineRepellent', player: 1 }).state;
    expect(run.phase).toMatchObject({ kind: 'over', cause: 'allSettled' });
  });
});

describe('Island 2024 整局隨機', () => {
  it('從布置亂走到結束：每步都合法，且大多數局能在合理步數內結束', () => {
    let finished = 0;
    const games = 12;
    for (let seed = 1; seed <= games; seed += 1) {
      const rng = createRandom([seed, 5, 5, 5]);
      let state = createIslandGame({ playerCount: 2 + (seed % 5) }, [seed, 3, 5, 8]);
      for (let guard = 0; guard < 6000 && state.phase.kind !== 'over'; guard += 1) {
        const legal = islandLegalActions(state);
        expect(legal.length).toBeGreaterThan(0);
        const result = applyIslandAction(state, legal[rng.int(legal.length)]!);
        if (!result.ok) throw new Error(result.reason);
        state = result.state;
      }
      if (state.phase.kind === 'over') finished += 1;
    }
    expect(finished).toBeGreaterThanOrEqual(games - 2);
  });
});
