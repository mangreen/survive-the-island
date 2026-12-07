import { describe, expect, it } from 'vitest';
import { createGuest, type Guest } from './guest';
import { createHost, type Host, type Timers } from './host';
import { loopbackPair, type Link } from './link';
import type { KitToGuest } from './protocol';
import type { FromHub, ToHub } from './session';
import { toyGame, type ToyAction, type ToyEvent, type ToySetup, type ToyView } from './toy';

const settle = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};

/** 手動推進的計時器 */
function manualTimers() {
  const jobs = new Map<number, { run: () => void; ms: number }>();
  let next = 1;
  const timers: Timers = {
    set(run, ms) {
      jobs.set(next, { run, ms });
      return next++;
    },
    clear: (handle) => void jobs.delete(handle as number),
  };
  const tick = async () => {
    const [id, job] = [...jobs][0] ?? [];
    if (id === undefined) return false;
    jobs.delete(id);
    job!.run();
    await settle();
    return true;
  };
  return { timers, tick, delays: () => [...jobs.values()].map((j) => j.ms) };
}

type FromHost = FromHub<KitToGuest<ToyView, ToyEvent>>;
type GuestLink = Link<FromHost, ToHub>;

interface Table {
  host: Host<ToyView, ToyEvent>;
  clock: ReturnType<typeof manualTimers>;
  /** 每條連線收到的原始訊息（JSON 字串），用來檢查有沒有洩漏 */
  inbox: string[][];
  join(token?: string): Guest<ToyAction, ToyView, ToyEvent>;
  /** 沒有包成 Guest 的原始連線，用來送亂訊息 */
  raw(): GuestLink;
}

function table(setup: ToySetup, pace?: (events: readonly ToyEvent[]) => number): Table {
  const clock = manualTimers();
  let tokens = 0;
  const host = createHost<ToySetup, ToyAction, ToyView, ToyEvent>({
    game: toyGame,
    setup,
    timers: clock.timers,
    newToken: () => `token-${tokens++}`,
    ...(pace ? { pace } : {}),
  });
  const inbox: string[][] = [];
  const connect = (): GuestLink => {
    const [guestEnd, hostEnd] = loopbackPair<ToHub, FromHost>();
    host.attach(hostEnd);
    const log: string[] = [];
    inbox.push(log);
    return {
      send: (m) => guestEnd.send(m),
      onMessage: (h) => guestEnd.onMessage((m) => (log.push(JSON.stringify(m)), h(m))),
      onClose: (h) => guestEnd.onClose(h),
      close: () => guestEnd.close(),
    };
  };
  return {
    host,
    clock,
    inbox,
    join: (token) =>
      createGuest<ToyAction, ToyView, ToyEvent>(connect(), token === undefined ? {} : { token }),
    raw: connect,
  };
}

const humans: ToySetup = { seats: ['human', 'human'], secrets: [111, 222] };

describe('加入與隱藏資訊', () => {
  it('客人領到座位與憑證，只收到自己的畫面', async () => {
    const t = table(humans);
    const a = t.join();
    const b = t.join();
    await settle();
    expect(a.getState()).toMatchObject({ status: 'playing', seat: 0, token: 'token-0' });
    expect(b.getState()).toMatchObject({ status: 'playing', seat: 1, token: 'token-1' });
    expect(a.getState().view?.secret).toBe(111);
    expect(b.getState().view?.secret).toBe(222);
    // 玩幾步之後，客人 b 收到的所有訊息裡都不會出現 a 的秘密
    await a.submit({ type: 'bump', player: 0 }, { type: 'end', player: 0 });
    await b.submit({ type: 'bump', player: 1 });
    expect(t.inbox[1]!.join('')).not.toContain('111');
    expect(t.inbox[0]!.join('')).not.toContain('222');
  });

  it('座位滿了就拒絕', async () => {
    const t = table(humans);
    t.join();
    t.join();
    const c = t.join();
    await settle();
    expect(c.getState()).toMatchObject({ status: 'denied', denied: 'full' });
  });

  it('電腦座位不能被客人領走', async () => {
    const t = table({ seats: ['human', 'bot'], secrets: [1, 2] });
    t.join();
    const second = t.join();
    await settle();
    expect(second.getState().denied).toBe('full');
  });
});

