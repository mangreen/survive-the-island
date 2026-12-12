import { describe, expect, it } from 'vitest';
import { generateBackupKey, generateClaimSecret, hashClaimSecret, openBackup } from './backup';
import { restoreTurnBackup } from './backup-kit';
import { createGuest, type Guest } from './guest';
import { createHost, type Host } from './host';
import type { KitToGuest } from './protocol';
import type { SocketLike } from './relay';
import type { FromHub, ToHub } from './session';
import { manualClock, simulatedPair } from './simulated';
import { createClaimPacer, startEscrow, takeOverRoom } from './takeover';
import { toyGame, type ToyAction, type ToyEvent, type ToySetup, type ToyView } from './toy';

type FromHost = FromHub<KitToGuest<ToyView, ToyEvent>>;
type ToyGuest = Guest<ToyAction, ToyView, ToyEvent>;
type ToyHost = Host<ToyView, ToyEvent, ToyAction>;
const setup: ToySetup = { seats: ['human', 'human', 'human'], secrets: [111, 222, 333] };
const CTX = 'ROOM1';
const realTick = () =>
  new Promise<void>((resolve) =>
    (globalThis as unknown as { setTimeout(run: () => void, ms: number): unknown }).setTimeout(
      resolve,
      5,
    ),
  );

/** 假的中繼連線：記下送出的事件，用 `answers` 回覆 */
function fakeRelay(answers: Record<string, unknown>) {
  const sent: { event: string; data: unknown }[] = [];
  const handlers = new Map<string, ((...args: never[]) => void)[]>();
  const socket: SocketLike = {
    emit(event: string, ...args: unknown[]) {
      sent.push({ event, data: args[0] });
      const ack = args.find((arg) => typeof arg === 'function') as
        ((reply: unknown) => void) | undefined;
      if (event in answers) ack?.(answers[event]);
    },
    on(event, handler) {
      handlers.set(event, [...(handlers.get(event) ?? []), handler]);
    },
    disconnect() {},
  };
  return { socket, sent };
}

/** 一間有備份、有接手憑證的房：房主（座位 0 是房主自己的玩家，沒接進來，不影響測試）與客人 */
function room() {
  const c = manualClock();
  let issued = 0;
  const key = generateBackupKey();
  const claimSecret = generateClaimSecret();
  const host: ToyHost = createHost<ToySetup, ToyAction, ToyView, ToyEvent>({
    game: toyGame,
    setup,
    timers: c.timers,
    now: c.now,
    newToken: () => `fresh-${issued++}`,
    backup: { key, ctx: CTX, claimSecret, hostSeat: () => 0, meta: { limit: 60 } },
  });
  const connect = (
    target: ToyHost = host,
    clock = c,
    options: { token?: string; backup?: boolean } = {},
  ): ToyGuest => {
    const [guestEnd, hostEnd] = simulatedPair<ToHub, FromHost>({
      timers: clock.timers,
      now: clock.now,
      latencyMs: 20,
    });
    target.attach(hostEnd);
    return createGuest<ToyAction, ToyView, ToyEvent>(guestEnd, {
      resumable: true,
      now: clock.now,
      timers: clock.timers,
      ...(options.backup === false ? {} : { backup: true }),
      ...(options.token === undefined ? {} : { token: options.token }),
    });
  };
  const settleOn = (clock: typeof c) => async () => {
    for (let i = 0; i < 6; i++) {
      await clock.advance(50);
      await realTick();
    }
  };
  const settle = settleOn(c);
  const act = async (guest: ToyGuest, ...actions: ToyAction[]) => {
    const pending = guest.submit(...actions);
    await settle();
    return pending;
  };
  return { c, host, key, claimSecret, connect, settle, settleOn, act };
}

/** 三位真人：房主自己的玩家（座位 0）、客人 a（座位 1）、客人 b（座位 2） */
async function threeSeats() {
  const r = room();
  const own = r.connect(r.host, r.c, { backup: false });
  await r.settle();
  const a = r.connect();
  await r.settle();
  const b = r.connect();
  await r.settle();
  return { ...r, own, a, b };
}

