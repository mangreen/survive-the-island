/** 潛水骰與海豚移動（挑戰 #6，ADR-0011 D2–D4、D7–D8、D10、D11；M8-4b）。 */
import { describe, expect, it } from 'vitest';
import { neighbors } from './board';
import { applyAction, legalActions } from './game';
import { divePieces } from './dive';
import { createRandom } from './random';
import { act, scenario, type Scenario } from './testing';
import type {
  Action,
  Dolphin,
  DiveFace,
  DiveReach,
  ExplorerAt,
  GameEvent,
  GameState,
  GameSettings,
} from './types';

// A 是島旁的海格；B、C 鄰接 A（B、C 彼此不相鄰）；FAR 離 A 很遠
const A = '-8,0';
const B = '-9,-1';
const C = '-9,1';
const FAR = '10,0';

const inSea = (cell: string): ExplorerAt => ({ kind: 'sea', cell });
const aboard = (boat: number): ExplorerAt => ({ kind: 'boat', boat });

function withDolphins(
  setup: Scenario,
  dolphins: readonly Omit<Dolphin, 'id'>[],
  creatures?: GameSettings['creatures'],
): GameState {
  const state = scenario(setup);
  return {
    ...state,
    settings: { ...state.settings, rules: { dolphins: true }, ...(creatures && { creatures }) },
    dolphins: dolphins.map((dolphin, id) => ({ id, ...dolphin })),
    dolphinsPlaced: dolphins.length,
  };
}

/** 直接停在潛水骰擲完的那一步 */
const diving = (state: GameState, face: DiveFace, reach: DiveReach): GameState => ({
  ...state,
  phase: { kind: 'turn', player: 0, step: 'dive', face, reach, movesLeft: 0, spent: [] },
});

const moves = (state: GameState) =>
  legalActions(state).filter(
    (a): a is Extract<Action, { type: 'diveMove' }> => a.type === 'diveMove',
  );
const at = (state: GameState, id: number) => state.explorers[id]!.at;
const nextTurn = (state: GameState) =>
  state.phase.kind === 'turn' && state.phase.step !== 'dive' && state.phase.player === 1;

describe('擲潛水骰', () => {
  it('開海豚時「擲骰」是潛水骰：兩顆骰的結果公開，6 種第一顆、4 種第二顆都擲得到', () => {
    const faces = new Set<string>();
    const reaches = new Set<string | number>();
    for (let seed = 1; seed <= 80; seed++) {
      const base = withDolphins(
        {
          explorers: [[0, inSea(A)]],
          serpents: [B],
          sharks: [C],
          whales: [FAR],
          boats: ['8,0'],
        },
        [{ cell: A }],
      );
      const rolled = act(
        { ...base, rng: createRandom([seed, 5, 6, 7]).state() },
        { type: 'endMove', player: 0 },
      );
      const sinkState = act(rolled, { type: 'sinkTile', player: 0, cell: legalSink(rolled) });
      const result = applyAction(sinkState, { type: 'rollDie', player: 0 });
      if (!result.ok) throw new Error(result.reason);
      const event = result.events.find(
        (e): e is Extract<GameEvent, { type: 'diveRolled' }> => e.type === 'diveRolled',
      );
      expect(event).toBeDefined();
      faces.add(event!.face);
      reaches.add(event!.reach);
      expect(result.events.some((e) => e.type === 'dieRolled')).toBe(false);
    }
    expect([...faces].sort()).toEqual(['boat', 'dolphin', 'serpent', 'shark', 'starfish', 'whale']);
    expect([...reaches].map(String).sort()).toEqual(['1', '2', '3', 'dive']);
  });

  it('開發者模式：指定骰面時照指定的擲（沒指定的那顆照常隨機）', () => {
    const base = withDolphins(
      { explorers: [[0, inSea(A)]], serpents: [B], sharks: [C], whales: [FAR], boats: ['8,0'] },
      [{ cell: A }],
    );
    let state = act(base, { type: 'endMove', player: 0 });
    state = act(state, { type: 'sinkTile', player: 0, cell: legalSink(state) });
    const result = applyAction(state, {
      type: 'rollDie',
      player: 0,
      force: { face: 'starfish', reach: 'dive' },
    });
    if (!result.ok) throw new Error(result.reason);
    expect(result.events.find((e) => e.type === 'diveRolled')).toMatchObject({
      face: 'starfish',
      reach: 'dive',
    });
    expect(result.state.phase).toMatchObject({ step: 'dive', face: 'starfish', reach: 'dive' });
    const half = applyAction(state, { type: 'rollDie', player: 0, force: { face: 'shark' } });
    if (!half.ok) throw new Error(half.reason);
    expect(half.events.find((e) => e.type === 'diveRolled')).toMatchObject({ face: 'shark' });
  });

  it('沒開海豚時還是原本的生物骰', () => {
    const base = scenario({ explorers: [[0, inSea(A)]], sharks: [B] });
    let state = act(base, { type: 'endMove', player: 0 });
    state = act(state, { type: 'sinkTile', player: 0, cell: legalSink(state) });
    const result = applyAction(state, { type: 'rollDie', player: 0 });
    if (!result.ok) throw new Error(result.reason);
    expect(result.events.some((e) => e.type === 'dieRolled')).toBe(true);
    expect(result.events.some((e) => e.type === 'diveRolled')).toBe(false);
  });
});

