import { describe, expect, it } from 'vitest';
import { createRandom } from '../random';
import { applyIslandAction, createIslandGame, islandLegalActions } from './game';
import { startTurn } from './turn';
import type {
  AdventurerAt,
  IslandAction,
  IslandAdventurer,
  IslandCreaturePiece,
  IslandState,
} from './types';

interface Scene {
  adventurers?: { owner: number; at: AdventurerAt }[];
  rafts?: string[];
  /** 場上的生物（預設只有開局的 5 隻海蛇） */
  creatures?: { kind: 'serpent' | 'shark' | 'kaiju'; cell: string }[];
  /** 已沉的板塊格（變成水格） */
  sunk?: string[];
  volcanoes?: string[];
  /** 預設多放一個玩家 0 的冒險者在遠處（沒人可救的玩家不能移動，ISL-T3）；測試 ISL-T3 時設 false */
  filler?: boolean;
}

/** 直接擺出一個局面：3 人局、輪到玩家 0 的行動階段 */
function scene(spec: Scene): IslandState {
  const base = createIslandGame({ playerCount: 3 }, [1, 2, 3, 4]);
  const tiles = { ...base.tiles };
  for (const cell of [...(spec.sunk ?? []), ...(spec.volcanoes ?? [])]) delete tiles[cell];
  const given = [
    ...(spec.adventurers ?? []),
    ...(spec.filler === false
      ? []
      : [{ owner: 0, at: { kind: 'tile', cell: '6,0' } as AdventurerAt }]),
  ];
  const adventurers: IslandAdventurer[] = given.map((a, id) => ({
    id,
    owner: a.owner,
    color: a.owner,
    value: 3,
    at: a.at,
  }));
  const serpents = base.creatures.filter((c) => !spec.creatures || c.kind === 'serpent');
  const extra: IslandCreaturePiece[] = (spec.creatures ?? []).map((c, i) => ({
    id: 100 + i,
    kind: c.kind,
    cell: c.cell,
  }));
  const state: IslandState = {
    ...base,
    tiles,
    volcanoes: spec.volcanoes ?? [],
    adventurers,
    rafts: (spec.rafts ?? []).map((cell, id) => ({ id, cell })),
    creatures: [...(spec.creatures ? [] : serpents), ...extra],
    supply: base.supply.map(() => []),
    raftsToPlace: base.raftsToPlace.map(() => 0),
    turnCount: 1,
  };
  return { ...state, phase: startTurn(state, 0) };
}

const ok = (state: IslandState, action: IslandAction): IslandState => {
  const result = applyIslandAction(state, action);
  if (!result.ok) throw new Error(`動作不合法：${result.reason}`);
  return result.state;
};
const fail = (state: IslandState, action: IslandAction) => {
  const result = applyIslandAction(state, action);
  if (result.ok) throw new Error('應該被拒絕');
  return result.reason;
};
const walk = (adventurer: number, cell: string): IslandAction => ({
  type: 'moveAdventurer',
  player: 0,
  adventurer,
  to: { kind: 'cell', cell },
});
const tile = (cell: string): AdventurerAt => ({ kind: 'tile', cell });
const sea = (cell: string): AdventurerAt => ({ kind: 'sea', cell });
const phaseOf = (state: IslandState) => {
  if (state.phase.kind !== 'turn') throw new Error('不是回合');
  return state.phase;
};

