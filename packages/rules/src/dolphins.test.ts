/** 海豚（挑戰 #6）：保護關係、帶著海豚游、落水、撞毀船、翻海豚板塊（ADR-0011 D6，M8-4a）。 */
import { describe, expect, it } from 'vitest';
import { applyAction, legalActions, replay } from './game';
import { act, scenario, type Scenario } from './testing';
import type { Action, Dolphin, ExplorerAt, GameState, Tile } from './types';
import { viewFor } from './view';

// LAND 是島上的格子；A 是 LAND 旁的海格，B、C 都鄰接 A，B 和 C 彼此不相鄰。
const LAND = '-6,0';
const A = '-8,0';
const B = '-9,-1';
const C = '-9,1';

const inSea = (cell: string): ExplorerAt => ({ kind: 'sea', cell });
const aboard = (boat: number): ExplorerAt => ({ kind: 'boat', boat });
const onTile = (cell: string): ExplorerAt => ({ kind: 'tile', cell });
const swimTo = (explorer: number, cell: string, player = 0, dolphin?: true): Action => ({
  type: 'moveExplorer',
  player,
  explorer,
  to: { kind: 'sea', cell },
  ...(dolphin && { dolphin }),
});

/** 開著海豚擴充的盤面（輪到玩家 0 移動） */
function withDolphins(setup: Scenario, dolphins: readonly Omit<Dolphin, 'id'>[]): GameState {
  const state = scenario(setup);
  return {
    ...state,
    settings: { ...state.settings, rules: { dolphins: true } },
    dolphins: dolphins.map((dolphin, id) => ({ id, ...dolphin })),
    dolphinsPlaced: dolphins.length,
  };
}

const at = (state: GameState, id: number) => state.explorers[id]!.at;
const guard = (state: GameState, explorer: number) =>
  viewFor(state, 0).dolphins.find((d) => d.protects === explorer);
const asCreatureStep = (state: GameState, die: 'serpent' | 'shark' | 'whale'): GameState => ({
  ...state,
  phase: { kind: 'turn', player: 0, step: 'creature', die, movesLeft: 0, spent: [] },
});

describe('D6 游進有空閒海豚的海格', () => {
  it('同格有鯊魚也不怕：自動受保護；沒有海豚就會被吃', () => {
    const setup = { explorers: [[0, inSea(B)] as const], sharks: [A] };
    const safe = act(withDolphins(setup, [{ cell: A }]), swimTo(0, A));
    expect(at(safe, 0)).toEqual(inSea(A));
    expect(guard(safe, 0)).toMatchObject({ id: 0, cell: A });

    // 沒有閒著的海豚：自殺移動，禁止（使用者 12-26）
    expect(applyAction(withDolphins(setup, []), swimTo(0, A))).toEqual({
      ok: false,
      reason: 'space-blocked',
    });
  });

  it('海蛇也一樣', () => {
    const state = withDolphins({ explorers: [[0, inSea(B)]], serpents: [A] }, [{ cell: A }]);
    expect(at(act(state, swimTo(0, A)), 0)).toEqual(inSea(A));
  });

  it('一隻海豚只保護一位：第二位不能再游進去（自殺移動禁止）', () => {
    const state = withDolphins(
      {
        explorers: [
          [0, inSea(B)],
          [0, inSea(C)],
        ],
        sharks: [A],
      },
      [{ cell: A }],
    );
    const first = act(state, swimTo(0, A));
    expect(at(first, 0)).toEqual(inSea(A));
    expect(applyAction(first, swimTo(1, A))).toEqual({ ok: false, reason: 'space-blocked' });
  });

  it('兩隻海豚同格，各保護一位', () => {
    const state = withDolphins(
      {
        explorers: [
          [0, inSea(B)],
          [0, inSea(C)],
        ],
        sharks: [A],
      },
      [{ cell: A }, { cell: A }],
    );
    const done = act(act(state, swimTo(0, A)), swimTo(1, A));
    expect(at(done, 0)).toEqual(inSea(A));
    expect(at(done, 1)).toEqual(inSea(A));
    expect(guard(done, 0)?.id).not.toBe(guard(done, 1)?.id);
  });
});

