import { createRoom } from '@sti/room';
import { settings } from '@sti/rules/testing';
import { describe, expect, it } from 'vitest';
import { localPort, type RoomPort } from './roomPort';
import { createSession, type Timers } from './session';
import { settle } from './testing';

const noTimers: Timers = { set: () => 0, clear: () => {} };

function open() {
  const room = createRoom({
    settings: settings(2),
    seed: [1, 2, 3, 4],
    botSeed: 5,
    seats: ['human', 'human'],
  });
  const inner = localPort(room);
  const initial = {
    view: room.view(0),
    actions: room.actions(0),
    routes: room.routes(0),
    actor: room.actor(),
  };
  return { room, inner, initial };
}

/** 每個呼叫都要手動放行的 port，用來模擬跨執行緒或跨網路的延遲 */
function gated(inner: RoomPort) {
  const gates: (() => void)[] = [];
  const calls: string[] = [];
  const wait = (name: string) => {
    calls.push(name);
    return new Promise<void>((open) => gates.push(open));
  };
  const port: RoomPort = {
    seats: inner.seats,
    state: inner.state,
    submit: async (seat, steps) => {
      await wait('submit');
      return inner.submit(seat, steps);
    },
    stepBot: inner.stepBot,
  };
  return {
    port,
    calls,
    release: async () => {
      gates.shift()?.();
      await settle();
    },
  };
}

describe('Session 透過非同步 port 和房間溝通', () => {
  it('房間回應之前快照不變，回應後才更新並通知畫面', async () => {
    const { inner, initial } = open();
    const gate = gated(inner);
    const session = createSession(gate.port, 0, initial, noTimers);
    let notified = 0;
    session.subscribe(() => notified++);
    session.submit(initial.actions[0]!);
    await settle();
    expect(gate.calls).toEqual(['submit']);
    expect(session.getSnapshot().step).toBe(0);
    expect(notified).toBe(0);
    await gate.release();
    expect(session.getSnapshot().step).toBe(1);
    expect(notified).toBe(1);
  });

  it('連續送出照順序一個個處理，前一個沒回應之前不會開始下一個', async () => {
    const { room, inner, initial } = open();
    const gate = gated(inner);
    const session = createSession(gate.port, 0, initial, noTimers);
    const [first] = initial.actions;
    session.submit(first!);
    session.submit(first!); // 同一個動作第二次：第一次套用後就不合法，會被房間拒絕
    await settle();
    expect(gate.calls).toEqual(['submit']);
    await gate.release();
    expect(gate.calls).toEqual(['submit', 'submit']);
    await gate.release();
    expect(session.getSnapshot().step).toBe(1);
    expect(room.record().actions).toEqual([first]);
  });

  it('電腦步驟失敗時，錯誤丟出來而不是被吞掉，後面的呼叫照常執行', async () => {
    const { inner, initial } = open();
    const boom = new Error('電腦送出無效動作：測試');
    const port: RoomPort = { ...inner, stepBot: () => Promise.reject(boom) };
    let fire: (() => void) | null = null;
    const timers: Timers = { set: (run) => (fire = run), clear: () => {} };
    const botState = { ...initial, actor: 1 as const };
    const session = createSession({ ...port, seats: ['human', 'bot'] }, 0, botState, timers);
    const errors: unknown[] = [];
    const onError = (e: unknown) => errors.push(e);
    process.once('uncaughtException', onError);
    session.subscribe(() => {});
    fire!();
    await settle();
    await new Promise((r) => setTimeout(r, 0));
    expect(errors).toEqual([boom]);
    process.removeListener('uncaughtException', onError);
    session.submit(initial.actions[0]!);
    await settle();
    expect(session.getSnapshot().step).toBe(1);
  });
});
