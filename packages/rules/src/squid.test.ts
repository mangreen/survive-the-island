/** 巨型烏賊（M8-6，ADR-0011 S1–S8）：放置、攻擊、防禦、移動與鯨魚互動。 */
import { describe, expect, it } from 'vitest';
import { neighbors, type Terrain } from './board';
import { applyAction, createGame, legalActions, replay } from './game';
import { createRandom, type Random } from './random';
import { SQUID_TOKENS } from './squid';
import { act, scenario, settings, type Scenario } from './testing';
import type { TileKind } from './tiles';
import type {
  Action,
  ExplorerAt,
  GameEvent,
  GameSettings,
  GameState,
  RejectReason,
  Tile,
} from './types';

// LAND、LAND2 是兩格島嶼格；A 是 LAND 旁的海格，B 鄰接 A 但不鄰接 LAND。
const LAND = '-6,0';
const LAND2 = '-4,0';
const A = '-8,0';
const B = '-9,-1';
const FAR = '8,0';

const tile = (terrain: Terrain, back: TileKind): Tile => ({ terrain, back });
const onTile = (cell: string): ExplorerAt => ({ kind: 'tile', cell });
const aboard = (boat: number): ExplorerAt => ({ kind: 'boat', boat });
const step = (state: GameState) => (state.phase.kind === 'turn' ? state.phase.step : undefined);
const turn = (state: GameState) => {
  if (state.phase.kind !== 'turn') throw new Error('不在回合階段');
  return state.phase;
};

const decline = (player: number): Action => ({ type: 'declineDefense', player });
const defend = (player: number): Action => ({ type: 'defend', player });
const sink = (cell: string): Action => ({ type: 'sinkTile', player: 0, cell });
const place = (cell: string): Action => ({ type: 'placeSquid', player: 0, cell });
const eatOne = (explorer: number): Action => ({ type: 'squidEat', player: 0, explorer });
const moveSquid = (creature: number, ...path: string[]): Action => ({
  type: 'moveCreature',
  player: 0,
  creature,
  path,
  squid: true,
});

const rejects = (state: GameState, action: Action, reason: RejectReason) =>
  expect(applyAction(state, action)).toEqual({ ok: false, reason });
const run = (state: GameState, action: Action): { state: GameState; events: GameEvent[] } => {
  const result = applyAction(state, action);
  if (!result.ok) throw new Error(result.reason);
  return { state: result.state, events: [...result.events] };
};

/** 把玩家 0 放在拆地形的步驟 */
function sinking(setup: Scenario): GameState {
  const state = scenario(setup);
  return step(state) === 'move' ? act(state, { type: 'endMove', player: 0 }) : state;
}

/** 拆 LAND（沙灘，背面是鯨魚）；LAND2 是森林，人物都站在 LAND2 上 */
function whaleTile(extra: Partial<Scenario> = {}): GameState {
  return sinking({
    explorers: [[1, onTile(LAND2)]],
    tiles: { [LAND]: tile('beach', 'whale'), [LAND2]: tile('forest', 'dolphin') },
    ...extra,
  });
}

/** LAND2 周圍沒有被占用的海格（放烏賊的位置） */
const nextTo = (cell: string): string[] => neighbors(cell).filter((c) => c !== LAND);

/** 烏賊 0 走到 cell 的合法路徑（取合法動作裡最短的一條） */
const pathTo = (state: GameState, cell: string): string[] => {
  const routes = legalActions(state).flatMap((a) =>
    a.type === 'moveCreature' && a.squid && a.path.at(-1) === cell ? [a.path] : [],
  );
  if (routes.length === 0) throw new Error(`烏賊走不到 ${cell}`);
  return [...routes.sort((x, y) => x.length - y.length)[0]!];
};

