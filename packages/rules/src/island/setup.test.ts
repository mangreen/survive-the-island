import { describe, expect, it } from 'vitest';
import { createRandom, type Seed } from '../random';
import { RAFT_SETUP_CELLS, SERPENT_STARTS, TILE_CELLS, hexKey } from './board';
import { playerSetup, valuesFor } from './config';
import { applyIslandAction, createIslandGame, islandLegalActions, replayIsland } from './game';
import { openRaftCells, openTiles } from './setup';
import { TILE_SET } from './tiles';
import type { IslandAction, IslandSettings, IslandState } from './types';
import { islandView } from './view';

const SEED: Seed = [1, 2, 3, 4];
const PLAYERS = [2, 3, 4, 5, 6] as const;

const must = (state: IslandState, action: IslandAction): IslandState => {
  const result = applyIslandAction(state, action);
  if (!result.ok) throw new Error(`動作不合法：${result.reason}`);
  return result.state;
};

/** 用亂數挑合法動作，直到布置結束；回傳動作紀錄 */
function playSetup(
  settings: IslandSettings,
  seed: Seed,
): { state: IslandState; log: IslandAction[] } {
  const random = createRandom(seed);
  let state = createIslandGame(settings, seed);
  const log: IslandAction[] = [];
  while (state.phase.kind === 'placeAdventurers' || state.phase.kind === 'placeRafts') {
    const actions = islandLegalActions(state);
    const action = actions[random.int(actions.length)]!;
    log.push(action);
    state = must(state, action);
  }
  return { state, log };
}

