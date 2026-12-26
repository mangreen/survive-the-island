import { describe, expect, it } from 'vitest';
import { applyAction, legalActions } from './game';
import { createRandom } from './random';
import { act, scenario, type Scenario } from './testing';
import type { HandKind } from './tiles';
import type {
  Action,
  Creature,
  ExplorerAt,
  GameEvent,
  GameState,
  RejectReason,
  Tile,
} from './types';

// A、B、C、D 是一排相鄰海格（同一條斜線）。FAR 離它們很遠。
const LAND = '-6,0';
const A = '-8,0';
const B = '-9,-1';
const C = '-10,-2';
const D = '-8,-2';
const FAR = '8,0';

const inSea = (cell: string): ExplorerAt => ({ kind: 'sea', cell });
const aboard = (boat: number): ExplorerAt => ({ kind: 'boat', boat });
const tiles: Record<string, Tile> = { [LAND]: { terrain: 'beach', back: 'dolphin' } };

const roll: Action = { type: 'rollDie', player: 0 };
const move = (creature: number, ...path: string[]): Action => ({
  type: 'moveCreature',
  player: 0,
  creature,
  path,
});
const stay: Action = { type: 'skipCreature', player: 0 };
const defend = (player: number): Action => ({ type: 'defend', player });
const decline = (player: number): Action => ({ type: 'declineDefense', player });

const rejects = (state: GameState, action: Action, reason: RejectReason) =>
  expect(applyAction(state, action)).toEqual({ ok: false, reason });
const run = (state: GameState, action: Action): { state: GameState; events: GameEvent[] } => {
  const result = applyAction(state, action);
  if (!result.ok) throw new Error(result.reason);
  return { state: result.state, events: [...result.events] };
};
const turn = (state: GameState) => {
  if (state.phase.kind !== 'turn') throw new Error('不在回合階段');
  return state.phase;
};
const where = (state: GameState, id: number) => state.explorers[id]!.at;

/** 找一個擲出指定結果的亂數狀態 */
function rigged(die: Creature): GameState['rng'] {
  for (let i = 0; ; i++) {
    const rng = createRandom([i, 3, 3, 3]).state();
    const faces: Creature[] = ['serpent', 'shark', 'whale'];
    if (faces[createRandom.resume(rng).int(3)] === die) return rng;
  }
}

/** 玩家 0 停在移動指定生物的步驟 */
function moving(die: Creature, setup: Scenario): GameState {
  const base = scenario({ tiles, ...setup });
  const ready: GameState = {
    ...base,
    rng: rigged(die),
    phase: { kind: 'turn', player: 0, step: 'roll', movesLeft: 0, spent: [] },
  };
  return act(ready, roll);
}

