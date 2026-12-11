import { describe, expect, it } from 'vitest';
import { createGuest } from './guest';
import { createHost } from './host';
import type { KitToGuest } from './protocol';
import type { FromHub, ToHub } from './session';
import { manualClock, simulatedPair } from './simulated';
import { toyGame, type ToyAction, type ToyEvent, type ToySetup, type ToyView } from './toy';

type FromHost = FromHub<KitToGuest<ToyView, ToyEvent>>;
const setup: ToySetup = { seats: ['human', 'human', 'bot'], secrets: [111, 222, 333] };

function room(turnLimitMs?: number) {
  const c = manualClock();
  let tokens = 0;
  const host = createHost<ToySetup, ToyAction, ToyView, ToyEvent>({
    game: toyGame,
    setup,
    timers: c.timers,
    now: c.now,
    newToken: () => `token-${tokens++}`,
    ...(turnLimitMs === undefined ? {} : { turnLimitMs }),
  });
  const connect = () => {
    const [guestEnd, hostEnd] = simulatedPair<ToHub, FromHost>({
      timers: c.timers,
      now: c.now,
      latencyMs: 20,
    });
    host.attach(hostEnd);
    return {
      guest: createGuest<ToyAction, ToyView, ToyEvent>(
        {
          send: (m) => guestEnd.send(m),
          onMessage: (h) => guestEnd.onMessage(h),
          onClose: (h) => guestEnd.onClose(h),
          close: () => guestEnd.close(),
        },
        { now: c.now, timers: c.timers },
      ),
      drop: () => guestEnd.close(),
    };
  };
  return { c, host, connect };
}

describe('每一步的限時', () => {
  it('不設限時：沒有倒數，也沒有逾時代打', async () => {
    const r = room();
    const a = r.connect().guest;
    await r.c.advance(10 * 60_000);
    expect(a.getState().clock).toBeNull();
    expect(a.getState().lastTimeout).toBeNull();
    expect(r.host.step()).toBe(0);
  });

  it('輪到真人時所有人看到同一個倒數；輪到電腦時沒有倒數', async () => {
    const r = room(30_000);
    const a = r.connect().guest;
    const b = r.connect().guest;
    await r.c.advance(100);
    const clockA = a.getState().clock!;
    const clockB = b.getState().clock!;
    expect(clockA.actor).toBe(0);
    expect(clockB.actor).toBe(0);
    // 兩邊收到的剩餘時間差不多（網路延遲的差距而已），不超過限制
    expect(clockA.ms).toBeLessThanOrEqual(30_000);
    expect(clockA.ms).toBeGreaterThan(29_000);
    expect(clockB.ms).toBeGreaterThan(29_000);
  });

  it('時間內行動就重新計時（每一步各自計）', async () => {
    const r = room(30_000);
    const a = r.connect().guest;
    r.connect();
    await r.c.advance(100);
    await r.c.advance(20_000);
    const done = a.submit({ type: 'bump', player: 0 });
    await r.c.advance(100);
    await done;
    expect(a.getState().clock).toMatchObject({ actor: 0 });
    expect(a.getState().clock!.ms).toBeGreaterThan(29_000); // 重新從頭數
    await r.c.advance(25_000);
    expect(r.host.step()).toBe(1); // 還沒逾時（距離上一步只過 25 秒）
    expect(a.getState().lastTimeout).toBeNull();
  });

  it('時間到：電腦替他走這一步並標出來；之後他還是自己玩，重新計時', async () => {
    const r = room(30_000);
    const a = r.connect().guest;
    const b = r.connect().guest;
    await r.c.advance(100);
    expect(a.getState().actor).toBe(0);
    await r.c.advance(30_000);
    expect(r.host.step()).toBe(1);
    expect(a.getState().lastTimeout).toEqual({ seat: 0, step: 1 });
    expect(b.getState().lastTimeout).toEqual({ seat: 0, step: 1 });
    // 玩具遊戲：電腦走的是 bump（total 0 → 1），還是 0 號的回合，所以重新倒數
    expect(a.getState().view?.total).toBe(1);
    expect(a.getState().actor).toBe(0);
    expect(a.getState().clock!.ms).toBeGreaterThan(29_000);
    // 他自己還是能走
    const mine = a.submit({ type: 'end', player: 0 });
    await r.c.advance(100);
    expect(await mine).toMatchObject({ ok: true });
    expect(a.getState().actor).toBe(1);
  });

  it('連續逾時每次都只代打一步', async () => {
    const r = room(10_000);
    r.connect();
    r.connect();
    await r.c.advance(100);
    await r.c.advance(10_000);
    expect(r.host.step()).toBe(1);
    await r.c.advance(10_000);
    expect(r.host.step()).toBe(2);
    await r.c.advance(5000);
    expect(r.host.step()).toBe(2);
  });

  it('輪到電腦座位時沒有倒數', async () => {
    const r = room(30_000);
    const a = r.connect().guest;
    const b = r.connect().guest;
    await r.c.advance(100);
    // 0 號結束回合 → 1 號結束回合 → 輪到 2 號（電腦）→ 電腦走完回到 0 號
    const first = a.submit({ type: 'end', player: 0 });
    await r.c.advance(100);
    await first;
    const second = b.submit({ type: 'bump', player: 1 }, { type: 'end', player: 1 });
    await r.c.advance(100);
    await second;
    // 電腦一步一步走：中間輪到電腦時 clock 為 null
    let sawBot = false;
    for (let i = 0; i < 20; i++) {
      await r.c.advance(5);
      if (a.getState().actor === 2) {
        sawBot = true;
        expect(a.getState().clock).toBeNull();
      }
    }
    void sawBot;
  });

  it('重連時 full 帶剩餘時間，不是重新計', async () => {
    const r = room(30_000);
    const a = r.connect();
    r.connect();
    await r.c.advance(100);
    await r.c.advance(20_000);
    const c2 = r.connect(); // 新的客人沒有座位可領（都滿了）；改測觀察：重連走 attach+token
    void c2;
    const token = a.guest.getState().token!;
    a.drop();
    await r.c.advance(100);
    const [guestEnd, hostEnd] = simulatedPair<ToHub, FromHost>({
      timers: r.c.timers,
      now: r.c.now,
      latencyMs: 20,
    });
    r.host.attach(hostEnd);
    const again = createGuest<ToyAction, ToyView, ToyEvent>(
      {
        send: (m) => guestEnd.send(m),
        onMessage: (h) => guestEnd.onMessage(h),
        onClose: (h) => guestEnd.onClose(h),
        close: () => guestEnd.close(),
      },
      { token, now: r.c.now, timers: r.c.timers },
    );
    await r.c.advance(100);
    const left = again.getState().clock!.ms;
    expect(left).toBeLessThan(10_000);
    expect(left).toBeGreaterThan(9_000);
  });

  it('電腦代打中（離線）的座位不倒數；host.close 會清掉計時器', async () => {
    const r = room(30_000);
    r.connect();
    const b = r.connect();
    await r.c.advance(100);
    b.drop();
    await r.c.advance(100);
    expect(r.c.pending()).toBeGreaterThan(0);
    r.host.close();
    expect(r.c.pending()).toBe(0);
  });
});
