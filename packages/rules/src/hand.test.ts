import { describe, expect, it } from 'vitest';
import { applyAction, legalActions } from './game';
import { act, newGame, scenario, type Scenario } from './testing';
import type { HandKind } from './tiles';
import type { Action, ExplorerAt, GameEvent, GameState, RejectReason } from './types';
import { viewFor } from './view';

// LAND 是島嶼格；A、B、C 是一排相鄰海格（A 鄰接 LAND）。FAR 離它們很遠。
const LAND = '-6,0';
const A = '-8,0';
const B = '-9,-1';
const C = '-10,-2';
const FAR = '8,0';

const onTile = (cell: string): ExplorerAt => ({ kind: 'tile', cell });
const inSea = (cell: string): ExplorerAt => ({ kind: 'sea', cell });
const aboard = (boat: number): ExplorerAt => ({ kind: 'boat', boat });

const skip: Action = { type: 'skipPlay', player: 0 };
const dolphin = (explorer: number, ...path: string[]): Action => ({
  type: 'playDolphin',
  player: 0,
  explorer,
  path,
});
const boatMove = (boat: number, ...path: string[]): Action => ({
  type: 'playBoatMove',
  player: 0,
  boat,
  path,
});
const dive = (
  tile: 'serpentDive' | 'sharkDive' | 'whaleDive',
  creature: number,
  cell: string,
): Action => ({ type: 'playDive', player: 0, tile, creature, cell });

/** 玩家 0 手上拿著指定的板塊，停在打手牌步驟 */
const holding = (hand: readonly HandKind[], setup: Scenario): GameState =>
  scenario({ ...setup, hands: [hand] });

const rejects = (state: GameState, action: Action, reason: RejectReason) =>
  expect(applyAction(state, action)).toEqual({ ok: false, reason });
const play = (state: GameState, action: Action): { state: GameState; events: GameEvent[] } => {
  const result = applyAction(state, action);
  if (!result.ok) throw new Error(result.reason);
  return { state: result.state, events: [...result.events] };
};
const turn = (state: GameState) => {
  if (state.phase.kind !== 'turn') throw new Error('不在回合階段');
  return state.phase;
};
const where = (state: GameState, id: number) => state.explorers[id]!.at;

describe('打手牌步驟', () => {
  const setup: Scenario = { explorers: [[0, inSea(A)]] };

  it('TURN-1：手上沒牌就直接進移動', () => {
    expect(turn(scenario(setup))).toMatchObject({ step: 'move', movesLeft: 3 });
  });

  it('TURN-2：可以不打', () => {
    const state = holding(['dolphin'], setup);
    expect(turn(state).step).toBe('play');
    rejects(state, { type: 'endMove', player: 0 }, 'wrong-phase');
    const after = act(state, skip);
    expect(turn(after)).toMatchObject({ step: 'move', movesLeft: 3 });
    expect(after.hands[0]).toEqual(['dolphin']);
  });

  it('TURN-2：每回合最多打 1 片', () => {
    const after = act(holding(['dolphin', 'dolphin'], setup), dolphin(0, B));
    expect(after.hands[0]).toEqual(['dolphin']);
    expect(turn(after).step).toBe('move');
    rejects(after, dolphin(0, C), 'wrong-phase');
  });

  it('只拿防禦板塊也照樣停下來，從停不停看不出手牌種類', () => {
    const state = holding(['sharkDefense'], setup);
    expect(turn(state).step).toBe('play');
    expect(legalActions(state)).toEqual([skip]);
  });

  it('TURN-5：自己沒有人在棋盤上，打完或略過後直接拆地形', () => {
    const state = holding(['sharkDive'], {
      explorers: [[0, { kind: 'safe', isle: 0 }]],
      sharks: [FAR],
    });
    expect(turn(act(state, skip)).step).toBe('sink');
    expect(turn(act(state, dive('sharkDive', 0, B))).step).toBe('sink');
  });

  it('手上沒有那片板塊不能打', () => {
    rejects(holding(['sharkDefense'], setup), dolphin(0, B), 'tile-not-in-hand');
  });

  it('HID-5：打出的板塊公開，用掉就移出手牌', () => {
    const { state, events } = play(holding(['whaleDefense', 'dolphin'], setup), dolphin(0, B));
    expect(events[0]).toEqual({ type: 'tilePlayed', cause: 'tile', player: 0, tile: 'dolphin' });
    expect(state.hands[0]).toEqual(['whaleDefense']);
    expect(viewFor(state, 1).handCounts[0]).toBe(1);
  });
});