describe('生物骰與回合交接', () => {
  it('TURN-4：拆完地形一定要擲骰', () => {
    const state = scenario({
      explorers: [],
      tiles: { ...tiles, '-4,0': { terrain: 'forest', back: 'dolphin' } },
    });
    const after = act(state, { type: 'sinkTile', player: 0, cell: LAND });
    expect(turn(after).step).toBe('roll');
    expect(legalActions(after)).toEqual([roll]);
  });

  it('開發者模式：指定骰面時照指定的擲，場上沒有那種生物照樣略過', () => {
    const base = scenario({ explorers: [], serpents: [A], sharks: [B], whales: [] });
    const ready: GameState = {
      ...base,
      phase: { kind: 'turn', player: 0, step: 'roll', movesLeft: 0, spent: [] },
    };
    const shark = run(ready, { ...roll, force: { die: 'shark' } });
    expect(shark.events[0]).toMatchObject({ type: 'dieRolled', die: 'shark' });
    expect(turn(shark.state)).toMatchObject({ step: 'creature', die: 'shark' });
    const whale = run(ready, { ...roll, force: { die: 'whale' } });
    expect(whale.events[0]).toMatchObject({ type: 'dieRolled', die: 'whale' });
    expect(turn(whale.state).step).not.toBe('creature');
  });

  it('PART-2：三種生物機率相同', () => {
    const base = scenario({ explorers: [], serpents: [A], sharks: [B], whales: [C] });
    const counts = { serpent: 0, shark: 0, whale: 0 };
    for (let i = 0; i < 900; i++) {
      const state: GameState = {
        ...base,
        rng: createRandom([i, 9, 9, 9]).state(),
        phase: { kind: 'turn', player: 0, step: 'roll', movesLeft: 0, spent: [] },
      };
      const { events } = run(state, roll);
      const first = events[0]!;
      if (first.type !== 'dieRolled') throw new Error('第一個事件要是擲骰');
      counts[first.die]++;
    }
    for (const count of Object.values(counts)) {
      expect(count).toBeGreaterThan(240);
      expect(count).toBeLessThan(360);
    }
  });

  it('CREA-1：場上沒有擲到的生物就換下一位', () => {
    const state = moving('whale', { explorers: [], sharks: [A] });
    expect(turn(state)).toMatchObject({ player: 1 });
  });

  it('CREA-1：可以不移動，然後換下一位', () => {
    const state = moving('shark', { explorers: [[1, { kind: 'tile', cell: LAND }]], sharks: [A] });
    expect(turn(state)).toMatchObject({ player: 0, step: 'creature', die: 'shark' });
    const { state: after, events } = run(state, stay);
    expect(after.sharks).toEqual([{ id: 0, cell: A }]);
    expect(turn(after)).toMatchObject({ player: 1, step: 'move', movesLeft: 3 });
    expect(events.at(-1)).toEqual({ type: 'turnStarted', cause: 'turn', player: 1 });
  });

  it('依座位順序輪替，最後一位之後回到 0', () => {
    let state = moving('shark', { explorers: [] });
    const seen = [turn(state).player];
    for (let i = 0; i < 4; i++) {
      state = {
        ...state,
        rng: rigged('shark'),
        phase: { kind: 'turn', player: turn(state).player, step: 'roll', movesLeft: 0, spent: [] },
      };
      state = act(state, { type: 'rollDie', player: turn(state).player });
      seen.push(turn(state).player);
    }
    expect(seen).toEqual([1, 2, 3, 0, 1]);
  });

  it('下一位手上有牌時停在打手牌步驟', () => {
    const state = moving('shark', { explorers: [], hands: [[], ['dolphin']] });
    expect(turn(state)).toMatchObject({ player: 1, step: 'play' });
  });
});

describe('生物移動', () => {
  it.each([
    ['serpent', 'serpents', 1],
    ['shark', 'sharks', 2],
    ['whale', 'whales', 3],
  ] as const)('CREA-3～5：%s（%s）最多走 %i 格', (die, key, max) => {
    const state = moving(die, { explorers: [], [key]: [A] });
    const path = [B, C, D, C].slice(0, max);
    expect(act(state, move(0, ...path))[key]).toEqual([{ id: 0, cell: path.at(-1) }]);
    rejects(state, move(0, ...[B, C, D, C].slice(0, max + 1)), 'bad-path');
    rejects(state, move(0), 'bad-path');
  });

  it('CREA-7：可以走回頭路，但不能停在原本那一格（繞回原格等於沒移動，12-22 使用者）', () => {
    const state = moving('whale', { explorers: [], whales: [A] });
    rejects(state, move(0, B, A), 'bad-path');
    expect(act(state, move(0, B, A, B)).whales).toEqual([{ id: 0, cell: B }]);
  });

  it('CREA-2：只在海格走，可以和其他生物同格', () => {
    const state = moving('shark', { explorers: [], sharks: [A, B], whales: [C] });
    rejects(state, move(0, LAND), 'not-sea');
    rejects(state, move(0, C), 'not-adjacent');
    rejects(state, move(9, B), 'unknown-creature');
    expect(act(state, move(0, B, C)).sharks[0]).toEqual({ id: 0, cell: C });
  });

  it('只能移動擲到的那一種', () => {
    // 鯨魚 id 0 存在，但擲到鯊魚時 move 指的是鯊魚
    const state = moving('shark', { explorers: [], sharks: [A], whales: [FAR] });
    const after = act(state, move(0, B));
    expect(after.whales).toEqual([{ id: 0, cell: FAR }]);
    expect(after.sharks).toEqual([{ id: 0, cell: B }]);
  });

  it('CREA-3：海蛇進入的格子，泳者和載人的船全部離場，空船留下', () => {
    const swimmers = moving('serpent', {
      explorers: [
        [0, inSea(B)],
        [1, inSea(B)],
        [2, aboard(0)],
      ],
      boats: [B],
      serpents: [A],
    });
    const after = act(swimmers, move(0, B));
    expect([0, 1, 2].map((id) => where(after, id).kind)).toEqual(['lost', 'lost', 'lost']);
    expect(after.boats).toEqual([]);
    const empty = moving('serpent', { explorers: [], boats: [B], serpents: [A] });
    expect(act(empty, move(0, B)).boats).toEqual([{ id: 0, cell: B }]);
  });

  it('CREA-4：鯊魚遇到泳者就停下並吃掉，船和乘客不受影響', () => {
    const state = moving('shark', {
      explorers: [
        [0, inSea(B)],
        [0, aboard(0)],
      ],
      boats: [B],
      sharks: [A],
    });
    rejects(state, move(0, B, C), 'bad-path');
    const after = act(act(state, move(0, B)), decline(0));
    expect(where(after, 0)).toEqual({ kind: 'lost' });
    expect(where(after, 1)).toEqual(aboard(0));
    expect(turn(after).player).toBe(1);
  });

  it('CREA-5：鯨魚遇到載人的船就停下並撞毀，乘客落水', () => {
    const state = moving('whale', { explorers: [[0, aboard(0)]], boats: [B], whales: [A] });
    rejects(state, move(0, B, C), 'bad-path');
    const after = act(act(state, move(0, B)), decline(0));
    expect(after.boats).toEqual([]);
    expect(where(after, 0)).toEqual(inSea(B));
  });

  it.each(['sharks', 'serpents'] as const)('CREA-5：撞毀處有 %s 時，落水的人離場', (key) => {
    const state = moving('whale', {
      explorers: [[0, aboard(0)]],
      boats: [B],
      whales: [A],
      [key]: [B],
    });
    let after = act(act(state, move(0, B)), decline(0));
    // Q15：落進鯊魚格會再問一次鯊魚防禦
    if (key === 'sharks') after = act(after, decline(0));
    expect(where(after, 0)).toEqual({ kind: 'lost' });
  });

  it('CREA-6：鯨魚不影響泳者和空船，可以穿過', () => {
    const state = moving('whale', { explorers: [[1, inSea(B)]], boats: [C], whales: [A] });
    const after = act(state, move(0, B, C, D));
    expect(where(after, 0)).toEqual(inSea(B));
    expect(after.boats).toEqual([{ id: 0, cell: C }]);
  });
});