function legalSink(state: GameState): string {
  const sink = legalActions(state).find((a) => a.type === 'sinkTile');
  if (sink?.type !== 'sinkTile') throw new Error('沒有能拆的板塊');
  return sink.cell;
}

describe('D2 D11 能動的棋子', () => {
  it('海豚面但場上沒有海豚：沒有動作可選時直接換人（擲骰時就略過）', () => {
    const state = withDolphins({ explorers: [[1, inSea(A)]] }, []);
    // 擲骰時沒有棋子能動就不會進到 dive 步驟：直接用引擎的判斷驗證
    const next = diving(state, 'dolphin', 1);
    expect(legalActions(next).filter((a) => a.type === 'diveMove')).toEqual([]);
  });

  it('船面只能動空船：載人的船不能動', () => {
    const state = diving(
      withDolphins({ explorers: [[1, aboard(0)]], boats: [A, C] }, []),
      'boat',
      2,
    );
    const ids = new Set(moves(state).map((m) => m.piece.id));
    expect(ids).toEqual(new Set([1]));
    const wrong = applyAction(state, {
      type: 'diveMove',
      player: 0,
      piece: { kind: 'boat', id: 0 },
      path: [B],
    });
    expect(wrong).toEqual({ ok: false, reason: 'bad-dive-piece' });
  });

  it('生物面只能動那一種；海星任選（有什麼動什麼）', () => {
    const base = withDolphins(
      { explorers: [[1, inSea(FAR)]], serpents: [B], sharks: [C], boats: ['8,0'] },
      [{ cell: FAR }],
    );
    const kinds = (face: DiveFace) =>
      new Set(moves(diving(base, face, 1)).map((m) => m.piece.kind));
    expect(kinds('serpent')).toEqual(new Set(['serpent']));
    expect(kinds('shark')).toEqual(new Set(['shark']));
    expect(kinds('whale')).toEqual(new Set());
    expect(kinds('starfish')).toEqual(new Set(['serpent', 'shark', 'dolphin', 'boat']));
  });
});

describe('海星任選也含烏賊（12-21 使用者回報：擲出海星卻選不到烏賊）', () => {
  const base = withDolphins({ explorers: [[1, inSea(FAR)]], sharks: [C], squids: [B] }, [
    { cell: FAR },
  ]);
  const kinds = (state: GameState, face: DiveFace) =>
    new Set(moves(diving(state, face, 1)).map((m) => m.piece.kind));

  it('場上有烏賊：海星可以選烏賊；場上沒有烏賊就沒有這個選項', () => {
    expect(kinds(base, 'starfish').has('squid')).toBe(true);
    expect(kinds({ ...base, squids: [] }, 'starfish').has('squid')).toBe(false);
  });

  it('自然模式也一樣：海星由電腦從場上的生物（含烏賊）挑一種', () => {
    const nature = { ...base, settings: { ...base.settings, creatures: 'nature' as const } };
    const state = diving(nature, 'starfish', 1);
    const pieces = divePieces(state, 'starfish');
    expect(pieces.some((p) => p.kind === 'squid')).toBe(true);
    expect(pieces.some((p) => p.kind === 'dolphin' || p.kind === 'boat')).toBe(false);
  });
});

