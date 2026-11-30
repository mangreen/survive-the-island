import { describe, expect, it } from 'vitest';
import { SAFE_ISLES, SERPENT_STARTS, hexKey } from './board';
import { applyAction, legalActions } from './game';
import { createRandom } from './random';
import { PLAYER_COUNTS, act, newGame, playSetup, scenario } from './testing';
import type { Action, Destination, ExplorerAt, GameState, RejectReason } from './types';
import { viewFor } from './view';

// 情境用的格子：LAND、LAND2 是相鄰的兩片地形；A、B、C 是一排相鄰海格；
// A 鄰接 LAND。LANDING 是安全島的上岸格（沒有海蛇起點的那一格）。
const LAND = '-6,0';
const LAND2 = '-4,0';
const A = '-8,0';
const B = '-9,-1';
const C = '-10,-2';
const FAR = '8,0';
const LANDING = hexKey(
  SAFE_ISLES[0]!.find((dock) => !SERPENT_STARTS.some((s) => hexKey(s) === hexKey(dock)))!,
);

const onTile = (cell: string): ExplorerAt => ({ kind: 'tile', cell });
const inSea = (cell: string): ExplorerAt => ({ kind: 'sea', cell });
const aboard = (boat: number): ExplorerAt => ({ kind: 'boat', boat });
const toTile = (cell: string): Destination => ({ kind: 'tile', cell });
const toSea = (cell: string): Destination => ({ kind: 'sea', cell });
const toBoat = (boat: number): Destination => ({ kind: 'boat', boat });
const toSafe: Destination = { kind: 'safe' };

const move = (explorer: number, to: Destination, player = 0): Action => ({
  type: 'moveExplorer',
  player,
  explorer,
  to,
});
const sail = (boat: number, cell: string, player = 0): Action => ({
  type: 'moveBoat',
  player,
  boat,
  cell,
});
const where = (state: GameState, id: number) => state.explorers[id]!.at;
const rejects = (state: GameState, action: Action, reason: RejectReason) =>
  expect(applyAction(state, action)).toEqual({ ok: false, reason });
const turn = (state: GameState) => {
  if (state.phase.kind !== 'turn') throw new Error('不在回合階段');
  return state.phase;
};

describe('回合', () => {
  it('TURN-3：每回合 3 點，用完進到拆地形', () => {
    let state = scenario({ explorers: [[0, onTile(LAND)]] });
    expect(turn(state)).toMatchObject({ step: 'move', movesLeft: 3 });
    state = act(state, move(0, toTile(LAND2)));
    expect(turn(state).movesLeft).toBe(2);
    state = act(act(state, move(0, toTile(LAND))), move(0, toTile(LAND2)));
    expect(turn(state)).toMatchObject({ step: 'sink', movesLeft: 0 });
    rejects(state, move(0, toTile(LAND)), 'wrong-phase');
  });

  it('TURN-3：可以不用完就結束移動', () => {
    const state = act(scenario({ explorers: [[0, onTile(LAND)]] }), { type: 'endMove', player: 0 });
    expect(turn(state).step).toBe('sink');
  });

  it('只有當回合玩家能行動', () => {
    const state = scenario({ explorers: [[0, onTile(LAND)]] });
    rejects(state, { type: 'endMove', player: 1 }, 'not-your-turn');
  });

  it('TURN-5：自己沒有人在棋盤上時跳過移動', () => {
    const state = scenario({
      explorers: [
        [0, { kind: 'safe', isle: 0 }],
        [0, { kind: 'lost' }],
        [1, onTile(LAND)],
      ],
    });
    expect(turn(state)).toMatchObject({ player: 0, step: 'sink' });
  });

  it('布置完直接進到起始玩家的移動', () => {
    expect(turn(playSetup(newGame(4), 'all').state)).toEqual({
      kind: 'turn',
      player: 0,
      step: 'move',
      movesLeft: 3,
      spent: [],
    });
  });
});

