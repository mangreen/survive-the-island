import {
  createGuest,
  createHost,
  loopbackPair,
  type Guest,
  type Timers,
  type FromHub,
  type KitToGuest,
  type ToHub,
} from '@sti/peerhost';
import { createRandom, type Action, type GameEvent } from '@sti/rules';
import { settings } from '@sti/rules/testing';
import { describe, expect, it } from 'vitest';
import { chooseAction } from './bot';
import { survivePeerGame, type SeatState } from './hosted';
import { createRoom, type RoomSetup } from './room';

const settle = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};

type SurviveGuest = Guest<Action, SeatState, GameEvent>;

describe('房間接上 peerhost：房主＋客人跑完整局', () => {
  it('兩位客人與一個電腦打完一局；每位客人最後看到的和單機重播一樣', async () => {
    const setup: RoomSetup = {
      settings: { ...settings(3), placement: 'snake' },
      seed: [7, 7, 7, 7],
      botSeed: 3,
      seats: ['bot', 'human', 'human'],
    };
    const jobs: (() => void)[] = [];
    const timers: Timers = { set: (run) => jobs.push(run), clear: () => {} };
    let tokens = 0;
    const host = createHost({
      game: survivePeerGame,
      setup,
      timers,
      newToken: () => `t${tokens++}`,
    });

    const sizes: number[] = [];
    const connect = (): SurviveGuest => {
      const [guestEnd, hostEnd] = loopbackPair<ToHub, FromHub<KitToGuest<SeatState, GameEvent>>>();
      host.attach(hostEnd);
      guestEnd.onMessage((message) => sizes.push(JSON.stringify(message).length));
      return createGuest<Action, SeatState, GameEvent>(guestEnd);
    };
    const guests = [connect(), connect()];
    await settle();
    expect(guests.map((g) => g.getState().seat)).toEqual([1, 2]);

    // 客人的「腦」：只看自己收到的座位狀態；能一次走好幾格就一次走完，和畫面上的操作一樣
    const random = createRandom([4, 3, 2, 1]);
    const played: Action[][] = [];
    let batches = 0;
    for (let guard = 0; guard < 4000; guard++) {
      const states = guests.map((g) => g.getState());
      if (states.every((s) => s.view?.view.phase.kind === 'over')) break;
      const turn = guests.findIndex((_, i) => {
        const s = states[i]!;
        return s.view !== null && s.view.actor === s.seat && s.view.actions.length > 0;
      });
      if (turn >= 0) {
        const { view } = states[turn]!;
        const far = view!.routes.find((route) => route.steps.length > 1);
        const steps = far ? far.steps : [chooseAction(view!.view, view!.actions, random)];
        if (far) batches++;
        const result = await guests[turn]!.submit(...steps);
        expect(result.ok).toBe(true);
        played.push([...steps]);
      } else {
        // 輪到電腦：房主排了一步，執行它
        const job = jobs.shift();
        expect(job).toBeDefined();
        job!();
        await settle();
      }
    }
    await settle();
    const finals = guests.map((g) => g.getState());
    expect(finals.every((s) => s.view?.view.phase.kind === 'over')).toBe(true);
    expect(batches).toBeGreaterThan(0); // 要真的走過一次多格，才測得到批次送出

    // 單機重播：只用真人送出的動作，電腦的步驟由房間自己決定（確定性）
    const reference = createRoom(setup);
    for (const steps of played) {
      for (const action of steps) {
        while (reference.actor() !== null && setup.seats[reference.actor()!] === 'bot') {
          reference.stepBot();
        }
        expect(reference.submit(action.player, action).ok).toBe(true);
      }
    }
    while (reference.actor() !== null && setup.seats[reference.actor()!] === 'bot')
      reference.stepBot();
    for (const state of finals) {
      expect(state.view!.view).toEqual(reference.view(state.seat!));
      expect(state.view!.actions).toEqual([]);
      expect(state.view!.routes).toEqual([]);
    }
    expect(host.step()).toBe(reference.record().actions.length);
    sizes.sort((a, b) => a - b);
    // 流量守門：沙盒實測 506 則、中位數約 3.8 KB、最大約 84 KB（輪到人時的合法動作與路線清單）。
    // 上限放寬到 256 KB，只用來抓出異常成長，不是效能目標
    expect(sizes.at(-1)!).toBeLessThan(256 * 1024);
    expect(sizes[sizes.length >> 1]!).toBeLessThan(16 * 1024);
  });

  it('history：電腦與玩家走的動作都在日誌裡，拿它重建得到同一個局面（房主重整接回用）', () => {
    const setup: RoomSetup = {
      settings: settings(2),
      seed: [5, 6, 7, 8],
      botSeed: 9,
      seats: ['human', 'bot'],
    };
    const live = survivePeerGame.create(setup);
    for (let i = 0; i < 40 && live.actor() !== null; i++) {
      const view = live.view(0);
      const actor = live.actor()!;
      const result = live.seats[actor] === 'bot' ? live.stepBot() : live.autoStep?.();
      expect(result?.ok).toBe(true);
      expect(view).toBeDefined();
    }
    const history = live.history!();
    expect(history.length).toBeGreaterThanOrEqual(40);
    const rebuilt = survivePeerGame.create(setup, history);
    expect(rebuilt.history!()).toEqual(history);
    for (const seat of [0, 1]) expect(rebuilt.view(seat)).toEqual(live.view(seat));
    expect(rebuilt.actor()).toBe(live.actor());
  });
});