describe('D3 生物走第二顆骰的格數', () => {
  it('數字：最多走那麼多格，每個走法都不超過', () => {
    for (const reach of [1, 2, 3] as const) {
      const state = diving(
        withDolphins({ explorers: [[1, inSea(FAR)]], serpents: [B] }, []),
        'serpent',
        reach,
      );
      const lengths = moves(state).map((m) => m.path.length);
      expect(Math.max(...lengths)).toBe(reach);
    }
  });

  it('碰到可攻擊的目標就停下攻擊，防禦詢問照舊', () => {
    const state = diving(withDolphins({ explorers: [[1, inSea(A)]], sharks: [B] }, []), 'shark', 3);
    const toTarget = moves(state).filter((m) => m.path.includes(A));
    // 走到 A 就停下，後面不能再走
    expect(toTarget.every((m) => m.path.at(-1) === A)).toBe(true);
    const asked = act(state, {
      type: 'diveMove',
      player: 0,
      piece: { kind: 'shark', id: 0 },
      path: [A],
    });
    expect(asked.phase).toMatchObject({ step: 'defend', die: 'shark', ask: [1] });
    const done = act(asked, { type: 'declineDefense', player: 1 });
    expect(at(done, 0)).toEqual({ kind: 'lost' });
    expect(nextTurn(done)).toBe(true);
  });

  it('受海豚保護的泳者不算目標：鯊魚走過去不用停，也吃不到', () => {
    const state = diving(
      withDolphins({ explorers: [[1, inSea(A)]], sharks: [B] }, [{ cell: A, protects: 0 }]),
      'shark',
      2,
    );
    const done = act(state, {
      type: 'diveMove',
      player: 0,
      piece: { kind: 'shark', id: 0 },
      path: [A],
    });
    expect(at(done, 0)).toEqual(inSea(A));
    expect(nextTurn(done)).toBe(true);
  });
});

describe('D4 潛水（D）', () => {
  const state = () =>
    diving(
      withDolphins(
        {
          explorers: [
            [1, inSea(A)],
            [2, aboard(0)],
          ],
          boats: [C],
          whales: [B],
          sharks: [FAR],
        },
        [{ cell: '8,0' }],
      ),
      'whale',
      'dive',
    );

  /** 這個局面裡一個真正空著的海格 */
  const free = () => moves(state())[0]!.path[0]!;

  it('目的地只有一格，不能有人物、船，也不能有任何海洋生物（使用者 12-27）', () => {
    const cells = moves(state()).map((m) => m.path);
    expect(cells.length).toBeGreaterThan(0);
    expect(cells.every((path) => path.length === 1)).toBe(true);
    const ends = new Set(cells.map((p) => p[0]));
    expect(ends.has(A)).toBe(false); // 泳者
    expect(ends.has(C)).toBe(false); // 船
    expect(ends.has(FAR)).toBe(false); // 鯊魚
    expect(ends.has('8,0')).toBe(false); // 海豚
    expect(ends.has(B)).toBe(false); // 自己現在的格子
  });

  it('移過去之後換下一位', () => {
    const target = free();
    const done = act(state(), {
      type: 'diveMove',
      player: 0,
      piece: { kind: 'whale', id: 0 },
      path: [target],
    });
    expect(done.whales[0]!.cell).toBe(target);
    expect(nextTurn(done)).toBe(true);
  });

  it('D 的生物移動帶「潛入再浮出」記號（演出用）；一般距離的移動沒有', () => {
    const result = applyAction(state(), {
      type: 'diveMove',
      player: 0,
      piece: { kind: 'whale', id: 0 },
      path: [free()],
    });
    if (!result.ok) throw new Error(result.reason);
    expect(result.events.find((e) => e.type === 'creatureMoved')).toMatchObject({ plunge: true });
    const plain = diving({ ...state(), whales: [{ id: 0, cell: B }] } as GameState, 'whale', 2);
    const step = moves(plain)[0]!;
    const walked = applyAction(plain, step);
    if (!walked.ok) throw new Error(walked.reason);
    for (const e of walked.events) {
      if (e.type === 'creatureMoved') expect(e.plunge).toBeUndefined();
    }
  });

  it('不合法的目的地被拒絕', () => {
    const base = state();
    const move = (path: string[]): Action => ({
      type: 'diveMove',
      player: 0,
      piece: { kind: 'whale', id: 0 },
      path,
    });
    expect(applyAction(base, move([A]))).toEqual({ ok: false, reason: 'space-blocked' });
    expect(applyAction(base, move([FAR]))).toEqual({ ok: false, reason: 'space-blocked' });
    expect(applyAction(base, move([FAR, '10,2']))).toEqual({ ok: false, reason: 'bad-path' });
    expect(applyAction(base, move(['-6,0']))).toMatchObject({ ok: false });
  });

  it('空船也能漂：不能漂到有人或有船的格子', () => {
    const boats = diving(
      withDolphins({ explorers: [[1, inSea(A)]], boats: ['8,0', C] }, []),
      'boat',
      'dive',
    );
    const ends = new Set(moves(boats).map((m) => m.path[0]));
    expect(ends.has(A)).toBe(false);
    expect(ends.has(C)).toBe(false);
    expect(ends.has(FAR)).toBe(true);
  });
});

