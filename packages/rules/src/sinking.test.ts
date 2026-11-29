import { describe, expect, it } from 'vitest';
import { TERRAINS, neighbors, type Terrain } from './board';
import { applyAction, legalActions, replay } from './game';
import { createRandom } from './random';
import {
  PLAYER_COUNTS,
  act,
  newGame,
  playSetup,
  scenario,
  settings,
  type Scenario,
} from './testing';
import { IMMEDIATE_KINDS, type TileKind } from './tiles';
import type { Action, ExplorerAt, GameEvent, GameState, RejectReason, Tile } from './types';
import { viewFor } from './view';

// LAND、LAND2 是兩格島嶼格；A 是 LAND 旁的海格，B 鄰接 A 但不鄰接 LAND。
const LAND = '-6,0';
const LAND2 = '-4,0';
const A = '-8,0';
const B = '-9,-1';

const tile = (terrain: Terrain, back: TileKind): Tile => ({ terrain, back });
const onTile = (cell: string): ExplorerAt => ({ kind: 'tile', cell });
const inSea = (cell: string): ExplorerAt => ({ kind: 'sea', cell });
const aboard = (boat: number): ExplorerAt => ({ kind: 'boat', boat });

const sink = (cell: string, player = 0): Action => ({ type: 'sinkTile', player, cell });
const choose = (explorers: number[], player = 0): Action => ({
  type: 'chooseBoarders',
  player,
  explorers,
});
const rejects = (state: GameState, action: Action, reason: RejectReason) =>
  expect(applyAction(state, action)).toEqual({ ok: false, reason });
const step = (state: GameState) => (state.phase.kind === 'turn' ? state.phase.step : undefined);

/** 擺好盤面並結束移動，停在拆地形 */
function sinking(setup: Scenario): GameState {
  const state = scenario(setup);
  return step(state) === 'move' ? act(state, { type: 'endMove', player: 0 }) : state;
}

function sinkWith(state: GameState, cell: string): { state: GameState; events: GameEvent[] } {
  const result = applyAction(state, sink(cell));
  if (!result.ok) throw new Error(result.reason);
  return { state: result.state, events: [...result.events] };
}

describe('拆哪一片', () => {
  const tiles = {
    [LAND]: tile('forest', 'dolphin'),
    [LAND2]: tile('beach', 'dolphin'),
  };

  it('SINK-1：沙灘拆完才能拆森林', () => {
    const state = sinking({ explorers: [[0, onTile(LAND)]], tiles });
    rejects(state, sink(LAND), 'wrong-terrain');
    const after = act(state, sink(LAND2));
    expect(Object.keys(after.tiles)).toEqual([LAND]);
    expect(step(after)).toBe('roll');
  });

  it('SINK-2：只能拆鄰海的板塊', () => {
    const ring = Object.fromEntries(
      neighbors(LAND2).map((cell) => [cell, tile('forest', 'dolphin')]),
    );
    const state = sinking({
      explorers: [],
      tiles: { ...ring, [LAND2]: tile('beach', 'dolphin'), '4,0': tile('beach', 'dolphin') },
    });
    rejects(state, sink(LAND2), 'not-coast');
  });

  it('SINK-2：目前種類全都不鄰海時，任一片都能拆', () => {
    const ring = Object.fromEntries(
      neighbors(LAND2).map((cell) => [cell, tile('forest', 'dolphin')]),
    );
    const state = sinking({
      explorers: [],
      tiles: { ...ring, [LAND2]: tile('beach', 'dolphin') },
    });
    expect(legalActions(state)).toEqual([sink(LAND2)]);
  });

  it.each([
    [A, 'no-tile'],
    ['toString', 'no-tile'],
  ] as const)('不能拆沒有板塊的格子 %s', (cell, reason) => {
    rejects(sinking({ explorers: [], tiles }), sink(cell), reason);
  });

  it('只有當回合玩家、只在拆地形步驟能拆', () => {
    const state = sinking({ explorers: [], tiles });
    rejects(state, sink(LAND2, 1), 'not-your-turn');
    rejects(act(state, sink(LAND2)), sink(LAND), 'wrong-phase');
    rejects(scenario({ explorers: [[0, onTile(LAND)]], tiles }), sink(LAND2), 'wrong-phase');
  });
});

