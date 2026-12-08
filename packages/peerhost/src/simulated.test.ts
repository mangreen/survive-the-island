import { describe, expect, it } from 'vitest';
import { createGuest } from './guest';
import { createHost } from './host';
import { manualClock, seededRandom, simulatedPair } from './simulated';
import type { KitToGuest } from './protocol';
import { createHub, createPeerClient, type FromHub, type ToHub } from './session';
import { toyGame, type ToyAction, type ToyEvent, type ToySetup, type ToyView } from './toy';

describe('虛擬時鐘與亂數', () => {
  it('依到期順序執行計時器，執行中新排的也會跑到', async () => {
    const c = manualClock();
    const log: string[] = [];
    c.timers.set(() => log.push('b'), 20);
    c.timers.set(() => {
      log.push('a');
      c.timers.set(() => log.push('a2'), 5);
    }, 10);
    const dropped = c.timers.set(() => log.push('x'), 15);
    c.timers.clear(dropped);
    await c.advance(30);
    expect(log).toEqual(['a', 'a2', 'b']);
    expect(c.now()).toBe(30);
    expect(c.pending()).toBe(0);
  });

  it('同一個種子的亂數一樣，不同種子不一樣', () => {
    const a = seededRandom(7);
    const b = seededRandom(7);
    const seq = (r: () => number) => [r(), r(), r(), r()];
    expect(seq(a)).toEqual(seq(b));
    expect(seq(seededRandom(8))).not.toEqual(seq(seededRandom(7)));
    const r = seededRandom(3);
    for (let i = 0; i < 100; i++) expect(r()).toBeGreaterThanOrEqual(0);
  });
});

describe('simulatedPair', () => {
  it('有延遲：到了時間才收到，兩個方向各自計', async () => {
    const c = manualClock();
    const [a, b] = simulatedPair<string, string>({
      timers: c.timers,
      now: c.now,
      latencyMs: 50,
    });
    const gotB: string[] = [];
    const gotA: string[] = [];
    b.onMessage((m) => gotB.push(m));
    a.onMessage((m) => gotA.push(m));
    a.send('hi');
    await c.advance(49);
    expect(gotB).toEqual([]);
    await c.advance(1);
    expect(gotB).toEqual(['hi']);
    b.send('yo');
    await c.advance(50);
    expect(gotA).toEqual(['yo']);
  });

  it('可靠模式：抖動很大也依序、不掉', async () => {
    const c = manualClock();
    const [a, b] = simulatedPair<number, number>({
      timers: c.timers,
      now: c.now,
      latencyMs: 10,
      jitterMs: 500,
      lossRate: 1, // 可靠模式不會掉
    });
    const got: number[] = [];
    b.onMessage((m) => got.push(m));
    for (let i = 0; i < 50; i++) a.send(i);
    await c.advance(5000);
    expect(got).toEqual(Array.from({ length: 50 }, (_, i) => i));
  });

  it('不可靠模式：會掉也會亂序，而且同一個種子結果一樣', async () => {
    const run = async (seed: number) => {
      const c = manualClock();
      const [a, b] = simulatedPair<number, number>({
        timers: c.timers,
        now: c.now,
        reliable: false,
        latencyMs: 10,
        jitterMs: 100,
        lossRate: 0.3,
        random: seededRandom(seed),
      });
      const got: number[] = [];
      b.onMessage((m) => got.push(m));
      for (let i = 0; i < 100; i++) a.send(i);
      await c.advance(1000);
      return got;
    };
    const first = await run(5);
    expect(first.length).toBeGreaterThan(40);
    expect(first.length).toBeLessThan(100);
    expect(first).not.toEqual([...first].sort((x, y) => x - y)); // 有亂序
    expect(await run(5)).toEqual(first);
  });

  it('訊息會轉成 JSON 再還原（不會共用物件）', async () => {
    const c = manualClock();
    const [a, b] = simulatedPair<{ n: number }, never>({ timers: c.timers, now: c.now });
    const got: { n: number }[] = [];
    b.onMessage((m) => got.push(m));
    const sent = { n: 1 };
    a.send(sent);
    sent.n = 2;
    await c.advance(1);
    expect(got).toEqual([{ n: 1 }]);
    expect(got[0]).not.toBe(sent);
  });

  it('黑洞：cut 之後送的與在路上的訊息都消失、連線不關；heal 之後恢復', async () => {
    const c = manualClock();
    const [a, b, net] = simulatedPair<string, string>({
      timers: c.timers,
      now: c.now,
      latencyMs: 10,
    });
    const got: string[] = [];
    let closed = 0;
    b.onMessage((m) => got.push(m));
    b.onClose(() => closed++);
    a.send('在路上');
    net.cut();
    expect(net.isCut).toBe(true);
    a.send('黑洞裡');
    await c.advance(100);
    expect(got).toEqual([]);
    expect(closed).toBe(0);
    net.heal();
    a.send('恢復了');
    await c.advance(100);
    expect(got).toEqual(['恢復了']);
    expect(net.inFlight()).toBe(0);
  });

  it('drop：兩端都收到 onClose，之後送的訊息不會到', async () => {
    const c = manualClock();
    const [a, b, net] = simulatedPair<string, string>({ timers: c.timers, now: c.now });
    const closes: string[] = [];
    a.onClose(() => closes.push('a'));
    b.onClose(() => closes.push('b'));
    const got: string[] = [];
    b.onMessage((m) => got.push(m));
    net.drop();
    a.send('晚了');
    await c.advance(10);
    expect(closes.sort()).toEqual(['a', 'b']);
    expect(got).toEqual([]);
  });

  it('set 可以中途改網路狀況；buffered 反映還在路上的資料量', async () => {
    const c = manualClock();
    const [a, b, net] = simulatedPair<string, string>({
      timers: c.timers,
      now: c.now,
      latencyMs: 10,
    });
    const times: number[] = [];
    b.onMessage(() => times.push(c.now()));
    a.send('x'.repeat(100));
    expect(a.buffered?.()).toBeGreaterThan(100);
    expect(b.buffered?.()).toBe(0);
    await c.advance(10);
    expect(a.buffered?.()).toBe(0);
    net.set({ latencyMs: 200 });
    a.send('y');
    await c.advance(199);
    expect(times).toEqual([10]);
    await c.advance(1);
    expect(times).toEqual([10, 210]);
  });
});