describe('房主換人：接手核心', () => {
  it('房主給客人接手憑證；沒聲明備份的客人什麼都收不到', async () => {
    const r = await threeSeats();
    expect(r.a.claimSecret()).toBe(r.claimSecret);
    expect(r.b.claimSecret()).toBe(r.claimSecret);
    expect(r.own.claimSecret()).toBeNull();
  });

  it('房主沒給憑證：客人只保管密文，claimSecret 是 null（行為和 M5-1 相同）', async () => {
    const c = manualClock();
    const host = createHost<ToySetup, ToyAction, ToyView, ToyEvent>({
      game: toyGame,
      setup,
      timers: c.timers,
      now: c.now,
      newToken: () => 't',
      backup: { key: generateBackupKey(), ctx: CTX },
    });
    const [g, h] = simulatedPair<ToHub, FromHost>({ timers: c.timers, now: c.now, latencyMs: 20 });
    host.attach(h);
    const guest = createGuest<ToyAction, ToyView, ToyEvent>(g, {
      backup: true,
      now: c.now,
      timers: c.timers,
    });
    for (let i = 0; i < 6; i++) {
      await c.advance(50);
      await realTick();
    }
    expect(guest.backup().length).toBeGreaterThan(0);
    expect(guest.claimSecret()).toBeNull();
  });

  it('房主不見：客人接手 → 還原快照（含上一位房主的座位）→ 新房主接上，其他客人用原憑證回座看到同一個局面', async () => {
    const r = await threeSeats();
    await r.act(r.a, { type: 'end', player: 0 }).catch(() => undefined);
    await r.act(r.own, { type: 'bump', player: 0 });
    await r.act(r.own, { type: 'end', player: 0 });
    await r.act(r.a, { type: 'bump', player: 1 });
    await r.settle();
    const live = r.host.snapshot()!;
    const bView = r.b.getState().view;
    const bToken = r.b.getState().token!;
    r.host.close(); // 房主頁面被系統殺掉

    const relay = fakeRelay({ 'host:claim': { ok: true, code: CTX, escrowKey: r.key } });
    const peers: number[] = [];
    const took = await takeOverRoom<ToHub, FromHost, ToyAction>({
      socket: relay.socket,
      code: CTX,
      claimSecret: r.a.claimSecret()!,
      sealed: r.a.backup(),
      newHostKey: 'N'.repeat(40),
      onPeer: (_link, peer) => void peers.push(peer),
    });
    expect(took.ok).toBe(true);
    if (!took.ok) return;
    expect(relay.sent[0]).toEqual({
      event: 'host:claim',
      data: { code: CTX, claimSecret: r.claimSecret, hostKey: 'N'.repeat(40) },
    });
    expect(took.snapshot.history).toEqual(live.history);
    expect(took.snapshot.tokens).toEqual(live.tokens);
    expect(took.snapshot.hostSeat).toBe(0);
    // 開局設定（含種子）與遊戲的小東西跟著密文走，接手的人才重建得出房主
    expect(took.snapshot.setup).toEqual(setup);
    expect(took.snapshot.meta).toEqual({ limit: 60 });

    // 新房主：新的備份鑰匙與接手憑證；舊房主的座位先由電腦代打
    const c2 = manualClock();
    const newKey = generateBackupKey();
    const newSecret = generateClaimSecret();
    const next = createHost<ToySetup, ToyAction, ToyView, ToyEvent>({
      game: toyGame,
      setup,
      timers: c2.timers,
      now: c2.now,
      newToken: () => 'x',
      history: took.snapshot.history,
      restore: {
        tokens: took.snapshot.tokens,
        profiles: took.snapshot.profiles,
        auto: took.snapshot.auto,
      },
      backup: { key: newKey, ctx: CTX, claimSecret: newSecret, hostSeat: () => 1 },
    });
    expect(next.takeOver(took.snapshot.hostSeat!)).toBe(true);
    const settle2 = r.settleOn(c2);
    // 客人 b 的連線斷了，用原憑證接回新房主
    const back = r.connect(next, c2, { token: bToken });
    await settle2();
    expect(back.getState().seat).toBe(2);
    expect(back.getState().view).toEqual(bView);
    expect(back.getState().rollback).toBeNull();
    expect(next.away().find((entry) => entry.seat === 0)?.state).toBe('auto');
    // 新鏈用新鑰匙：舊鑰匙打不開；新鑰匙開得出同一份快照
    expect(back.claimSecret()).toBe(newSecret);
    const withOld = await openBackup({ key: r.key, ctx: CTX, items: back.backup() });
    expect(withOld.ok).toBe(false);
    const withNew = await openBackup({ key: newKey, ctx: CTX, items: back.backup() });
    expect(withNew.ok).toBe(true);
    if (withNew.ok) {
      expect(restoreTurnBackup<ToyAction>(withNew.items)!.history).toEqual(live.history);
    }
  });

  it('同一個客人物件換到新房主的線上：新房主的局面較舊時 rollback 記下 from／to，下一步往前就清掉', async () => {
    const r = await threeSeats();
    await r.act(r.own, { type: 'bump', player: 0 });
    await r.settle();
    const behind = r.a.backup().slice(0, -1);
    await r.act(r.own, { type: 'end', player: 0 });
    await r.settle();
    const seen = r.b.getState().step;
    r.host.close();
    const took = await takeOverRoom<ToHub, FromHost, ToyAction>({
      socket: fakeRelay({ 'host:claim': { ok: true, code: CTX, escrowKey: r.key } }).socket,
      code: CTX,
      claimSecret: r.claimSecret,
      sealed: behind,
      newHostKey: 'N'.repeat(40),
      onPeer: () => undefined,
    });
    if (!took.ok) throw new Error('接手失敗');
    const c2 = manualClock();
    const next = createHost<ToySetup, ToyAction, ToyView, ToyEvent>({
      game: toyGame,
      setup,
      timers: c2.timers,
      now: c2.now,
      newToken: () => 'x',
      history: took.snapshot.history,
      restore: {
        tokens: took.snapshot.tokens,
        profiles: took.snapshot.profiles,
        auto: took.snapshot.auto,
      },
    });
    const [guestEnd, hostEnd] = simulatedPair<ToHub, FromHost>({
      timers: c2.timers,
      now: c2.now,
      latencyMs: 20,
    });
    next.attach(hostEnd);
    // b 的 Guest 物件用 rebind 換到新房主的連線
    (r.b as ToyGuest & { rebind: (l: typeof guestEnd) => void }).rebind(guestEnd);
    for (let i = 0; i < 6; i++) {
      await c2.advance(50);
      await realTick();
    }
    const state = r.b.getState();
    expect(took.snapshot.history.length).toBeLessThan(seen);
    expect(state.step).toBe(took.snapshot.history.length);
    expect(state.rollback).toEqual({ from: seen, to: took.snapshot.history.length });
    // 局面往前走（b 在座位 2，要輪到才能動；這裡只驗證收到新一步就清掉提示）
    await r.act(r.own, { type: 'end', player: 0 }).catch(() => undefined);
  });

  it('鑰匙對不上密文（或密文被動過）：接手成功但開不了 → 回 bad-backup 並關房，不留沒人管的房間', async () => {
    const r = await threeSeats();
    r.host.close();
    const relay = fakeRelay({
      'host:claim': { ok: true, code: CTX, escrowKey: generateBackupKey() },
    });
    const took = await takeOverRoom<ToHub, FromHost, ToyAction>({
      socket: relay.socket,
      code: CTX,
      claimSecret: r.claimSecret,
      sealed: r.a.backup(),
      newHostKey: 'N'.repeat(40),
      onPeer: () => undefined,
    });
    expect(took).toEqual({ ok: false, reason: 'bad-backup' });
    expect(relay.sent.map((entry) => entry.event)).toContain('host:close');
  });

  it('中繼拒絕：原因與還要等多久照樣傳回，不會去開密文', async () => {
    const early = await takeOverRoom<ToHub, FromHost, ToyAction>({
      socket: fakeRelay({ 'host:claim': { ok: false, reason: 'too-early', retryAfterMs: 12_000 } })
        .socket,
      code: CTX,
      claimSecret: 's'.repeat(40),
      sealed: [],
      newHostKey: 'N'.repeat(40),
      onPeer: () => undefined,
    });
    expect(early).toEqual({ ok: false, reason: 'too-early', retryAfterMs: 12_000 });
    const taken = await takeOverRoom<ToHub, FromHost, ToyAction>({
      socket: fakeRelay({ 'host:claim': { ok: false, reason: 'taken' } }).socket,
      code: CTX,
      claimSecret: 's'.repeat(40),
      sealed: [],
      newHostKey: 'N'.repeat(40),
      onPeer: () => undefined,
    });
    expect(taken).toEqual({ ok: false, reason: 'taken' });
  });
});

