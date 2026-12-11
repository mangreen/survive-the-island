import { describe, expect, it } from 'vitest';
import { createGuest, type Guest } from './guest';
import { createHost, type Host } from './host';
import type { Link } from './link';
import type { KitToGuest } from './protocol';
import type { FromHub, ToHub } from './session';
import { manualClock, simulatedPair, type SimulatedControl } from './simulated';
import { toyGame, type ToyAction, type ToyEvent, type ToySetup, type ToyView } from './toy';

type FromHost = FromHub<KitToGuest<ToyView, ToyEvent>>;
type ToyGuest = Guest<ToyAction, ToyView, ToyEvent>;
const setup: ToySetup = { seats: ['human', 'human', 'bot'], secrets: [111, 222, 333] };

function room(
  extra: {
    awayGraceMs?: number;
    onAwayExpired?: (seat: number) => void;
    heartbeat?: boolean;
  } = {},
) {
  const c = manualClock();
  let tokens = 0;
  const host: Host<ToyView, ToyEvent> = createHost<ToySetup, ToyAction, ToyView, ToyEvent>({
    game: toyGame,
    setup,
    timers: c.timers,
    now: c.now,
    newToken: () => `token-${tokens++}`,
    awayGraceMs: extra.awayGraceMs ?? 60_000,
    ...(extra.onAwayExpired ? { onAwayExpired: extra.onAwayExpired } : {}),
    ...(extra.heartbeat ? { heartbeat: { intervalMs: 1000, timeoutMs: 3000 } } : {}),
  });
  const inbox: string[][] = [[], [], []];
  const nets: SimulatedControl[] = [];
  const connect = (i: number, resumable = true, token?: string, existing?: ToyGuest) => {
    const [guestEnd, hostEnd, net] = simulatedPair<ToHub, FromHost>({
      timers: c.timers,
      now: c.now,
      latencyMs: 20,
    });
    nets[i] = net;
    host.attach(hostEnd);
    const link: Link<FromHost, ToHub> = {
      send: (m) => guestEnd.send(m),
      onMessage: (h) => guestEnd.onMessage((m) => (inbox[i]!.push(JSON.stringify(m)), h(m))),
      onClose: (h) => guestEnd.onClose(h),
      close: () => guestEnd.close(),
    };
    if (existing) {
      existing.rebind(link);
      return existing;
    }
    return createGuest<ToyAction, ToyView, ToyEvent>(link, {
      resumable,
      now: c.now,
      ...(token === undefined ? {} : { token }),
      ...(extra.heartbeat ? { heartbeat: { intervalMs: 1000, timeoutMs: 3000 } } : {}),
      timers: c.timers,
    });
  };
  return { c, host, inbox, nets, connect };
}