describe('Island 2024 開局（ISL-S）', () => {
  it('ISL-S1 5 隻海蛇在起點（四角＋中央）；ISL-S2 40 片板塊背面朝下放進島嶼格，組成與規格相同', () => {
    const state = createIslandGame({ playerCount: 4 }, SEED);
    expect(state.creatures.map(({ kind, cell }) => `${kind}@${cell}`).sort()).toEqual(
      SERPENT_STARTS.map((hex) => `serpent@${hexKey(hex)}`).sort(),
    );
    expect(Object.keys(state.tiles).sort()).toEqual(TILE_CELLS.map(hexKey).sort());
    const faces = Object.values(state.tiles).map(({ terrain, back }) => `${terrain}/${back}`);
    expect(faces.sort()).toEqual(TILE_SET.map(({ terrain, kind }) => `${terrain}/${kind}`).sort());
    expect(state.phase).toEqual({ kind: 'placeAdventurers', player: 0 });
    expect(state.turnCount).toBe(0);
  });

  it('同一個種子得到同一局；不同種子的板塊排列不同', () => {
    const a = createIslandGame({ playerCount: 3 }, SEED);
    expect(createIslandGame({ playerCount: 3 }, SEED)).toEqual(a);
    const b = createIslandGame({ playerCount: 3 }, [9, 9, 9, 9]);
    expect(b.tiles).not.toEqual(a.tiles);
  });

  it('人數、顏色排列不合法會丟錯', () => {
    expect(() => createIslandGame({ playerCount: 1 }, SEED)).toThrow(RangeError);
    expect(() => createIslandGame({ playerCount: 7 }, SEED)).toThrow(RangeError);
    expect(() => createIslandGame({ playerCount: 3, colorOrder: [0, 0, 1] }, SEED)).toThrow();
    expect(
      createIslandGame({ playerCount: 3, colorOrder: [2, 0, 1] }, SEED).settings.colorOrder,
    ).toEqual([2, 0, 1]);
  });

  it('ISL-S3 輪流放冒險者：不能放在有人的板塊（還有空板塊時）、要用自己還有的值、要輪到自己', () => {
    let state = createIslandGame({ playerCount: 3 }, SEED);
    const cell = hexKey(TILE_CELLS[0]!);
    expect(
      applyIslandAction(state, { type: 'placeAdventurer', player: 1, value: 1, cell }),
    ).toEqual({
      ok: false,
      reason: 'not-your-turn',
    });
    state = must(state, { type: 'placeAdventurer', player: 0, value: 5, cell });
    expect(state.phase).toEqual({ kind: 'placeAdventurers', player: 1 });
    expect(
      applyIslandAction(state, { type: 'placeAdventurer', player: 1, value: 1, cell }),
    ).toEqual({
      ok: false,
      reason: 'tile-not-open',
    });
    const other = hexKey(TILE_CELLS[1]!);
    expect(
      applyIslandAction(state, { type: 'placeAdventurer', player: 1, value: 6, cell: other }),
    ).toEqual({
      ok: false,
      reason: 'value-unavailable',
    });
    expect(
      applyIslandAction(state, { type: 'placeAdventurer', player: 1, value: 1, cell: '0,0' }),
    ).toEqual({
      ok: false,
      reason: 'no-tile',
    });
    expect(
      applyIslandAction(state, { type: 'placeAdventurer', player: 1, value: 1, cell: '99,99' }),
    ).toEqual({
      ok: false,
      reason: 'unknown-cell',
    });
    // 值用掉一個就少一個
    expect(state.supply[0]).toHaveLength(9);
    expect(state.supply[0]!.filter((v) => v === 5)).toHaveLength(1);
  });

  for (const players of PLAYERS) {
    it(`ISL-S3～S5 ${players} 人：布置能走完，人數、筏數、板塊占用與規格一致，之後進入起始玩家的第 1 回合`, () => {
      const { state } = playSetup({ playerCount: players }, [players, 7, 7, 7]);
      const setup = playerSetup(players);
      expect(state.adventurers).toHaveLength(players * setup.adventurers);
      expect(state.supply.every((values) => values.length === 0)).toBe(true);
      expect(state.rafts).toHaveLength(players * setup.rafts);
      expect(state.raftSupply).toBe(setup.raftSupply);
      expect(new Set(state.rafts.map((raft) => raft.cell)).size).toBe(state.rafts.length);
      expect(
        state.rafts.every((raft) => RAFT_SETUP_CELLS.some((hex) => hexKey(hex) === raft.cell)),
      ).toBe(true);
      // 每片板塊 0、1 或 2 個冒險者；多於 40 個時剛好每片至少 1 個、多出的疊上去
      const per = new Map<string, number>();
      for (const { at } of state.adventurers) {
        if (at.kind === 'tile') per.set(at.cell, (per.get(at.cell) ?? 0) + 1);
      }
      const total = players * setup.adventurers;
      expect(Math.max(...per.values())).toBe(total > 40 ? 2 : 1);
      expect(per.size).toBe(Math.min(total, 40));
      // 每位玩家的值組成正確
      for (let p = 0; p < players; p += 1) {
        const values = state.adventurers
          .filter((a) => a.owner === p)
          .map((a) => a.value)
          .sort();
        expect(values).toEqual([...valuesFor(players)].sort());
      }
      expect(state.phase).toEqual({
        kind: 'turn',
        player: 0,
        step: 'action',
        movesLeft: 3,
        swum: [],
        sinks: 1,
      });
      expect(state.turnCount).toBe(1);
      expect(state.turnsTaken).toEqual([1, ...Array(players - 1).fill(0)]);
    });
  }

  it('ISL-S4 5 人：放滿 40 片後，只能放到只有 1 個冒險者的板塊', () => {
    const settings = { playerCount: 5 } as const;
    let state = createIslandGame(settings, SEED);
    const random = createRandom([5, 5, 5, 5]);
    for (let i = 0; i < 40; i += 1) {
      const actions = islandLegalActions(state);
      state = must(state, actions[random.int(actions.length)]!);
    }
    expect(state.adventurers).toHaveLength(40);
    expect(openTiles(state)).toHaveLength(40);
    const first = state.adventurers[0]!;
    expect(first.at.kind).toBe('tile');
    state = must(state, {
      type: 'placeAdventurer',
      player: (state.phase as { player: number }).player,
      value: state.supply[(state.phase as { player: number }).player]![0]!,
      cell: openTiles(state)[0]!,
    });
    expect(openTiles(state)).toHaveLength(39);
  });

  it('ISL-S5 放筏：只能放在緊鄰島嶼板塊、沒有筏也沒有生物的水格；2 人各 4 艘輪流放', () => {
    let state = createIslandGame({ playerCount: 2 }, SEED);
    const random = createRandom([2, 2, 2, 2]);
    while (state.phase.kind === 'placeAdventurers') {
      const actions = islandLegalActions(state);
      state = must(state, actions[random.int(actions.length)]!);
    }
    expect(state.phase).toEqual({ kind: 'placeRafts', player: 0 });
    expect(openRaftCells(state)).toHaveLength(28);
    expect(applyIslandAction(state, { type: 'placeRaft', player: 0, cell: '0,0' })).toEqual({
      ok: false,
      reason: 'space-blocked',
    });
    expect(applyIslandAction(state, { type: 'placeRaft', player: 0, cell: '0,5' })).toEqual({
      ok: false,
      reason: 'not-raft-cell',
    });
    expect(
      applyIslandAction(state, { type: 'placeAdventurer', player: 0, value: 1, cell: '0,-4' }),
    ).toEqual({
      ok: false,
      reason: 'wrong-phase',
    });
    const order: number[] = [];
    while (state.phase.kind === 'placeRafts') {
      order.push(state.phase.player);
      const cell = openRaftCells(state)[0]!;
      state = must(state, { type: 'placeRaft', player: state.phase.player, cell });
      expect(openRaftCells(state)).not.toContain(cell);
    }
    expect(order).toEqual([0, 1, 0, 1, 0, 1, 0, 1]);
  });

  it('布置完成後不能再放；重播同一份動作紀錄得到同一個狀態', () => {
    const settings: IslandSettings = { playerCount: 4 };
    const { state, log } = playSetup(settings, [4, 4, 4, 4]);
    expect(applyIslandAction(state, { type: 'placeRaft', player: 0, cell: '0,-4' })).toEqual({
      ok: false,
      reason: 'wrong-phase',
    });
    expect(replayIsland(settings, [4, 4, 4, 4], log)).toEqual(state);
    expect(() => replayIsland(settings, [4, 4, 4, 4], [log[0]!, log[0]!])).toThrow();
  });
});

