import { describe, expect, it } from 'vitest';
import { createRandom } from '../random';
import { neighbors } from './board';
import { applyIslandAction, createIslandGame, islandLegalActions } from './game';
import { isWater } from './queries';
import { runTasks } from './resolve';
import { finalResult } from './scoring';
import type { IslandAbilityKind, IslandTileKind } from './tiles';
import { startTurn } from './turn';
import type {
  AdventurerAt,
  IslandAction,
  IslandAdventurer,
  IslandCreaturePiece,
  IslandEvent,
  IslandState,
} from './types';
import { islandView } from './view';

interface Spec {
  back: IslandTileKind;
  /** 要拆的板塊上的冒險者（owner） */
  onTile?: number[];
  /** 其他冒險者，at 可用 'water0' 這種代號指向要拆的格子的第 n 個相鄰水格 */
  others?: { owner: number; at: 'far' | `water${number}` | `tile${number}` | 'rescued' }[];
  creatures?: { kind: 'serpent' | 'shark' | 'kaiju'; at: 'cell' | `water${number}` | 'far' }[];
  rafts?: ('cell' | `water${number}` | 'far')[];
  raftSupply?: number;
  hands?: IslandAbilityKind[][];
  volcanoes?: string[];
  /** 拆這回合的幾片（預設 1） */
  left?: number;
  /** 拿掉這片之外的其他海灘板塊（讓下一層變成最薄） */
  onlyBeach?: boolean;
}

interface Built {
  state: IslandState;
  cell: string;
  water: string[];
  /** 相鄰的板塊格 */
  land: string[];
}

function build(spec: Spec): Built {
  const base = createIslandGame({ playerCount: 3 }, [7, 7, 7, 7]);
  const beaches = Object.entries(base.tiles)
    .filter(([, t]) => t.terrain === 'beach')
    .map(([c]) => c)
    .sort();
  const cell = beaches.find(
    (c) =>
      neighbors(c).filter((n) => isWater(base, n)).length >= 3 &&
      neighbors(c).some((n) => n in base.tiles),
  )!;
  const water = neighbors(cell).filter((n) => isWater(base, n));
  const land = neighbors(cell).filter((n) => n in base.tiles);
  const tiles = { ...base.tiles, [cell]: { ...base.tiles[cell]!, back: spec.back } };
  if (spec.onlyBeach) {
    for (const c of beaches) if (c !== cell) delete (tiles as Record<string, unknown>)[c];
  }
  for (const v of spec.volcanoes ?? []) delete (tiles as Record<string, unknown>)[v];
  const place = (at: string): string =>
    at === 'cell' ? cell : at === 'far' ? '-10,0' : water[Number(at.slice(5))]!;
  const adv: { owner: number; at: AdventurerAt }[] = [
    ...(spec.onTile ?? []).map((owner) => ({ owner, at: { kind: 'tile', cell } as AdventurerAt })),
    ...(spec.others ?? []).map(({ owner, at }) => ({
      owner,
      at: (at === 'far'
        ? { kind: 'tile', cell: '6,0' }
        : at === 'rescued'
          ? { kind: 'rescued', island: 0 }
          : at.startsWith('tile')
            ? { kind: 'tile', cell: land[Number(at.slice(4))]! }
            : { kind: 'sea', cell: water[Number(at.slice(5))]! }) as AdventurerAt,
    })),
  ];
  // 玩家 0、1、2 各留一個遠處的冒險者，避免提早分出勝負
  const fillers = [0, 1, 2].map((owner) => ({
    owner,
    at: { kind: 'tile', cell: '8,0' } as AdventurerAt,
  }));
  const adventurers: IslandAdventurer[] = [...adv, ...fillers].map((a, id) => ({
    id,
    owner: a.owner,
    color: a.owner,
    value: 3,
    at: a.at,
  }));
  let nextCreature = 100;
  const creatures: IslandCreaturePiece[] = (spec.creatures ?? []).map((c) => ({
    id: nextCreature++,
    kind: c.kind,
    cell: place(c.at),
  }));
  const state: IslandState = {
    ...base,
    tiles,
    adventurers,
    volcanoes: spec.volcanoes ?? [],
    rafts: (spec.rafts ?? []).map((at, id) => ({ id, cell: place(at) })),
    raftSupply: spec.raftSupply ?? 0,
    creatures,
    supply: base.supply.map(() => []),
    raftsToPlace: base.raftsToPlace.map(() => 0),
    hands: base.hands.map((_, p) => spec.hands?.[p] ?? []),
    turnCount: 1,
    turnsTaken: [1, 0, 0],
  };
  const turn = startTurn(state, 0);
  const left = spec.left ?? 1;
  return {
    state: { ...state, phase: { ...turn, sinks: left, step: 'sink', left } },
    cell,
    water,
    land,
  };
}