describe('RTT（來回時間）', () => {
  const rig = (latencyMs: number) => {
    const c = manualClock();
    const hub = createHub<string>({
      version: 1,
      newToken: () => 't',
      admit: () => 0,
      onJoin: () => {},
      onMessage: () => {},
      heartbeat: { intervalMs: 1000, timeoutMs: 5000 },
      timers: c.timers,
      now: c.now,
    });
    const [guestEnd, hubEnd, net] = simulatedPair<ToHub, FromHub<string>>({
      timers: c.timers,
      now: c.now,
      latencyMs,
    });
    hub.attach(hubEnd);
    const client = createPeerClient<string, string>(guestEnd, {
      version: 1,
      heartbeat: { intervalMs: 1000, timeoutMs: 5000 },
      timers: c.timers,
      now: c.now,
    });
    return { c, hub, client, net };
  };

  it('房主與客人都量得到來回時間（單程 40 ms → 約 80 ms）', async () => {
    const { c, hub, client } = rig(40);
    expect(hub.rtt(0)).toBeNull();
    expect(client.rtt).toBeNull();
    await c.advance(3500);
    expect(hub.rtt(0)).toBeCloseTo(80, 0);
    expect(client.rtt).toBeCloseTo(80, 0);
  });

  it('網路變慢之後會平滑地跟上，而不是一下跳過去', async () => {
    const { c, hub, net } = rig(10);
    await c.advance(3500);
    expect(hub.rtt(0)).toBeCloseTo(20, 0);
    net.set({ latencyMs: 110 });
    await c.advance(1000);
    const once = hub.rtt(0)!;
    expect(once).toBeGreaterThan(20);
    expect(once).toBeLessThan(220);
    await c.advance(20_000);
    expect(hub.rtt(0)).toBeCloseTo(220, -1);
  });

  it('沒連線、或沒開心跳就是 null；舊版對方不回 pong 也不會壞', async () => {
    const c = manualClock();
    const hub = createHub<string>({
      version: 1,
      newToken: () => 't',
      admit: () => 0,
      onJoin: () => {},
      onMessage: () => {},
    });
    expect(hub.rtt(0)).toBeNull();
    const [guestEnd, hubEnd] = simulatedPair<ToHub, FromHub<string>>({
      timers: c.timers,
      now: c.now,
    });
    hub.attach(hubEnd);
    const client = createPeerClient<string, string>(guestEnd, { version: 1 });
    await c.advance(10_000);
    expect(client.status).toBe('ready');
    expect(hub.rtt(0)).toBeNull();
    // 沒有時間戳的 pong（舊版）不會量出數字也不會丟錯
    hubEnd.send({ t: 'pong' });
    guestEnd.send({ t: 'pong' });
    await c.advance(10);
    expect(client.rtt).toBeNull();
  });
});