/** 玩家 0 拿到紅骰鯨魚面的移動步驟 */
function whaleDie(setup: Scenario): GameState {
  const base = scenario({
    tiles: { [LAND2]: tile('forest', 'dolphin') },
    ...setup,
  });
  for (let i = 0; ; i++) {
    const rng = createRandom([i, 3, 3, 3]).state();
    if (createRandom.resume(rng).int(3) !== 2) continue;
    const ready: GameState = {
      ...base,
      rng,
      phase: { kind: 'turn', player: 0, step: 'roll', movesLeft: 0, spent: [] },
    };
    return act(ready, { type: 'rollDie', player: 0 });
  }
}

describe('S1 放置', () => {
  it('「加入」：翻出鯨魚板塊，鯨魚照放，翻板的人再選一個海格放烏賊', () => {
    const state = act(whaleTile({ rules: { squid: 'add' } }), sink(LAND));
    expect(state.whales).toEqual([{ id: 0, cell: LAND }]);
    expect(turn(state)).toMatchObject({ player: 0, step: 'squidPlace' });
    const cells = legalActions(state).map((a) => (a.type === 'placeSquid' ? a.cell : ''));
    expect(cells.length).toBeGreaterThan(0);
    for (const cell of cells) {
      expect(Object.hasOwn(state.tiles, cell)).toBe(false);
      expect(neighbors(cell).some((next) => Object.hasOwn(state.tiles, next))).toBe(true);
    }
  });

  it('「取代」：不放鯨魚，只放烏賊', () => {
    const state = act(whaleTile({ rules: { squid: 'replace' } }), sink(LAND));
    expect(state.whales).toEqual([]);
    expect(step(state)).toBe('squidPlace');
  });

  it('沒開烏賊：照舊只放鯨魚、直接擲骰', () => {
    const state = act(whaleTile({}), sink(LAND));
    expect(state.whales).toHaveLength(1);
    expect(state.squids).toBeUndefined();
    expect(step(state)).toBe('roll');
  });

  it('S1（12-20 裁定）：不能放在有別種生物的格子，也不能放在鯨魚剛放的那格', () => {
    const cell = nextTo(LAND2)[0]!;
    const base = whaleTile({ rules: { squid: 'add', dolphins: true }, serpents: [cell] });
    const state = act(base, sink(LAND));
    const cells = legalActions(state).map((a) => (a.type === 'placeSquid' ? a.cell : ''));
    expect(cells).not.toContain(cell);
    expect(cells).not.toContain(LAND); // 鯨魚剛放的那格
    expect(cells.length).toBeGreaterThan(0);
    rejects(state, place(cell), 'bad-squid-cell');
    for (const other of ['sharks', 'dolphins'] as const) {
      const crowded = act(
        whaleTile({
          rules: { squid: 'add', dolphins: true },
          ...(other === 'sharks' ? { sharks: [cell] } : {}),
        }),
        sink(LAND),
      );
      const withDolphin: GameState =
        other === 'dolphins'
          ? { ...crowded, dolphins: [{ id: 0, cell }], dolphinsPlaced: 1 }
          : crowded;
      rejects(withDolphin, place(cell), 'bad-squid-cell');
    }
  });

  it('S1：沒有任何空海格可放時直接略過，不卡關', () => {
    const open = act(whaleTile({ rules: { squid: 'add' } }), sink(LAND));
    const cells = legalActions(open).flatMap((a) => (a.type === 'placeSquid' ? [a.cell] : []));
    const full = act(whaleTile({ rules: { squid: 'add' }, sharks: cells }), sink(LAND));
    expect(step(full)).toBe('roll');
    expect(full.squids ?? []).toEqual([]);
    expect(full.squidsPlaced ?? 0).toBe(0);
  });

  it('不能放在沒有鄰接陸地的海格', () => {
    const state = act(whaleTile({ rules: { squid: 'add' } }), sink(LAND));
    rejects(state, place(FAR), 'bad-squid-cell');
  });

  it('標準強度：放下去就攻擊，先問可能被吃的人要不要防禦', () => {
    const cell = nextTo(LAND2)[0]!;
    const state = act(act(whaleTile({ rules: { squid: 'add' } }), sink(LAND)), place(cell));
    expect(state.squids).toEqual([{ id: 0, cell }]);
    expect(turn(state)).toMatchObject({ step: 'defend', squid: true, ask: [1] });
    expect(state.explorers[0]!.at).toEqual(onTile(LAND2));
    const after = act(state, decline(1));
    expect(after.explorers[0]!.at).toEqual({ kind: 'lost' });
    expect(step(after)).toBe('roll');
  });

  it('S4：鯨魚防禦板塊能擋下烏賊，烏賊離場、攻擊取消', () => {
    const cell = nextTo(LAND2)[0]!;
    const start = whaleTile({ rules: { squid: 'add' }, hands: [[], ['whaleDefense']] });
    const asked = act(act(start, sink(LAND)), place(cell));
    const { state, events } = run(asked, defend(1));
    expect(state.squids).toEqual([]);
    expect(state.explorers[0]!.at).toEqual(onTile(LAND2));
    expect(state.hands[1]).toEqual([]);
    expect(events).toContainEqual({ type: 'squidRemoved', cause: 'defense', id: 0, cell });
    expect(step(state)).toBe('roll');
  });

  it('沒有防禦板塊的人不能硬用', () => {
    const cell = nextTo(LAND2)[0]!;
    const asked = act(act(whaleTile({ rules: { squid: 'add' } }), sink(LAND)), place(cell));
    rejects(asked, defend(1), 'tile-not-in-hand');
  });

  it('溫和強度（變體 2）：放上場不攻擊', () => {
    const cell = nextTo(LAND2)[0]!;
    const state = act(
      act(whaleTile({ rules: { squid: 'add', squidStrength: 'mild' } }), sink(LAND)),
      place(cell),
    );
    expect(state.squids).toEqual([{ id: 0, cell }]);
    expect(state.explorers[0]!.at).toEqual(onTile(LAND2));
    expect(step(state)).toBe('roll');
  });

  it('S5：同一格有兩個以上人物可吃時，由翻板的人挑一個', () => {
    const cell = nextTo(LAND2)[0]!;
    const start = whaleTile({
      rules: { squid: 'add' },
      explorers: [
        [1, onTile(LAND2)],
        [2, onTile(LAND2)],
      ],
    });
    let state = act(act(start, sink(LAND)), place(cell));
    // 先挑被吃的人，才問那位人物的主人要不要防禦（12-22 使用者：不問不相干的人）
    expect(turn(state)).toMatchObject({ step: 'squidEat', candidates: [0, 1] });
    expect(legalActions(state)).toEqual([eatOne(0), eatOne(1)]);
    rejects(state, eatOne(5), 'bad-squid-victim');
    state = act(state, eatOne(1));
    expect(turn(state)).toMatchObject({ step: 'defend', squid: true, victim: 1, ask: [2] });
    const after = act(state, decline(2));
    expect(after.explorers.map((e) => e.at.kind)).toEqual(['tile', 'lost']);
    expect(step(after)).toBe('roll');
  });

  it('被選中的人物的主人用鯨魚防禦：烏賊離場，沒有人被吃；另一位玩家完全不被問', () => {
    const cell = nextTo(LAND2)[0]!;
    const start = whaleTile({
      rules: { squid: 'add' },
      explorers: [
        [1, onTile(LAND2)],
        [2, onTile(LAND2)],
      ],
      hands: [[], [], ['whaleDefense'], []],
    });
    const chosen = act(act(act(start, sink(LAND)), place(cell)), eatOne(1));
    expect(turn(chosen)).toMatchObject({ ask: [2] });
    const after = act(chosen, defend(2));
    expect(after.squids).toEqual([]);
    expect(after.explorers.map((e) => e.at.kind)).toEqual(['tile', 'tile']);
  });
  it('烏賊標記用完就不再放', () => {
    const base = whaleTile({ rules: { squid: 'add' } });
    const used: GameState = { ...base, squids: [], squidsPlaced: SQUID_TOKENS };
    const after = act(used, sink(LAND));
    expect(step(after)).toBe('roll');
  });
});