describe('客人離線與接回', () => {
  it('離線：其他人收到名單與寬限；回來之後名單清空，狀態接回', async () => {
    const r = room();
    const a = r.connect(0);
    const b = r.connect(1);
    await r.c.advance(100);
    expect(a.getState().status).toBe('playing');
    r.nets[1]!.drop();
    await r.c.advance(100);
    expect(b.getState().status).toBe('offline');
    expect(a.getState().away).toEqual([{ seat: 1, state: 'away', graceMs: expect.any(Number) }]);
    expect(a.getState().away[0]!.graceMs).toBeGreaterThan(59_000);
    expect(r.host.away().map((x) => x.seat)).toEqual([1]);

    await r.c.advance(30_000);
    const token = b.getState().token!;
    r.connect(1, true, token, b);
    await r.c.advance(100);
    expect(b.getState()).toMatchObject({ status: 'playing', seat: 1 });
    expect(a.getState().away).toEqual([]);
    expect(b.getState().away).toEqual([]);
    expect(r.host.away()).toEqual([]);
  });

  it('離線時輪到他：局面停著等他（電腦座位照走）；回來就能繼續', async () => {
    const r = room();
    const a = r.connect(0);
    const b = r.connect(1);
    await r.c.advance(100);
    // 輪到 0 號：結束回合 → 輪到 1 號
    const done = a.submit({ type: 'end', player: 0 });
    await r.c.advance(100);
    await done;
    expect(a.getState().actor).toBe(1);
    r.nets[1]!.drop();
    await r.c.advance(5000);
    expect(r.host.step()).toBe(1);
    expect(a.getState().actor).toBe(1); // 還在等 1 號
    r.connect(1, true, b.getState().token!, b);
    await r.c.advance(100);
    const turn = b.submit({ type: 'bump', player: 1 }, { type: 'end', player: 1 });
    await r.c.advance(200);
    expect(await turn).toMatchObject({ ok: true, applied: 2 });
  });

  it('寬限到了、沒有自訂處理：電腦代打，局面往前走；他回來之後接回座位', async () => {
    const r = room({ awayGraceMs: 10_000 });
    const a = r.connect(0);
    const b = r.connect(1);
    await r.c.advance(100);
    const first = a.submit({ type: 'end', player: 0 });
    await r.c.advance(100);
    await first; // 輪到 1 號
    r.nets[1]!.drop();
    await r.c.advance(10_100);
    // 電腦替 1 號走（total 偶數 → bump，之後 end），再輪到 2 號電腦，最後回到 0 號
    expect(a.getState().away).toEqual([{ seat: 1, state: 'auto' }]);
    expect(a.getState().actor).toBe(0);
    expect(r.host.step()).toBeGreaterThan(1);

    // 他回來：代打結束，他的座位還給他；下一輪輪到他時他可以自己走
    r.connect(1, true, b.getState().token!, b);
    await r.c.advance(100);
    expect(b.getState().status).toBe('playing');
    expect(a.getState().away).toEqual([]);
    const second = a.submit({ type: 'end', player: 0 });
    await r.c.advance(200);
    await second;
    expect(a.getState().actor).toBe(1);
    const mine = b.submit({ type: 'bump', player: 1 });
    await r.c.advance(100);
    expect(await mine).toMatchObject({ ok: true });
  });

  it('寬限到了：有自訂處理就交給它，不自動代打；可以決定繼續等，之後仍能改成代打', async () => {
    const asked: number[] = [];
    const r = room({ awayGraceMs: 5000, onAwayExpired: (seat) => asked.push(seat) });
    const a = r.connect(0);
    const b = r.connect(1);
    await r.c.advance(100);
    const first = a.submit({ type: 'end', player: 0 });
    await r.c.advance(100);
    await first;
    r.nets[1]!.drop();
    await r.c.advance(5100);
    expect(asked).toEqual([1]);
    expect(a.getState().away).toEqual([{ seat: 1, state: 'expired' }]);
    r.host.keepWaiting(1);
    await r.c.advance(60_000);
    expect(asked).toEqual([1]); // 不會再問
    expect(a.getState().actor).toBe(1); // 局面停著
    expect(r.host.takeOver(1)).toBe(true);
    await r.c.advance(100);
    expect(a.getState().away).toEqual([{ seat: 1, state: 'auto' }]);
    expect(a.getState().actor).toBe(0);
    expect(b.getState().status).toBe('offline');
  });

  it('不是離線中的座位不能代打；遊戲不支援代打也不行', async () => {
    const r = room();
    r.connect(0);
    r.connect(1);
    await r.c.advance(100);
    expect(r.host.takeOver(0)).toBe(false);
    expect(r.host.takeOver(2)).toBe(false);
  });

  it('心跳偵測到黑洞（沒有任何訊息回來）也算離線', async () => {
    const r = room({ heartbeat: true });
    const a = r.connect(0);
    r.connect(1);
    await r.c.advance(2000);
    r.nets[1]!.cut();
    await r.c.advance(5000);
    expect(a.getState().away.map((x) => x.seat)).toEqual([1]);
  });

  it('代打期間不洩漏離線者的秘密給別人', async () => {
    const r = room({ awayGraceMs: 1000 });
    const a = r.connect(0);
    const b = r.connect(1);
    await r.c.advance(100);
    const first = a.submit({ type: 'end', player: 0 });
    await r.c.advance(100);
    await first;
    r.nets[1]!.drop();
    await r.c.advance(5000);
    expect(r.inbox[0]!.join('')).not.toContain('222');
    expect(b.getState().view?.secret).toBe(222);
  });
});