describe('陸上與船上的移動', () => {
  it('MOVE-1：到相鄰地形，人數不限', () => {
    const state = scenario({
      explorers: [
        [0, onTile(LAND)],
        [1, onTile(LAND2)],
        [1, onTile(LAND2)],
        [1, onTile(LAND2)],
      ],
    });
    expect(where(act(state, move(0, toTile(LAND2))), 0)).toEqual(onTile(LAND2));
    rejects(state, move(0, toTile(FAR)), 'no-tile');
    rejects(state, move(0, toTile(A)), 'no-tile');
    rejects(state, move(0, toTile('2,0')), 'not-adjacent');
  });

  it('MOVE-2：上相鄰海格的船，每船最多 3 人（MOVE-11）', () => {
    const state = scenario({
      explorers: [
        [0, onTile(LAND)],
        [1, aboard(0)],
        [1, aboard(0)],
        [2, aboard(0)],
      ],
      boats: [A],
    });
    rejects(state, move(0, toBoat(0)), 'boat-full');
    const open = scenario({ explorers: [[0, onTile(LAND)]], boats: [A, B] });
    expect(where(act(open, move(0, toBoat(0))), 0)).toEqual(aboard(0));
    rejects(open, move(0, toBoat(1)), 'not-adjacent');
    rejects(open, move(0, toBoat(7)), 'unknown-boat');
  });

  it('MOVE-3：下到相鄰海格成為泳者', () => {
    const state = scenario({ explorers: [[0, onTile(LAND)]] });
    expect(where(act(state, move(0, toSea(A))), 0)).toEqual(inSea(A));
    rejects(state, move(0, toSea(B)), 'not-adjacent');
    rejects(state, move(0, toSea(LAND2)), 'not-sea');
    rejects(state, move(0, toSea('99,99')), 'unknown-cell');
  });

  it('MOVE-4、MOVE-5：船上的人換到相鄰的船，或跳進同一格', () => {
    const state = scenario({ explorers: [[0, aboard(0)]], boats: [A, B] });
    expect(where(act(state, move(0, toBoat(1))), 0)).toEqual(aboard(1));
    expect(where(act(state, move(0, toSea(A))), 0)).toEqual(inSea(A));
    rejects(state, move(0, toSea(B)), 'not-adjacent');
    rejects(state, move(0, toBoat(0)), 'not-adjacent');
  });

  it('MOVE-8：只能移動自己的人物；不存在或離場的人物不能動', () => {
    const state = scenario({
      explorers: [
        [0, onTile(LAND)],
        [1, onTile(LAND)],
        [0, { kind: 'lost' }],
      ],
    });
    rejects(state, move(1, toTile(LAND2)), 'not-your-explorer');
    rejects(state, move(9, toTile(LAND2)), 'unknown-explorer');
    rejects(state, move(2, toTile(LAND2)), 'explorer-gone');
  });

  it('MOVE-9：離開島嶼後不能回到地形', () => {
    const state = scenario({
      explorers: [
        [0, inSea(A)],
        [0, aboard(0)],
      ],
      boats: [A],
    });
    rejects(state, move(0, toTile(LAND)), 'left-island');
    rejects(state, move(1, toTile(LAND)), 'left-island');
  });
});

