import {
  generateBackupKey,
  generateClaimSecret,
  loopbackPair,
  openBackup,
  restoreTurnBackup,
  type Timers,
  type ToHub,
} from '@sti/peerhost';
import { chooseAction } from '@sti/room';
import { createRandom, type Action } from '@sti/rules';
import { settings } from '@sti/rules/testing';
import { describe, expect, it } from 'vitest';
import { guestPort, type OnlineGuest } from './guestPort';
import {
  joinLobby,
  openHostLobby,
  type GuestSide,
  type HostSide,
  type JoinRoom,
  type LobbyDeps,
  type OpenRoom,
} from './lobby';
import { becomeHost, type ClaimRoom } from './migration';

async function flush() {
  for (let i = 0; i < 400; i++) await Promise.resolve();
}
const later = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** 手動計時器：`run()` 把排著的工作都跑一遍（電腦代打的節奏要靠它） */
function manualTimers() {
  const jobs: (() => void)[] = [];
  const timers: Timers = { set: (run) => jobs.push(run), clear: () => {} };
  return {
    timers,
    run: () => {
      for (const job of jobs.splice(0)) job();
    },
  };
}

function deps(timers: Timers = manualTimers().timers): LobbyDeps {
  let n = 0;
  let k = 0;
  return {
    entropy: (count) =>
      Uint32Array.from({ length: count }, (_, i) => (i * 2654435761 + 12345) >>> 0),
    newToken: () => `tok-${n++}`,
    hostKey: () => String(k++).repeat(40).slice(0, 40),
    timers,
  };
}

/** 記憶體裡的中繼：房主開房、客人連進來、客人接手（換掉房主）、託管備份鑰匙 */
function fakeRelay() {
  let onPeer: ((link: HostSide, peer: number) => void) | null = null;
  let peers = 0;
  let closed = false;
  const links: GuestSide[] = [];
  const escrow = { key: '', claimSecret: '', times: 0 };
  const open: OpenRoom = async (handler) => {
    onPeer = handler;
    return { ok: true, room: { code: 'ABCDE', close: () => void (closed = true) } };
  };
  const join: JoinRoom = async () => {
    if (!onPeer || closed) return { ok: false, reason: 'no-room' };
    const [guestEnd, hostEnd] = loopbackPair<ToHub, never>();
    onPeer(hostEnd as unknown as HostSide, ++peers);
    links.push(guestEnd as unknown as GuestSide);
    return { ok: true, link: guestEnd as unknown as GuestSide };
  };
  /** 託管：每次換新的鑰匙與憑證 */
  const newEscrow = async () => {
    escrow.key = generateBackupKey();
    escrow.claimSecret = generateClaimSecret();
    escrow.times++;
    return { key: escrow.key, claimSecret: escrow.claimSecret };
  };
  /** 接手：驗憑證、開備份（和 `takeOverRoom` 一樣的順序），成功就換成新房主 */
  const claim: ClaimRoom = async (handler, input) => {
    if (input.claimSecret !== escrow.claimSecret) return { ok: false, reason: 'forbidden' };
    const opened = await openBackup({ key: escrow.key, ctx: 'ABCDE', items: input.sealed });
    const snapshot = opened.ok ? restoreTurnBackup<Action>(opened.items) : null;
    if (!snapshot) return { ok: false, reason: 'bad-backup' };
    onPeer = handler;
    closed = false;
    return { ok: true, room: { code: 'ABCDE', close: () => void (closed = true) }, snapshot };
  };
  return { open, join, links, claim, newEscrow, escrow, isClosed: () => closed };
}

async function playSteps(guests: readonly OnlineGuest[], count: number, kick?: () => void) {
  const random = createRandom([3, 1, 4, 1]);
  for (let i = 0; i < count; i++) {
    let turn = guests.find((g) => (g.getState().view?.actions.length ?? 0) > 0);
    // 輪到電腦（含代打）：讓計時器走，它走完一步再看輪到誰
    for (let wait = 0; !turn && kick && wait < 30; wait++) {
      kick();
      await later();
      await flush();
      turn = guests.find((g) => (g.getState().view?.actions.length ?? 0) > 0);
    }
    const seat = turn?.getState().view;
    if (!turn || !seat) throw new Error('沒人輪到');
    await turn.submit(chooseAction(seat.view, seat.actions, random));
    await later();
    await flush();
  }
}

/**
 * 等備份追上：封存是非同步的（真的加密），房主最後幾步的密文可能還在路上。
 * 真的當機會丟掉這幾步（客人接手後局面退回備份那一步，由 `rollback` 通知）；這裡要測的是接手本身，所以先等穩定。
 */