interface Run {
  state: IslandState;
  events: IslandEvent[];
}
const step = (run: Run | IslandState, action: IslandAction): Run => {
  const state = 'kind' in run ? run : run.state;
  const result = applyIslandAction(state, action);
  if (!result.ok) throw new Error(`動作不合法：${result.reason}`);
  return { state: result.state, events: [...('kind' in run ? [] : run.events), ...result.events] };
};
const refused = (state: IslandState, action: IslandAction) => {
  const result = applyIslandAction(state, action);
  if (result.ok) throw new Error('應該被拒絕');
  return result.reason;
};
/** 所有被詢問的人都婉拒驅趕 */
const declineAll = (run: Run | IslandState): Run => {
  let current: Run = 'kind' in run ? { state: run, events: [] } : run;
  while (current.state.phase.kind === 'turn' && current.state.phase.step === 'repellent') {
    current = step(current, { type: 'declineRepellent', player: current.state.phase.ask[0]! });
  }
  return current;
};
const sink = (cell: string, player = 0): IslandAction => ({ type: 'sinkTile', player, cell });
const stepOf = (state: IslandState) =>
  state.phase.kind === 'turn' ? state.phase.step : state.phase.kind;
const adv = (state: IslandState, id: number) => state.adventurers.find((a) => a.id === id)!;

/** 把 cell 的相鄰格封成火山（不能進入），只留 keep 這幾格 */
function wall(state: IslandState, cell: string, ...keep: string[]): IslandState {
  const closed = neighbors(cell).filter((n) => !keep.includes(n) && !state.volcanoes.includes(n));
  const tiles = { ...state.tiles } as Record<string, IslandState['tiles'][string]>;
  for (const n of closed) delete tiles[n];
  return { ...state, tiles, volcanoes: [...state.volcanoes, ...closed] };
}