describe('防禦', () => {
  /** 鯊魚走進 B：玩家 0（當回合）、1、2 都有泳者 */
  const sharkAttack = (hands: HandKind[][] = []) =>
    act(
      moving('shark', {
        explorers: [
          [0, inSea(B)],
          [2, inSea(B)],
          [1, inSea(B)],
        ],
        sharks: [A],
        hands,
      }),
      move(0, B),
    );

  it('DEF-3：先停下來，從當回合玩家起依回合順序問有人受威脅的玩家，不管有沒有牌', () => {
    const state = sharkAttack();
    expect(turn(state)).toMatchObject({ player: 0, step: 'defend', cell: B, ask: [0, 1, 2] });
    expect(state.explorers.map((e) => e.at.kind)).toEqual(['sea', 'sea', 'sea']);
    expect(legalActions(state)).toEqual([decline(0)]);
    rejects(state, defend(0), 'tile-not-in-hand');
    rejects(state, decline(1), 'not-your-turn');
    rejects(state, decline(2), 'not-your-turn');
    rejects(state, roll, 'wrong-phase');
  });

  it('DEF-3：當回合玩家不是 0 號時，從他開始問，繞回 0 號', () => {
    const base = moving('shark', {
      explorers: [0, 1, 2, 3].map((owner) => [owner, inSea(B)] as const),
      sharks: [A],
    });
    const onSeat2: GameState = { ...base, phase: { ...turn(base), player: 2 } };
    const waiting = act(onSeat2, { type: 'moveCreature', player: 2, creature: 0, path: [B] });
    expect(turn(waiting)).toMatchObject({ step: 'defend', ask: [2, 3, 0, 1] });
  });

  it('DEF-3：全部都不擋，攻擊才生效', () => {
    const state = act(act(act(sharkAttack(), decline(0)), decline(1)), decline(2));
    expect(state.explorers.map((e) => e.at.kind)).toEqual(['lost', 'lost', 'lost']);
    expect(turn(state).player).toBe(1);
  });

  it('DEF-1：消滅鯊魚，泳者全部留下（包含當回合玩家的）', () => {
    const asked = sharkAttack([[], [], ['sharkDefense']]);
    // 玩家 0、1 手上沒牌，照樣先問他們
    const waiting = act(act(asked, decline(0)), decline(1));
    expect(legalActions(waiting)).toEqual([defend(2), decline(2)]);
    const { state, events } = run(waiting, defend(2));
    expect(state.sharks).toEqual([]);
    expect(state.explorers.map((e) => e.at.kind)).toEqual(['sea', 'sea', 'sea']);
    expect(state.hands[2]).toEqual([]);
    expect(events.slice(0, 2)).toMatchObject([
      { type: 'tilePlayed', player: 2, tile: 'sharkDefense' },
      { type: 'creatureRemoved', cause: 'defense', creature: 'shark' },
    ]);
  });

  it('DEF-2：多人能擋時第一個使用的人生效，後面不再問', () => {
    const state = sharkAttack([[], ['sharkDefense'], ['sharkDefense']]);
    const after = act(act(state, decline(0)), defend(1));
    expect(after.hands.map((h) => h.length)).toEqual([0, 0, 1, 0]);
    expect(turn(after).player).toBe(1);
  });

  it('DEF-2：獵捕鯨魚，船和乘客留下；船上有任何一人就能擋', () => {
    const state = moving('whale', {
      explorers: [
        [0, aboard(0)],
        [3, aboard(0)],
        [0, aboard(0)],
      ],
      boats: [B],
      whales: [A],
      hands: [[], [], [], ['whaleDefense']],
    });
    const waiting = act(state, move(0, B));
    expect(turn(waiting)).toMatchObject({ step: 'defend', ask: [0, 3] });
    const after = act(act(waiting, decline(0)), defend(3));
    expect(after.whales).toEqual([]);
    expect(after.boats).toEqual([{ id: 0, cell: B }]);
    expect(after.explorers.map((e) => e.at)).toEqual([aboard(0), aboard(0), aboard(0)]);
  });

  /** 鯨魚到 B 撞船，B 本來有鯊魚；船上是玩家 0 和 2 */
  const wreckOntoSharks = (sharks: string[], hands: HandKind[][] = [], serpents: string[] = []) => {
    const state = moving('whale', {
      explorers: [
        [0, aboard(0)],
        [2, aboard(0)],
      ],
      boats: [B],
      whales: [A],
      sharks,
      serpents,
      hands,
    });
    const asked = act(state, move(0, B));
    return act(act(asked, decline(0)), decline(2));
  };

  it('DEF-4、CREA-5：撞船後落進鯊魚格，先停下來問鯊魚防禦', () => {
    const waiting = wreckOntoSharks([B], [[], [], ['sharkDefense']]);
    expect(turn(waiting)).toMatchObject({ step: 'defend', die: 'shark', cell: B, ask: [0, 2] });
    expect(waiting.boats).toEqual([]);
    expect(waiting.explorers.map((e) => e.at)).toEqual([inSea(B), inSea(B)]);
    const after = act(act(waiting, decline(0)), defend(2));
    expect(after.sharks).toEqual([]);
    expect(after.whales).toEqual([{ id: 0, cell: B }]);
    expect(after.explorers.map((e) => e.at)).toEqual([inSea(B), inSea(B)]);
    expect(turn(after).player).toBe(1);
  });

  it('DEF-4：撞船落水後沒人防禦，才被鯊魚吃掉', () => {
    const waiting = wreckOntoSharks([B]);
    const after = act(act(waiting, decline(0)), decline(2));
    expect(after.explorers.map((e) => e.at.kind)).toEqual(['lost', 'lost']);
    expect(after.sharks).toHaveLength(1);
    expect(turn(after).player).toBe(1);
  });

  it('DEF-5：同格有兩隻鯊魚時，一片防禦只消滅一隻，再問下一輪', () => {
    const waiting = wreckOntoSharks([B, B], [['sharkDefense'], [], ['sharkDefense']]);
    const second = act(waiting, defend(0));
    expect(second.sharks).toHaveLength(1);
    expect(turn(second)).toMatchObject({ step: 'defend', die: 'shark', ask: [0, 2] });
    const eaten = act(act(second, decline(0)), decline(2));
    expect(eaten.explorers.map((e) => e.at.kind)).toEqual(['lost', 'lost']);
    const saved = act(act(second, decline(0)), defend(2));
    expect(saved.sharks).toEqual([]);
    expect(saved.explorers.map((e) => e.at.kind)).toEqual(['sea', 'sea']);
    expect(turn(saved).player).toBe(1);
  });

  it('DEF-4：撞毀處同時有海蛇時，人被海蛇帶走，不問鯊魚防禦', () => {
    const after = wreckOntoSharks([B], [['sharkDefense']], [B]);
    expect(after.explorers.map((e) => e.at.kind)).toEqual(['lost', 'lost']);
    expect(turn(after)).toMatchObject({ player: 1 });
    expect(turn(after).step).not.toBe('defend');
  });

  const own: readonly (readonly [string, Scenario, Action])[] = [
    [
      '登上和鯨魚同格的空船（MOVE-18）',
      { explorers: [[0, inSea(B)]], boats: [B], whales: [B] },
      { type: 'moveExplorer', player: 0, explorer: 0, to: { kind: 'boat', boat: 0 } },
    ],
  ];

  it.each(own)('DEF-4：自己行動撞上生物不能防禦：%s', (_, setup, action) => {
    const cards: HandKind[] = ['sharkDefense', 'whaleDefense', 'dolphin', 'boatMove'];
    let state = scenario({ tiles, ...setup, hands: [cards] });
    if (!action.type.startsWith('play')) state = act(state, { type: 'skipPlay', player: 0 });
    const after = act(state, action);
    expect(turn(after).step).not.toBe('defend');
    expect(after.hands[0]).toEqual(expect.arrayContaining(['sharkDefense', 'whaleDefense']));
    if (setup.sharks) expect(where(after, 0)).toEqual({ kind: 'lost' });
    else expect(where(after, 0)).toEqual(inSea(B));
  });

  /** 使用者 12-26：自殺移動一律禁止，所以不會有「自己撞上去卻要不要防禦」的問題 */
  const banned: readonly (readonly [string, Scenario, Action])[] = [
    [
      '游進鯊魚格（MOVE-10）',
      { explorers: [[0, inSea(A)]], sharks: [B] },
      { type: 'moveExplorer', player: 0, explorer: 0, to: { kind: 'sea', cell: B } },
    ],
    [
      '開船進鯨魚格（MOVE-13）',
      { explorers: [[0, aboard(0)]], boats: [A], whales: [B], sharks: [B] },
      { type: 'moveBoat', player: 0, boat: 0, cell: B },
    ],
    [
      '海豚游進鯊魚格（HAND-1）',
      { explorers: [[0, inSea(A)]], sharks: [B] },
      { type: 'playDolphin', player: 0, explorer: 0, path: [B] },
    ],
    [
      '船移動板塊開進鯨魚格（HAND-2）',
      { explorers: [[0, aboard(0)]], boats: [A], whales: [B], sharks: [B] },
      { type: 'playBoatMove', player: 0, boat: 0, path: [B] },
    ],
  ];

  it.each(banned)('自殺移動一律禁止，自己的牌也不會被浪費：%s', (_, setup, action) => {
    const cards: HandKind[] = ['sharkDefense', 'whaleDefense', 'dolphin', 'boatMove'];
    let state = scenario({ tiles, ...setup, hands: [cards] });
    if (!action.type.startsWith('play')) state = act(state, { type: 'skipPlay', player: 0 });
    expect(applyAction(state, action).ok).toBe(false);
    expect(legalActions(state)).not.toContainEqual(action);
  });

  it('防禦板塊要對得上生物', () => {
    rejects(sharkAttack([['whaleDefense']]), defend(0), 'tile-not-in-hand');
  });

  it('Q13：自己移動生物攻擊到自己的人，自己的回合也能防禦', () => {
    const state = moving('shark', {
      explorers: [[0, inSea(B)]],
      sharks: [A],
      hands: [['sharkDefense']],
    });
    const waiting = act(state, move(0, B));
    expect(turn(waiting)).toMatchObject({ player: 0, step: 'defend', ask: [0] });
    const after = act(waiting, defend(0));
    expect(after.sharks).toEqual([]);
    expect(where(after, 0)).toEqual(inSea(B));
    expect(turn(after).player).toBe(1);
  });

  it('不能防禦海蛇', () => {
    const state = moving('serpent', { explorers: [[1, inSea(B)]], serpents: [A] });
    expect(turn(act(state, move(0, B))).step).not.toBe('defend');
  });

  it('ENG-3：等待中的防禦存在狀態裡，存檔讀回來能接著做', () => {
    const waiting = sharkAttack();
    const restored = JSON.parse(JSON.stringify(waiting)) as GameState;
    expect(act(restored, decline(0))).toEqual(act(waiting, decline(0)));
  });
});

describe('生物步驟的合法動作', () => {
  it.each(['serpent', 'shark', 'whale'] as const)('%s：列出的每一個都能套用', (die) => {
    const state = moving(die, {
      explorers: [
        [1, inSea(B)],
        [2, aboard(0)],
      ],
      boats: [C],
      serpents: [FAR],
      sharks: [A],
      whales: [D],
      [`${die}s`]: [A],
    });
    const options = legalActions(state);
    expect(options.length).toBeGreaterThan(1);
    for (const option of options) expect(applyAction(state, option).ok).toBe(true);
  });
});
