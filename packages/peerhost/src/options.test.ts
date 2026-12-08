import { describe, expect, it } from 'vitest';
import { createGuest } from './guest';
import { createHost } from './host';
import { loopbackPair, type Link } from './link';
import {
  DEFAULT_HEARTBEAT,
  DEFAULT_HOST_LIMITS,
  resolveHeartbeat,
  withDefaults,
  type Timers,
} from './options';
import type { KitToGuest } from './protocol';
import { createHub, createPeerClient, type FromHub, type ToHub } from './session';
import { simulatedPair } from './simulated';
import { toyGame, type ToyAction, type ToyEvent, type ToyView } from './toy';

const settle = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};

/** 虛擬時鐘：advance 會依時間順序執行到期的計時器（也包含執行中新排的） */
function clock() {
  let t = 0;
  let next = 1;
  const jobs = new Map<number, { at: number; run: () => void }>();
  const timers: Timers = {
    set(run, ms) {
      jobs.set(next, { at: t + ms, run });
      return next++;
    },
    clear: (handle) => void jobs.delete(handle as number),
  };
  const advance = async (ms: number) => {
    const end = t + ms;
    for (;;) {
      const due = [...jobs].filter(([, j]) => j.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      jobs.delete(due[0]);
      t = due[1].at;
      due[1].run();
      await settle();
    }
    t = end;
    await settle();
  };
  return { timers, advance, now: () => t, pending: () => jobs.size };
}

type HubOut = { n: number };
type HubLink = Link<ToHub, FromHub<HubOut>>;

/** 客人那一端：可以讓它「裝死」（收到什麼都不回） */
function clientEnd(hub: { attach(link: HubLink): void }) {
  const [guestEnd, hostEnd] = loopbackPair<ToHub, FromHub<HubOut>>();
  hub.attach(hostEnd);
  return guestEnd;
}

describe('預設值與選項解析', () => {
  it('withDefaults：沒傳或傳 undefined 都用預設，傳了就蓋掉', () => {
    const d = { a: 1, b: 2 };
    expect(withDefaults(d)).toEqual(d);
    expect(withDefaults(d, {})).toEqual(d);
    expect(withDefaults(d, { a: undefined, b: 5 } as unknown as Partial<typeof d>)).toEqual({
      a: 1,
      b: 5,
    });
    expect(d).toEqual({ a: 1, b: 2 }); // 預設值本身不被改動
  });

  it('心跳：沒傳或 false 不啟用；true 用預設；物件部分覆蓋；不合理的值丟錯', () => {
    expect(resolveHeartbeat(undefined)).toBeNull();
    expect(resolveHeartbeat(false)).toBeNull();
    expect(resolveHeartbeat(true)).toEqual(DEFAULT_HEARTBEAT);
    expect(resolveHeartbeat({ intervalMs: 1000 })).toEqual({
      ...DEFAULT_HEARTBEAT,
      intervalMs: 1000,
    });
    expect(() => resolveHeartbeat({ intervalMs: 0 })).toThrow(RangeError);
    expect(() => resolveHeartbeat({ intervalMs: 5000, timeoutMs: 5000 })).toThrow(RangeError);
    expect(() => resolveHeartbeat({ intervalMs: Infinity })).toThrow(RangeError);
  });
});

describe('連線層心跳', () => {
  it('沒開心跳：不排任何計時器、不送 ping', async () => {
    const c = clock();
    const hub = createHub<HubOut>({
      version: 1,
      newToken: () => 'x',
      admit: () => 0,
      onJoin: () => {},
      onMessage: () => {},
      timers: c.timers,
    });
    const link = clientEnd(hub);
    const got: string[] = [];
    link.onMessage((m) => got.push(m.t));
    link.send({ t: 'hello', v: 1 });
    await c.advance(120_000);
    expect(got).toEqual(['hi']);
    expect(c.pending()).toBe(0);
  });

  it('有回應的客人不會被踢；裝死的客人超過 timeoutMs 被關掉並通知 onLeave', async () => {
    const c = clock();
    const left: number[] = [];
    const hub = createHub<HubOut>({
      version: 1,
      newToken: (() => {
        let i = 0;
        return () => `t${i++}`;
      })(),
      admit: (taken) => (taken.has(0) ? 1 : 0),
      onJoin: () => {},
      onMessage: () => {},
      onLeave: (id) => void left.push(id as number),
      heartbeat: { intervalMs: 1000, timeoutMs: 2500 },
      timers: c.timers,
      now: c.now,
    });
    // 活著：用真的客人端，會自動回 pong
    const alive = createPeerClient<HubOut, HubOut>(clientEnd(hub), { version: 1 });
    // 裝死：只打招呼，之後不回任何訊息
    const dead = clientEnd(hub);
    dead.send({ t: 'hello', v: 1 });
    const deadGot: string[] = [];
    dead.onMessage((m) => deadGot.push(m.t));
    await c.advance(500);
    expect(hub.connected().sort()).toEqual([0, 1]);

    await c.advance(10_000);
    expect(hub.connected()).toEqual([0]);
    expect(left).toEqual([1]);
    expect(alive.status).toBe('ready');
    expect(deadGot).toContain('ping');
  });

  it('客人的應用訊息和 pong 都算「有聽到」；被踢的客人可以帶憑證接回', async () => {
    const c = clock();
    const hub = createHub<HubOut>({
      version: 1,
      newToken: () => 'tok',
      admit: () => 0,
      onJoin: () => {},
      onMessage: () => {},
      heartbeat: { intervalMs: 1000, timeoutMs: 2500 },
      timers: c.timers,
      now: c.now,
    });
    const quiet = clientEnd(hub);
    quiet.send({ t: 'hello', v: 1 });
    await c.advance(1000);
    for (let i = 0; i < 6; i++) {
      quiet.send({ t: 'msg', body: i }); // 不回 pong，但一直有訊息
      await c.advance(1000);
    }
    expect(hub.connected()).toEqual([0]);
    await c.advance(5000); // 之後完全沉默
    expect(hub.connected()).toEqual([]);

    const back = createPeerClient<HubOut, HubOut>(clientEnd(hub), { version: 1, token: 'tok' });
    await settle();
    expect(back.status).toBe('ready');
    expect(back.resumed).toBe(true);
  });

  it('客人端：房主太久沒聲音就自己判斷斷線；有收到 ping 就不會', async () => {
    const c = clock();
    // 房主會回客人的 ping，所以客人自己開心跳就夠；網路變成黑洞（對方沒有任何回應）→ 判斷斷線
    const hub = createHub<HubOut>({
      version: 1,
      newToken: () => 't',
      admit: () => 0,
      onJoin: () => {},
      onMessage: () => {},
    });
    const [clientLink, hubLink, net] = simulatedPair<ToHub, FromHub<HubOut>>({
      timers: c.timers,
      now: c.now,
    });
    hub.attach(hubLink);
    const lone = createPeerClient<HubOut, HubOut>(clientLink, {
      version: 1,
      heartbeat: { intervalMs: 1000, timeoutMs: 3000 },
      timers: c.timers,
      now: c.now,
    });
    await c.advance(5000);
    expect(lone.status).toBe('ready');
    net.cut();
    await c.advance(2000);
    expect(lone.status).toBe('ready');
    await c.advance(3000);
    expect(lone.status).toBe('closed');
    expect(c.pending()).toBe(0);

    // 房主有開心跳 → 客人一直聽得到
    const c2 = clock();
    const hub2 = createHub<HubOut>({
      version: 1,
      newToken: () => 't',
      admit: () => 0,
      onJoin: () => {},
      onMessage: () => {},
      heartbeat: { intervalMs: 1000, timeoutMs: 3000 },
      timers: c2.timers,
      now: c2.now,
    });
    const fine = createPeerClient<HubOut, HubOut>(clientEnd(hub2), {
      version: 1,
      heartbeat: { intervalMs: 1000, timeoutMs: 3000 },
      timers: c2.timers,
      now: c2.now,
    });
    await c2.advance(60_000);
    expect(fine.status).toBe('ready');
    fine.close();
    await settle();
    expect(fine.status).toBe('closed');
  });

  it('房主關閉後不再排計時器', async () => {
    const c = clock();
    const hub = createHub<HubOut>({
      version: 1,
      newToken: () => 't',
      admit: () => 0,
      onJoin: () => {},
      onMessage: () => {},
      heartbeat: true,
      timers: c.timers,
      now: c.now,
    });
    clientEnd(hub).send({ t: 'hello', v: 1 });
    await c.advance(100);
    expect(c.pending()).toBe(1);
    hub.close();
    expect(c.pending()).toBe(0);
  });
});

describe('閒置偵測', () => {
  it('客人連著但太久沒送訊息：只通知一次；心跳不算活動；他動了之後重新計時', async () => {
    const c = clock();
    const idle: number[] = [];
    const hub = createHub<HubOut>({
      version: 1,
      newToken: () => 't',
      admit: () => 0,
      onJoin: () => {},
      onMessage: () => {},
      heartbeat: { intervalMs: 1000, timeoutMs: 5000 },
      idleMs: 10_000,
      onIdle: (id) => void idle.push(id as number),
      timers: c.timers,
      now: c.now,
    });
    const client = createPeerClient<HubOut, HubOut>(clientEnd(hub), { version: 1 });
    await settle();
    await c.advance(9000);
    expect(idle).toEqual([]);
    await c.advance(3000);
    expect(idle).toEqual([0]);
    await c.advance(30_000);
    expect(idle).toEqual([0]); // 不重複通知
    expect(client.status).toBe('ready'); // 閒置不等於斷線，連線還在
    client.send({ n: 1 });
    await c.advance(1000);
    await c.advance(15_000);
    expect(idle).toEqual([0, 0]);
  });

  it('idleMs 必須大於 0', () => {
    expect(() =>
      createHub<HubOut>({
        version: 1,
        newToken: () => 't',
        admit: () => 0,
        onJoin: () => {},
        onMessage: () => {},
        idleMs: 0,
      }),
    ).toThrow(RangeError);
  });
});

describe('輪替制套件的選項', () => {
  type FromHost = FromHub<KitToGuest<ToyView, ToyEvent>>;
  const connect = (host: ReturnType<typeof createHost<unknown, ToyAction, ToyView, ToyEvent>>) => {
    const [guestEnd, hostEnd] = loopbackPair<ToHub, FromHost>();
    host.attach(hostEnd);
    return guestEnd;
  };
  const make = (c: ReturnType<typeof clock>, extra: object = {}) =>
    createHost({
      game: toyGame,
      setup: { seats: ['human', 'human'], secrets: [1, 2] },
      timers: c.timers,
      now: c.now,
      newToken: () => 'tk',
      ...extra,
    }) as unknown as ReturnType<typeof createHost<unknown, ToyAction, ToyView, ToyEvent>>;

  it('一次送太多動作：整批拒絕；沒傳 limits 時用預設值', async () => {
    const c = clock();
    const host = make(c, { limits: { maxBatchActions: 3 } });
    const a = createGuest<ToyAction, ToyView, ToyEvent>(connect(host));
    await settle();
    const four = Array.from({ length: 4 }, () => ({ type: 'bump', player: 0 }) as ToyAction);
    expect(await a.submit(...four)).toEqual({ ok: false, reason: 'too-many-actions' });
    expect(a.getState().step).toBe(0);
    expect(await a.submit(...four.slice(0, 3))).toMatchObject({ ok: true, applied: 3 });

    const def = make(c);
    const b = createGuest<ToyAction, ToyView, ToyEvent>(connect(def));
    await settle();
    const many = Array.from(
      { length: DEFAULT_HOST_LIMITS.maxBatchActions + 1 },
      () => ({ type: 'bump', player: 0 }) as ToyAction,
    );
    expect(await b.submit(...many)).toEqual({ ok: false, reason: 'too-many-actions' });
  });

  it('房主通知客人閒置、客人偵測房主斷線；都只是選項，不傳就維持原本行為', async () => {
    const c = clock();
    const idle: number[] = [];
    const host = make(c, {
      heartbeat: { intervalMs: 1000, timeoutMs: 4000 },
      guestIdleMs: 20_000,
      onGuestIdle: (seat: number) => void idle.push(seat),
    });
    const a = createGuest<ToyAction, ToyView, ToyEvent>(connect(host), {
      heartbeat: { intervalMs: 1000, timeoutMs: 4000 },
      timers: c.timers,
      now: c.now,
    });
    const b = createGuest<ToyAction, ToyView, ToyEvent>(connect(host));
    await settle();
    await c.advance(15_000);
    await a.submit({ type: 'bump', player: 0 }); // a 在 15 秒時動了
    await c.advance(10_000);
    expect(idle).toEqual([1]); // 只有沒動的 b（座位 1）
    expect(a.getState().status).toBe('playing');
    expect(b.getState().status).toBe('playing');
    host.close();
    await settle();
    expect(a.getState().status).toBe('closed');
  });
});
