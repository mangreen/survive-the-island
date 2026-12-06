/** ROOM-4：生物自然模式。 */
import { describe, expect, it } from 'vitest';
import { applyAction, legalActions } from './game';
import { createRandom } from './random';
import { act, scenario, settings, type Scenario } from './testing';
import type { Action, Creature, ExplorerAt, GameEvent, GameState, PlayerId, Tile } from './types';

const LAND = '-6,0';
const A = '-8,0';
const FAR = '8,0';
const FAR2 = '10,0';

const inSea = (cell: string): ExplorerAt => ({ kind: 'sea', cell });
const safe: ExplorerAt = { kind: 'safe', isle: 0 };
const tiles: Record<string, Tile> = { [LAND]: { terrain: 'beach', back: 'dolphin' } };
const go: Action = { type: 'creatureRandom', player: 0 };

/** 玩家 0 擲出指定生物後，等電腦移動 */
function waiting(die: Creature, setup: Scenario): GameState {
  const base = scenario({ tiles, ...setup });
  return {
    ...base,
    settings: { ...settings(4), creatures: 'nature' },
    phase: { kind: 'turn', player: 0, step: 'creature', die, movesLeft: 0, spent: [] },
  };
}

const withSeed = (state: GameState, i: number): GameState => ({
  ...state,
  rng: createRandom([i, 4, 4, 4]).state(),
});

function run(state: GameState): { state: GameState; events: GameEvent[] } {
  const result = applyAction(state, go);
  if (!result.ok) throw new Error(result.reason);
  return { state: result.state, events: [...result.events] };
}

/** 電腦這次讓生物停在哪（不動回傳 stay） */
function outcome(state: GameState): string {
  const moves = run(state).events.filter((e) => e.type === 'creatureMoved');
  const last = moves.at(-1);
  return last ? `${last.id}:${last.to}` : 'stay';
}