describe('客人端的 resumable', () => {
  it('沒開 resumable：斷線就是 closed，rebind 沒有作用', async () => {
    const r = room();
    const a = r.connect(0, false);
    await r.c.advance(100);
    r.nets[0]!.drop();
    await r.c.advance(100);
    expect(a.getState().status).toBe('closed');
    r.connect(0, false, a.getState().token!, a);
    await r.c.advance(100);
    expect(a.getState().status).toBe('closed');
  });

  it('自己 close 就是 closed，不會被當成斷線；等待中的 submit 以 closed 結束', async () => {
    const r = room();
    const a = r.connect(0);
    await r.c.advance(100);
    const pending = a.submit({ type: 'bump', player: 0 });
    a.close();
    await r.c.advance(100);
    expect(a.getState().status).toBe('closed');
    expect(await pending).toEqual({ ok: false, reason: 'closed' });
  });

  it('等待接回（offline）時自己 close：狀態變成 closed 並通知', async () => {
    const r = room();
    const a = r.connect(0);
    await r.c.advance(100);
    r.nets[0]!.drop();
    await r.c.advance(100);
    expect(a.getState().status).toBe('offline');
    let notified = 0;
    a.subscribe(() => notified++);
    a.close();
    expect(a.getState().status).toBe('closed');
    expect(notified).toBeGreaterThan(0);
  });

  it('斷線時等待中的動作以 closed 結束；offline 時送動作會被拒絕；接回後可以再送', async () => {
    const r = room();
    const a = r.connect(0);
    await r.c.advance(100);
    r.nets[0]!.set({ latencyMs: 1000 });
    const pending = a.submit({ type: 'bump', player: 0 });
    r.nets[0]!.drop();
    await r.c.advance(100);
    expect(await pending).toEqual({ ok: false, reason: 'closed' });
    expect(a.getState().status).toBe('offline');
    expect(await a.submit({ type: 'bump', player: 0 })).toEqual({ ok: false, reason: 'offline' });
    r.connect(0, true, a.getState().token!, a);
    await r.c.advance(100);
    const again = a.submit({ type: 'bump', player: 0 });
    await r.c.advance(100);
    expect(await again).toMatchObject({ ok: true });
  });

  it('還沒入座就斷線不是 offline（沒有東西可以接回）', async () => {
    const r = room();
    const a = r.connect(0);
    r.nets[0]!.drop(); // 房主還沒回「hi」之前就斷了
    await r.c.advance(100);
    expect(a.getState().status).toBe('closed');
  });

  it('憑證不對（例如房間已經重開）：接回被拒絕，狀態是 denied', async () => {
    const r = room();
    const a = r.connect(0);
    await r.c.advance(100);
    r.nets[0]!.drop();
    await r.c.advance(100);
    const other = room();
    // 另一個房間沒有這張憑證
    const [guestEnd, hostEnd] = simulatedPair<ToHub, FromHost>({
      timers: other.c.timers,
      now: other.c.now,
    });
    other.host.attach(hostEnd);
    a.rebind({
      send: (m) => guestEnd.send(m),
      onMessage: (h) => guestEnd.onMessage(h),
      onClose: (h) => guestEnd.onClose(h),
      close: () => guestEnd.close(),
    });
    await other.c.advance(100);
    expect(a.getState()).toMatchObject({ status: 'denied', denied: 'bad-token' });
  });
});

describe('連線品質（客人量到房主的來回時間）', () => {
  it('開心跳後量得到來回時間（單程 20 毫秒 → 約 40）；沒開心跳、斷線時是 null', async () => {
    const quiet = room();
    const q = quiet.connect(0);
    await quiet.c.advance(5000);
    expect(q.rtt()).toBeNull();

    const r = room({ heartbeat: true });
    const a = r.connect(0);
    expect(a.rtt()).toBeNull();
    await r.c.advance(5000);
    const rtt = a.rtt();
    expect(rtt).not.toBeNull();
    expect(rtt!).toBeGreaterThanOrEqual(35);
    expect(rtt!).toBeLessThanOrEqual(60);
    r.nets[0]!.drop();
    await r.c.advance(100);
    expect(a.rtt()).toBeNull();
  });
});