describe('海豚', () => {
  const setup: Scenario = { explorers: [[0, inSea(A)]] };

  it('HAND-1：游 1～3 格，每格一個事件', () => {
    const { state, events } = play(holding(['dolphin'], setup), dolphin(0, B, C, B));
    expect(where(state, 0)).toEqual(inSea(B));
    expect(events.filter((e) => e.type === 'explorerMoved')).toHaveLength(3);
  });

  it('HAND-1：不花移動點數，也不算泳者那一次移動', () => {
    let state = act(holding(['dolphin'], setup), dolphin(0, B));
    expect(turn(state)).toMatchObject({ movesLeft: 3, spent: [] });
    state = act(state, {
      type: 'moveExplorer',
      player: 0,
      explorer: 0,
      to: { kind: 'sea', cell: C },
    });
    expect(where(state, 0)).toEqual(inSea(C));
  });

  it.each([
    ['不走', [], 'bad-path'],
    ['走 4 格', [B, C, B, C], 'bad-path'],
    ['跳格', [C], 'not-adjacent'],
    ['上陸地', [LAND], 'not-sea'],
    ['棋盤外', ['99,99'], 'unknown-cell'],
  ] as const)('HAND-1：%s 會被拒絕', (_, path, reason) => {
    rejects(holding(['dolphin'], setup), dolphin(0, ...path), reason);
  });

  it('HAND-1：只能用在自己的泳者', () => {
    const state = holding(['dolphin'], {
      explorers: [
        [1, inSea(A)],
        [0, onTile(LAND)],
        [0, aboard(0)],
      ],
      boats: [FAR],
    });
    rejects(state, dolphin(0, B), 'not-your-explorer');
    rejects(state, dolphin(1, B), 'not-swimmer');
    rejects(state, dolphin(2, B), 'not-swimmer');
    rejects(state, dolphin(9, B), 'unknown-explorer');
  });

  it.each(['serpents', 'sharks'] as const)(
    'HAND-1（可經過、不可停留）：%s 的格子不能停，可以經過而且不會被咬',
    (key) => {
      const state = holding(['dolphin'], { ...setup, [key]: [B] });
      rejects(state, dolphin(0, B), 'space-blocked');
      rejects(state, dolphin(0, B, C, B), 'space-blocked');
      const options = legalActions(state).filter((a) => a.type === 'playDolphin');
      expect(options.some((a) => a.type === 'playDolphin' && a.path.at(-1) === B)).toBe(false);
      const through = options.find(
        (a) => a.type === 'playDolphin' && a.path.slice(0, -1).includes(B),
      );
      expect(through).toBeDefined();
      // 經過那格：人還在、停在終點
      const after = act(state, through!);
      if (through!.type !== 'playDolphin') throw new Error('unreachable');
      expect(where(after, 0)).toEqual(inSea(through!.path.at(-1)!));
    },
  );

  it('HAND-1：游過船和鯨魚不受影響', () => {
    const state = holding(['dolphin'], { ...setup, boats: [B], whales: [C] });
    expect(where(act(state, dolphin(0, B, C)), 0)).toEqual(inSea(C));
  });
});

describe('船移動', () => {
  const crew: Scenario = { explorers: [[0, aboard(0)]], boats: [A] };

  it('HAND-2：移動 1～3 格，不花移動點數', () => {
    const { state, events } = play(holding(['boatMove'], crew), boatMove(0, B, C, B));
    expect(state.boats).toEqual([{ id: 0, cell: B }]);
    expect(events.filter((e) => e.type === 'boatMoved')).toHaveLength(3);
    expect(turn(state).movesLeft).toBe(3);
  });

  it('HAND-2：不能繞回出發的格子停下（等於沒移動，12-22 使用者）', () => {
    rejects(holding(['boatMove'], crew), boatMove(0, B, A), 'bad-path');
  });

  it('HAND-2：空船和別人控制的船不能用', () => {
    const state = holding(['boatMove'], {
      explorers: [[1, aboard(1)]],
      boats: [A, FAR],
    });
    rejects(state, boatMove(0, B), 'not-controller');
    rejects(state, boatMove(1, '10,0'), 'not-controller');
    rejects(state, boatMove(7, B), 'unknown-boat');
    expect(legalActions(state)).toEqual([skip]);
  });

  it('HAND-2：路上有別的船就過不去', () => {
    const state = holding(['boatMove'], { ...crew, boats: [A, B] });
    rejects(state, boatMove(0, B, C), 'space-blocked');
  });

  it.each(['serpents', 'whales'] as const)(
    'HAND-2（可經過、不可停留）：%s 的格子不能停，可以經過而且船不會被撞',
    (key) => {
      const state = holding(['boatMove'], { ...crew, [key]: [B] });
      rejects(state, boatMove(0, B), 'space-blocked');
      rejects(state, boatMove(0, B, C, B), 'space-blocked');
      const options = legalActions(state).filter((a) => a.type === 'playBoatMove');
      expect(options.some((a) => a.type === 'playBoatMove' && a.path.at(-1) === B)).toBe(false);
      const through = options.find(
        (a) => a.type === 'playBoatMove' && a.path.slice(0, -1).includes(B),
      );
      expect(through).toBeDefined();
      const after = act(state, through!);
      if (through!.type !== 'playBoatMove') throw new Error('unreachable');
      expect(after.boats).toEqual([{ id: 0, cell: through!.path.at(-1)! }]);
      expect(where(after, 0)).toEqual(aboard(0));
    },
  );

  it('HAND-2：鯊魚不影響船', () => {
    const state = holding(['boatMove'], { ...crew, sharks: [B] });
    expect(act(state, boatMove(0, B, C)).boats).toEqual([{ id: 0, cell: C }]);
  });
});