describe('泳者', () => {
  it('MOVE-6：游到相鄰海格，每回合只能一次', () => {
    let state = scenario({ explorers: [[0, inSea(A)]] });
    state = act(state, move(0, toSea(B)));
    rejects(state, move(0, toSea(C)), 'already-moved');
  });

  it.each([
    ['從陸地下水', scenario({ explorers: [[0, onTile(LAND)]] }), toSea(A), toSea(B)],
    ['從船上跳下', scenario({ explorers: [[0, aboard(0)]], boats: [A] }), toSea(A), toBoat(0)],
    ['從海裡上船', scenario({ explorers: [[0, inSea(A)]], boats: [A, B] }), toBoat(0), toBoat(1)],
  ])('MOVE-6：%s 就用掉這回合的那一次', (_, state, first, second) => {
    rejects(act(state, move(0, first)), move(0, second), 'already-moved');
  });

  it('MOVE-6：不能先游再上船', () => {
    const state = act(scenario({ explorers: [[0, inSea(A)]], boats: [B] }), move(0, toSea(B)));
    rejects(state, move(0, toBoat(0)), 'already-moved');
  });

  it('MOVE-6：從海裡上船的人仍可隨船走', () => {
    let state = scenario({ explorers: [[0, inSea(A)]], boats: [A] });
    state = act(act(state, move(0, toBoat(0))), sail(0, B));
    expect(state.boats[0]!.cell).toBe(B);
    expect(where(state, 0)).toEqual(aboard(0));
  });

  it('MOVE-6：下一位玩家的回合重新計算', () => {
    // 回合交接在拆地形實作後才有，這裡只確認紀錄放在回合階段裡
    const state = act(scenario({ explorers: [[0, inSea(A)]] }), move(0, toSea(B)));
    expect(turn(state).spent).toEqual([0]);
  });

  it('MOVE-7：只能上同一格的船', () => {
    const state = scenario({ explorers: [[0, inSea(A)]], boats: [B] });
    rejects(state, move(0, toBoat(0)), 'not-adjacent');
  });

  it.each([
    ['海蛇', { serpents: [B] }, 'serpent'],
    ['鯊魚', { sharks: [B] }, 'shark'],
  ])('MOVE-10：游進有%s的海格立刻離場', (_, creatures, cause) => {
    const state = scenario({ explorers: [[0, inSea(A)]], ...creatures });
    const result = applyAction(state, move(0, toSea(B)));
    expect(result.ok && where(result.state, 0)).toEqual({ kind: 'lost' });
    expect(result.ok && result.events).toContainEqual({
      type: 'explorerLost',
      cause,
      explorerId: 0,
      cell: B,
    });
  });

  it('MOVE-10：跳進或下到鯊魚所在的海格也一樣；鯨魚不影響泳者', () => {
    const jump = scenario({ explorers: [[0, aboard(0)]], boats: [A], sharks: [A] });
    expect(where(act(jump, move(0, toSea(A))), 0)).toEqual({ kind: 'lost' });
    const whale = scenario({ explorers: [[0, onTile(LAND)]], whales: [A] });
    expect(where(act(whale, move(0, toSea(A))), 0)).toEqual(inSea(A));
  });
});

describe('開船', () => {
  it('MOVE-11：一次一格，只能到沒有船的海格', () => {
    const state = scenario({ explorers: [[0, aboard(0)]], boats: [A, B] });
    rejects(state, sail(0, B), 'space-blocked');
    rejects(state, sail(0, LAND), 'not-sea');
    rejects(state, sail(0, C), 'not-adjacent');
    rejects(state, sail(5, C), 'unknown-boat');
    expect(act(state, sail(1, C)).boats[1]!.cell).toBe(C);
  });

  it('MOVE-12：人最多的玩家控制船，平手時都能控制，空船誰都能開', () => {
    const crew = scenario({
      explorers: [
        [0, aboard(0)],
        [1, aboard(0)],
        [1, aboard(0)],
        [0, onTile(LAND)],
      ],
      boats: [A],
    });
    rejects(crew, sail(0, B), 'not-controller');
    const tie = scenario({
      explorers: [
        [0, aboard(0)],
        [1, aboard(0)],
      ],
      boats: [A],
    });
    expect(act(tie, sail(0, B)).boats[0]!.cell).toBe(B);
    const empty = scenario({ explorers: [[0, onTile(LAND)]], boats: [A] });
    expect(act(empty, sail(0, B)).boats[0]!.cell).toBe(B);
    const stranger = scenario({
      explorers: [
        [0, onTile(LAND)],
        [1, aboard(0)],
      ],
      boats: [A],
    });
    rejects(stranger, sail(0, B), 'not-controller');
  });

  it.each([
    ['海蛇', { serpents: [B] }, { kind: 'lost' }],
    ['鯨魚', { whales: [B] }, { kind: 'sea', cell: B }],
    ['鯨魚和鯊魚', { whales: [B], sharks: [B] }, { kind: 'lost' }],
  ])('MOVE-13：載人的船開進有%s的海格', (_, creatures, after) => {
    const state = act(
      scenario({ explorers: [[0, aboard(0)]], boats: [A], ...creatures }),
      sail(0, B),
    );
    expect(state.boats).toEqual([]);
    expect(where(state, 0)).toEqual(after);
  });

  it('MOVE-13：只有鯊魚不影響載人的船；空船不受海蛇和鯨魚影響', () => {
    const shark = act(
      scenario({ explorers: [[0, aboard(0)]], boats: [A], sharks: [B] }),
      sail(0, B),
    );
    expect(where(shark, 0)).toEqual(aboard(0));
    for (const creatures of [{ serpents: [B] }, { whales: [B] }]) {
      const empty = scenario({ explorers: [[0, onTile(LAND)]], boats: [A], ...creatures });
      expect(act(empty, sail(0, B)).boats).toEqual([{ id: 0, cell: B }]);
    }
  });

  it('MOVE-6：開船撞鯨魚而落水、還沒用過那一次的人仍可游', () => {
    let state = scenario({ explorers: [[0, aboard(0)]], boats: [A], whales: [B] });
    state = act(state, sail(0, B));
    expect(where(act(state, move(0, toSea(C))), 0)).toEqual(inSea(C));
  });
});