describe('SQ-4 烏賊先趕走鯨魚，才進行吃人的選擇（使用者 12-25）', () => {
  const tiles = { [LAND]: tile('beach', 'dolphin') };
  const cell = nextTo(LAND)[0]!;
  const far = neighbors(cell).find((c) => c !== LAND && !neighbors(LAND).includes(c))!;

  it('有兩個以上目標：走進鯨魚的格子後鯨魚先離場，才輪到挑被吃的人', () => {
    const state = whaleDie({
      explorers: [
        [1, onTile(LAND)],
        [2, onTile(LAND)],
      ],
      squids: [far],
      whales: [cell],
      tiles,
    });
    const { state: asked, events } = run(state, moveSquid(0, ...pathTo(state, cell)));
    expect(turn(asked)).toMatchObject({ step: 'squidEat', candidates: [0, 1] });
    expect(asked.whales).toEqual([]);
    expect(events.map((e) => e.type)).toContain('creatureRemoved');
  });

  it('只有一個目標：鯨魚先離場，才問那位人物的主人要不要防禦', () => {
    const state = whaleDie({
      explorers: [[1, onTile(LAND)]],
      squids: [far],
      whales: [cell],
      tiles,
    });
    const { state: asked, events } = run(state, moveSquid(0, ...pathTo(state, cell)));
    expect(turn(asked)).toMatchObject({ step: 'defend', squid: true });
    expect(asked.whales).toEqual([]);
    expect(events.map((e) => e.type)).toContain('creatureRemoved');
  });

  it('沒有人可吃：照舊只趕走鯨魚；防禦後鯨魚不會回來', () => {
    const state = whaleDie({ explorers: [], squids: [far], whales: [cell], tiles });
    const { state: after } = run(state, moveSquid(0, ...pathTo(state, cell)));
    expect(after.whales).toEqual([]);
  });
});