describe('Island 2024 冒險者移動（ISL-M1～M4）', () => {
  it('ISL-M1 步行：板塊到相鄰板塊，不算游泳；每步用掉 1 次移動，一回合 3 步', () => {
    let state = scene({ adventurers: [{ owner: 0, at: tile('2,0') }] });
    expect(phaseOf(state)).toMatchObject({ step: 'action', movesLeft: 3, swum: [] });
    state = ok(state, walk(0, '4,0'));
    state = ok(state, walk(0, '2,0'));
    state = ok(state, walk(0, '4,0'));
    expect(phaseOf(state)).toMatchObject({ movesLeft: 0, swum: [] });
    expect(state.adventurers[0]!.at).toEqual(tile('4,0'));
    expect(fail(state, walk(0, '2,0'))).toBe('no-moves-left');
  });

  it('ISL-M3 游泳：下水、游泳都算游泳，每個冒險者每回合只能游一次；步行不受限', () => {
    let state = scene({ adventurers: [{ owner: 0, at: tile('1,-3') }] });
    state = ok(state, walk(0, '0,-4'));
    expect(state.adventurers[0]!.at).toEqual(sea('0,-4'));
    expect(phaseOf(state).swum).toEqual([0]);
    expect(fail(state, walk(0, '-2,-4'))).toBe('already-swum');
    expect(fail(state, walk(0, '1,-3'))).toBe('already-swum');
  });

  it('ISL-M3 規則書範例：游上板塊後，再步行走上相鄰的筏（共 2 步）', () => {
    let state = scene({
      adventurers: [{ owner: 0, at: sea('0,-4') }],
      rafts: ['2,-4'],
    });
    state = ok(state, walk(0, '1,-3'));
    expect(state.adventurers[0]!.at).toEqual(tile('1,-3'));
    state = ok(state, walk(0, '2,-4'));
    expect(state.adventurers[0]!.at).toEqual({ kind: 'raft', raft: 0 });
    expect(phaseOf(state)).toMatchObject({ movesLeft: 1, swum: [0] });
  });

  it('ISL-M4 進有空位的筏的格子會自動上筏；筏滿了就只能當泳者（若安全）', () => {
    let state = scene({
      adventurers: [
        { owner: 0, at: tile('1,-3') },
        { owner: 1, at: { kind: 'raft', raft: 0 } },
        { owner: 1, at: { kind: 'raft', raft: 0 } },
        { owner: 2, at: { kind: 'raft', raft: 0 } },
      ],
      rafts: ['0,-4'],
    });
    expect(state.adventurers[0]!.at).toEqual(tile('1,-3'));
    state = ok(state, walk(0, '0,-4'));
    expect(state.adventurers[0]!.at).toEqual(sea('0,-4'));
    const free = scene({ adventurers: [{ owner: 0, at: tile('1,-3') }], rafts: ['0,-4'] });
    expect(ok(free, walk(0, '0,-4')).adventurers[0]!.at).toEqual({ kind: 'raft', raft: 0 });
    expect(phaseOf(ok(free, walk(0, '0,-4'))).swum).toEqual([]);
  });

  it('筏上的人可以步行到相鄰板塊、相鄰的筏（有空位）；跳到沒有筏的水格算游泳', () => {
    const base = scene({
      adventurers: [{ owner: 0, at: { kind: 'raft', raft: 0 } }],
      rafts: ['0,-4', '2,-4'],
    });
    const toTile = ok(base, walk(0, '1,-3'));
    expect(toTile.adventurers[0]!.at).toEqual(tile('1,-3'));
    expect(phaseOf(toTile).swum).toEqual([]);
    const swim = ok(base, walk(0, '-2,-4'));
    expect(swim.adventurers[0]!.at).toEqual(sea('-2,-4'));
    expect(phaseOf(swim).swum).toEqual([0]);
  });

  it('只能移動自己的冒險者、相鄰的一格、不能進火山或怪獸的格子', () => {
    const base = scene({
      adventurers: [
        { owner: 0, at: tile('2,0') },
        { owner: 1, at: tile('-2,0') },
      ],
      volcanoes: ['4,0'],
      creatures: [{ kind: 'kaiju', cell: '1,1' }],
    });
    expect(fail(base, walk(1, '-4,0'))).toBe('not-your-adventurer');
    expect(fail(base, walk(0, '6,0'))).toBe('not-adjacent');
    expect(fail(base, walk(0, '4,0'))).toBe('blocked');
    expect(fail(base, walk(0, '1,1'))).toBe('blocked');
    expect(fail(base, walk(9, '4,0'))).toBe('unknown-adventurer');
    expect(applyIslandAction(base, { ...walk(0, '2,0'), player: 1 })).toEqual({
      ok: false,
      reason: 'not-your-turn',
    });
  });

  it('Q14（暫訂）禁止自殺移動：不能走進海蛇的格子、泳者不能進鯊魚的格子；上筏就能進鯊魚的格子', () => {
    const base = scene({
      adventurers: [{ owner: 0, at: tile('1,-3') }],
      creatures: [
        { kind: 'serpent', cell: '0,-4' },
        { kind: 'shark', cell: '2,-4' },
      ],
    });
    expect(fail(base, walk(0, '0,-4'))).toBe('unsafe');
    expect(fail(base, walk(0, '2,-4'))).toBe('unsafe');
    const withRaft = scene({
      adventurers: [{ owner: 0, at: tile('1,-3') }],
      rafts: ['2,-4'],
      creatures: [{ kind: 'shark', cell: '2,-4' }],
    });
    expect(ok(withRaft, walk(0, '2,-4')).adventurers[0]!.at).toEqual({ kind: 'raft', raft: 0 });
  });

  it('ISL-M8 從登陸格（泳者或筏上）花 1 步上島就獲救；不在登陸格不行（緊鄰登陸格的水格也不行）', () => {
    const base = scene({
      adventurers: [
        { owner: 0, at: { kind: 'raft', raft: 0 } },
        { owner: 0, at: sea('-10,-6') },
        { owner: 0, at: tile('2,0') },
      ],
      rafts: ['-10,-6'],
    });
    const rescue = (adventurer: number, island: number): IslandAction => ({
      type: 'moveAdventurer',
      player: 0,
      adventurer,
      to: { kind: 'rescue', island },
    });
    const walked = ok(base, rescue(0, 0));
    expect(walked.adventurers[0]!.at).toEqual({ kind: 'rescued', island: 0 });
    expect(phaseOf(walked).swum).toEqual([]);
    const swum = ok(base, rescue(1, 0));
    expect(swum.adventurers[1]!.at).toEqual({ kind: 'rescued', island: 0 });
    expect(phaseOf(swum).swum).toEqual([1]);
    expect(fail(base, rescue(0, 3))).toBe('not-adjacent');
    expect(fail(base, rescue(2, 0))).toBe('not-adjacent');
    // 登陸格旁邊的普通水格不能直接上島
    const beside = scene({ adventurers: [{ owner: 0, at: sea('-9,-5') }] });
    expect(fail(beside, rescue(0, 0))).toBe('not-adjacent');
    // 獲救後不能再動
    expect(fail(walked, walk(0, '-10,-6'))).toBe('adventurer-gone');
  });
});