describe('Island 2024 拆板塊（ISL-W）', () => {
  it('ISL-W1 只能拆最薄的：有海灘就不能拆森林；合法動作剛好是所有海灘', () => {
    const { state, cell } = build({ back: 'paddles' });
    const forest = Object.entries(state.tiles).find(([, t]) => t.terrain === 'forest')![0];
    expect(refused(state, sink(forest))).toBe('not-thinnest');
    expect(refused(state, sink('0,0'))).toBe('no-tile');
    const legal = islandLegalActions(state);
    const beaches = Object.entries(state.tiles).filter(([, t]) => t.terrain === 'beach');
    expect(legal).toHaveLength(beaches.length);
    expect(legal.every((a) => a.type === 'sinkTile')).toBe(true);
    expect(legal).toContainEqual(sink(cell));
  });

  it('ISL-W1 海灘拆完才輪到森林，森林拆完才輪到山', () => {
    const { state, cell } = build({ back: 'paddles', onlyBeach: true });
    const next = step(state, sink(cell)).state;
    const terrains = new Set(Object.values(next.tiles).map((t) => t.terrain));
    expect(terrains.has('beach')).toBe(false);
    const forestOnly = { ...next, phase: { ...state.phase, step: 'sink', left: 1 } } as IslandState;
    const legal = islandLegalActions(forestOnly);
    expect(legal.length).toBe(
      Object.values(next.tiles).filter((t) => t.terrain === 'forest').length,
    );
    const mountain = Object.entries(next.tiles).find(([, t]) => t.terrain === 'mountain')![0];
    expect(refused(forestOnly, sink(mountain))).toBe('not-thinnest');
  });

  it('ISL-W2 板塊上的冒險者成為泳者；板塊變成水格', () => {
    const { state, cell } = build({ back: 'paddles', onTile: [0, 1] });
    const run = step(state, sink(cell));
    expect(cell in run.state.tiles).toBe(false);
    expect(isWater(run.state, cell)).toBe(true);
    expect(adv(run.state, 0).at).toEqual({ kind: 'sea', cell });
    expect(adv(run.state, 1).at).toEqual({ kind: 'sea', cell });
    expect(run.events[0]).toMatchObject({
      type: 'tileSunk',
      cell,
      fallen: [0, 1],
      terrain: 'beach',
    });
  });

  it('ISL-W3 能力板塊進拆的人的手牌，事件不公開種類；效果板塊翻出時種類公開', () => {
    const { state, cell } = build({ back: 'dolphin' });
    const run = step(state, sink(cell));
    expect(run.state.hands[0]).toEqual(['dolphin']);
    expect(run.events).toContainEqual({ type: 'abilityGained', player: 0 });
    expect(JSON.stringify(run.events)).not.toContain('dolphin');
    expect(stepOf(run.state)).toBe('creatures');
    expect(islandView(run.state, 1).handCounts[0]).toBe(1);
    expect(islandView(run.state, 1).hand).toEqual([]);
    const shown = build({ back: 'whirlpool' });
    const effect = step(shown.state, sink(shown.cell));
    expect(effect.events).toContainEqual({
      type: 'effectRevealed',
      kind: 'whirlpool',
      cell: shown.cell,
    });
  });

  it('ISL-W4 拆 2 片：第一片之後還在拆板塊，第二片之後進生物階段；板塊用完就跳過', () => {
    const { state, cell } = build({ back: 'paddles', left: 2 });
    const first = step(state, sink(cell)).state;
    expect(first.phase).toMatchObject({ step: 'sink', left: 1 });
    const next = islandLegalActions(first)[0]!;
    expect(stepOf(step(first, next).state)).toBe('creatures');
    const lone = build({ back: 'paddles', left: 2, onlyBeach: true });
    const onlyOne = { ...lone.state, tiles: { [lone.cell]: lone.state.tiles[lone.cell]! } };
    expect(stepOf(step(onlyOne, sink(lone.cell)).state)).toBe('creatures');
  });

  it('不是當回合玩家、不在拆板塊步驟都不行', () => {
    const { state, cell } = build({ back: 'paddles' });
    expect(refused(state, sink(cell, 1))).toBe('not-your-turn');
    const action = { ...state, phase: startTurn(state, 0) };
    expect(refused(action, sink(cell))).toBe('wrong-phase');
  });
});