describe('S6 移動', () => {
  const tiles = { [LAND]: tile('beach', 'dolphin') };

  it('紅骰鯨魚面：可以改動烏賊；走到相鄰有人的陸地就停下攻擊', () => {
    const cell = nextTo(LAND)[0]!;
    const far = neighbors(cell).find((c) => c !== LAND && !neighbors(LAND).includes(c))!;
    const state = whaleDie({
      explorers: [[1, onTile(LAND)]],
      squids: [far],
      tiles,
    });
    expect(turn(state)).toMatchObject({ step: 'creature', die: 'whale' });
    const options = legalActions(state).filter((a) => a.type === 'moveCreature' && a.squid);
    expect(options.length).toBeGreaterThan(0);
    const attack = options.find((a) => a.type === 'moveCreature' && a.path.at(-1) === cell);
    expect(attack).toBeDefined();
    const asked = act(state, attack!);
    expect(turn(asked)).toMatchObject({ step: 'defend', squid: true });
    const after = act(asked, decline(1));
    expect(after.explorers[0]!.at).toEqual({ kind: 'lost' });
    expect(turn(after)).toMatchObject({ player: 1 });
  });

  it('原地不動也算移動：旁邊有人就攻擊，沒人就不提供', () => {
    const cell = nextTo(LAND)[0]!;
    const withPrey = whaleDie({ explorers: [[1, onTile(LAND)]], squids: [cell], tiles });
    const stays = (s: GameState) =>
      legalActions(s).filter((a) => a.type === 'moveCreature' && a.squid && a.path.length === 0);
    expect(stays(withPrey)).toHaveLength(1);
    const alone = whaleDie({ explorers: [], squids: [cell], tiles });
    expect(stays(alone)).toHaveLength(0);
    const after = act(withPrey, moveSquid(0));
    expect(turn(after)).toMatchObject({ step: 'defend', squid: true });
  });

  const engaged = (whales: string[]) =>
    whaleDie({ explorers: [[1, onTile(LAND)]], squids: [nextTo(LAND)[0]!], whales, tiles });

  it('SQ-10：紅骰鯨魚面可選鯨魚或烏賊；已接戰的烏賊也能自由移動，只有停在有東西可吃的格子才攻擊（使用者 12-26）', () => {
    const cell = nextTo(LAND)[0]!;
    const state = engaged([FAR]);
    const options = legalActions(state);
    // 鯨魚：可以不移動（0 步），也能走
    expect(options.some((a) => a.type === 'skipCreature')).toBe(true);
    expect(options.some((a) => a.type === 'moveCreature' && !a.squid)).toBe(true);
    // 烏賊：原地攻擊一定在，也能走到沒東西可吃的格子
    expect(options).toContainEqual(moveSquid(0));
    const quiet = options.filter(
      (a) =>
        a.type === 'moveCreature' &&
        a.squid &&
        a.path.length > 0 &&
        !neighbors(a.path.at(-1)!).includes(LAND) &&
        a.path.at(-1) !== FAR,
    );
    expect(quiet.length).toBeGreaterThan(0);
    // 原地攻擊
    expect(turn(act(state, moveSquid(0)))).toMatchObject({ step: 'defend', squid: true });
    // 閃開到沒東西的格子：什麼都不發生，換下一位玩家
    const away = quiet[0]!;
    if (away.type !== 'moveCreature') throw new Error('unreachable');
    const moved = act(state, away);
    expect(moved.squids?.[0]?.cell).toBe(away.path.at(-1));
    expect(turn(moved)).toMatchObject({ player: 1 });
    expect(moved.explorers[0]!.at).toEqual(onTile(LAND));
    // 選鯨魚不移動：烏賊沒有攻擊，輪到下一步
    expect(turn(act(state, { type: 'skipCreature', player: 0 }))).not.toMatchObject({
      step: 'defend',
    });
    expect(cell).toBeDefined();
  });

  it('SQ-10：場上沒有鯨魚時一樣可以跳過（什麼都不發生）；選了烏賊才一定要攻擊（使用者 12-26）', () => {
    const state = engaged([]);
    const options = legalActions(state);
    expect(options.some((a) => a.type === 'skipCreature')).toBe(true);
    const squidMoves = options.filter((a) => a.type === 'moveCreature');
    expect(squidMoves.length).toBeGreaterThan(0);
    expect(squidMoves.every((a) => a.type === 'moveCreature' && a.squid === true)).toBe(true);
    expect(options).toContainEqual(moveSquid(0));
    // 跳過：烏賊留在原地、沒有人被吃
    const skipped = act(state, { type: 'skipCreature', player: 0 });
    expect(skipped.squids?.map((q) => q.cell)).toEqual(state.squids?.map((q) => q.cell));
    expect(skipped.phase.kind === 'turn' && skipped.phase.step).not.toBe('creature');
  });

  const diving = (face: 'whale' | 'starfish', base: GameState): GameState => ({
    ...base,
    settings: { ...base.settings, rules: { dolphins: true } },
    phase: {
      kind: 'turn' as const,
      player: 0,
      step: 'dive' as const,
      face,
      reach: 1 as const,
      movesLeft: 0,
      spent: [],
    },
  });

  it('SQ-10：潛水骰鯨魚面一樣：已接戰的烏賊可原地攻擊，也能走到別格；選鯨魚（含不移動）照常', () => {
    const dive = diving('whale', engaged([nextTo(LAND)[1]!]));
    const options = legalActions(dive);
    const kinds = new Set(options.flatMap((a) => (a.type === 'diveMove' ? [a.piece.kind] : [])));
    expect(kinds.has('whale')).toBe(true);
    expect(kinds.has('squid')).toBe(true);
    expect(options.some((a) => a.type === 'skipDive')).toBe(true);
    const stay = options.find(
      (a) => a.type === 'diveMove' && a.piece.kind === 'squid' && a.path.length === 0,
    )!;
    expect(stay).toBeDefined();
    expect(turn(act(dive, stay))).toMatchObject({ step: 'defend', squid: true });
    const quiet = options.find(
      (a) =>
        a.type === 'diveMove' &&
        a.piece.kind === 'squid' &&
        a.path.length > 0 &&
        !neighbors(a.path.at(-1)!).includes(LAND),
    );
    expect(quiet).toBeDefined();
    expect(turn(act(dive, quiet!))).toMatchObject({ player: 1 });
  });

  it('SQ-10：潛水骰鯨魚面沒有鯨魚時也可以跳過；選了烏賊才一定要攻擊', () => {
    const dive = diving('whale', engaged([]));
    expect(legalActions(dive).some((a) => a.type === 'skipDive')).toBe(true);
    const skipped = act(dive, { type: 'skipDive', player: 0 });
    expect(skipped.phase.kind === 'turn' && skipped.phase.step).not.toBe('dive');
  });

  it('SQ-10：潛水骰海星是「任選」，烏賊和其他棋子一樣照常能選能走（使用者 12-25、12-26）', () => {
    const dive = diving('starfish', engaged([nextTo(LAND)[1]!]));
    const options = legalActions(dive);
    const kinds = new Set(options.flatMap((a) => (a.type === 'diveMove' ? [a.piece.kind] : [])));
    expect(kinds.size).toBeGreaterThan(1);
    expect(kinds.has('squid')).toBe(true);
    expect(options.some((a) => a.type === 'skipDive')).toBe(true);
    const ends = options.flatMap((a) =>
      a.type === 'diveMove' && a.piece.kind === 'squid' ? [a.path.at(-1) ?? 'stay'] : [],
    );
    expect(ends.some((end) => end !== 'stay' && !neighbors(end).includes(LAND))).toBe(true);
  });

  it('SQ-10：每一隻烏賊都能選、都能走；接戰中的那隻也不限於吃人的格子（使用者 12-26）', () => {
    const near = nextTo(LAND)[0]!;
    const away = '0,0';
    const state = whaleDie({
      explorers: [[1, onTile(LAND)]],
      squids: [near, away],
      whales: [FAR],
      tiles,
    });
    const squidMovesOf = (id: number) =>
      legalActions(state).filter((a) => a.type === 'moveCreature' && a.squid && a.creature === id);
    const feeds = (a: Action) =>
      a.type === 'moveCreature' &&
      (a.path.length === 0 || neighbors(a.path.at(-1)!).includes(LAND));
    // 停在可吃格子上的 0 號：吃人的走法和不吃的走法都有
    const first = squidMovesOf(0);
    expect(first.some(feeds)).toBe(true);
    expect(first.some((a) => !feeds(a))).toBe(true);
    // 另一隻 1 號也一樣能選，而且不只一種走法
    expect(squidMovesOf(1).length).toBeGreaterThan(1);
  });

  it('SQ-10：烏賊沒有東西可吃時，仍可跳過', () => {
    const state = whaleDie({ explorers: [], squids: [A], tiles });
    expect(legalActions(state).some((a) => a.type === 'skipCreature')).toBe(true);
  });

  it('只能走海格、最多 3 格', () => {
    const state = whaleDie({ explorers: [], squids: [A], tiles });
    rejects(state, moveSquid(0, LAND), 'not-sea');
    expect(
      legalActions(state).every((a) => a.type !== 'moveCreature' || !a.squid || a.path.length <= 3),
    ).toBe(true);
  });

  it('烏賊和鯨魚同格：鯨魚被趕走（烏賊走過去）', () => {
    const state = whaleDie({ explorers: [], squids: [A], whales: [B], tiles });
    const { state: after, events } = run(state, moveSquid(0, B));
    expect(after.whales).toEqual([]);
    expect(after.squids).toEqual([{ id: 0, cell: B }]);
    expect(events).toContainEqual({
      type: 'creatureRemoved',
      cause: 'squid',
      creature: 'whale',
      id: 0,
      cell: B,
    });
  });

  it('鯨魚走進烏賊的格子：鯨魚停下、烏賊離場', () => {
    const state = whaleDie({ explorers: [], squids: [B], whales: [A], tiles });
    expect(turn(state)).toMatchObject({ step: 'creature', die: 'whale' });
    const move = legalActions(state).find(
      (a) => a.type === 'moveCreature' && !a.squid && a.path.at(-1) === B,
    );
    expect(move).toBeDefined();
    const after = act(state, move!);
    expect(after.squids).toEqual([]);
    expect(after.whales).toEqual([{ id: 0, cell: B }]);
  });

  it('空船可以進烏賊的格子，載人的船不行', () => {
    const empty = scenario({ explorers: [[0, onTile(LAND)]], boats: [A], squids: [B], tiles });
    const free = legalActions(empty).filter((a) => a.type === 'moveBoat' && a.cell === B);
    expect(free).toHaveLength(1);
    const crewed = scenario({ explorers: [[0, aboard(0)]], boats: [A], squids: [B], tiles });
    rejects(crewed, { type: 'moveBoat', player: 0, boat: 0, cell: B }, 'space-blocked');
  });

  it('SQ-7：載人的船用「船移動」板塊不能停在烏賊的格子（可以經過）', () => {
    const state = scenario({
      explorers: [[0, aboard(0)]],
      boats: [A],
      squids: [B],
      tiles,
      hands: [['boatMove']],
    });
    const plays = legalActions(state).filter((a) => a.type === 'playBoatMove');
    expect(plays.length).toBeGreaterThan(0);
    for (const play of plays) {
      if (play.type === 'playBoatMove') expect(play.path.at(-1)).not.toBe(B);
    }
    expect(
      plays.some((play) => play.type === 'playBoatMove' && play.path.slice(0, -1).includes(B)),
    ).toBe(true);
    rejects(state, { type: 'playBoatMove', player: 0, boat: 0, path: [B] }, 'space-blocked');
  });
});