describe('Island 2024 隱藏資訊（ISL-H）', () => {
  const settings: IslandSettings = { playerCount: 3 };

  it('ISL-H2 畫面資料沒有板塊背面，也沒有別人的能力板塊內容；只有地形', () => {
    const state = createIslandGame(settings, SEED);
    const json = JSON.stringify(islandView(state, 0));
    expect(json).not.toContain('"back"');
    for (const { back } of Object.values(state.tiles)) expect(json).not.toContain(`"${back}"`);
    expect(islandView(state, 0).tiles).toHaveLength(40);
  });

  it('ISL-H1 布置階段：本人看得到自己放下的值，看不到別人的；布置結束後連自己也看不到', () => {
    let state = createIslandGame(settings, SEED);
    state = must(state, {
      type: 'placeAdventurer',
      player: 0,
      value: 4,
      cell: hexKey(TILE_CELLS[0]!),
    });
    state = must(state, {
      type: 'placeAdventurer',
      player: 1,
      value: 2,
      cell: hexKey(TILE_CELLS[1]!),
    });
    const mine = islandView(state, 0).adventurers;
    expect(mine.find((a) => a.owner === 0)?.value).toBe(4);
    expect(mine.find((a) => a.owner === 1)?.value).toBeUndefined();
    expect(islandView(state, 2).adventurers.some((a) => a.value !== undefined)).toBe(false);
    expect(islandView(state, 0).unplaced).toHaveLength(9);

    const done = playSetup(settings, [3, 3, 3, 3]).state;
    for (let p = 0; p < 3; p += 1) {
      expect(islandView(done, p).adventurers.some((a) => a.value !== undefined)).toBe(false);
    }
  });

  it('ISL-H3 房間開了「顯示自己的寶藏值」：布置後本人看得到自己的值，別人仍看不到', () => {
    const done = playSetup({ playerCount: 3, showOwnValues: true }, [3, 3, 3, 3]).state;
    const view = islandView(done, 1);
    const own = view.adventurers.filter((a) => a.owner === 1);
    expect(own.every((a) => a.value !== undefined)).toBe(true);
    expect(view.adventurers.filter((a) => a.owner !== 1).every((a) => a.value === undefined)).toBe(
      true,
    );
  });

  it('ISL-H1 獲救的冒險者對所有人公開值；被淘汰的不公開（連本人也不行）', () => {
    const done = playSetup({ playerCount: 3, showOwnValues: true }, [3, 3, 3, 3]).state;
    const [saved, lost] = done.adventurers;
    const state: IslandState = {
      ...done,
      adventurers: done.adventurers.map((a) =>
        a.id === saved!.id
          ? { ...a, at: { kind: 'rescued', island: 0 } }
          : a.id === lost!.id
            ? { ...a, at: { kind: 'lost' } }
            : a,
      ),
    };
    for (let p = 0; p < 3; p += 1) {
      const view = islandView(state, p);
      expect(view.adventurers.find((a) => a.id === saved!.id)?.value).toBe(saved!.value);
      expect(view.adventurers.find((a) => a.id === lost!.id)?.value).toBeUndefined();
    }
  });

  it('畫面資料是複製品：改它不會改到遊戲狀態', () => {
    const state = createIslandGame(settings, SEED);
    const view = islandView(state, 0) as unknown as { unplaced: number[] };
    view.unplaced.length = 0;
    expect(state.supply[0]).toHaveLength(10);
  });
});

describe('冒險者固定編號（ISL-H4）', () => {
  it('每位玩家依放置順序編 1、2、3…，離場後其他人的號碼不變', () => {
    const { state } = playSetup({ playerCount: 3 }, SEED);
    const view = islandView(state, 0);
    for (const player of [0, 1, 2]) {
      const mine = view.adventurers.filter((a) => a.owner === player);
      expect(mine.map((a) => a.number)).toEqual(mine.map((_, i) => i + 1));
    }
    // 人2 淘汰後，人1、人3 的號碼不重排
    const lost = state.adventurers.find((a) => a.owner === 0 && a.id > 0)!;
    const after = {
      ...state,
      adventurers: state.adventurers.map((a) =>
        a.id === lost.id ? { ...a, at: { kind: 'lost' as const } } : a,
      ),
    };
    const before = islandView(state, 0).adventurers.map((a) => [a.id, a.number]);
    expect(islandView(after, 0).adventurers.map((a) => [a.id, a.number])).toEqual(before);
  });
});