describe('Island 2024 筏（ISL-M5、M6）', () => {
  const moveRaft = (raft: number, cell: string, player = 0): IslandAction => ({
    type: 'moveRaft',
    player,
    raft,
    cell,
  });

  it('ISL-M5 空筏任何人都能動；筏帶著乘客一起走；每步 1 格、不能進板塊或有別的筏的格子', () => {
    let state = scene({
      adventurers: [{ owner: 2, at: { kind: 'raft', raft: 1 } }],
      rafts: ['0,-4', '4,-4', '-2,-4'],
    });
    expect(fail(state, moveRaft(0, '1,-3'))).toBe('blocked');
    expect(fail(state, moveRaft(0, '-2,-4'))).toBe('blocked');
    expect(fail(state, moveRaft(0, '4,-6'))).toBe('not-adjacent');
    state = ok(state, moveRaft(0, '2,-4'));
    expect(state.rafts[0]!.cell).toBe('2,-4');
    expect(phaseOf(state).movesLeft).toBe(2);
    expect(fail(state, moveRaft(9, '2,-4'))).toBe('unknown-raft');
    // 乘客是別人的、自己不在筏上：不能動
    expect(fail(state, moveRaft(1, '5,-5'))).toBe('not-controller');
  });

  it('ISL-M6 控制筏：人數不少於任何對手；平手雙方都能動', () => {
    const lead = scene({
      adventurers: [
        { owner: 0, at: { kind: 'raft', raft: 0 } },
        { owner: 0, at: { kind: 'raft', raft: 0 } },
        { owner: 1, at: { kind: 'raft', raft: 0 } },
      ],
      rafts: ['0,-4'],
    });
    expect(ok(lead, moveRaft(0, '2,-4')).rafts[0]!.cell).toBe('2,-4');
    const behind = { ...lead, phase: { ...lead.phase, player: 1 } as IslandState['phase'] };
    expect(fail(behind, moveRaft(0, '2,-4', 1))).toBe('not-controller');
    const tie = scene({
      adventurers: [
        { owner: 0, at: { kind: 'raft', raft: 0 } },
        { owner: 1, at: { kind: 'raft', raft: 0 } },
      ],
      rafts: ['0,-4'],
    });
    expect(ok(tie, moveRaft(0, '2,-4')).rafts[0]!.cell).toBe('2,-4');
    const tieB = { ...tie, phase: { ...tie.phase, player: 1 } as IslandState['phase'] };
    expect(ok(tieB, moveRaft(0, '2,-4', 1)).rafts[0]!.cell).toBe('2,-4');
  });

  it('ISL-M4 筏停下的格子有泳者：有空位就全部自動上筏', () => {
    const state = ok(
      scene({
        adventurers: [
          { owner: 1, at: sea('2,-4') },
          { owner: 2, at: sea('2,-4') },
        ],
        rafts: ['0,-4'],
      }),
      moveRaft(0, '2,-4'),
    );
    expect(state.adventurers.slice(0, 2).map((a) => a.at)).toEqual([
      { kind: 'raft', raft: 0 },
      { kind: 'raft', raft: 0 },
    ]);
    expect(phaseOf(state).step).toBe('action');
  });

  it('ISL-M4 泳者比空位多：停下來由當前回合玩家選誰上筏，選完回到行動階段', () => {
    let state = ok(
      scene({
        adventurers: [
          { owner: 0, at: { kind: 'raft', raft: 0 } },
          { owner: 1, at: sea('2,-4') },
          { owner: 2, at: sea('2,-4') },
          { owner: 1, at: sea('2,-4') },
        ],
        rafts: ['0,-4'],
      }),
      moveRaft(0, '2,-4'),
    );
    expect(phaseOf(state)).toMatchObject({
      step: 'board',
      slots: 2,
      candidates: [1, 2, 3],
      movesLeft: 2,
    });
    expect(islandLegalActions(state)).toHaveLength(3);
    const choose = (adventurers: number[], player = 0): IslandAction => ({
      type: 'chooseBoarders',
      player,
      adventurers,
    });
    expect(fail(state, choose([1]))).toBe('bad-boarders');
    expect(fail(state, choose([1, 1]))).toBe('bad-boarders');
    expect(fail(state, choose([1, 0]))).toBe('bad-boarders');
    expect(fail(state, choose([1, 2], 1))).toBe('not-your-turn');
    expect(fail(state, walk(0, '1,-3'))).toBe('wrong-phase');
    state = ok(state, choose([1, 3]));
    expect(state.adventurers.slice(0, 4).map((a) => a.at.kind)).toEqual([
      'raft',
      'raft',
      'sea',
      'raft',
    ]);
    expect(phaseOf(state)).toMatchObject({ step: 'action', movesLeft: 2 });
  });

  it('Q14（暫訂）有人的筏不能開進海蛇的格子；空筏開進去會被吃掉；怪獸的格子都不能進', () => {
    const crewed = scene({
      adventurers: [{ owner: 0, at: { kind: 'raft', raft: 0 } }],
      rafts: ['0,-4'],
      creatures: [{ kind: 'serpent', cell: '2,-4' }],
    });
    expect(fail(crewed, moveRaft(0, '2,-4'))).toBe('unsafe');
    const empty = ok({ ...crewed, adventurers: [] }, moveRaft(0, '2,-4'));
    expect(empty.rafts).toHaveLength(0);
    expect(empty.creatures).toHaveLength(1);
    const kaiju = scene({
      rafts: ['0,-4'],
      creatures: [{ kind: 'kaiju', cell: '2,-4' }],
    });
    expect(fail(kaiju, moveRaft(0, '2,-4'))).toBe('blocked');
    const shark = scene({ rafts: ['0,-4'], creatures: [{ kind: 'shark', cell: '2,-4' }] });
    expect(ok(shark, moveRaft(0, '2,-4')).rafts[0]!.cell).toBe('2,-4');
  });

  it('沉掉的板塊格變水格：筏可以開進去；火山格不行', () => {
    const state = scene({
      rafts: ['0,-4'],
      sunk: ['1,-3'],
      volcanoes: ['-1,-3'],
    });
    expect(ok(state, moveRaft(0, '1,-3')).rafts[0]!.cell).toBe('1,-3');
    expect(fail(state, moveRaft(0, '-1,-3'))).toBe('blocked');
  });
});