describe('潛行', () => {
  it.each([
    ['serpentDive', 'serpents'],
    ['sharkDive', 'sharks'],
    ['whaleDive', 'whales'],
  ] as const)('HAND-3：%s 把一隻 %s 移到任一空海格', (tile, key) => {
    const state = holding([tile], { explorers: [[0, onTile(LAND)]], [key]: [A] });
    const { state: after, events } = play(state, dive(tile, 0, FAR));
    expect(after[key]).toEqual([{ id: 0, cell: FAR }]);
    expect(events.at(-1)).toMatchObject({ type: 'creatureMoved', from: A, to: FAR });
  });

  const board = (): GameState =>
    holding(['sharkDive'], {
      explorers: [
        [1, inSea(B)],
        [2, aboard(0)],
        [0, onTile(LAND)],
      ],
      boats: [C, '10,0'],
      sharks: [A],
      whales: [FAR],
    });

  it.each([
    ['有泳者', B, 'space-blocked'],
    ['有載人的船', C, 'space-blocked'],
    ['有空船', '10,0', 'space-blocked'],
    ['有鯨魚', FAR, 'space-blocked'],
    ['陸地', LAND, 'not-sea'],
    ['原地', A, 'same-cell'],
    ['棋盤外', 'toString', 'unknown-cell'],
  ] as const)('HAND-4：目的地%s 不行', (_, cell, reason) => {
    rejects(board(), dive('sharkDive', 0, cell), reason);
  });

  it('HAND-4（使用者 12-27 統一）：沒有人物、船，也沒有任何海洋生物的格子才算空海格', () => {
    const state = board();
    const targets = legalActions(state).flatMap((a) =>
      a.type === 'playDive' && a.tile === 'sharkDive' ? [a.cell] : [],
    );
    expect(targets.length).toBeGreaterThan(0);
    expect(targets).not.toContain(FAR);
    const cell = targets[0]!;
    expect(act(state, dive('sharkDive', 0, cell)).sharks).toEqual([{ id: 0, cell }]);
  });

  it('HAND-3：沒有那隻生物不能打', () => {
    rejects(board(), dive('sharkDive', 5, FAR), 'unknown-creature');
    const none = holding(['whaleDive'], { explorers: [[0, onTile(LAND)]] });
    expect(legalActions(none)).toEqual([skip]);
  });

  it('板塊和生物種類要對得上', () => {
    rejects(board(), dive('whaleDive', 0, '9,-1'), 'tile-not-in-hand');
    rejects(
      board(),
      { type: 'playDive', player: 0, tile: 'dolphin', creature: 0, cell: FAR } as never,
      'tile-not-in-hand',
    );
  });
});

describe('打手牌的合法動作', () => {
  it('列出的每一個都能套用，而且沒有一條路徑停在會被攻擊的格子', () => {
    const state = holding(['dolphin', 'boatMove', 'sharkDive'], {
      explorers: [
        [0, inSea(A)],
        [0, aboard(0)],
      ],
      boats: [FAR],
      serpents: [B],
      sharks: ['0,0'],
      whales: ['10,0'],
    });
    const options = legalActions(state);
    expect(new Set(options.map((o) => o.type))).toEqual(
      new Set(['skipPlay', 'playDolphin', 'playBoatMove', 'playDive']),
    );
    for (const option of options) expect(applyAction(state, option).ok).toBe(true);
    const stopsOnSerpent = options.some((o) => o.type === 'playDolphin' && o.path.at(-1) === B);
    expect(stopsOnSerpent).toBe(false);
  });

  it('開局時沒有手牌', () => {
    expect(newGame(4).hands.flat()).toEqual([]);
  });
});
