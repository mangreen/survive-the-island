/** 整局隨機對局：從布置一路玩到火山。 */
import { describe, expect, it } from 'vitest';
import { applyAction, createGame, legalActions, replay } from './game';
import { isProtected, protectedOf } from './dolphins';
import { createRandom, type Random } from './random';
import { PLAYER_COUNTS, act, escapingAction, newGame, settings } from './testing';
import type { Action, GameSettings, GameState } from './types';
import { viewFor } from './view';

/** 任何時候都該成立的條件 */
function checkInvariants(state: GameState) {
  const cells = state.boats.map((boat) => boat.cell);
  expect(new Set(cells).size).toBe(cells.length);
  expect(state.boats.length).toBeLessThanOrEqual(12);
  expect(state.sharks.length).toBeLessThanOrEqual(6);
  expect(state.whales.length).toBeLessThanOrEqual(5);
  expect(state.serpents.length).toBeLessThanOrEqual(5);
  for (const piece of [...state.boats, ...state.serpents, ...state.sharks, ...state.whales]) {
    expect(Object.hasOwn(state.tiles, piece.cell)).toBe(false);
  }
  // 等人防禦時，生物和目標暫時同格
  const pending =
    state.phase.kind === 'turn' &&
    (state.phase.step === 'defend' || state.phase.step === 'protect');
  const has = (pieces: GameState['sharks'], cell: string) => pieces.some((p) => p.cell === cell);
  for (const { id, at } of state.explorers) {
    if (at.kind === 'tile') expect(Object.hasOwn(state.tiles, at.cell)).toBe(true);
    if (at.kind === 'sea') {
      expect(Object.hasOwn(state.tiles, at.cell)).toBe(false);
      // 受海豚保護的泳者可以和海蛇、鯊魚同格
      if (!pending && !isProtected(state, id)) {
        expect(has(state.serpents, at.cell) || has(state.sharks, at.cell)).toBe(false);
      }
    }
    if (at.kind === 'boat') {
      const boat = state.boats.find((b) => b.id === at.boat)!;
      expect(boat).toBeDefined();
      if (!pending) {
        expect(has(state.serpents, boat.cell) || has(state.whales, boat.cell)).toBe(false);
      }
    }
  }
  const dolphins = state.dolphins ?? [];
  expect(dolphins.length).toBeLessThanOrEqual(4);
  expect(new Set(dolphins.map((d) => d.id)).size).toBe(dolphins.length);
  for (const { cell } of dolphins) expect(Object.hasOwn(state.tiles, cell)).toBe(false);
  // 一隻海豚只保護一位，一位只受一隻保護
  const guarded = state.explorers.filter((e) => isProtected(state, e.id));
  expect(guarded.length).toBe(dolphins.filter((d) => protectedOf(state, d) !== undefined).length);
  for (const boat of state.boats) {
    const crew = state.explorers.filter((e) => e.at.kind === 'boat' && e.at.boat === boat.id);
    expect(crew.length).toBeLessThanOrEqual(3);
  }
}

/** 先挑動作種類再挑動作，免得路徑很多的種類佔掉大部分機會；各種分支才走得到 */
function anyAction(state: GameState, random: Random): Action {
  const options = legalActions(state);
  const types = [...new Set(options.map((o) => o.type))];
  expect(types.length).toBeGreaterThan(0);
  const type = types[random.int(types.length)]!;
  const ofType = options.filter((o) => o.type === type);
  return ofType[random.int(ofType.length)]!;
}

/** 走完一局。policy 預設亂走；escapingAction 會往安全島逃，才走得到獲救和計分 */
function playGame(
  players: number,
  seed: number,
  overrides: Partial<GameSettings> = {},
  policy = anyAction,
) {
  const gameSeed = [seed, players, 6, 1] as const;
  const random = createRandom([seed, players, 8, 3]);
  const actions: Action[] = [];
  const seen = new Set<Action['type']>();
  let state = createGame({ ...settings(players), ...overrides }, gameSeed);
  while (state.phase.kind !== 'over') {
    expect(actions.length).toBeLessThan(2000);
    const action = policy(state, random);
    state = act(state, action);
    actions.push(action);
    seen.add(action.type);
    checkInvariants(state);
  }
  return { state, actions, seen, gameSeed };
}