describe('Island 2024 回合結構（ISL-T）', () => {
  it('ISL-T2 endActions 結束行動階段進入拆板塊；之後不能再移動', () => {
    let state = scene({ adventurers: [{ owner: 0, at: tile('2,0') }] });
    state = ok(state, { type: 'endActions', player: 0 });
    expect(phaseOf(state).step).toBe('sink');
    expect(fail(state, walk(0, '4,0'))).toBe('wrong-phase');
    expect(islandLegalActions(state).every((a) => a.type === 'sinkTile')).toBe(true);
  });

  it('ISL-T3 沒有冒險者能救的玩家，回合開始沒有移動，只能結束行動', () => {
    const state = scene({
      adventurers: [{ owner: 1, at: tile('2,0') }],
      rafts: ['0,-4'],
      filler: false,
    });
    expect(phaseOf(state).movesLeft).toBe(0);
    expect(fail(state, { type: 'moveRaft', player: 0, raft: 0, cell: '2,-4' })).toBe(
      'no-moves-left',
    );
    expect(islandLegalActions(state)).toEqual([{ type: 'endActions', player: 0 }]);
  });

  it('合法動作列表與引擎一致：隨機走完行動階段，每個列出的動作都能套用，且筏載客不超過 3 人', () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const random = createRandom([seed, 5, 5, 5]);
      let state = createIslandGame({ playerCount: 4 }, [seed, 1, 1, 1]);
      // 直接走完布置
      while (state.phase.kind === 'placeAdventurers' || state.phase.kind === 'placeRafts') {
        const actions = islandLegalActions(state);
        state = ok(state, actions[random.int(actions.length)]!);
      }
      for (let steps = 0; steps < 12 && phaseOf(state).step !== 'sink'; steps += 1) {
        const actions = islandLegalActions(state);
        expect(actions.length).toBeGreaterThan(0);
        for (const action of actions) expect(applyIslandAction(state, action).ok).toBe(true);
        state = ok(state, actions[random.int(actions.length)]!);
        for (const raft of state.rafts) {
          expect(
            state.adventurers.filter((a) => a.at.kind === 'raft' && a.at.raft === raft.id).length,
          ).toBeLessThanOrEqual(3);
        }
        const active = state.adventurers.filter((a) => a.owner === 0);
        expect(new Set(phaseOf(state).swum).size).toBe(phaseOf(state).swum.length);
        expect(active.length).toBeGreaterThan(0);
      }
    }
  });
});