describe('板塊效果', () => {
  /** LAND 是唯一的沙灘，上面有兩個人 */
  const board = (back: TileKind, extra: Partial<Scenario> = {}): GameState =>
    sinking({
      explorers: [
        [0, onTile(LAND)],
        [1, onTile(LAND)],
      ],
      tiles: { [LAND]: tile('beach', back), [LAND2]: tile('forest', 'dolphin') },
      ...extra,
    });

  it('SINK-3、SINK-4：手牌板塊蓋著收進拆的人手裡，上面的人落海', () => {
    const { state, events } = sinkWith(board('dolphin'), LAND);
    expect(state.explorers.map((e) => e.at)).toEqual([inSea(LAND), inSea(LAND)]);
    expect(state.hands).toEqual([['dolphin'], [], [], []]);
    expect(events).toEqual([
      { type: 'tileSunk', cause: 'sink', player: 0, cell: LAND, terrain: 'beach' },
      { type: 'explorerFellIn', cause: 'sink', explorerId: 0, cell: LAND },
      { type: 'explorerFellIn', cause: 'sink', explorerId: 1, cell: LAND },
      { type: 'tileKept', cause: 'sink', player: 0 },
    ]);
  });

  it('HID-2：收進手裡的是哪一種，事件和其他人的畫面都看不出來', () => {
    const one = sinkWith(board('dolphin'), LAND);
    const other = sinkWith(board('whaleDefense'), LAND);
    expect(other.events).toEqual(one.events);
    for (const viewer of [1, 2, 3]) {
      expect(viewFor(other.state, viewer)).toEqual(viewFor(one.state, viewer));
    }
    expect(viewFor(other.state, 0).hand).toEqual(['whaleDefense']);
  });

  const decline = (player: number): Action => ({ type: 'declineDefense', player });

  it('SINK-5：鯊魚放到該格，泳者離場', () => {
    const sunk = sinkWith(board('shark'), LAND);
    const state = act(act(sunk.state, decline(0)), decline(1));
    const { events } = sunk;
    expect(step(state)).toBe('roll');
    expect(state.sharks).toEqual([{ id: 0, cell: LAND }]);
    expect(state.explorers.map((e) => e.at.kind)).toEqual(['lost', 'lost']);
    expect(events).toContainEqual({
      type: 'tileRevealed',
      cause: 'sink',
      cell: LAND,
      back: 'shark',
    });
    expect(events).toContainEqual({
      type: 'creaturePlaced',
      cause: 'sink',
      creature: 'shark',
      id: 0,
      cell: LAND,
    });
    expect(state.hands.flat()).toEqual([]);
  });

  it('DEF-4、DEF-3：放出鯊魚時先停下來，從翻板的人起問，不管有沒有牌', () => {
    const { state } = sinkWith(board('shark'), LAND);
    expect(state.phase).toMatchObject({ step: 'defend', die: 'shark', cell: LAND, ask: [0, 1] });
    expect(state.explorers.map((e) => e.at)).toEqual([inSea(LAND), inSea(LAND)]);
    expect(legalActions(state)).toEqual([decline(0)]);
    expect(viewFor(state, 2).phase).toEqual(state.phase);
  });

  it('DEF-4：用鯊魚防禦後泳者留下，接著擲骰（沒有跳到下一位）', () => {
    const { state } = sinkWith(board('shark', { hands: [[], ['sharkDefense']] }), LAND);
    // 開局手上沒有可打的牌，先結束移動就到拆地形
    const after = act(act(state, decline(0)), { type: 'defend', player: 1 });
    expect(after.sharks).toEqual([]);
    expect(after.explorers.map((e) => e.at)).toEqual([inSea(LAND), inSea(LAND)]);
    expect(after.phase).toMatchObject({ kind: 'turn', player: 0, step: 'roll' });
    expect(legalActions(after)).toEqual([{ type: 'rollDie', player: 0 }]);
  });

  it('SINK-5：放鯊魚的格子沒有人時，不停下來', () => {
    const empty = sinking({ explorers: [], tiles: { [LAND]: tile('beach', 'shark') } });
    expect(step(sinkWith(empty, LAND).state)).toBe('roll');
  });

  it('SINK-6：鯨魚放到該格，泳者不受影響', () => {
    const { state } = sinkWith(board('whale'), LAND);
    expect(state.whales).toEqual([{ id: 0, cell: LAND }]);
    expect(state.explorers.map((e) => e.at)).toEqual([inSea(LAND), inSea(LAND)]);
  });

  it('SINK-7：船放到該格，泳者直接上船', () => {
    const { state, events } = sinkWith(board('boat'), LAND);
    expect(state.boats).toEqual([{ id: 0, cell: LAND }]);
    expect(state.explorers.map((e) => e.at)).toEqual([aboard(0), aboard(0)]);
    expect(events).toContainEqual({
      type: 'explorerBoarded',
      cause: 'sink',
      explorerId: 1,
      boatId: 0,
    });
    expect(step(state)).toBe('roll');
  });

  const crowd = () =>
    sinking({
      explorers: [
        [0, onTile(LAND)],
        [1, onTile(LAND)],
        [2, onTile(LAND)],
        [3, onTile(LAND)],
        [0, onTile(LAND2)],
      ],
      tiles: { [LAND]: tile('beach', 'boat'), [LAND2]: tile('forest', 'dolphin') },
    });

  it('SINK-7：超過 3 人時停下來，由翻板的人選 3 人', () => {
    const waiting = act(crowd(), sink(LAND));
    expect(waiting.phase).toMatchObject({ kind: 'turn', step: 'board', boat: 0 });
    expect(waiting.explorers.slice(0, 4).map((e) => e.at)).toEqual(Array(4).fill(inSea(LAND)));
    // ENG-3：等待中的決定存在狀態裡，存檔再讀回來能接著做
    const restored = JSON.parse(JSON.stringify(waiting)) as GameState;
    const after = act(restored, choose([1, 2, 3]));
    expect(after.explorers.map((e) => e.at)).toEqual([
      inSea(LAND),
      aboard(0),
      aboard(0),
      aboard(0),
      onTile(LAND2),
    ]);
    expect(step(after)).toBe('roll');
  });

  it.each([
    ['少選', [0, 1]],
    ['多選', [0, 1, 2, 3]],
    ['重複', [0, 0, 1]],
    ['選到不在該格的人', [0, 1, 4]],
    ['不存在的人', [0, 1, 99]],
  ])('SINK-7：%s 會被拒絕', (_, picked) => {
    rejects(act(crowd(), sink(LAND)), choose(picked), 'bad-boarders');
  });

  it('SINK-7：只有翻板的人能選，選之前不能做別的事', () => {
    const waiting = act(crowd(), sink(LAND));
    rejects(waiting, choose([0, 1, 2], 1), 'not-your-turn');
    rejects(waiting, sink(LAND2), 'wrong-phase');
    const options = legalActions(waiting);
    expect(options).toHaveLength(4);
    for (const option of options) expect(applyAction(waiting, option).ok).toBe(true);
  });

  it('新放的船不會和場上或離場過的船撞號', () => {
    // 編號 0 的船先被撞毀，之後翻出的船要拿新編號
    let state = scenario({
      explorers: [
        [0, aboard(0)],
        [1, onTile(LAND)],
      ],
      boats: [A, '8,0'],
      whales: [B],
      tiles: { [LAND]: tile('beach', 'boat') },
    });
    state = act(state, { type: 'moveBoat', player: 0, boat: 0, cell: B });
    state = act(state, { type: 'endMove', player: 0 });
    state = act(state, sink(LAND));
    expect(state.boats.map((boat) => boat.id)).toEqual([1, 2]);
  });

  it('SINK-8：漩渦清掉該格和相鄰海格，陸地和更遠的海格不受影響', () => {
    const far = neighbors(A).find((cell) => cell !== LAND && !neighbors(LAND).includes(cell))!;
    const near = neighbors(LAND).filter((cell) => cell !== A && cell !== LAND2);
    const before = sinking({
      explorers: [
        [0, onTile(LAND)],
        [1, inSea(A)],
        [2, aboard(0)],
        [0, onTile(LAND2)],
        [1, inSea(far)],
        [2, aboard(1)],
      ],
      boats: [near[0]!, far],
      serpents: [near[1]!, far],
      sharks: [A, far],
      whales: [near[2]!, far],
      tiles: { [LAND]: tile('beach', 'whirlpool'), [LAND2]: tile('forest', 'dolphin') },
    });
    const { state, events } = sinkWith(before, LAND);
    expect(state.explorers.map((e) => e.at)).toEqual([
      { kind: 'lost' },
      { kind: 'lost' },
      { kind: 'lost' },
      onTile(LAND2),
      inSea(far),
      aboard(1),
    ]);
    for (const pieces of [state.boats, state.serpents, state.sharks, state.whales]) {
      expect(pieces.map((p) => p.cell)).toEqual([far]);
    }
    expect(events.filter((e) => e.type === 'creatureRemoved')).toHaveLength(3);
    expect(events.filter((e) => e.type === 'boatDestroyed')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'explorerLost')).toHaveLength(3);
  });

  it('SINK-9、END-1：火山翻出，遊戲立刻結束', () => {
    const state = sinking({
      explorers: [[0, onTile(LAND)]],
      tiles: { [LAND]: tile('mountain', 'volcano'), [LAND2]: tile('mountain', 'whirlpool') },
    });
    const { state: over, events } = sinkWith(state, LAND);
    expect(over.phase).toMatchObject({ kind: 'over', cause: 'volcano' });
    expect(events.at(-1)).toEqual({ type: 'gameEnded', cause: 'volcano' });
    expect(legalActions(over)).toEqual([]);
    rejects(over, { type: 'endMove', player: 0 }, 'wrong-phase');
    rejects(over, sink(LAND2), 'wrong-phase');
  });

  it('立即類只有鯊魚、鯨魚、船、漩渦、火山', () => {
    expect([...IMMEDIATE_KINDS].sort()).toEqual(
      ['boat', 'shark', 'volcano', 'whale', 'whirlpool'].sort(),
    );
  });
});