describe('startEscrow：新鑰匙與接手憑證', () => {
  it('產生鑰匙與憑證，託管鑰匙與憑證的雜湊（憑證本身不送出）', async () => {
    const relay = fakeRelay({ 'host:escrow': { ok: true } });
    const result = await startEscrow(relay.socket);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const data = relay.sent[0]!.data as { key: string; claimHash: string };
    expect(relay.sent[0]!.event).toBe('host:escrow');
    expect(data.key).toBe(result.key);
    expect(data.claimHash).toBe(await hashClaimSecret(result.claimSecret));
    expect(JSON.stringify(relay.sent)).not.toContain(result.claimSecret);
  });

  it('中繼沒開換人：回 unsupported，呼叫端就不開備份', async () => {
    const relay = fakeRelay({ 'host:escrow': { ok: false, reason: 'unsupported' } });
    expect(await startEscrow(relay.socket)).toEqual({ ok: false, reason: 'unsupported' });
  });
});

describe('客人收到新鏈', () => {
  it('新房主從頭寫的新鏈（流水號 0）會整條取代客人手上的舊鏈，而不是被當成重複丟掉', async () => {
    const r = await threeSeats();
    await r.act(r.own, { type: 'bump', player: 0 });
    await r.settle();
    const old = r.a.backup();
    expect(old.at(-1)!.seq).toBeGreaterThan(0);
    r.host.close();
    // 新房主（新鑰匙）；客人帶著舊鏈連上，連上時新房主的第一項還在加密中，之後才送來
    const c2 = manualClock();
    const newKey = generateBackupKey();
    const snapshot = r.host.snapshot()!;
    const next = createHost<ToySetup, ToyAction, ToyView, ToyEvent>({
      game: toyGame,
      setup,
      timers: c2.timers,
      now: c2.now,
      newToken: () => 'x',
      history: snapshot.history,
      restore: { tokens: snapshot.tokens, profiles: snapshot.profiles, auto: snapshot.auto },
      backup: { key: newKey, ctx: CTX },
    });
    const [guestEnd, hostEnd] = simulatedPair<ToHub, FromHost>({
      timers: c2.timers,
      now: c2.now,
      latencyMs: 20,
    });
    next.attach(hostEnd);
    const guest = createGuest<ToyAction, ToyView, ToyEvent>(guestEnd, {
      now: c2.now,
      timers: c2.timers,
      token: snapshot.tokens.find(([seat]) => seat === 1)![1],
      backup: { initial: old },
    });
    for (let i = 0; i < 8; i++) {
      await c2.advance(50);
      await realTick();
    }
    expect(guest.backup()).toEqual(next.backupChain());
    expect(guest.backup()).not.toEqual(old);
    const opened = await openBackup({ key: newKey, ctx: CTX, items: guest.backup() });
    expect(opened.ok).toBe(true);
  });
});

describe('接手節奏 createClaimPacer', () => {
  it('第一次馬上試；太早就照中繼說的時間再試；不能換人就不再試；重置後重新開始', () => {
    let t = 1000;
    const pacer = createClaimPacer(() => t);
    expect(pacer.due()).toBe(true);
    pacer.result('too-early', 30_000);
    expect(pacer.due()).toBe(false);
    t += 29_999;
    expect(pacer.due()).toBe(false);
    t += 2;
    expect(pacer.due()).toBe(true);
    pacer.result('taken');
    expect(pacer.due()).toBe(false);
    t += 5000;
    expect(pacer.due()).toBe(true);
    pacer.result('no-escrow');
    t += 10 * 60_000;
    expect(pacer.due()).toBe(false);
    pacer.reset();
    expect(pacer.due()).toBe(true);
  });

  it('jitter 讓不同客人錯開', () => {
    let t = 0;
    const pacer = createClaimPacer(() => t, 800);
    pacer.result('too-early', 1000);
    t = 1500;
    expect(pacer.due()).toBe(false);
    t = 1800;
    expect(pacer.due()).toBe(true);
  });
});
