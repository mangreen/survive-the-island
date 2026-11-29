import { legalActions, createGame, type GameSettings, type PlayerId } from '@sti/rules';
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

  it('2 人各執兩色也走得完', () => {
    const room = createRoom(setup({ ...settings(2), twoColors: true }));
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

  it('電腦的座位不能代送', () => {
    const room = createRoom(setup(settings(2), ['bot', 'human']));
    expect(room.submit(0, room.actions(0)[0]!)).toEqual({ ok: false, reason: 'not-your-seat' });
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