describe('海豚移動（D5、D7、D8、D9）', () => {
  it('停在有 1 位沒受保護泳者的格子：自動保護', () => {
    const state = diving(
      withDolphins({ explorers: [[1, inSea(A)]] }, [{ cell: '-10,0' }]),
      'dolphin',
      2,
    );
    const toA = moves(state).filter((m) => m.path.at(-1) === A);
    expect(toA).toHaveLength(1);
    const done = act(state, toA[0]!);
    expect(done.dolphins).toEqual([{ id: 0, cell: A, protects: 0 }]);
  });

  it('D 移動海豚帶「潛入再浮出」記號（演出用）；走格數的移動沒有，而且每格一個事件', () => {
    const dive = diving(withDolphins({ explorers: [] }, [{ cell: '-10,0' }]), 'dolphin', 'dive');
    const far = moves(dive)[0]!;
    const jumped = applyAction(dive, far);
    if (!jumped.ok) throw new Error(jumped.reason);
    const events = jumped.events.filter((e) => e.type === 'dolphinMoved');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ plunge: true });
    const walk = diving(withDolphins({ explorers: [] }, [{ cell: '-10,0' }]), 'dolphin', 3);
    const two = moves(walk).find((m) => m.path.length === 2)!;
    const walked = applyAction(walk, two);
    if (!walked.ok) throw new Error(walked.reason);
    const steps = walked.events.filter((e) => e.type === 'dolphinMoved');
    expect(steps).toHaveLength(2);
    for (const e of steps) expect('plunge' in e).toBe(false);
  });

  it('D5：停在有 2 位以上的格子：移動的人選誰受保護（對手的也可以）', () => {
    const state = diving(
      withDolphins(
        {
          explorers: [
            [1, inSea(A)],
            [2, inSea(A)],
          ],
        },
        [{ cell: '-10,0' }],
      ),
      'dolphin',
      1,
    );
    const toA = moves(state).filter((m) => m.path.at(-1) === A);
    expect(toA.map((m) => m.protect).sort()).toEqual([0, 1]);
    const bare = { ...toA[0]! };
    delete bare.protect;
    const noChoice = applyAction(state, bare);
    expect(noChoice).toEqual({ ok: false, reason: 'bad-protection' });
    const done = act(
      state,
      toA.find((m) => m.protect === 1)!,
    );
    expect(done.dolphins![0]!.protects).toBe(1);
  });

  it('D8：只看終點，路過有泳者的格子不保護', () => {
    const state = diving(
      withDolphins({ explorers: [[1, inSea(A)]] }, [{ cell: '-10,0' }]),
      'dolphin',
      2,
    );
    const through: Action = {
      type: 'diveMove',
      player: 0,
      piece: { kind: 'dolphin', id: 0 },
      path: [A, C],
    };
    const done = act(state, through);
    expect(done.dolphins![0]!.cell).toBe(C);
    expect(done.dolphins![0]!.protects).toBeUndefined();
  });

  it('D7：被移走時，原本保護的泳者和海蛇同格就被吃掉', () => {
    const state = diving(
      withDolphins({ explorers: [[1, inSea(A)]], serpents: [A] }, [{ cell: A, protects: 0 }]),
      'dolphin',
      1,
    );
    const away = moves(state)[0]!;
    const done = act(state, away);
    expect(at(done, 0)).toEqual({ kind: 'lost' });
  });

  it('D7：同格沒有攻擊的生物，被移走只是失去保護', () => {
    const state = diving(
      withDolphins({ explorers: [[1, inSea(A)]] }, [{ cell: A, protects: 0 }]),
      'dolphin',
      1,
    );
    const done = act(state, moves(state)[0]!);
    expect(at(done, 0)).toEqual(inSea(A));
  });

  it('同格有別的泳者時，可以不動、改讓海豚保護另一位；原本的那位沒人罩（鯊魚在就被吃）', () => {
    const state = diving(
      withDolphins(
        {
          explorers: [
            [1, inSea(A)],
            [2, inSea(A)],
          ],
          sharks: [A],
        },
        [{ cell: A, protects: 0 }],
      ),
      'dolphin',
      3,
    );
    // 受保護才能和鯊魚同格；另一位 1 是後來才到的（直接擺出盤面），所以現在沒人保護他
    const switchTo = legalActions(state).filter((a) => a.type === 'diveSwitch');
    expect(switchTo).toEqual([{ type: 'diveSwitch', player: 0, dolphin: 0, swimmer: 1 }]);
    const done = act(state, switchTo[0]!);
    expect(at(done, 0)).toEqual({ kind: 'lost' });
    expect(done.dolphins![0]!.protects).toBe(1);
    expect(nextTurn(done)).toBe(true);
  });

  it('沒受保護的泳者所在格沒有生物時，換保護兩位都沒事', () => {
    const state = diving(
      withDolphins(
        {
          explorers: [
            [1, inSea(A)],
            [2, inSea(A)],
          ],
        },
        [{ cell: A, protects: 0 }],
      ),
      'dolphin',
      1,
    );
    const done = act(state, { type: 'diveSwitch', player: 0, dolphin: 0, swimmer: 1 });
    expect(at(done, 0)).toEqual(inSea(A));
    expect(at(done, 1)).toEqual(inSea(A));
  });

  it('可以不動', () => {
    const state = diving(withDolphins({ explorers: [[1, inSea(A)]] }, [{ cell: A }]), 'dolphin', 1);
    const done = act(state, { type: 'skipDive', player: 0 });
    expect(done.dolphins).toEqual(state.dolphins);
    expect(nextTurn(done)).toBe(true);
  });
});