describe('Island 2024 板塊效果（ISL-E）', () => {
  it('ISL-E1 鯊魚：放新鯊魚；該格沒有泳者就不用詢問', () => {
    const { state, cell } = build({ back: 'shark' });
    const run = step(state, sink(cell));
    expect(run.state.creatures.filter((c) => c.kind === 'shark')).toEqual([
      { id: run.state.nextIds.creature - 1, kind: 'shark', cell },
    ]);
    expect(stepOf(run.state)).toBe('creatures');
  });

  it('ISL-E1／A5 鯊魚吃掉掉下去的泳者：先詢問泳者的主人，沒人驅趕就吃掉', () => {
    const { state, cell } = build({ back: 'shark', onTile: [1, 0] });
    let run = step(state, sink(cell));
    // 當回合玩家（0）先問，再問玩家 1
    expect(run.state.phase).toMatchObject({ step: 'repellent', ask: [0, 1] });
    expect(refused(run.state, { type: 'declineRepellent', player: 1 })).toBe('not-your-turn');
    run = step(run, { type: 'declineRepellent', player: 0 });
    expect(run.state.phase).toMatchObject({ step: 'repellent', ask: [1] });
    run = step(run, { type: 'declineRepellent', player: 1 });
    expect(stepOf(run.state)).toBe('creatures');
    expect(adv(run.state, 0).at).toEqual({ kind: 'lost' });
    expect(adv(run.state, 1).at).toEqual({ kind: 'lost' });
    expect(run.events.filter((e) => e.type === 'adventurerEliminated')).toHaveLength(2);
  });

  it('ISL-A5 驅趕：第一個使用的人生效，鯊魚離場、同格的人都沒事、用掉一片驅趕', () => {
    const { state, cell } = build({
      back: 'shark',
      onTile: [1, 2],
      hands: [[], ['repellent', 'repellent'], []],
    });
    let run = step(state, sink(cell));
    expect(run.state.phase).toMatchObject({ step: 'repellent', ask: [1, 2] });
    // 詢問不看手牌：沒有驅趕的人只能婉拒
    expect(islandLegalActions(run.state)).toEqual([
      { type: 'useRepellent', player: 1 },
      { type: 'declineRepellent', player: 1 },
    ]);
    run = step(run, { type: 'useRepellent', player: 1 });
    expect(run.state.creatures.some((c) => c.kind === 'shark')).toBe(false);
    expect(adv(run.state, 0).at).toEqual({ kind: 'sea', cell });
    expect(run.state.hands[1]).toEqual(['repellent']);
    expect(run.events).toContainEqual(
      expect.objectContaining({ type: 'repellentUsed', player: 1 }),
    );
    expect(stepOf(run.state)).toBe('creatures');
  });

  it('ISL-A5 沒有驅趕卻想使用會被拒絕', () => {
    const { state, cell } = build({ back: 'shark', onTile: [1] });
    const run = step(state, sink(cell));
    expect(refused(run.state, { type: 'useRepellent', player: 1 })).toBe('bad-pick');
  });

  it('ISL-E2 怪獸：放新怪獸，掉下去的人與筏被推開／消滅；每個人被推去哪由當回合玩家選', () => {
    const { state, cell } = build({ back: 'kaiju', onTile: [1, 2] });
    let run = step(state, sink(cell));
    expect(run.state.phase).toMatchObject({ step: 'repellent', ask: [1, 2] });
    run = step(run, { type: 'declineRepellent', player: 1 });
    run = step(run, { type: 'declineRepellent', player: 2 });
    const phase = run.state.phase;
    expect(phase).toMatchObject({ step: 'push', piece: { kind: 'adventurer', id: 0 }, player: 0 });
    if (phase.kind !== 'turn' || phase.step !== 'push') throw new Error();
    expect(phase.options.length).toBeGreaterThan(1);
    expect(phase.options.every((c) => neighbors(cell).includes(c))).toBe(true);
    expect(refused(run.state, { type: 'choosePush', player: 0, to: '-10,0' })).toBe('bad-push');
    run = step(run, { type: 'choosePush', player: 0, to: phase.options[0]! });
    expect(run.state.phase).toMatchObject({ step: 'push', piece: { kind: 'adventurer', id: 1 } });
    const second = run.state.phase;
    if (second.kind !== 'turn' || second.step !== 'push') throw new Error();
    run = step(run, { type: 'choosePush', player: 0, to: second.options.at(-1)! });
    expect(stepOf(run.state)).toBe('creatures');
    expect(adv(run.state, 0).at).not.toEqual({ kind: 'sea', cell });
    expect(adv(run.state, 1).at).not.toEqual({ kind: 'sea', cell });
    expect(run.events.filter((e) => e.type === 'adventurerPushed')).toHaveLength(2);
  });

  it('ISL-C3 推開時只剩一個出口就自動走；沒有出口就淘汰', () => {
    const one = build({ back: 'kaiju', onTile: [0] });
    const exit = one.water[0]!;
    const walled = wall(one.state, one.cell, exit);
    const run = declineAll(step(walled, sink(one.cell)));
    expect(adv(run.state, 0).at).toEqual({ kind: 'sea', cell: exit });
    expect(stepOf(run.state)).toBe('creatures');

    const none = build({ back: 'kaiju', onTile: [0] });
    const trapped = declineAll(step(wall(none.state, none.cell), sink(none.cell)));
    expect(adv(trapped.state, 0).at).toEqual({ kind: 'lost' });
    expect(trapped.events).toContainEqual(
      expect.objectContaining({ type: 'adventurerEliminated', cause: 'kaiju', adventurerId: 0 }),
    );
  });

  it('ISL-C3 被推到有海蛇的格子，冒險者被海蛇吃掉；被推到有筏且有空位的格子就上筏', () => {
    const snake = build({
      back: 'kaiju',
      onTile: [0],
      creatures: [{ kind: 'serpent', at: 'water0' }],
    });
    const exit = snake.water[0]!;
    const eaten = declineAll(step(wall(snake.state, snake.cell, exit), sink(snake.cell)));
    expect(adv(eaten.state, 0).at).toEqual({ kind: 'lost' });
    expect(eaten.events).toContainEqual(
      expect.objectContaining({ type: 'adventurerEliminated', cause: 'serpent', adventurerId: 0 }),
    );

    const boat = build({ back: 'kaiju', onTile: [0], rafts: ['water0'] });
    const boarded = declineAll(step(wall(boat.state, boat.cell, boat.water[0]!), sink(boat.cell)));
    expect(adv(boarded.state, 0).at).toEqual({ kind: 'raft', raft: 0 });
  });

  it('ISL-C3 怪獸消滅同格的筏，筏上的人與同格的鯊魚被推到相鄰水格', () => {
    const { state, water } = build({
      back: 'paddles',
      creatures: [
        { kind: 'kaiju', at: 'water0' },
        { kind: 'shark', at: 'water0' },
      ],
      rafts: ['water0'],
      others: [{ owner: 1, at: 'water0' }],
    });
    const here = water[0]!;
    const exit = neighbors(here).find((n) => isWater(state, n) && n !== water[1])!;
    const boarded: IslandState = {
      ...state,
      adventurers: state.adventurers.map((a) =>
        a.owner === 1 && a.at.kind === 'sea'
          ? { ...a, at: { kind: 'raft', raft: 0 } as AdventurerAt }
          : a,
      ),
    };
    const walled = wall(boarded, here, exit);
    const resume = startTurn(walled, 0);
    const asked = runTasks(walled, [{ type: 'interact', creature: 100 }], resume);
    expect(asked.state.phase).toMatchObject({ step: 'repellent', ask: [1], creature: 100 });
    const answered = step(asked.state, { type: 'declineRepellent', player: 1 });
    // 筏消滅、人被推到出口；鯊魚也被擠到出口，和剛被推來的泳者同格，再詢問一次
    expect(answered.state.rafts).toEqual([]);
    expect(answered.state.phase).toMatchObject({ step: 'repellent', creature: 101, ask: [1] });
    expect(answered.state.creatures.find((c) => c.id === 101)!.cell).toBe(exit);
    expect(answered.state.creatures.find((c) => c.id === 100)!.cell).toBe(here);
    const final = step(answered, { type: 'declineRepellent', player: 1 });
    expect(adv(final.state, 0).at).toEqual({ kind: 'lost' });
    expect(final.state.phase).toEqual(resume);
    expect(final.events.filter((e) => e.type === 'raftEliminated')).toHaveLength(1);
  });

  it('ISL-E2 場上已有兩隻怪獸：移一隻過去（兩隻都能選就由當回合玩家選）', () => {
    const { state, cell } = build({
      back: 'kaiju',
      creatures: [
        { kind: 'kaiju', at: 'water0' },
        { kind: 'kaiju', at: 'far' },
      ],
    });
    const asked = step(state, sink(cell));
    expect(asked.state.phase).toMatchObject({ step: 'pickKaiju', candidates: [100, 101], cell });
    expect(refused(asked.state, { type: 'pickKaiju', player: 0, creature: 5 })).toBe('bad-pick');
    const run = step(asked, { type: 'pickKaiju', player: 0, creature: 101 });
    expect(run.state.creatures.find((c) => c.id === 101)!.cell).toBe(cell);
    expect(run.state.creatures.filter((c) => c.kind === 'kaiju')).toHaveLength(2);
    expect(stepOf(run.state)).toBe('creatures');
  });

  it('ISL-E3 筏：供應區有筏就放新的，同格泳者自動上筏', () => {
    const { state, cell } = build({ back: 'raft', raftSupply: 2, onTile: [1, 2] });
    const run = step(state, sink(cell));
    expect(run.state.raftSupply).toBe(1);
    expect(run.state.rafts).toEqual([{ id: 0, cell }]);
    expect(adv(run.state, 0).at).toEqual({ kind: 'raft', raft: 0 });
    expect(adv(run.state, 1).at).toEqual({ kind: 'raft', raft: 0 });
    expect(stepOf(run.state)).toBe('creatures');
  });

  it('ISL-E3 筏：泳者比空位多，當回合玩家選誰上筏，選完才回到拆板塊流程', () => {
    const { state, cell } = build({ back: 'raft', raftSupply: 1, onTile: [0, 1, 2, 0], left: 2 });
    const asked = step(state, sink(cell));
    expect(asked.state.phase).toMatchObject({ step: 'board', slots: 3, candidates: [0, 1, 2, 3] });
    const run = step(asked, { type: 'chooseBoarders', player: 0, adventurers: [0, 1, 3] });
    expect(adv(run.state, 2).at).toEqual({ kind: 'sea', cell });
    expect(run.state.phase).toMatchObject({ step: 'sink', left: 1 });
  });

  it('ISL-E3 筏：供應區沒筏，把場上空筏移過來（Q12）；有人的筏不能動；沒有空筏就什麼都不發生', () => {
    const one = build({ back: 'raft', rafts: ['far'], onTile: [1] });
    const run = step(one.state, sink(one.cell));
    expect(run.state.rafts).toEqual([{ id: 0, cell: one.cell }]);
    expect(adv(run.state, 0).at).toEqual({ kind: 'raft', raft: 0 });
    expect(run.events).toContainEqual(
      expect.objectContaining({ type: 'raftMoved', cause: 'tile' }),
    );

    const two = build({ back: 'raft', rafts: ['far', 'water0'] });
    const asked = step(two.state, sink(two.cell));
    expect(asked.state.phase).toMatchObject({ step: 'pickRaft', candidates: [0, 1] });
    const moved = step(asked, { type: 'pickRaft', player: 0, raft: 1 });
    expect(moved.state.rafts.find((r) => r.id === 1)!.cell).toBe(two.cell);
    expect(stepOf(moved.state)).toBe('creatures');

    const none = build({ back: 'raft', rafts: ['far'] });
    const manned = {
      ...none.state,
      adventurers: none.state.adventurers.map((a, i) =>
        i === 0 ? { ...a, at: { kind: 'raft', raft: 0 } as AdventurerAt } : a,
      ),
    };
    const unchanged = step(manned, sink(none.cell));
    expect(unchanged.state.rafts).toEqual([{ id: 0, cell: '-10,0' }]);
    expect(stepOf(unchanged.state)).toBe('creatures');
  });

  it('ISL-E4 漩渦：該格與相鄰水格的冒險者、生物、筏全部離場；相鄰板塊上的人沒事', () => {
    const { state, cell } = build({
      back: 'whirlpool',
      onTile: [1],
      others: [
        { owner: 2, at: 'water0' },
        { owner: 0, at: 'tile0' },
        { owner: 1, at: 'water1' },
      ],
      creatures: [
        { kind: 'shark', at: 'water1' },
        { kind: 'shark', at: 'far' },
      ],
      rafts: ['water0', 'far'],
    });
    const run = step(state, sink(cell));
    const lost = run.state.adventurers.filter((a) => a.at.kind === 'lost').map((a) => a.id);
    expect(lost).toEqual([0, 1, 3]); // 板塊上掉下去的、water0、water1 的泳者
    expect(adv(run.state, 2).at.kind).toBe('tile'); // 相鄰板塊上的人
    expect(run.state.rafts).toEqual([{ id: 1, cell: '-10,0' }]);
    expect(run.state.creatures.filter((c) => c.kind === 'shark').map((c) => c.id)).toEqual([101]);
    expect(run.events.filter((e) => e.type === 'raftEliminated')).toHaveLength(1);
    expect(stepOf(run.state)).toBe('creatures');
  });

  it('ISL-E5 火山：該格冒險者與生物離場，板塊留在原處不能再進入；不一定結束遊戲', () => {
    const { state, cell } = build({ back: 'volcano', onTile: [1], volcanoes: ['-3,-1'] });
    const run = step(state, sink(cell));
    expect(run.state.volcanoes).toEqual(['-3,-1', cell]);
    expect(adv(run.state, 0).at).toEqual({ kind: 'lost' });
    expect(isWater(run.state, cell)).toBe(false);
    expect(run.events).toContainEqual({ type: 'volcanoRevealed', cell, count: 2 });
    expect(stepOf(run.state)).toBe('creatures');
  });

  it('ISL-E5／F2 第 3 座火山結束遊戲：只算獲救的，其餘 0 分', () => {
    const { state, cell } = build({
      back: 'volcano',
      volcanoes: ['-3,-1', '3,-1'],
      others: [
        { owner: 1, at: 'rescued' },
        { owner: 2, at: 'rescued' },
        { owner: 2, at: 'rescued' },
      ],
    });
    const run = step(state, sink(cell));
    expect(run.state.phase).toMatchObject({ kind: 'over', cause: 'volcano' });
    expect(run.events.at(-1)).toEqual({ type: 'gameEnded', cause: 'volcano' });
    if (run.state.phase.kind !== 'over') throw new Error();
    const { standings, winners } = run.state.phase.result;
    expect(standings.map((s) => [s.player, s.score, s.rescued])).toEqual([
      [2, 6, 2],
      [1, 3, 1],
      [0, 0, 0],
    ]);
    expect(winners).toEqual([2]);
    expect(islandLegalActions(run.state)).toEqual([]);
  });
});