describe('廣播與反壓', () => {
  type Out = { n: number };
  function room(count: number, maxBuffered?: number) {
    const c = manualClock();
    const ids = new Map<number, number[]>();
    const hub = createHub<Out>({
      version: 1,
      newToken: () => `t${ids.size}`,
      admit: (taken) => (taken.size < count ? taken.size : null),
      onJoin: () => {},
      onMessage: () => {},
      ...(maxBuffered === undefined ? {} : { maxBuffered }),
      timers: c.timers,
      now: c.now,
    });
    const nets = [];
    for (let i = 0; i < count; i++) {
      const [guestEnd, hubEnd, net] = simulatedPair<ToHub, FromHub<Out>>({
        timers: c.timers,
        now: c.now,
        latencyMs: 10,
      });
      hub.attach(hubEnd);
      const got: number[] = [];
      ids.set(i, got);
      createPeerClient<Out, never>(guestEnd, { version: 1 }).onMessage((m) => got.push(m.n));
      nets.push(net);
    }
    return { c, hub, ids, nets };
  }

  it('broadcast 送給每位連線中的客人，也可以排除一位', async () => {
    const { c, hub, ids } = room(3);
    await c.advance(50);
    expect(hub.broadcast({ n: 1 })).toEqual({ sent: [0, 1, 2], dropped: [] });
    expect(hub.broadcast({ n: 2 }, { except: 1 }).sent).toEqual([0, 2]);
    await c.advance(50);
    expect(ids.get(0)).toEqual([1, 2]);
    expect(ids.get(1)).toEqual([1]);
    expect(ids.get(2)).toEqual([1, 2]);
  });

  it('客人的送出佇列塞住時：可丟的訊息不送給他，不可丟的照送', async () => {
    const { c, hub, ids, nets } = room(2, 200);
    await c.advance(50);
    // 讓 1 號客人那條路塞住：先塞很多大訊息（黑洞前已在路上的算 buffered）
    for (let i = 0; i < 5; i++) hub.send(1, { n: 100 + i } as Out);
    // 用一則很大的訊息把 buffered 推過門檻
    hub.send(1, { n: 999, pad: 'x'.repeat(400) } as Out);
    nets[1]!.cut();
    const result = hub.broadcast({ n: 7 }, { droppable: true });
    expect(result).toEqual({ sent: [0], dropped: [1] });
    expect(hub.send(1, { n: 8 }, { droppable: true })).toBe(false);
    // 不可丟的（預設）仍然送出
    expect(hub.send(1, { n: 9 })).toBe(true);
    expect(hub.broadcast({ n: 10 }).sent).toEqual([0, 1]);
    await c.advance(100);
    expect(ids.get(0)).toEqual([7, 10]);
  });

  it('沒有 buffered 的連線不做反壓，沒連線的身分回傳 false', async () => {
    const { c, hub } = room(1, 0);
    await c.advance(50);
    expect(hub.send(5, { n: 1 })).toBe(false);
    expect(hub.send(5, { n: 1 }, { droppable: true })).toBe(false);
  });
});

describe('輪替制套件在壞網路下', () => {
  type FromHost = FromHub<KitToGuest<ToyView, ToyEvent>>;
  const setup: ToySetup = { seats: ['human', 'human'], secrets: [111, 222] };

  it('高延遲加大抖動：兩位客人依序操作，畫面最後一致，也沒有洩漏對方的秘密', async () => {
    const c = manualClock();
    let tokens = 0;
    const host = createHost<ToySetup, ToyAction, ToyView, ToyEvent>({
      game: toyGame,
      setup,
      timers: c.timers,
      newToken: () => `token-${tokens++}`,
    });
    const inbox: string[][] = [[], []];
    const guests = [0, 1].map((i) => {
      const [guestEnd, hostEnd] = simulatedPair<ToHub, FromHost>({
        timers: c.timers,
        now: c.now,
        latencyMs: 120,
        jitterMs: 300,
        random: seededRandom(10 + i),
      });
      host.attach(hostEnd);
      return createGuest<ToyAction, ToyView, ToyEvent>({
        send: (m) => guestEnd.send(m),
        onMessage: (h) => guestEnd.onMessage((m) => (inbox[i]!.push(JSON.stringify(m)), h(m))),
        onClose: (h) => guestEnd.onClose(h),
        close: () => guestEnd.close(),
      });
    });
    await c.advance(2000);
    expect(guests[0]!.getState()).toMatchObject({ status: 'playing', seat: 0 });
    expect(guests[1]!.getState()).toMatchObject({ status: 'playing', seat: 1 });

    const first = guests[0]!.submit({ type: 'bump', player: 0 }, { type: 'end', player: 0 });
    await c.advance(3000);
    expect(await first).toMatchObject({ ok: true });
    const second = guests[1]!.submit({ type: 'bump', player: 1 });
    await c.advance(3000);
    expect(await second).toMatchObject({ ok: true });

    expect(guests[0]!.getState().view?.total).toBe(2);
    expect(guests[1]!.getState().view?.total).toBe(2);
    expect(guests[0]!.getState().step).toBe(guests[1]!.getState().step);
    expect(inbox[1]!.join('')).not.toContain('111');
    expect(inbox[0]!.join('')).not.toContain('222');
  });
});