function sample(state: GameState, times: number): Map<string, number> {
  const counts = new Map<string, number>();
  for (let i = 0; i < times; i++) {
    const key = outcome(withSeed(state, i));
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

const neighborsOfA = ['-10,0', '-9,-1', '-7,-1', '-9,1', '-7,1'];

describe('生物自然模式', () => {
  it('不能自己移動或跳過，只能讓電腦移動', () => {
    const state = waiting('shark', { explorers: [], sharks: [A] });
    expect(legalActions(state)).toEqual([go]);
    for (const action of [
      { type: 'moveCreature', player: 0, creature: 0, path: ['-10,0'] },
      { type: 'skipCreature', player: 0 },
    ] as const) {
      expect(applyAction(state, action)).toEqual({ ok: false, reason: 'wrong-creature-mode' });
    }
  });

  it('玩家控制模式不能用電腦移動', () => {
    const state = waiting('shark', { explorers: [], sharks: [A] });
    const manual: GameState = { ...state, settings: settings(4) };
    expect(applyAction(manual, go)).toEqual({ ok: false, reason: 'wrong-creature-mode' });
  });

  it('ROOM-4：有得攻擊時大約 6 成會攻擊', () => {
    const state = waiting('serpent', {
      explorers: [[1, inSea(neighborsOfA[0]!)]],
      serpents: [A],
    });
    const attacks = sample(state, 1000).get(`0:${neighborsOfA[0]}`)!;
    expect(attacks).toBeGreaterThan(550);
    expect(attacks).toBeLessThan(650);
  });

  it('Q11：沒得攻擊時，不動和每個能到的格子機率相同', () => {
    // 鯨魚走 3 格，繞回頭的路很多；按路徑數抽的話附近格子會明顯偏多
    const state = waiting('whale', { explorers: [], whales: ['0,-6'] });
    const outcomes = new Set<string>(['stay']);
    for (const action of legalActions({ ...state, settings: settings(4) })) {
      if (action.type === 'moveCreature' && action.path.at(-1) !== '0,-6') {
        outcomes.add(`0:${action.path.at(-1)}`);
      }
    }
    const expected = 200;
    const counts = sample(state, outcomes.size * expected);
    expect([...counts.keys()].sort()).toEqual([...outcomes].sort());
    for (const count of counts.values()) {
      expect(count).toBeGreaterThan(expected * 0.7);
      expect(count).toBeLessThan(expected * 1.3);
    }
  });

  it('Q11：走法只看起點和停止點，疊在同一格的生物不會讓那格的走法變兩倍', () => {
    const state = waiting('shark', { explorers: [], sharks: ['0,-6', '0,-6', '8,0'] });
    const trip = (seeded: GameState) => {
      const moves = run(seeded).events.filter((e) => e.type === 'creatureMoved');
      return moves.length > 0 ? `${moves[0]!.from}>${moves.at(-1)!.to}` : 'stay';
    };
    const trips = new Set<string>(['stay']);
    for (const action of legalActions({ ...state, settings: settings(4) })) {
      if (action.type !== 'moveCreature') continue;
      const start = state.sharks[action.creature]!.cell;
      if (action.path.at(-1) !== start) trips.add(`${start}>${action.path.at(-1)}`);
    }
    const expected = 200;
    const counts = new Map<string, number>();
    for (let i = 0; i < trips.size * expected; i++) {
      const key = trip(withSeed(state, i));
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    expect([...counts.keys()].sort()).toEqual([...trips].sort());
    for (const count of counts.values()) {
      expect(count).toBeGreaterThan(expected * 0.7);
      expect(count).toBeLessThan(expected * 1.3);
    }
  });

  it('照最短路徑走', () => {
    const state = waiting('whale', { explorers: [], whales: ['0,-6'] });
    for (let i = 0; i < 60; i++) {
      const moves = run(withSeed(state, i)).events.filter((e) => e.type === 'creatureMoved');
      const cells = moves.map((e) => e.to);
      expect(new Set([...cells, '0,-6']).size).toBe(cells.length + 1);
    }
  });

  /** 海蛇旁邊兩格各有一名泳者 */
  const twoPrey = (
    first: PlayerId,
    second: PlayerId,
    others: readonly (readonly [PlayerId, ExplorerAt])[] = [],
  ) =>
    waiting('serpent', {
      explorers: [[first, inSea(neighborsOfA[0]!)], [second, inSea(neighborsOfA[1]!)], ...others],
      serpents: [A],
    });
  const hits = (state: GameState) => {
    const counts = sample(state, 400);
    return [0, 1].map((i) => counts.get(`0:${neighborsOfA[i]}`) ?? 0);
  };

  it('ROOM-4：攻擊時優先打獲救最多的人', () => {
    const [low, high] = hits(twoPrey(1, 2, [[2, safe]]));
    expect(low).toBe(0);
    expect(high).toBeGreaterThan(180);
  });

  it('ROOM-4：獲救同數時，場上剩比較多的算領先', () => {
    const [more, fewer] = hits(
      twoPrey(1, 2, [
        [1, inSea(FAR)],
        [3, { kind: 'lost' }],
      ]),
    );
    expect(more).toBeGreaterThan(180);
    expect(fewer).toBe(0);
  });

  it('Q12：兩項都同分的人都算領先', () => {
    const [first, second] = hits(twoPrey(1, 2));
    expect(first).toBeGreaterThan(80);
    expect(second).toBeGreaterThan(80);
  });

  it('打不到領先者時打別人', () => {
    const [first, second] = hits(twoPrey(1, 2, [[3, safe]]));
    expect(first! + second!).toBeGreaterThan(180);
  });

  it('ROOM-4、DEF-3：防禦照樣能用，先停下來問', () => {
    const state = waiting('shark', {
      explorers: [[2, inSea(neighborsOfA[0]!)]],
      sharks: [A],
      hands: [[], [], ['sharkDefense']],
    });
    const attacked = Array.from({ length: 50 }, (_, i) => run(withSeed(state, i)).state).find(
      (s) => s.phase.kind === 'turn' && s.phase.step === 'defend',
    )!;
    expect(attacked.phase).toMatchObject({ ask: [2], cell: neighborsOfA[0] });
    const after = act(attacked, { type: 'defend', player: 2 });
    expect(after.sharks).toEqual([]);
  });

  it('Q13：電腦移動生物攻擊到當回合玩家，他也能防禦', () => {
    const state = waiting('shark', {
      explorers: [[0, inSea(neighborsOfA[0]!)]],
      sharks: [A],
      hands: [['sharkDefense']],
    });
    const attacked = Array.from({ length: 50 }, (_, i) => run(withSeed(state, i)).state).find(
      (s) => s.phase.kind === 'turn' && s.phase.step === 'defend',
    )!;
    expect(attacked.phase).toMatchObject({ player: 0, ask: [0], cell: neighborsOfA[0] });
    const after = act(attacked, { type: 'defend', player: 0 });
    expect(after.sharks).toEqual([]);
    expect(after.explorers[0]!.at).toEqual(inSea(neighborsOfA[0]!));
  });

  it('隱藏資訊不影響電腦的選擇', () => {
    const base = waiting('shark', {
      explorers: [
        [1, inSea(neighborsOfA[0]!)],
        [2, inSea(FAR2)],
      ],
      sharks: [A],
    });
    const scrambled: GameState = {
      ...base,
      hands: [['dolphin'], ['sharkDefense'], ['sharkDefense'], []],
      explorers: base.explorers.map((e) => ({ ...e, value: 6 })),
    };
    for (let i = 0; i < 80; i++) {
      expect(outcome(withSeed(scrambled, i))).toBe(outcome(withSeed(base, i)));
    }
  });

  it('ENG-2：同樣的狀態選同樣的走法，亂數狀態往前走', () => {
    const state = waiting('shark', { explorers: [], sharks: [A] });
    expect(run(state)).toEqual(run(state));
    expect(run(state).state.rng).not.toEqual(state.rng);
  });
});