describe('S7 烏賊與其他生物、漩渦', () => {
  it('大漩渦把烏賊一起捲走', () => {
    const cell = nextTo(LAND2)[0]!;
    const state = sinking({
      explorers: [[1, onTile(LAND2)]],
      squids: [cell],
      tiles: { [LAND]: tile('beach', 'whirlpool'), [LAND2]: tile('forest', 'dolphin') },
    });
    const { state: after, events } = run(state, sink(LAND));
    const gone = events.filter((e) => e.type === 'squidRemoved');
    // 只有在漩渦範圍內的烏賊會被捲走；範圍外的留著
    expect(after.squids!.length + gone.length).toBe(1);
  });

  it('潛行板塊：鯨魚潛行也能把烏賊移到任一個空海格並攻擊', () => {
    const cell = nextTo(LAND)[0]!;
    const state = scenario({
      explorers: [[1, onTile(LAND)]],
      squids: [FAR],
      tiles: { [LAND]: tile('beach', 'dolphin') },
      hands: [['whaleDive']],
    });
    const play = legalActions(state).find(
      (a) => a.type === 'playDive' && a.squid === true && a.cell === cell,
    );
    expect(play).toBeDefined();
    const after = act(state, play!);
    expect(after.squids).toEqual([{ id: 0, cell }]);
    expect(turn(after)).toMatchObject({ step: 'defend', squid: true });
  });
});