describe('受保護的泳者自己移動', () => {
  const state = () => withDolphins({ explorers: [[0, inSea(A)]] }, [{ cell: A, protects: 0 }]);

  it('可以帶著海豚走一格，也可以把海豚留下', () => {
    const actions = legalActions(state());
    expect(actions).toContainEqual(swimTo(0, B));
    expect(actions).toContainEqual(swimTo(0, B, 0, true));

    const carried = act(state(), swimTo(0, B, 0, true));
    expect(carried.dolphins).toEqual([{ id: 0, cell: B, protects: 0 }]);

    const left = act(state(), swimTo(0, B));
    expect(left.dolphins?.[0]?.cell).toBe(A);
    expect(guard(left, 0)).toBeUndefined();
  });

  it('帶著海豚游進有鯊魚的格子也安全；把海豚留下就不能去（自殺移動禁止）', () => {
    const base = withDolphins({ explorers: [[0, inSea(A)]], sharks: [B] }, [
      { cell: A, protects: 0 },
    ]);
    expect(at(act(base, swimTo(0, B, 0, true)), 0)).toEqual(inSea(B));
    expect(applyAction(base, swimTo(0, B))).toEqual({ ok: false, reason: 'space-blocked' });
  });

  it('合法走法清單：帶著海豚可以選有海蛇、鯊魚的格子，把海豚留下就不列出', () => {
    const base = withDolphins({ explorers: [[0, inSea(A)]], sharks: [B], serpents: [C] }, [
      { cell: A, protects: 0 },
    ]);
    const actions = legalActions(base);
    for (const cell of [B, C]) {
      expect(actions).toContainEqual(swimTo(0, cell, 0, true));
      expect(actions).not.toContainEqual(swimTo(0, cell));
    }
  });

  it('沒有海豚保護的泳者不能帶海豚；上船、上岸時海豚留在原地', () => {
    const none = withDolphins({ explorers: [[0, inSea(A)]] }, [{ cell: A }]);
    expect(applyAction(none, swimTo(0, B, 0, true))).toEqual({ ok: false, reason: 'no-dolphin' });
    const boat = withDolphins({ explorers: [[0, inSea(A)]], boats: [A] }, [
      { cell: A, protects: 0 },
    ]);
    const boarded = act(boat, {
      type: 'moveExplorer',
      player: 0,
      explorer: 0,
      to: { kind: 'boat', boat: 0 },
    });
    expect(at(boarded, 0)).toEqual(aboard(0));
    expect(boarded.dolphins?.[0]?.cell).toBe(A);
    expect(guard(boarded, 0)).toBeUndefined();
  });
});

describe('生物攻擊', () => {
  it('鯊魚走進只有受保護泳者的格子：不用停、不用防禦、泳者沒事', () => {
    const state = asCreatureStep(
      withDolphins({ explorers: [[1, inSea(A)]], sharks: [B] }, [{ cell: A, protects: 0 }]),
      'shark',
    );
    // 受保護的人不算目標：這一格不是「有目標的格子」，鯊魚可以繼續走
    const moves = legalActions(state).filter((a) => a.type === 'moveCreature');
    expect(moves.some((a) => a.type === 'moveCreature' && a.path.length === 2)).toBe(true);
    const done = act(state, { type: 'moveCreature', player: 0, creature: 0, path: [A] });
    expect(at(done, 0)).toEqual(inSea(A));
    expect(done.phase).toMatchObject({ step: expect.not.stringMatching('defend') });
  });

  it('同格有兩位泳者：沒受保護的那位被吃，受保護的沒事', () => {
    const state = asCreatureStep(
      withDolphins(
        {
          explorers: [
            [1, inSea(A)],
            [2, inSea(A)],
          ],
          sharks: [B],
        },
        [{ cell: A, protects: 0 }],
      ),
      'shark',
    );
    const asked = act(state, { type: 'moveCreature', player: 0, creature: 0, path: [A] });
    // 只有沒受保護的人（玩家 2）會被問要不要防禦
    expect(asked.phase).toMatchObject({ step: 'defend', ask: [2] });
    const done = act(asked, { type: 'declineDefense', player: 2 });
    expect(at(done, 0)).toEqual(inSea(A));
    expect(at(done, 1)).toEqual({ kind: 'lost' });
  });
});

