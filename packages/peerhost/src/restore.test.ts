import { describe, expect, it } from 'vitest';
import { createGuest, type Guest } from './guest';
import { createHost, type Host, type HostSnapshot } from './host';
import type { KitToGuest } from './protocol';
import type { FromHub, ToHub } from './session';
import { manualClock, simulatedPair } from './simulated';
import { toyGame, type ToyAction, type ToyEvent, type ToySetup, type ToyView } from './toy';

type FromHost = FromHub<KitToGuest<ToyView, ToyEvent>>;
type ToyGuest = Guest<ToyAction, ToyView, ToyEvent>;
type ToyHost = Host<ToyView, ToyEvent, ToyAction>;
const setup: ToySetup = { seats: ['human', 'human', 'bot'], secrets: [111, 222, 333] };

/** 一個房主（可從存檔還原）與連到它的客人 */
function room(from?: HostSnapshot<ToyAction>, extra: { turnLimitMs?: number } = {}) {
  const c = manualClock();
  let issued = 0;
  const changes: HostSnapshot<ToyAction>[] = [];
  const host: ToyHost = createHost<ToySetup, ToyAction, ToyView, ToyEvent>({
    game: toyGame,
    setup,
    timers: c.timers,
    now: c.now,
    newToken: () => `fresh-${issued++}`,
    awayGraceMs: 60_000,
    ...(extra.turnLimitMs ? { turnLimitMs: extra.turnLimitMs } : {}),
    ...(from
      ? {
          history: from.history,
          restore: { tokens: from.tokens, profiles: from.profiles, auto: from.auto },
        }
      : {}),
    onChange: () => {
      const snap = host.snapshot();
      if (snap) changes.push(snap);
    },
  });
  const connect = (token?: string): ToyGuest => {
    const [guestEnd, hostEnd] = simulatedPair<ToHub, FromHost>({
      timers: c.timers,
      now: c.now,
      latencyMs: 20,
    });
    host.attach(hostEnd);
    return createGuest<ToyAction, ToyView, ToyEvent>(guestEnd, {
      resumable: true,
      now: c.now,
      timers: c.timers,
      ...(token === undefined ? {} : { token }),
    });
  };
  return { c, host, connect, changes };
}

describe('房主還原（snapshot／restore）', () => {
  it('snapshot：動作日誌、憑證、名單、代打；有變動就通知', async () => {
    const r = room();
    const a = r.connect();
    const b = r.connect();
    await r.c.advance(100);
    const done = a.submit({ type: 'bump', player: 0 }, { type: 'end', player: 0 });
    await r.c.advance(100);
    await done;
    const snap = r.host.snapshot()!;
    expect(snap.step).toBe(2);
    expect(snap.history).toEqual([
      { type: 'bump', player: 0 },
      { type: 'end', player: 0 },
    ]);
    expect(snap.tokens).toEqual([
      [0, a.getState().token],
      [1, b.getState().token],
    ]);
    expect(snap.auto).toEqual([]);
    expect(r.changes.length).toBeGreaterThan(0);
    expect(r.changes.at(-1)!.step).toBe(2);
  });

  it('還原後：帶舊憑證的人接回原座位、看到同一個局面；陌生憑證被拒絕', async () => {
    const before = room();
    const a = before.connect();
    const b = before.connect();
    await before.c.advance(100);
    const done = a.submit({ type: 'bump', player: 0 }, { type: 'end', player: 0 });
    await before.c.advance(100);
    await done;
    const snap = JSON.parse(JSON.stringify(before.host.snapshot())) as HostSnapshot<ToyAction>;
    const viewA = a.getState().view;
    const viewB = b.getState().view;
    const tokenA = a.getState().token!;
    const tokenB = b.getState().token!;
    before.host.close(); // 模擬房主頁面重整

    const after = room(snap);
    expect(after.host.step()).toBe(2);
    expect(after.host.away().map((x) => x.seat)).toEqual([0, 1]); // 還沒人回來
    const a2 = after.connect(tokenA);
    const b2 = after.connect(tokenB);
    await after.c.advance(100);
    expect(a2.getState()).toMatchObject({ status: 'playing', seat: 0 });
    expect(b2.getState()).toMatchObject({ status: 'playing', seat: 1 });
    expect(a2.getState().view).toEqual(viewA);
    expect(b2.getState().view).toEqual(viewB);
    expect(after.host.away()).toEqual([]);
    // 局面照樣往下走：輪到 1 號
    expect(b2.getState().actor).toBe(1);
    const turn = b2.submit({ type: 'end', player: 1 });
    await after.c.advance(200);
    expect(await turn).toMatchObject({ ok: true });

    const stranger = after.connect('not-a-real-token');
    await after.c.advance(100);
    expect(stranger.getState().status).toBe('denied');
  });

  it('還原後新來的人領不到已經有憑證的座位', async () => {
    const before = room();
    before.connect();
    before.connect();
    await before.c.advance(100);
    const snap = before.host.snapshot()!;
    before.host.close();
    const after = room(snap);
    const late = after.connect(); // 沒帶憑證：真人座位都有人認領了
    await after.c.advance(100);
    expect(late.getState().status).toBe('denied');
  });

  it('還原時代打中的座位繼續代打，回來才還給他', async () => {
    const before = room();
    const a = before.connect();
    const b = before.connect();
    await before.c.advance(100);
    expect(before.host.takeOver(1)).toBe(false); // 沒離線不能代打
    // 1 號離線 → 寬限到了預設代打
    const [, ,] = [a, b, 0];
    b.close();
    await before.c.advance(100);
    await before.c.advance(61_000);
    const snap = before.host.snapshot()!;
    expect(snap.auto).toEqual([1]);
    before.host.close();

    const after = room(snap);
    expect(after.host.away()).toEqual([
      { seat: 0, state: 'away', graceMs: expect.any(Number) },
      { seat: 1, state: 'auto' },
    ]);
    const a2 = after.connect(a.getState().token!);
    await after.c.advance(100);
    expect(a2.getState().status).toBe('playing');
    const b2 = after.connect(b.getState().token!);
    await after.c.advance(100);
    expect(b2.getState().status).toBe('playing');
    expect(after.host.away()).toEqual([]);
  });

  it('還原後第一位真人回來才開始這一步的限時', async () => {
    const before = room(undefined, { turnLimitMs: 30_000 });
    const a = before.connect();
    before.connect();
    await before.c.advance(100);
    const done = a.submit({ type: 'end', player: 0 });
    await before.c.advance(100);
    await done;
    const snap = before.host.snapshot()!;
    const tokenA = a.getState().token!;
    before.host.close();

    const after = room(snap, { turnLimitMs: 30_000 });
    const a2 = after.connect(tokenA);
    await after.c.advance(100);
    expect(a2.getState().clock).toMatchObject({ actor: 1 });
    expect(a2.getState().clock!.ms).toBeGreaterThan(29_000);
  });

  it('沒有實作 history 的遊戲：snapshot 是 null', () => {
    const c = manualClock();
    const host = createHost<ToySetup, ToyAction, ToyView, ToyEvent>({
      game: {
        ...toyGame,
        create: (s, h) => ({ ...toyGame.create(s, h), history: undefined as never }),
      },
      setup,
      timers: c.timers,
      now: c.now,
      newToken: () => 't',
    });
    expect(host.snapshot()).toBeNull();
  });
});