describe('D10 自然模式：電腦只動生物面和海星', () => {
  const nature = (face: DiveFace) =>
    diving(
      withDolphins(
        { explorers: [[1, inSea(FAR)]], sharks: [B], boats: ['8,0'] },
        [{ cell: '-10,0' }],
        'nature',
      ),
      face,
      2,
    );

  it('生物面與海星：只有「讓電腦移動」，玩家不能自己動', () => {
    for (const face of ['shark', 'starfish'] as const) {
      expect(legalActions(nature(face))).toEqual([{ type: 'diveRandom', player: 0 }]);
    }
    const rejected = applyAction(nature('shark'), {
      type: 'diveMove',
      player: 0,
      piece: { kind: 'shark', id: 0 },
      path: [A],
    });
    expect(rejected).toEqual({ ok: false, reason: 'wrong-creature-mode' });
  });

  it('電腦動完就換人，而且只動生物', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const state = { ...nature('starfish'), rng: createRandom([seed, 1, 2, 3]).state() };
      const done = act(state, { type: 'diveRandom', player: 0 });
      expect(nextTurn(done)).toBe(true);
      expect(done.dolphins).toEqual(state.dolphins);
      expect(done.boats).toEqual(state.boats);
    }
  });

  it('海豚面與空船面：仍由擲骰的玩家決定', () => {
    expect(moves(nature('dolphin')).length).toBeGreaterThan(0);
    expect(moves(nature('boat')).length).toBeGreaterThan(0);
    expect(legalActions(nature('dolphin')).some((a) => a.type === 'diveRandom')).toBe(false);
  });

  it('玩家模式不能用「讓電腦移動」', () => {
    const state = diving(
      withDolphins({ explorers: [[1, inSea(FAR)]], sharks: [B] }, []),
      'shark',
      1,
    );
    expect(applyAction(state, { type: 'diveRandom', player: 0 })).toEqual({
      ok: false,
      reason: 'wrong-creature-mode',
    });
  });
});

describe('其他', () => {
  it('只有當回合玩家、只在潛水步驟能動', () => {
    const state = diving(withDolphins({ explorers: [[1, inSea(A)]], sharks: [B] }, []), 'shark', 1);
    const move: Action = {
      type: 'diveMove',
      player: 1,
      piece: { kind: 'shark', id: 0 },
      path: [A],
    };
    expect(applyAction(state, move)).toEqual({ ok: false, reason: 'not-your-turn' });
    const idle = { ...state, phase: { ...state.phase, step: 'roll' } } as GameState;
    expect(applyAction(idle, { ...move, player: 0 })).toEqual({ ok: false, reason: 'wrong-phase' });
  });

  it('鄰格計算沒錯：A 鄰接 B 和 C', () => {
    expect(neighbors(A)).toEqual(expect.arrayContaining([B, C]));
  });
});