describe('翻出海豚板塊', () => {
  const tiles = (back: Tile['back']): Record<string, Tile> => ({
    [LAND]: { terrain: 'beach', back },
    '-4,0': { terrain: 'beach', back: 'whale' },
  });

  it('開海豚時是立即板塊：放一隻海豚在那一格，落水的人受保護', () => {
    const state = withDolphins({ explorers: [[1, onTile(LAND)]], tiles: tiles('dolphin') }, []);
    const next = act(state, { type: 'sinkTile', player: 0, cell: LAND });
    expect(next.dolphins).toEqual([{ id: 0, cell: LAND, protects: 0 }]);
    expect(next.dolphinsPlaced).toBe(1);
    expect(next.hands[0]).toEqual([]);
    expect(guard(next, 0)).toMatchObject({ cell: LAND });
  });

  it('沒開海豚時還是收進手牌', () => {
    const base = scenario({ explorers: [[1, onTile(LAND)]], tiles: tiles('dolphin') });
    const next = act(base, {
      type: 'sinkTile',
      player: 0,
      cell: LAND,
    });
    expect(next.hands[0]).toEqual(['dolphin']);
    expect(next.dolphins).toBeUndefined();
  });

  it('兩位同時落水只有一隻海豚：當前玩家選，沒選到的人留在海裡', () => {
    const state = withDolphins(
      {
        explorers: [
          [1, onTile(LAND)],
          [2, onTile(LAND)],
        ],
        tiles: tiles('dolphin'),
      },
      [],
    );
    const asked = act(state, {
      type: 'sinkTile',
      player: 0,
      cell: LAND,
    });
    expect(asked.phase).toMatchObject({ step: 'protect', player: 0, slots: 1, candidates: [0, 1] });
    expect(legalActions(asked)).toEqual([
      { type: 'protectSwimmers', player: 0, explorers: [0] },
      { type: 'protectSwimmers', player: 0, explorers: [1] },
    ]);
    expect(applyAction(asked, { type: 'protectSwimmers', player: 0, explorers: [0, 1] })).toEqual({
      ok: false,
      reason: 'bad-protection',
    });
    expect(applyAction(asked, { type: 'protectSwimmers', player: 1, explorers: [0] })).toEqual({
      ok: false,
      reason: 'not-your-turn',
    });
    const done = act(asked, { type: 'protectSwimmers', player: 0, explorers: [1] });
    expect(guard(done, 1)).toBeDefined();
    expect(guard(done, 0)).toBeUndefined();
    expect(done.phase).toMatchObject({ step: 'roll' });
  });
});