async function backedUp(guests: readonly OnlineGuest[]) {
  let same = 0;
  let last = -1;
  for (let i = 0; i < 200 && same < 4; i++) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    const sizes = guests.map((g) => g.backup().length);
    const now = sizes.every((n) => n === sizes[0]) ? sizes[0]! : -2;
    same = now === last && now > 0 ? same + 1 : 0;
    last = now;
  }
}

/** 三位真人：房主阿明、客人小華與小美；房主開了備份 */
async function room() {
  const relay = fakeRelay();
  const opened = await openHostLobby(relay.open, settings(3), '阿明', deps(), {
    escrow: relay.newEscrow,
  });
  if (!opened.ok) throw new Error('開房失敗');
  const a = await joinLobby(relay.join, '小華');
  const b = await joinLobby(relay.join, '小美');
  if (!a.ok || !b.ok) throw new Error('連線失敗');
  await later();
  await flush();
  const game = await opened.lobby.start(false);
  if (!game) throw new Error('開局失敗');
  const [sa, sb] = [await a.ready, await b.ready];
  if (!sa.ok || !sb.ok) throw new Error('客人沒入座');
  await later();
  await flush();
  return { relay, game, a, b };
}

describe('房主換人', () => {
  it('客人手上的備份跟著每一步更新，並拿到接手憑證', async () => {
    const t = await room();
    await playSteps([t.game.guest, t.a.guest, t.b.guest], 3);
    expect(t.a.guest.claimSecret()).toBe(t.relay.escrow.claimSecret);
    expect(t.a.guest.backup().length).toBeGreaterThan(0);
    expect(t.b.guest.backup().length).toBe(t.a.guest.backup().length);
    t.game.host.close();
  });

  it('房主不見：客人接手，局面不變、舊房主座位改由電腦代打，另一位客人重連後接回、局面一致、能繼續打', async () => {
    const t = await room();
    await playSteps([t.game.guest, t.a.guest, t.b.guest], 4);
    await backedUp([t.a.guest, t.b.guest]);
    const stepBefore = t.game.host.step();
    const oldSecret = t.a.guest.claimSecret()!;
    const viewB = t.b.guest.getState().view!.view;
    const tokenA = t.a.guest.getState().token!;

    // 房主頁面消失
    t.game.host.close();
    for (const link of t.relay.links) link.close();
    await later();
    await flush();
    expect(t.a.guest.getState().status).toBe('offline');

    const saves: unknown[] = [];
    const clock = manualTimers();
    const result = await becomeHost({
      claim: t.relay.claim,
      escrow: t.relay.newEscrow,
      code: 'ABCDE',
      name: '小華',
      token: tokenA,
      claimSecret: oldSecret,
      sealed: t.a.guest.backup(),
      deps: deps(clock.timers),
      persist: (core) => void saves.push(core),
    });
    if (!result.ok) throw new Error(`接手失敗：${result.reason}`);
    const { game } = result;
    expect(game.seat).toBe(1); // 小華原來的座位
    expect(game.host.step()).toBe(stepBefore);
    expect(game.guest.getState().roster).toEqual(['阿明', '小華', '小美']);
    expect(saves.filter((s) => s !== null).length).toBeGreaterThan(0);
    // 新一輪備份：換了新的鑰匙與憑證
    expect(t.relay.escrow.times).toBe(2);
    expect(t.relay.escrow.claimSecret).not.toBe(oldSecret);

    // 另一位客人重連：同一張憑證接回同一個座位，看到一樣的局面
    const again = await t.relay.join();
    if (!again.ok) throw new Error('客人重連失敗');
    t.b.guest.rebind(again.link);
    await later();
    await flush();
    expect(t.b.guest.getState()).toMatchObject({ status: 'playing', seat: 2 });
    expect(t.b.guest.getState().view!.view).toEqual(viewB);
    expect(t.b.guest.claimSecret()).toBe(t.relay.escrow.claimSecret);

    // 舊房主（座位 0）由電腦代打，局面能一直走下去
    await playSteps([game.guest, t.b.guest], 3, clock.run);
    expect(game.host.step()).toBeGreaterThan(stepBefore);
    game.close();
  });

  it('備份比房主最後的局面舊：新房主從舊的一步開始，其他客人收到撤回通知，畫面換成那一步', async () => {
    const t = await room();
    await playSteps([t.game.guest, t.a.guest, t.b.guest], 4);
    await backedUp([t.a.guest, t.b.guest]);
    const stepBefore = t.game.host.step();
    const seen: { events: readonly unknown[]; step: number }[] = [];
    guestPort(t.b.guest).subscribe?.((r) =>
      seen.push({ events: r.events, step: t.b.guest.getState().step }),
    );
    const sealed = t.a.guest.backup().slice(0, -1); // 最後一步的密文沒送到就當機
    const tokenA = t.a.guest.getState().token!;
    const secret = t.a.guest.claimSecret()!;
    t.game.host.close();
    for (const link of t.relay.links) link.close();
    await later();
    const clock = manualTimers();
    const result = await becomeHost({
      claim: t.relay.claim,
      escrow: t.relay.newEscrow,
      code: 'ABCDE',
      name: '小華',
      token: tokenA,
      claimSecret: secret,
      sealed,
      deps: deps(clock.timers),
    });
    if (!result.ok) throw new Error(result.reason);
    expect(result.game.host.step()).toBe(stepBefore - 1);
    const again = await t.relay.join();
    if (!again.ok) throw new Error('客人重連失敗');
    t.b.guest.rebind(again.link);
    await later();
    await flush();
    expect(t.b.guest.getState().rollback).toEqual({ from: stepBefore, to: stepBefore - 1 });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.events).toEqual([]);
    await playSteps([result.game.guest, t.b.guest], 2, clock.run);
    expect(seen.length).toBeGreaterThan(1);
    result.game.close();
  });

  it('拿不到房主身分（太早、被搶先）就原樣回報原因，不建房主', async () => {
    const t = await room();
    await playSteps([t.game.guest, t.a.guest, t.b.guest], 1);
    const result = await becomeHost({
      claim: async () => ({ ok: false, reason: 'too-early', retryAfterMs: 30_000 }),
      escrow: t.relay.newEscrow,
      code: 'ABCDE',
      name: '小華',
      token: t.a.guest.getState().token!,
      claimSecret: t.a.guest.claimSecret()!,
      sealed: t.a.guest.backup(),
      deps: deps(),
    });
    expect(result).toEqual({ ok: false, reason: 'too-early', retryAfterMs: 30_000 });
    expect(t.relay.escrow.times).toBe(1); // 沒有多託管
    t.game.host.close();
  });

  it('備份裡找不到自己的座位（憑證不對）：關掉剛接到的房間、回報 broken', async () => {
    const t = await room();
    await playSteps([t.game.guest, t.a.guest, t.b.guest], 1);
    const oldSecret = t.a.guest.claimSecret()!;
    t.game.host.close();
    for (const link of t.relay.links) link.close();
    await later();
    const result = await becomeHost({
      claim: t.relay.claim,
      escrow: t.relay.newEscrow,
      code: 'ABCDE',
      name: '小華',
      token: 'not-a-seat-token',
      claimSecret: oldSecret,
      sealed: t.a.guest.backup(),
      deps: deps(),
    });
    expect(result).toEqual({ ok: false, reason: 'broken' });
    expect(t.relay.isClosed()).toBe(true);
  });

  it('接手成功到房主建好之間先到的客人連線不會掉', async () => {
    const t = await room();
    await playSteps([t.game.guest, t.a.guest, t.b.guest], 2);
    await backedUp([t.a.guest, t.b.guest]);
    const viewB = t.b.guest.getState().view!.view;
    const oldSecret = t.a.guest.claimSecret()!;
    t.game.host.close();
    for (const link of t.relay.links) link.close();
    await later();
    // 客人在 claim 完成（換上新處理常式）後、escrow 回來前就連進來
    let early: Promise<unknown> | null = null;
    const result = await becomeHost({
      claim: async (handler, input) => {
        const r = await t.relay.claim(handler, input);
        if (r.ok) early = t.relay.join().then((j) => j.ok && t.b.guest.rebind(j.link));
        return r;
      },
      escrow: async () => {
        await early;
        await later();
        await flush();
        return t.relay.newEscrow();
      },
      code: 'ABCDE',
      name: '小華',
      token: t.a.guest.getState().token!,
      claimSecret: oldSecret,
      sealed: t.a.guest.backup(),
      deps: deps(),
    });
    if (!result.ok) throw new Error(result.reason);
    await later();
    await flush();
    expect(t.b.guest.getState()).toMatchObject({ status: 'playing', seat: 2 });
    expect(t.b.guest.getState().view!.view).toEqual(viewB);
    result.game.close();
  });
});