describe('沉島自然模式', () => {
  const natureGame = (seed: number): GameState => {
    const start = newGame(4);
    const state = playSetup(start, 'all', seed).state;
    return { ...state, settings: { ...state.settings, sinking: 'nature' } };
  };
  const toSink = (state: GameState) => act(state, { type: 'endMove', player: 0 });
  const sunkCell = (state: GameState): string => {
    const result = applyAction(state, { type: 'sinkRandom', player: 0 });
    if (!result.ok) throw new Error(result.reason);
    const first = result.events[0]!;
    if (first.type !== 'tileSunk') throw new Error('第一個事件要是沉島');
    return first.cell;
  };

  it('ROOM-6：不能自己挑，只能讓電腦挑', () => {
    const state = toSink(natureGame(1));
    expect(legalActions(state)).toEqual([{ type: 'sinkRandom', player: 0 }]);
    rejects(state, sink(LAND), 'wrong-sinking-mode');
  });

  it('玩家模式不能用電腦挑', () => {
    const state = toSink(playSetup(newGame(4), 'all').state);
    rejects(state, { type: 'sinkRandom', player: 0 }, 'wrong-sinking-mode');
  });

  it('ROOM-6：只從合法板塊挑，不同亂數狀態會挑到各片', () => {
    const base = toSink(natureGame(1));
    const legal = legalActions({
      ...base,
      settings: { ...base.settings, sinking: 'player' },
    }).map((a) => (a.type === 'sinkTile' ? a.cell : ''));
    const picked = new Map<string, number>();
    for (let i = 0; i < 600; i++) {
      const cell = sunkCell({ ...base, rng: createRandom([i, 1, 2, 3]).state() });
      picked.set(cell, (picked.get(cell) ?? 0) + 1);
    }
    expect([...picked.keys()].sort()).toEqual([...legal].sort());
    // 均勻抽樣：每片期望值 600 / 片數，不應有某片超過兩倍
    expect(Math.max(...picked.values())).toBeLessThan((600 / legal.length) * 2);
  });

  it('ENG-2：同樣的狀態挑到同一片，亂數狀態往前走', () => {
    const state = toSink(natureGame(2));
    expect(sunkCell(state)).toBe(sunkCell(state));
    expect(act(state, { type: 'sinkRandom', player: 0 }).rng).not.toEqual(state.rng);
  });
});