describe('Island 2024 結束與名次（ISL-F）', () => {
  it('ISL-F1 最後一個冒險者離場，遊戲結束', () => {
    const { state, cell } = build({ back: 'shark', onTile: [1] });
    const gone = {
      ...state,
      adventurers: state.adventurers
        .map((a) =>
          a.owner === 1 && a.at.kind === 'tile' && a.at.cell === '8,0'
            ? { ...a, at: { kind: 'lost' } as AdventurerAt }
            : a,
        )
        .map((a) =>
          a.owner !== 1 && a.at.kind === 'tile' && a.at.cell === '8,0'
            ? { ...a, at: { kind: 'rescued', island: 1 } as AdventurerAt }
            : a,
        ),
    };
    let run = step(gone, sink(cell));
    run = step(run, { type: 'declineRepellent', player: 1 });
    expect(run.state.phase).toMatchObject({ kind: 'over', cause: 'allSettled' });
  });

  it('ISL-F3 同分比獲救人數，再比回合數少者；全部相同才並列', () => {
    const base = build({ back: 'paddles' }).state;
    const withRescued = (rows: [number, number][], turns: number[]): IslandState => ({
      ...base,
      turnsTaken: turns,
      adventurers: rows.flatMap(([owner, value], id) => ({
        id,
        owner,
        color: owner,
        value,
        at: { kind: 'rescued', island: 0 } as AdventurerAt,
      })),
    });
    // 同分 4：玩家 0 兩人（1+3）、玩家 1 一人（4）→ 人數多者勝
    expect(
      finalResult(
        withRescued(
          [
            [0, 1],
            [0, 3],
            [1, 4],
          ],
          [5, 5, 5],
        ),
      ).winners,
    ).toEqual([0]);
    // 同分同人數：回合少者勝
    expect(
      finalResult(
        withRescued(
          [
            [0, 4],
            [1, 4],
          ],
          [6, 5, 5],
        ),
      ).winners,
    ).toEqual([1]);
    // 全部相同：並列（座位在前的先列）
    const tie = finalResult(
      withRescued(
        [
          [0, 4],
          [1, 4],
        ],
        [5, 5, 5],
      ),
    );
    expect(tie.winners).toEqual([0, 1]);
    expect(tie.standings.map((s) => s.player)).toEqual([0, 1, 2]);
  });
});