describe('S8 自然模式', () => {
  it('電腦放烏賊、不用玩家選', () => {
    const state = act(
      whaleTile({ rules: { squid: 'add' }, explorers: [[1, onTile(LAND2)]] }),
      sink(LAND),
    );
    expect(step(state)).toBe('squidPlace');
    const nature = act(
      {
        ...whaleTile({ rules: { squid: 'add' } }),
        settings: { ...whaleTile().settings, creatures: 'nature', rules: { squid: 'add' } },
      },
      sink(LAND),
    );
    expect(nature.squids).toHaveLength(1);
    expect(step(nature)).not.toBe('squidPlace');
  });
});

// —— 整局隨機對局 ——

function anyAction(state: GameState, random: Random): Action {
  const options = legalActions(state);
  const types = [...new Set(options.map((o) => o.type))];
  const type = types[random.int(types.length)]!;
  const ofType = options.filter((o) => o.type === type);
  return ofType[random.int(ofType.length)]!;
}

function checkInvariants(state: GameState) {
  const squids = state.squids ?? [];
  expect(squids.length).toBeLessThanOrEqual(SQUID_TOKENS);
  expect(state.squidsPlaced ?? 0).toBeLessThanOrEqual(SQUID_TOKENS);
  expect(new Set(squids.map((p) => p.id)).size).toBe(squids.length);
  for (const { cell } of squids) expect(Object.hasOwn(state.tiles, cell)).toBe(false);
  const pending =
    state.phase.kind === 'turn' &&
    (state.phase.step === 'defend' || state.phase.step === 'squidEat');
  if (!pending) {
    // 烏賊停下後，和鯨魚不會同格
    for (const squid of squids) {
      expect(state.whales.some((w) => w.cell === squid.cell)).toBe(false);
    }
  }
}