describe('整座島沉到火山', () => {
  const seeds = Array.from({ length: 12 }, (_, i) => i);

  it.each(PLAYER_COUNTS)('%i 人：隨機一路拆，順序和棋子數量都合規則', (players) => {
    for (const seed of seeds) {
      const random = createRandom([seed, players, 5, 5]);
      let state = playSetup(newGame(players, [seed, players, 7, 7]), 'all', seed).state;
      const terrains: Terrain[] = [];
      for (let turn = 0; state.phase.kind === 'turn'; turn++) {
        expect(turn).toBeLessThan(40);
        // 回合交接還沒實作：直接擺回拆地形步驟
        state = {
          ...state,
          phase: { kind: 'turn', player: 0, step: 'sink', movesLeft: 0, spent: [] },
        };
        const options = legalActions(state);
        expect(options.length).toBeGreaterThan(0);
        const action = options[random.int(options.length)]!;
        if (action.type !== 'sinkTile') throw new Error('應該只有拆地形');
        terrains.push(state.tiles[action.cell]!.terrain);
        state = act(state, action);
        while (step(state) === 'board') {
          const picks = legalActions(state);
          state = act(state, picks[random.int(picks.length)]!);
        }
        expect(new Set(state.boats.map((b) => b.id)).size).toBe(state.boats.length);
        expect(state.boats.length).toBeLessThanOrEqual(12);
        expect(state.sharks.length).toBeLessThanOrEqual(6);
        expect(state.whales.length).toBeLessThanOrEqual(5);
        for (const boat of state.boats) {
          const crew = state.explorers.filter((e) => e.at.kind === 'boat' && e.at.boat === boat.id);
          expect(crew.length).toBeLessThanOrEqual(3);
          expect(Object.hasOwn(state.tiles, boat.cell)).toBe(false);
        }
        for (const { at } of state.explorers) {
          if (at.kind === 'tile') expect(Object.hasOwn(state.tiles, at.cell)).toBe(true);
          if (at.kind === 'boat') expect(state.boats.some((b) => b.id === at.boat)).toBe(true);
        }
      }
      expect(state.phase).toMatchObject({ kind: 'over', cause: 'volcano' });
      const order = terrains.map((t) => TERRAINS.indexOf(t));
      expect(order).toEqual([...order].sort((a, b) => a - b));
      expect(terrains.filter((t) => t === 'beach')).toHaveLength(16);
      expect(terrains.filter((t) => t === 'forest')).toHaveLength(16);
    }
  });

  it('ENG-2：沉島動作能照日誌重播出同一個狀態', () => {
    const seed = [5, 6, 7, 8] as const;
    const { state: placed, actions } = playSetup(newGame(4, seed), 'all', 3);
    const log: Action[] = [...actions, { type: 'endMove', player: 0 }];
    const ready = act(placed, { type: 'endMove', player: 0 });
    const next = legalActions(ready)[0]!;
    log.push(next);
    expect(replay(settings(4), seed, log)).toEqual(act(ready, next));
  });
});