describe('送出動作', () => {
  it('合法動作：所有客人都收到更新，送出的人拿到確認', async () => {
    const t = table(humans);
    const a = t.join();
    const b = t.join();
    await settle();
    const result = await a.submit({ type: 'bump', player: 0 });
    expect(result).toMatchObject({ ok: true, applied: 1 });
    await settle();
    expect(a.getState().view?.total).toBe(1);
    expect(b.getState().view?.total).toBe(1);
    expect(b.getState().events).toEqual([{ type: 'bumped', player: 0 }]);
    expect(b.getState().step).toBe(1);
  });

  it('一次送好幾個：畫面只更新一次；中途被拒絕就停在已經套用的地方', async () => {
    const t = table(humans);
    const a = t.join();
    const b = t.join();
    await settle();
    let updates = 0;
    b.subscribe(() => updates++);
    const result = await a.submit(
      { type: 'bump', player: 0 },
      { type: 'end', player: 0 },
      { type: 'bump', player: 0 }, // 已經輪到別人，這個會被拒絕
    );
    await settle();
    expect(result).toMatchObject({ ok: true, applied: 2 });
    expect(updates).toBe(1);
    expect(b.getState().step).toBe(2);
    expect(b.getState().actor).toBe(1);
  });

  it('沒輪到、替別人出手、全部被拒絕時回傳原因，局面不變', async () => {
    const t = table(humans);
    const a = t.join();
    const b = t.join();
    await settle();
    expect(await b.submit({ type: 'bump', player: 1 })).toEqual({
      ok: false,
      reason: 'not-your-turn',
    });
    expect(await a.submit({ type: 'bump', player: 1 })).toEqual({
      ok: false,
      reason: 'not-your-seat',
    });
    expect(a.getState().step).toBe(0);
    expect(b.getState().step).toBe(0);
  });

  it('亂七八糟的訊息不會讓房主當掉，也不會影響別人', async () => {
    const t = table(humans);
    const a = t.join();
    const evil = t.raw();
    const replies: FromHost[] = [];
    evil.onMessage((m) => replies.push(m));
    await settle();
    for (const junk of [
      null,
      42,
      'x',
      [],
      { t: 'act' },
      { t: 'act', n: 'x', actions: [] },
      { t: 'nope' },
    ]) {
      evil.send(junk as unknown as ToHub); // 還沒入座也沒有格式
    }
    evil.send({ t: 'hello', v: 1 }); // 領走座位 1
    // 入座後亂送：不是物件、格式不對的內容都不理，不會影響房主
    for (const body of [
      null,
      7,
      [],
      { t: 'act' },
      { t: 'act', n: 'x', actions: [] },
      { t: 'nope' },
    ]) {
      evil.send({ t: 'msg', body });
    }
    evil.send({
      t: 'msg',
      body: { t: 'act', n: 7, actions: [{ type: 'bump', player: 13 }, 5, null] },
    }); // 讓遊戲丟錯誤
    evil.send({ t: 'msg', body: { t: 'act', n: 8, actions: [{ nope: true }] } });
    await settle();
    const rejection = (n: number) =>
      replies.find((m) => m.t === 'msg' && m.body.t === 'rejected' && m.body.n === n);
    expect(rejection(7)).toMatchObject({ body: { reason: 'invalid' } });
    expect(rejection(8)).toMatchObject({ body: { reason: 'bad-action' } });
    expect(await a.submit({ type: 'bump', player: 0 })).toMatchObject({ ok: true });
  });
});

describe('電腦座位', () => {
  it('輪到電腦時由房主自己走，等 pace 指定的時間；走到終局', async () => {
    const t = table({ seats: ['human', 'bot'], secrets: [1, 2] }, () => 500);
    const a = t.join();
    await settle();
    expect(t.clock.delays()).toEqual([]); // 輪到真人：不排電腦
    await a.submit({ type: 'end', player: 0 });
    await settle();
    expect(t.clock.delays()).toEqual([500]);
    let guard = 0;
    while (a.getState().view?.over !== true) {
      if (a.getState().actor === 0)
        await a.submit({ type: 'bump', player: 0 }, { type: 'end', player: 0 });
      else await t.clock.tick();
      expect(++guard).toBeLessThan(100);
    }
    expect(a.getState().actor).toBeNull();
    expect(t.clock.delays()).toEqual([]);
  });

  it('一開局就輪到電腦（真人坐後面）：第一位客人入座後才開始走', async () => {
    const t = table({ seats: ['bot', 'human'], secrets: [1, 2] });
    expect(t.clock.delays()).toEqual([]);
    const a = t.join();
    await settle();
    expect(a.getState().seat).toBe(1);
    expect(t.clock.delays()).toEqual([0]);
  });
});

describe('斷線接回', () => {
  it('帶憑證回來拿回原座位和目前的畫面；舊連線被關掉', async () => {
    const t = table(humans);
    const a = t.join();
    t.join();
    await settle();
    await a.submit({ type: 'bump', player: 0 });
    const token = a.getState().token!;
    const back = t.join(token);
    await settle();
    expect(back.getState()).toMatchObject({ status: 'playing', seat: 0, token });
    expect(back.getState().view?.total).toBe(1);
    expect(a.getState().status).toBe('closed');
    expect(await back.submit({ type: 'bump', player: 0 })).toMatchObject({ ok: true });
  });

  it('客人自己斷線後座位保留；亂編的憑證被拒絕', async () => {
    const t = table(humans);
    const a = t.join();
    await settle();
    const token = a.getState().token!;
    a.close();
    await settle();
    const fake = t.join('token-999');
    const real = t.join(token);
    const other = t.join(); // 座位 0 被保留，領到的是座位 1
    await settle();
    expect(fake.getState()).toMatchObject({ status: 'denied', denied: 'bad-token' });
    expect(real.getState().seat).toBe(0);
    expect(other.getState().seat).toBe(1);
  });

  it('關閉的連線送出動作會失敗而不是卡住', async () => {
    const t = table(humans);
    const a = t.join();
    await settle();
    a.close();
    await settle();
    expect(await a.submit({ type: 'bump', player: 0 })).toEqual({ ok: false, reason: 'closed' });
  });
});

describe('記憶體迴路連線', () => {
  it('訊息會經過 JSON、非同步、依序送達；關閉後不再送', async () => {
    const [x, y] = loopbackPair<{ n: number }, { n: number }>();
    const got: number[] = [];
    let closed = 0;
    y.onMessage((m) => got.push(m.n));
    y.onClose(() => closed++);
    x.onClose(() => closed++);
    const sent = { n: 1 };
    x.send(sent);
    x.send({ n: 2 });
    expect(got).toEqual([]);
    await settle();
    expect(got).toEqual([1, 2]);
    x.close();
    x.send({ n: 3 });
    await settle();
    expect(got).toEqual([1, 2]);
    expect(closed).toBe(2);
  });
});