describe('船被撞毀，乘客落水', () => {
  const crewed = (die: 'serpent' | 'whale') =>
    asCreatureStep(
      withDolphins(
        {
          explorers: [
            [1, aboard(0)],
            [2, aboard(0)],
          ],
          boats: [A],
          ...(die === 'serpent' ? { serpents: [B] } : { whales: [B], sharks: [A] }),
        },
        [{ cell: A }],
      ),
      die,
    );

  it('海蛇：空閒海豚比乘客少，先選誰受保護，沒選到的被吃', () => {
    const asked = act(crewed('serpent'), {
      type: 'moveCreature',
      player: 0,
      creature: 0,
      path: [A],
    });
    expect(asked.phase).toMatchObject({ step: 'protect', slots: 1, candidates: [0, 1] });
    // 選之前沒有人被吃
    expect(at(asked, 0)).toEqual(inSea(A));
    expect(at(asked, 1)).toEqual(inSea(A));
    const done = act(asked, { type: 'protectSwimmers', player: 0, explorers: [1] });
    expect(at(done, 0)).toEqual({ kind: 'lost' });
    expect(at(done, 1)).toEqual(inSea(A));
    // 做完回到原本接下來的階段：換下一位玩家
    expect(done.phase).toMatchObject({ player: 1 });
  });

  it('鯨魚撞船、同格有鯊魚：選完之後只問沒受保護的人要不要防禦', () => {
    const state = crewed('whale');
    const whaleAsk = act(state, { type: 'moveCreature', player: 0, creature: 0, path: [A] });
    expect(whaleAsk.phase).toMatchObject({ step: 'defend', die: 'whale', ask: [1, 2] });
    const second = act(whaleAsk, { type: 'declineDefense', player: 1 });
    const asked = act(second, { type: 'declineDefense', player: 2 });
    expect(asked.phase).toMatchObject({ step: 'protect', slots: 1 });
    const done = act(asked, { type: 'protectSwimmers', player: 0, explorers: [0] });
    // 鯊魚要咬的是玩家 2 的人（沒受保護的那位），所以只問玩家 2
    expect(done.phase).toMatchObject({ step: 'defend', die: 'shark', ask: [2] });
    const eaten = act(done, { type: 'declineDefense', player: 2 });
    expect(at(eaten, 0)).toEqual(inSea(A));
    expect(at(eaten, 1)).toEqual({ kind: 'lost' });
  });

  it('海豚夠多就自動各保護一位，不用選', () => {
    const state = asCreatureStep(
      withDolphins(
        {
          explorers: [
            [1, aboard(0)],
            [2, aboard(0)],
          ],
          boats: [A],
          serpents: [B],
        },
        [{ cell: A }, { cell: A }],
      ),
      'serpent',
    );
    const done = act(state, { type: 'moveCreature', player: 0, creature: 0, path: [A] });
    expect(at(done, 0)).toEqual(inSea(A));
    expect(at(done, 1)).toEqual(inSea(A));
    expect(done.phase).toMatchObject({ player: 1 });
  });
});

describe('大漩渦', () => {
  it('捲走範圍內的海豚，被保護的泳者也一起沒了（海豚只擋生物）', () => {
    const state = withDolphins(
      {
        explorers: [
          [1, inSea(A)],
          [2, onTile(LAND)],
        ],
        tiles: {
          [LAND]: { terrain: 'beach', back: 'whirlpool' },
          '-4,0': { terrain: 'beach', back: 'whale' },
        },
      },
      [{ cell: A, protects: 0 }],
    );
    const done = act(state, {
      type: 'sinkTile',
      player: 0,
      cell: LAND,
    });
    expect(done.dolphins).toEqual([]);
    expect(at(done, 0)).toEqual({ kind: 'lost' });
  });
});

describe('畫面與重播', () => {
  it('畫面只列有效的保護；離開海豚那一格後不再顯示', () => {
    const state = withDolphins({ explorers: [[0, inSea(B)]] }, [{ cell: A, protects: 0 }]);
    // 記號還在但泳者已經不在這一格
    expect(viewFor(state, 0).dolphins).toEqual([{ id: 0, cell: A }]);
  });

  it('沒開海豚的局沒有海豚欄位，畫面是空陣列', () => {
    const base = scenario({ explorers: [[0, inSea(A)]] });
    expect(base.dolphins).toBeUndefined();
    expect(viewFor(base, 0).dolphins).toEqual([]);
  });

  it('動作序列重播得到同樣的狀態', () => {
    const start = withDolphins({ explorers: [[0, inSea(B)]], sharks: [A] }, [{ cell: A }]);
    const actions: Action[] = [swimTo(0, A)];
    const final = actions.reduce(act, start);
    expect(final.dolphins).toEqual([{ id: 0, cell: A, protects: 0 }]);
    expect(replay).toBeDefined();
  });
});