describe('上到生物旁的空船', () => {
  const starts: [string, ExplorerAt][] = [
    ['陸地', onTile(LAND)],
    ['同格海裡', inSea(A)],
  ];

  it.each(starts)('MOVE-17：從%s上到海蛇旁的空船，船、上船的人和該格泳者都離場', (_, from) => {
    const state = act(
      scenario({
        explorers: [
          [0, from],
          [1, inSea(A)],
        ],
        boats: [A],
        serpents: [A],
      }),
      move(0, toBoat(0)),
    );
    expect(state.boats).toEqual([]);
    expect([where(state, 0), where(state, 1)]).toEqual([{ kind: 'lost' }, { kind: 'lost' }]);
  });

  it.each(starts)('MOVE-18：從%s上到鯨魚旁的空船，船毀、人落水且這回合停止行動', (_, from) => {
    const result = applyAction(
      scenario({ explorers: [[0, from]], boats: [A], whales: [A] }),
      move(0, toBoat(0)),
    );
    if (!result.ok) throw new Error(result.reason);
    expect(result.state.boats).toEqual([]);
    expect(where(result.state, 0)).toEqual(inSea(A));
    expect(result.events).toContainEqual({
      type: 'boatDestroyed',
      cause: 'whale',
      boatId: 0,
      cell: A,
    });
    rejects(result.state, move(0, toSea(B)), 'already-moved');
  });

  it('MOVE-18：從別艘船上過去也一樣；該格有鯊魚時離場', () => {
    const state = act(
      scenario({ explorers: [[0, aboard(1)]], boats: [A, B], whales: [A], sharks: [A] }),
      move(0, toBoat(0)),
    );
    expect(state.boats).toEqual([{ id: 1, cell: B }]);
    expect(where(state, 0)).toEqual({ kind: 'lost' });
  });
});