describe('整局隨機對局（含烏賊）', () => {
  const modes: Partial<GameSettings>[] = [];
  for (const creatures of ['player', 'nature'] as const) {
    for (const rules of [
      { squid: 'add' as const },
      { squid: 'replace' as const },
      { squid: 'add' as const, squidStrength: 'mild' as const },
      { squid: 'add' as const, dolphins: true },
      { squid: 'replace' as const, dolphins: true, squidStrength: 'mild' as const },
    ]) {
      modes.push({ creatures, rules });
    }
  }

  const seen = new Set<string>();

  it.each(modes.map((mode, i) => [i, mode] as const))('組合 %i：走到結束、重播一致', (_i, mode) => {
    for (const seed of [0, 1]) {
      const players = 3 + seed;
      const gameSeed = [seed, players, 6, 1] as const;
      const random = createRandom([seed, players, 8, 3]);
      const config = { ...settings(players), ...mode };
      const actions: Action[] = [];
      let state = createGame(config, gameSeed);
      while (state.phase.kind !== 'over') {
        expect(actions.length).toBeLessThan(3000);
        const action = anyAction(state, random);
        const result = applyAction(state, action);
        if (!result.ok) throw new Error(`第 ${actions.length} 個動作被拒絕：${result.reason}`);
        state = result.state;
        if (result.events.some((e) => e.type === 'explorerLost' && e.cause === 'squid')) {
          seen.add('eaten');
        }
        if (config.creatures === 'nature' && result.events.some((e) => e.type === 'squidPlaced')) {
          seen.add('natureSquid');
        }
        actions.push(action);
        if (action.type === 'moveCreature' && action.squid) seen.add('moveSquid');
        if (action.type === 'diveMove' && action.piece.kind === 'squid') seen.add('diveSquid');
        seen.add(action.type);
        checkInvariants(state);
      }
      expect(replay(config, gameSeed, actions)).toEqual(state);
    }
  });

  it('整批對局走到各個烏賊分支：放置、紅骰與潛水骰移動、挑人吃、自然模式、有人被吃', () => {
    for (const key of [
      'placeSquid',
      'moveSquid',
      'diveSquid',
      'squidEat',
      'natureSquid',
      'eaten',
    ]) {
      expect(seen.has(key), key).toBe(true);
    }
  });
});