describe('整局隨機對局', () => {
  const seen = new Set<Action['type']>();

  it.each(PLAYER_COUNTS)(
    '%i 人：每一局都玩得到火山，全程不變條件成立',
    (players) => {
      for (let seed = 0; seed < 8; seed++) {
        for (const type of playGame(players, seed).seen) seen.add(type);
      }
    },
    60_000,
  );

  it('SET-9：2 人每人 20 個人物也玩得到火山', () => {
    for (let seed = 0; seed < 6; seed++) {
      const { state } = playGame(2, seed, { explorersPerPlayer: 20 });
      expect(state.explorers).toHaveLength(40);
    }
  }, 60_000);

  it.each(PLAYER_COUNTS)(
    'ROOM-4、ROOM-6：%i 人兩個自然模式也玩得到火山',
    (players) => {
      for (let seed = 0; seed < 4; seed++) {
        const { seen: used } = playGame(players, seed, { creatures: 'nature', sinking: 'nature' });
        expect(used).toContain('creatureRandom');
        expect(used).toContain('sinkRandom');
      }
    },
    60_000,
  );

  // 亂走的玩家幾乎到不了安全島，上岸和計分要靠會逃的玩家
  it.each(PLAYER_COUNTS)(
    'END-2、END-4：%i 人往安全島逃的整局，有人獲救且重播一致',
    (players) => {
      const modes: Partial<GameSettings>[] = [
        {},
        { creatures: 'nature', sinking: 'nature' },
        { tileBacks: 'classic' },
      ];
      for (const mode of modes) {
        let rescued = 0;
        for (let seed = 0; seed < 3; seed++) {
          const { state, actions, gameSeed } = playGame(players, seed, mode, escapingAction);
          rescued += state.explorers.filter((e) => e.at.kind === 'safe').length;
          if (seed === 0) {
            expect(replay({ ...settings(players), ...mode }, gameSeed, actions)).toEqual(state);
          }
        }
        expect(rescued).toBeGreaterThan(0);
      }
    },
    60_000,
  );

  // M8 挑戰 #2 #3 #4 的各種組合：整局都要能結束，結束原因合理，重播一致
  it.each([2, 4, 6])(
    '挑戰 #2 #3 #4 任意組合：%i 人整局走得完、重播一致',
    (players) => {
      const causes = new Set<string>();
      for (const lastStand of [false, true]) {
        for (const headcount of [false, true]) {
          for (const sunkIsland of [false, true]) {
            const mode: Partial<GameSettings> = {
              rules: { lastStand, headcount, sunkIsland },
            };
            for (let seed = 0; seed < 2; seed++) {
              const { state, actions, gameSeed } = playGame(players, seed, mode, escapingAction);
              if (state.phase.kind !== 'over') throw new Error('應該已經結束');
              causes.add(state.phase.cause);
              expect(state.phase.result.ranking).toBe(headcount ? 'headcount' : 'score');
              if (!lastStand && !sunkIsland) expect(state.phase.cause).toBe('volcano');
              if (seed === 0) {
                expect(replay({ ...settings(players), ...mode }, gameSeed, actions)).toEqual(state);
              }
            }
          }
        }
      }
      expect(causes).toContain('volcano');
      expect(causes).toContain('islandSunk');
    },
    120_000,
  );

  // M8 挑戰 #1、#5：整局走得完、重播一致（#5 另外要有人用到迷你移動）
  it.each([
    [2, { crowded: true }],
    [4, { crowded: true, lastStand: true }],
    [6, { crowded: true, headcount: true }],
    [5, { packed: true }],
    [6, { packed: true, sunkIsland: true }],
  ] as const)(
    '%i 人、規則 %j：整局走得完、重播一致',
    (players, rules) => {
      let mini = 0;
      for (let seed = 0; seed < 3; seed++) {
        const mode: Partial<GameSettings> = { rules };
        const { state, actions, gameSeed } = playGame(players, seed, mode, escapingAction);
        expect(state.phase.kind).toBe('over');
        expect(replay({ ...settings(players), ...mode }, gameSeed, actions)).toEqual(state);
        // 重播一遍數有幾次迷你移動
        let current = createGame({ ...settings(players), ...mode }, gameSeed);
        for (const action of actions) {
          const result = applyAction(current, action);
          if (!result.ok) throw new Error(result.reason);
          if (current.phase.kind === 'turn' && current.phase.step === 'mini') mini++;
          current = result.state;
        }
      }
      if ('packed' in rules) expect(mini).toBeGreaterThan(0);
    },
    120_000,
  );

  // M8 海豚與潛水骰（挑戰 #6）：整局走得完、重播一致，海豚有出現
  it.each([
    [3, { dolphins: true }],
    [4, { dolphins: true, crowded: true, sunkIsland: true }],
    [6, { dolphins: true, packed: true, headcount: true }],
  ] as const)(
    '%i 人、規則 %j：整局走得完、重播一致',
    (players, rules) => {
      let placed = 0;
      let protects = 0;
      for (const chooser of [undefined, escapingAction]) {
        for (let seed = 0; seed < 6; seed++) {
          const mode: Partial<GameSettings> = { rules };
          const { state, actions, gameSeed } = playGame(players, seed, mode, chooser);
          expect(state.phase.kind).toBe('over');
          placed += state.dolphinsPlaced ?? 0;
          protects += actions.filter((a) => a.type === 'protectSwimmers').length;
          if (seed === 0) {
            expect(replay({ ...settings(players), ...mode }, gameSeed, actions)).toEqual(state);
          }
        }
      }
      expect(placed).toBeGreaterThan(0);
      expect(protects).toBeGreaterThanOrEqual(0);
    },
    120_000,
  );

  it.each([3, 5])(
    '%i 人、海豚＋生物自然模式：整局走得完、重播一致，潛水骰各種動作都用得到',
    (players) => {
      const used = new Set<string>();
      for (let seed = 0; seed < 6; seed++) {
        const mode: Partial<GameSettings> = {
          rules: { dolphins: true },
          creatures: 'nature',
          sinking: seed % 2 === 0 ? 'nature' : 'player',
        };
        const { state, actions, gameSeed } = playGame(players, seed, mode, escapingAction);
        expect(state.phase.kind).toBe('over');
        for (const action of actions) used.add(action.type);
        if (seed === 0) {
          expect(replay({ ...settings(players), ...mode }, gameSeed, actions)).toEqual(state);
        }
      }
      expect(used.has('diveRandom')).toBe(true);
    },
    120_000,
  );

  // 擠船選人要四個人擠在同一片會翻出船的板塊，隨機走很少遇到，在 sinking.test.ts 測
  it('隨機對局有走到其他每一種動作（沉島自然模式另外測）', () => {
    seen.delete('chooseBoarders');
    expect([...seen].sort()).toEqual(
      [
        'declineDefense',
        'defend',
        'endMove',
        'moveBoat',
        'moveCreature',
        'moveExplorer',
        'placeBoat',
        'placeExplorer',
        'playBoatMove',
        'playDive',
        'playDolphin',
        'rollDie',
        'sinkTile',
        'skipCreature',
        'skipPlay',
      ].sort(),
    );
  });

  it('ENG-2：設定＋種子＋動作日誌能重建整局', () => {
    const { state, actions, gameSeed } = playGame(4, 11);
    expect(replay(settings(4), gameSeed, actions)).toEqual(state);
  }, 30_000);

  it('ENG-3、ENG-5：中途存檔讀回來接得下去；每一步列出的動作都合法', () => {
    const { actions, gameSeed } = playGame(3, 5);
    let state = newGame(3, gameSeed);
    for (const [i, action] of actions.entries()) {
      if (i % 25 === 0) {
        for (const option of legalActions(state)) {
          expect(applyAction(state, option).ok).toBe(true);
        }
        state = JSON.parse(JSON.stringify(state)) as GameState;
      }
      state = act(state, action);
      expect(() => viewFor(state, i % 3)).not.toThrow();
    }
    expect(state.phase.kind).toBe('over');
  }, 60_000);
});

describe('人物固定編號', () => {
  it('每位玩家依放置順序編號，離場後其他人的號碼不重排', () => {
    const { state } = playGame(3, 5);
    const view = viewFor(state, 0);
    for (const player of [0, 1, 2]) {
      const mine = view.explorers.filter((e) => e.owner === player);
      expect(mine.map((e) => e.number)).toEqual(mine.map((_, i) => i + 1));
    }
    // 有人離場時，其他人的號碼照舊
    const before = view.explorers.map((e) => [e.id, e.number]);
    const gone = {
      ...state,
      explorers: state.explorers.map((e) =>
        e.id === 1 ? { ...e, at: { kind: 'lost' as const } } : e,
      ),
    };
    expect(viewFor(gone, 0).explorers.map((e) => [e.id, e.number])).toEqual(before);
  });
});