describe('安全島', () => {
  it('MOVE-14、MOVE-16：停在上岸格的船，人可以上安全島，船留在原地', () => {
    const result = applyAction(
      scenario({
        explorers: [
          [0, aboard(0)],
          [0, aboard(0)],
        ],
        boats: [LANDING],
      }),
      move(0, toSafe),
    );
    if (!result.ok) throw new Error(result.reason);
    const isle = SAFE_ISLES.findIndex((pair) => pair.map(hexKey).includes(LANDING));
    expect(where(result.state, 0)).toEqual({ kind: 'safe', isle });
    expect(result.state.boats).toEqual([{ id: 0, cell: LANDING }]);
    expect(turn(result.state).movesLeft).toBe(2);
    expect(result.events).toContainEqual({
      type: 'explorerRescued',
      cause: 'move',
      explorerId: 0,
      isle,
    });
  });

  it('MOVE-15：上岸格的泳者可以上安全島，算那一次移動', () => {
    const state = scenario({ explorers: [[0, inSea(LANDING)]] });
    expect(where(act(state, move(0, toSafe)), 0)).toMatchObject({ kind: 'safe' });
  });

  // 回歸：曾經只記「已獲救」，畫面只好猜是哪座島
  it.each(SAFE_ISLES.flatMap((pair, isle) => pair.map((hex) => [isle, hexKey(hex)] as const)))(
    '從 %i 號島的上岸格 %s 上去，記下的就是那座島',
    (isle, cell) => {
      const state = scenario({ explorers: [[0, inSea(cell)]] });
      expect(where(act(state, move(0, toSafe)), 0)).toEqual({ kind: 'safe', isle });
    },
  );

  it('不在上岸格不能上安全島；在陸上也不行', () => {
    const state = scenario({
      explorers: [
        [0, inSea(A)],
        [0, onTile(LAND)],
      ],
    });
    rejects(state, move(0, toSafe), 'not-landing');
    rejects(state, move(1, toSafe), 'not-landing');
  });
});

/** 任何時候都該成立的條件 */
function checkInvariants(state: GameState) {
  const boatCells = state.boats.map((boat) => boat.cell);
  expect(new Set(boatCells).size).toBe(boatCells.length);
  expect(boatCells.some((cell) => cell in state.tiles)).toBe(false);
  const has = (pieces: GameState['sharks'], cell: string) => pieces.some((p) => p.cell === cell);
  for (const { id, at } of state.explorers) {
    expect(state.explorers[id]!.id).toBe(id);
    if (at.kind === 'tile') expect(at.cell in state.tiles).toBe(true);
    if (at.kind === 'sea') {
      expect(at.cell in state.tiles).toBe(false);
      expect(has(state.serpents, at.cell) || has(state.sharks, at.cell)).toBe(false);
    }
    if (at.kind === 'boat') {
      const boat = state.boats.find((b) => b.id === at.boat);
      expect(boat).toBeDefined();
      expect(has(state.serpents, boat!.cell) || has(state.whales, boat!.cell)).toBe(false);
    }
  }
  for (const boat of state.boats) {
    const crew = state.explorers.filter((e) => e.at.kind === 'boat' && e.at.boat === boat.id);
    expect(crew.length).toBeLessThanOrEqual(3);
  }
}

describe('隨機走法', () => {
  it.each(PLAYER_COUNTS)(
    '%i 人：每個列出的合法動作都能套用，且不變條件成立',
    (players) => {
      for (let seed = 0; seed < 40; seed++) {
        let { state } = playSetup(newGame(players, [seed, players, 2, 2]), 'all', seed);
        const random = createRandom([seed, 6, 6, 6]);
        // 只走移動步驟；拆地形在 sinking.test.ts
        while (turn(state).step === 'move') {
          const options = legalActions(state);
          expect(options.length).toBeGreaterThan(0);
          for (const option of options) expect(applyAction(state, option).ok).toBe(true);
          // 不選「結束移動」，把三點走完
          const moves = options.filter((o) => o.type !== 'endMove');
          state = act(state, moves[random.int(moves.length)]!);
          checkInvariants(state);
        }
        expect(turn(state).step).toBe('sink');
      }
    },
    30_000,
  );

  it('HID-3：移動事件和畫面資料不受隱藏分值影響', () => {
    const { state } = playSetup(newGame(4), 'all');
    const other: GameState = {
      ...state,
      explorers: state.explorers.map((e) => ({ ...e, value: 99 })),
    };
    for (const action of legalActions(state)) {
      const a = applyAction(state, action);
      const b = applyAction(other, action);
      if (!a.ok || !b.ok) throw new Error('應該都合法');
      expect(b.events).toEqual(a.events);
      expect(viewFor(b.state, 0)).toEqual(viewFor(a.state, 0));
    }
  });
});
