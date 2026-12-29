import { legalActions, createGame, TILE_KINDS, type GameSettings, type PlayerId } from '@sti/rules';
import { PLAYER_COUNTS, settings } from '@sti/rules/testing';
import { describe, expect, it } from 'vitest';
import { createRoom, type Room, type RoomSetup, type Seat } from './room';

const bots = (count: number): Seat[] => Array.from({ length: count }, () => 'bot');

const setup = (
  options: GameSettings,
  seats: readonly Seat[] = bots(options.playerCount),
  seed = 1,
): RoomSetup => ({
  settings: options,
  seed: [seed, options.playerCount, 5, 9],
  botSeed: seed,
  seats,
});

function playOut(room: Room): number {
  let steps = 0;
  while (room.actor() !== null) {
    const result = room.stepBot();
    if (!result?.ok) throw new Error(`電腦走不下去：${result?.reason ?? '不是電腦的回合'}`);
    expect(++steps).toBeLessThan(2000);
  }
  return steps;
}

describe('房間', () => {
  const modes: readonly [string, Partial<GameSettings>][] = [
    ['預設', {}],
    ['兩個自然模式', { creatures: 'nature', sinking: 'nature' }],
    ['原版固定板塊', { tileBacks: 'classic' }],
  ];

  it.each(modes)('全電腦整局走得完（%s），2–6 人', (_, mode) => {
    for (const players of PLAYER_COUNTS) {
      const room = createRoom(setup({ ...settings(players), ...mode }));
      playOut(room);
      expect(room.view(0).phase.kind).toBe('over');
    }
  });

  it('2 人每人 20 個人物也走得完', () => {
    const room = createRoom(setup({ ...settings(2), explorersPerPlayer: 20 as const }));
    playOut(room);
    expect(room.view(0).phase.kind).toBe('over');
  });

  it('同一時間所有合法動作都屬於同一個人', () => {
    const room = createRoom(setup(settings(4)));
    for (let step = 0; room.actor() !== null; step++) {
      const seats = ([0, 1, 2, 3] as PlayerId[]).filter((s) => room.actions(s).length > 0);
      expect(seats).toEqual([room.actor()]);
      expect(new Set(room.actions(seats[0]!).map((a) => a.player))).toEqual(new Set(seats));
      room.stepBot();
      // 檢查前 120 步就涵蓋布置和幾輪回合
      if (step > 120) break;
    }
  });

  it('真人只能送自己座位、輪到自己時的動作', () => {
    const room = createRoom(setup(settings(2), ['human', 'bot']));
    expect(room.stepBot()).toBeNull();
    const [action] = room.actions(0);
    expect(room.actions(1)).toEqual([]);
    expect(room.submit(1, action!)).toEqual({ ok: false, reason: 'not-your-seat' });
    expect(room.submit(0, { ...action!, player: 1 })).toEqual({
      ok: false,
      reason: 'not-your-seat',
    });
    expect(room.submit(0, action!).ok).toBe(true);
    // 輪到電腦：真人再送會被引擎拒絕，電腦走完才輪回來
    expect(room.submit(0, action!)).toMatchObject({ ok: false });
    expect(room.stepBot()?.ok).toBe(true);
    expect(room.actor()).toBe(0);
  });

  it('指定骰面只有開發者模式的房間收（連線房間不收）', () => {
    const toRoll = (dev: boolean) => {
      const room = createRoom(setup(settings(2), ['human', 'bot'], 4), [], undefined, { dev });
      for (let i = 0; i < 400; i++) {
        const mine = room.actions(0);
        if (mine.some((a) => a.type === 'rollDie')) return room;
        if (room.actor() === 0) {
          const next = mine.find((a) => a.type !== 'rollDie') ?? mine[0]!;
          if (!room.submit(0, next).ok) break;
        } else if (!room.stepBot()?.ok) break;
      }
      throw new Error('走不到擲骰');
    };
    const forced = { type: 'rollDie', player: 0, force: { die: 'shark' } } as const;
    expect(toRoll(false).submit(0, forced)).toEqual({ ok: false, reason: 'dev-only' });
    // 一般擲骰照常收
    expect(toRoll(false).submit(0, { type: 'rollDie', player: 0 }).ok).toBe(true);
    const result = toRoll(true).submit(0, forced);
    expect(result.ok).toBe(true);
  });

  it('HID：板塊背面只有開發者模式的房間看得到；其他房間一律 null', () => {
    const open = (dev: boolean) =>
      createRoom(setup(settings(2), ['human', 'bot'], 4), [], undefined, { dev });
    expect(open(false).peekBacks()).toBeNull();
    expect(createRoom(setup(settings(2), ['human', 'bot'], 4)).peekBacks()).toBeNull();
    const backs = open(true).peekBacks()!;
    const cells = Object.keys(backs);
    expect(cells.length).toBeGreaterThan(0);
    // 數量和畫面看得到的板塊一樣，背面都是合法的種類
    expect(cells.sort()).toEqual(
      open(true)
        .view(0)
        .tiles.map((t) => t.cell)
        .sort(),
    );
    expect(Object.values(backs).every((kind) => TILE_KINDS.includes(kind))).toBe(true);
  });

  it('電腦的座位不能代送', () => {
    const room = createRoom(setup(settings(2), ['bot', 'human']));
    expect(room.submit(0, room.actions(0)[0]!)).toEqual({ ok: false, reason: 'not-your-seat' });
  });

  it('電腦代打真人座位：輪到他時電腦走、真人不能送；還給他之後恢復；日誌照常、可重放', () => {
    const seats: Seat[] = ['human', 'human'];
    const room = createRoom(setup(settings(2), seats, 3));
    // 沒有代打時，真人座位不會被電腦走
    expect(room.stepBot()).toBeNull();
    const actor = room.actor()!;
    expect(room.autoplay(actor)).toBe(false);
    expect(room.setAutoplay(actor, true)).toBe(true);
    expect(room.setAutoplay(actor, true)).toBe(false); // 沒有改變
    expect(room.autoplay(actor)).toBe(true);
    const mine = legalActions(createGame(settings(2), [3, 2, 5, 9]))[0]!;
    expect(room.submit(actor, { ...mine, player: actor })).toEqual({
      ok: false,
      reason: 'not-your-seat',
    });
    const stepped = room.stepBot();
    expect(stepped?.ok).toBe(true);
    // 還給真人：電腦不再替他走
    const next = room.actor();
    if (next === actor) {
      room.setAutoplay(actor, false);
      expect(room.stepBot()).toBeNull();
    }
    // 日誌就是一般動作，用它重放得到同一局（不需要知道誰代打過）
    const record = room.record();
    const replay = createRoom(record.setup, record.actions);
    expect(replay.view(0)).toEqual(room.view(0));
    expect(replay.view(1)).toEqual(room.view(1));
  });

  it('autoStep：不管座位種類，電腦替目前輪到的人走一步；座位不變、日誌可重放', () => {
    const room = createRoom(setup(settings(2), ['human', 'human'], 3));
    const actor = room.actor()!;
    const result = room.autoStep();
    expect(result?.ok).toBe(true);
    expect(room.autoplay(actor)).toBe(false); // 沒有變成代打
    expect(room.record().actions).toHaveLength(1);
    const record = room.record();
    const replay = createRoom(record.setup, record.actions);
    expect(replay.view(0)).toEqual(room.view(0));
    // 結束的局面沒有輪到的人
    for (let i = 0; i < 3000 && room.actor() !== null; i++) room.autoStep();
    if (room.actor() === null) expect(room.autoStep()).toBeNull();
  });

  it('電腦座位不能設代打，也不受影響', () => {
    const room = createRoom(setup(settings(2), ['human', 'bot'], 3));
    expect(room.setAutoplay(1, true)).toBe(false);
    expect(room.autoplay(1)).toBe(false);
  });

  it('座位數和人數不符時拒絕開房', () => {
    expect(() => createRoom(setup(settings(3), bots(2)))).toThrow();
  });

  it('用紀錄接回對局，畫面完全一樣，之後電腦走的也一樣', () => {
    const room = createRoom(setup(settings(3)));
    for (let step = 0; step < 150; step++) room.stepBot();
    const restored = createRoom(
      JSON.parse(JSON.stringify(room.record().setup)) as RoomSetup,
      JSON.parse(JSON.stringify(room.record().actions)),
    );
    for (const seat of [0, 1, 2]) expect(restored.view(seat)).toEqual(room.view(seat));
    playOut(room);
    playOut(restored);
    expect(restored.record()).toEqual(room.record());
  });

  it('紀錄裡有套不上的步驟時丟出錯誤，不回傳半局', () => {
    const options = setup(settings(2));
    const first = legalActions(createGame(options.settings, options.seed))[0]!;
    expect(() => createRoom(options, [first, first])).toThrow(/第 2 步/);
  });

  it('拿到的紀錄是複本，改它不影響房間', () => {
    const room = createRoom(setup(settings(2)));
    room.stepBot();
    const record = room.record();
    (record.actions as unknown[]).length = 0;
    expect(room.record().actions).toHaveLength(1);
  });
});