describe('Island 2024 隱藏資訊（ISL-H）', () => {
  it('拆板塊流程停在詢問時，畫面資料不含還沒公開的效果與別人的手牌', () => {
    const { state, cell } = build({
      back: 'shark',
      onTile: [1],
      hands: [['dive'], ['repellent'], []],
    });
    const run = step(state, sink(cell));
    expect(run.state.pendingEffect).toBeNull(); // 鯊魚已經翻出，先詢問
    const hidden = build({
      back: 'whirlpool',
      onTile: [1],
      creatures: [{ kind: 'shark', at: 'cell' }],
      hands: [[], ['repellent'], []],
    });
    const asked = step(hidden.state, sink(hidden.cell));
    expect(asked.state.pendingEffect).toMatchObject({ kind: 'whirlpool' });
    const json = JSON.stringify(islandView(asked.state, 2));
    expect(json).not.toContain('pendingEffect');
    expect(json).not.toContain('whirlpool');
    expect(json).not.toContain('"back"');
    expect(islandView(asked.state, 2).hand).toEqual([]);
    // 板塊背面連拆的人自己也只透過事件看到效果（能力板塊只有手牌）
    expect(JSON.stringify(asked.events)).not.toContain('whirlpool');
  });
});

describe('Island 2024 拆板塊隨機整段', () => {
  it('布置完後亂走到生物階段或結束，每一步都合法、狀態不變式成立', () => {
    for (let seed = 1; seed <= 25; seed += 1) {
      const rng = createRandom([seed, 9, 9, 9]);
      let state = createIslandGame({ playerCount: 2 + (seed % 5) }, [seed, 3, 5, 8]);
      for (let guard = 0; guard < 4000; guard += 1) {
        if (state.phase.kind === 'over') break;
        if (state.phase.kind === 'turn' && state.phase.step === 'creatures') break;
        const legal = islandLegalActions(state);
        expect(legal.length).toBeGreaterThan(0);
        const action = legal[rng.int(legal.length)]!;
        const result = applyIslandAction(state, action);
        if (!result.ok)
          throw new Error(`第 ${guard} 步 ${JSON.stringify(action)}：${result.reason}`);
        state = result.state;
        for (const a of state.adventurers) {
          if (a.at.kind === 'tile') expect(a.at.cell in state.tiles).toBe(true);
          if (a.at.kind === 'sea') expect(isWater(state, a.at.cell)).toBe(true);
        }
        expect(state.creatures.filter((c) => c.kind === 'kaiju').length).toBeLessThanOrEqual(2);
      }
      expect(['over', 'turn']).toContain(state.phase.kind);
    }
  });
});
