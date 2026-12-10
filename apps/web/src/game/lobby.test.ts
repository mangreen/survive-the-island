import { loopbackPair, type Timers, type ToHub } from '@sti/peerhost';
import { chooseAction } from '@sti/room';
import { createRandom } from '@sti/rules';
import { settings } from '@sti/rules/testing';
import { describe, expect, it } from 'vitest';
import {
  joinLobby,
  openHostLobby,
  resumeHostGame,
  type HostPersist,
  type ResumeRoom,
  type GuestSide,
  type HostSide,
  type JoinRoom,
  type LobbyDeps,
  type OpenRoom,
} from './lobby';
import type { OnlineGuest } from './guestPort';
import type { Session } from './session';

/** 讓記憶體迴路上的多段往返都走完 */
async function flush() {
  for (let i = 0; i < 400; i++) await Promise.resolve();
}

/** 等計時器（網路上的下一輪） */
const later = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** 記憶體裡的「中繼」：房主開房、客人連進來 */
function fakeRelay() {
  let onPeer: ((link: HostSide, peer: number) => void) | null = null;
  let peers = 0;
  let closed = false;
  /** 每次 join 建出來的客人連線端（測試用來模擬「網路斷了」） */
  const links: GuestSide[] = [];
  /** 開房時收到的房主金鑰 */
  const keys: (string | undefined)[] = [];
  const open: OpenRoom = async (handler, options) => {
    keys.push(options?.hostKey);
    onPeer = handler;
    return { ok: true, room: { code: 'ABCDE', close: () => void (closed = true) } };
  };
  /** 房主重整後接回：新的房主頁面取代舊的（客人要自己重連） */
  const resume: ResumeRoom = async (handler) => {
    if (closed) return { ok: false, reason: 'no-room' };
    onPeer = handler;
    return { ok: true, room: { code: 'ABCDE', close: () => void (closed = true) } };
  };
  const join: JoinRoom = async () => {
    if (!onPeer || closed) return { ok: false, reason: 'no-room' };
    const [guestEnd, hostEnd] = loopbackPair<ToHub, never>();
    // 中繼保證：房主先知道有人來，客人的第一則訊息才會送出
    onPeer(hostEnd as unknown as HostSide, ++peers);
    // 真的網路上「已經斷了」的消息比客人建好處理常式晚到；這裡讓晚註冊的處理常式也收得到
    let gone = false;
    const lateClose: (() => void)[] = [];
    guestEnd.onClose(() => {
      gone = true;
      for (const run of lateClose) run();
    });
    const link = {
      send: (m: unknown) => guestEnd.send(m as never),
      onMessage: (h: (m: never) => void) => guestEnd.onMessage(h),
      onClose: (h: () => void) => (gone ? h() : void lateClose.push(h)),
      close: () => guestEnd.close(),
    };
    links.push(link as unknown as GuestSide);
    return { ok: true, link: link as unknown as GuestSide };
  };
  return { open, resume, join, links, isClosed: () => closed, keys };
}

function manualTimers() {
  const jobs: (() => void)[] = [];
  const timers: Timers = { set: (run) => jobs.push(run), clear: () => {} };
  return { timers, jobs };
}

function deps(timers: Timers): LobbyDeps {
  let n = 0;
  return {
    entropy: (count) =>
      Uint32Array.from({ length: count }, (_, i) => (i * 2654435761 + 12345) >>> 0),
    newToken: () => `tok-${n++}`,
    hostKey: () => 'k'.repeat(40),
    timers,
  };
}

describe('座位分配（多位真人）', () => {
  it('不隨機：真人坐前面；隨機：抽出指定數量的真人座位，座位和顏色各自獨立', async () => {
    const { assignSeats } = await import('./newGame');
    const entropy = Uint32Array.from({ length: 24 }, (_, i) => (i * 7919 + 3) >>> 0);
    expect(assignSeats(settings(4), false, entropy, 3).seats).toEqual([
      'human',
      'human',
      'human',
      'bot',
    ]);
    const seen = new Set<string>();
    for (let a = 0; a < 40; a++) {
      let x = a + 1;
      const noise = Uint32Array.from({ length: 24 }, () => {
        x = (x + 0x6d2b79f5) | 0; // mulberry32
        let t = Math.imul(x ^ (x >>> 15), 1 | x);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return (t ^ (t >>> 14)) >>> 0;
      });
      const placed = assignSeats(settings(4), true, noise, 2);
      expect(placed.seats.filter((s) => s === 'human')).toHaveLength(2);
      expect(placed.settings.colorOrder).toBeDefined();
      seen.add(placed.seats.join());
    }
    expect(seen.size).toBe(6); // 4 選 2 的每種組合都抽得到
    expect(() => assignSeats(settings(4), false, entropy, 5)).toThrow(RangeError);
  });
});

describe('連線大廳', () => {
  it('人數統計、離開不算、滿了的被拒絕', async () => {
    const relay = fakeRelay();
    const { timers } = manualTimers();
    const opened = await openHostLobby(relay.open, settings(3), '', deps(timers));
    if (!opened.ok) throw new Error('開房失敗');
    const { lobby } = opened;
    expect(lobby.code).toBe('ABCDE');
    let notified = 0;
    lobby.subscribe(() => notified++);

    const a = await joinLobby(relay.join, '');
    const b = await joinLobby(relay.join, '');
    const c = await joinLobby(relay.join, ''); // 3 人房最多 2 位客人
    if (!a.ok || !b.ok || !c.ok) throw new Error('連線失敗');
    await later();
    await flush();
    expect(lobby.getState()).toEqual({
      guests: 2,
      capacity: 2,
      names: ['玩家', '玩家2', '玩家3'],
      started: false,
    });
    expect(c.guest.getState().status).toBe('closed'); // 房間已滿

    a.guest.close();
    await flush();
    expect(lobby.getState().guests).toBe(1);
    expect(notified).toBeGreaterThan(0);
    lobby.close();
    expect(relay.isClosed()).toBe(true);
  });

  it('開局：房主與每位客人拿到各自的座位，看到的盤面一致；之後走一步大家都看得到', async () => {
    const relay = fakeRelay();
    const clock = manualTimers();
    const opened = await openHostLobby(relay.open, settings(3), '', deps(clock.timers));
    if (!opened.ok) throw new Error('開房失敗');
    const { lobby } = opened;
    const a = await joinLobby(relay.join, '');
    const b = await joinLobby(relay.join, '');
    if (!a.ok || !b.ok) throw new Error('連線失敗');
    await later();
    await flush();
    // 開局前客人只會等著（不會有座位）
    expect(a.guest.getState().status).toBe('connecting');

    const started = await lobby.start(false);
    if (!started) throw new Error('開局失敗');
    const [ra, rb] = await Promise.all([a.ready, b.ready]);
    if (!ra.ok || !rb.ok) throw new Error('客人沒入座');
    expect(await lobby.start(false)).toBeNull(); // 只能開一次

    const seats = [started.seat, ra.seat, rb.seat];
    expect(new Set(seats).size).toBe(3);
    expect(seats).toEqual([0, 1, 2]); // 不隨機、三位真人：依接上的順序
    const sessions: Session[] = [started.session, ra.session, rb.session];
    const phases = sessions.map((s) => s.getSnapshot().view.phase.kind);
    expect(new Set(phases).size).toBe(1);
    expect(lobby.getState().started).toBe(true);
  });

  it('三位真人（房主＋兩位客人）加一個電腦，經過大廳打完整局：每個人最後看到的結果一致', async () => {
    const relay = fakeRelay();
    const clock = manualTimers();
    const opened = await openHostLobby(relay.open, settings(4), '', deps(clock.timers));
    if (!opened.ok) throw new Error('開房失敗');
    const guests = [await joinLobby(relay.join, ''), await joinLobby(relay.join, '')];
    await later();
    await flush();
    const started = await opened.lobby.start(true);
    if (!started) throw new Error('開局失敗');
    const ready = await Promise.all(
      guests.map((g) => (g.ok ? g.ready : Promise.reject(new Error('x')))),
    );
    const all = [
      { session: started.session, seat: started.seat },
      ...ready.map((r) => {
        if (!r.ok) throw new Error('客人沒入座');
        return { session: r.session, seat: r.seat };
      }),
    ];
    expect(new Set(all.map((p) => p.seat)).size).toBe(3);

    const random = createRandom([9, 8, 7, 6]);
    for (let guard = 0; guard < 6000; guard++) {
      const snaps = all.map((p) => p.session.getSnapshot());
      if (snaps.every((s) => s.view.phase.kind === 'over')) break;
      const turn = all.findIndex(
        (p, i) => snaps[i]!.actor === p.seat && snaps[i]!.actions.length > 0,
      );
      if (turn >= 0) {
        const snap = snaps[turn]!;
        const far = snap.routes.find((route) => route.steps.length > 1);
        all[turn]!.session.submit(
          ...(far ? far.steps : [chooseAction(snap.view, snap.actions, random)]),
        );
      } else if (clock.jobs.length > 0) {
        clock.jobs.shift()!();
      }
      await flush();
    }
    const finals = all.map((p) => p.session.getSnapshot());
    expect(finals.every((s) => s.view.phase.kind === 'over')).toBe(true);
    expect(new Set(finals.map((s) => s.step)).size).toBe(1); // 每個人都收到同樣多步
    expect(finals[0]!.history.length).toBe(finals[0]!.step);
    // 終局結果是公開資訊，大家看到的一樣
    expect(new Set(finals.map((s) => JSON.stringify(s.view.phase))).size).toBe(1);
    started.host.close();
  }, 60_000);

  it('客人斷線：大家看到離線；同一張憑證重新連上就接回；寬限到了由房主決定代打', async () => {
    const relay = fakeRelay();
    const clock = manualTimers();
    const opened = await openHostLobby(relay.open, settings(3), '', deps(clock.timers));
    if (!opened.ok) throw new Error('開房失敗');
    const a = await joinLobby(relay.join, '');
    const b = await joinLobby(relay.join, '');
    if (!a.ok || !b.ok) throw new Error('連線失敗');
    await later();
    await flush();
    const started = await opened.lobby.start(false);
    if (!started) throw new Error('開局失敗');
    const [ra, rb] = await Promise.all([a.ready, b.ready]);
    if (!ra.ok || !rb.ok) throw new Error('客人沒入座');
    expect(rb.seat).toBe(2);

    // 網路把 b 的連線切斷（不是 b 自己關的）
    relay.links[1]!.close();
    await later();
    await flush();
    expect(b.guest.getState().status).toBe('offline');
    for (const guest of [started.guest, a.guest]) {
      expect(guest.getState().away).toMatchObject([{ seat: 2, state: 'away' }]);
    }

    // 用同一張憑證重新連上：接回座位，離線名單清空
    const again = await relay.join();
    if (!again.ok) throw new Error('重連失敗');
    b.guest.rebind(again.link);
    await later();
    await flush();
    expect(b.guest.getState()).toMatchObject({ status: 'playing', seat: 2 });
    expect(started.guest.getState().away).toEqual([]);

    // 再斷一次，寬限到了：房主的畫面看到 expired（沒有自動代打），由房主決定
    relay.links[2]!.close();
    await later();
    await flush();
    for (const run of clock.jobs.splice(0)) run(); // 跑計時器：寬限到期
    await later();
    await flush();
    expect(started.guest.getState().away).toEqual([{ seat: 2, state: 'expired' }]);
    expect(started.host.takeOver(2)).toBe(true);
    await later();
    await flush();
    expect(started.guest.getState().away).toEqual([{ seat: 2, state: 'auto' }]);
    expect(a.guest.getState().away).toEqual([{ seat: 2, state: 'auto' }]);
  });

  it('房客關掉頁面後重開：用存下的憑證重新加入，回到原來的座位，不會被當成新來的人', async () => {
    const relay = fakeRelay();
    const clock = manualTimers();
    const opened = await openHostLobby(relay.open, settings(3), '', deps(clock.timers));
    if (!opened.ok) throw new Error('開房失敗');
    const a = await joinLobby(relay.join, '小華');
    const b = await joinLobby(relay.join, '阿明');
    if (!a.ok || !b.ok) throw new Error('連線失敗');
    await later();
    await flush();
    const started = await opened.lobby.start(false);
    if (!started) throw new Error('開局失敗');
    const [ra, rb] = await Promise.all([a.ready, b.ready]);
    if (!ra.ok || !rb.ok) throw new Error('客人沒入座');
    const token = b.guest.getState().token;
    expect(token).toBeTruthy();

    // 分頁被關掉：舊的客人物件消失，只剩這台裝置上存的憑證
    relay.links[1]!.close();
    await later();
    await flush();
    const back = await joinLobby(relay.join, '阿明', { token: token! });
    if (!back.ok) throw new Error('重新加入失敗');
    const seated = await back.ready;
    if (!seated.ok) throw new Error('沒接回座位');
    expect(seated.seat).toBe(rb.seat);
    expect(back.guest.getState().token).toBe(token);
    await later();
    await flush();
    expect(started.guest.getState().away).toEqual([]);
    // 房間裡仍是同樣三個人，沒有多出新座位
    expect(started.guest.getState().roster).toHaveLength(3);
  });

  it('每步限時：開局後所有人都看到同一個倒數；時間到由電腦代走一步，大家都看到', async () => {
    const relay = fakeRelay();
    const clock = manualTimers();
    const opened = await openHostLobby(relay.open, settings(2), '', deps(clock.timers), {
      turnLimitMs: 30_000,
    });
    if (!opened.ok) throw new Error('開房失敗');
    const a = await joinLobby(relay.join, '');
    if (!a.ok) throw new Error('連線失敗');
    await later();
    await flush();
    const started = await opened.lobby.start(false);
    if (!started) throw new Error('開局失敗');
    const ra = await a.ready;
    if (!ra.ok) throw new Error('客人沒入座');
    await later();
    await flush();
    for (const guest of [started.guest, a.guest]) {
      const clock = guest.getState().clock;
      expect(clock?.actor).toBe(0);
      // 房主算的是「剩下多久」，經過幾毫秒的處理會略少於上限
      expect(clock?.ms).toBeGreaterThan(29_000);
      expect(clock?.ms).toBeLessThanOrEqual(30_000);
    }
    expect(a.guest.getState().lastTimeout).toBeNull();

    for (const run of clock.jobs.splice(0)) run(); // 跑計時器：時間到
    await later();
    await flush();
    for (const guest of [started.guest, a.guest]) {
      expect(guest.getState().lastTimeout).toMatchObject({ seat: 0 });
    }
  });

  it('沒設限時就沒有倒數', async () => {
    const relay = fakeRelay();
    const clock = manualTimers();
    const opened = await openHostLobby(relay.open, settings(2), '', deps(clock.timers));
    if (!opened.ok) throw new Error('開房失敗');
    const a = await joinLobby(relay.join, '');
    if (!a.ok) throw new Error('連線失敗');
    await later();
    await flush();
    const started = await opened.lobby.start(false);
    if (!started) throw new Error('開局失敗');
    await a.ready;
    await later();
    await flush();
    expect(a.guest.getState().clock).toBeNull();
  });

  it('暱稱：大廳先看得到，開局後每個人的名單一致；電腦座位沒有名字；重名自動加號', async () => {
    const relay = fakeRelay();
    const clock = manualTimers();
    const opened = await openHostLobby(relay.open, settings(4), '  小明 ', deps(clock.timers));
    if (!opened.ok) throw new Error('開房失敗');
    const { lobby } = opened;
    let seen: readonly string[] = [];
    lobby.subscribe(() => (seen = lobby.getState().names)); // 招呼晚到時大廳也要重畫
    const a = await joinLobby(relay.join, '小明');
    const b = await joinLobby(relay.join, '\u200B');
    if (!a.ok || !b.ok) throw new Error('連線失敗');
    await later();
    await flush();
    expect(lobby.getState().names).toEqual(['小明', '小明2', '玩家']);
    expect(seen).toEqual(['小明', '小明2', '玩家']);

    const started = await lobby.start(false);
    if (!started) throw new Error('開局失敗');
    const [ra, rb] = await Promise.all([a.ready, b.ready]);
    if (!ra.ok || !rb.ok) throw new Error('客人沒入座');
    await flush();
    const rosters = [started.guest, a.guest, b.guest].map((g) => g.getState().roster);
    for (const roster of rosters) expect(roster).toEqual(['小明', '小明2', '玩家', null]);
    started.host.close();
  });

  it('房主關閉大廳或沒有人用時不會留下計時器；開局前客人失敗不影響房主', async () => {
    const relay = fakeRelay();
    const clock = manualTimers();
    const opened = await openHostLobby(relay.open, settings(2), '', deps(clock.timers));
    if (!opened.ok) throw new Error('開房失敗');
    const guest = await joinLobby(relay.join, '');
    if (!guest.ok) throw new Error('連線失敗');
    await later();
    opened.lobby.close();
    await flush();
    expect(guest.guest.getState().status).toBe('closed');
    expect(await guest.ready).toEqual({ ok: false, reason: 'closed' });
    expect(clock.jobs).toHaveLength(0);
  });
});

describe('房主重整後接回', () => {
  /** 開一局：房主＋一位客人，房主存檔收集在 `saves`（null＝清掉） */
  async function started() {
    const relay = fakeRelay();
    const clock = manualTimers();
    const saves: Parameters<HostPersist>[0][] = [];
    const persist: HostPersist = (core) => void saves.push(core);
    const opened = await openHostLobby(relay.open, settings(2), '阿明', deps(clock.timers), {
      persist,
    });
    if (!opened.ok) throw new Error('開房失敗');
    const a = await joinLobby(relay.join, '小華');
    if (!a.ok) throw new Error('連線失敗');
    await later();
    await flush();
    const game = await opened.lobby.start(false);
    if (!game) throw new Error('開局失敗');
    const seated = await a.ready;
    if (!seated.ok) throw new Error('客人沒入座');
    await later();
    await flush();
    return { relay, clock, saves, opened, game, a, seat: seated.seat };
  }

  /** 輪到誰就讓誰走一步 */
  async function playSteps(guests: readonly OnlineGuest[], count: number) {
    const random = createRandom([3, 1, 4, 1]);
    for (let i = 0; i < count; i++) {
      const turn = guests.find((g) => (g.getState().view?.actions.length ?? 0) > 0);
      const seat = turn?.getState().view;
      if (!turn || !seat) throw new Error('沒人輪到');
      await turn.submit(chooseAction(seat.view, seat.actions, random));
      await later();
      await flush();
    }
  }

  it('有存檔函式時：開房帶房主金鑰；開局後每一步都存，內容含日誌與憑證', async () => {
    const t = await started();
    expect(t.relay.keys).toEqual(['k'.repeat(40)]);
    await playSteps([t.game.guest, t.a.guest], 3);
    const last = t.saves.filter((s) => s !== null).at(-1)!;
    expect(last).toMatchObject({
      code: 'ABCDE',
      hostKey: 'k'.repeat(40),
      seat: 0,
      hostName: '阿明',
    });
    expect(last.snapshot.history).toHaveLength(3);
    expect(last.snapshot.tokens.map(([seat]) => seat)).toEqual([0, 1]);
    expect(last.snapshot.profiles).toEqual(['阿明', '小華']);
    t.game.host.close();
  });

  it('沒給存檔函式：不帶金鑰（房主一斷線房間就關，和以前一樣）', async () => {
    const relay = fakeRelay();
    const opened = await openHostLobby(relay.open, settings(2), '', deps(manualTimers().timers));
    expect(opened.ok).toBe(true);
    expect(relay.keys).toEqual([undefined]);
    if (opened.ok) opened.lobby.close();
  });

  it('頁面重整：用存檔還原，房主回到原座位、客人用原憑證重連接回，局面一樣、可以繼續打', async () => {
    const t = await started();
    await playSteps([t.game.guest, t.a.guest], 3);
    const before = [t.game.guest.getState().view!.view, t.a.guest.getState().view!.view];
    const stepBefore = t.game.host.step();
    const save = JSON.parse(
      JSON.stringify({
        ...t.saves.filter((s) => s !== null).at(-1)!,
        version: 1,
        relay: 'wss://relay.example',
        savedAt: Date.now(),
      }),
    ) as Parameters<typeof resumeHostGame>[1];

    // 房主頁面關掉：舊房主消失，客人連線被切斷
    t.game.host.close();
    for (const link of t.relay.links) link.close();
    await later();
    await flush();
    expect(t.a.guest.getState().status).toBe('offline');

    const saves2: Parameters<HostPersist>[0][] = [];
    const resumed = await resumeHostGame(t.relay.resume, save, deps(manualTimers().timers), {
      persist: (core) => void saves2.push(core),
    });
    if (!resumed.ok) throw new Error(`接回失敗：${resumed.reason}`);
    const { game } = resumed;
    expect(game.seat).toBe(0);
    expect(game.host.step()).toBe(stepBefore);
    expect(game.guest.getState().view!.view).toEqual(before[0]);
    expect(saves2.filter((s) => s !== null).length).toBeGreaterThan(0);

    // 客人自動重連（這裡手動做）：同一張憑證接回同一個座位
    const again = await t.relay.join();
    if (!again.ok) throw new Error('客人重連失敗');
    t.a.guest.rebind(again.link);
    await later();
    await flush();
    expect(t.a.guest.getState()).toMatchObject({ status: 'playing', seat: 1 });
    expect(t.a.guest.getState().view!.view).toEqual(before[1]);
    expect(t.a.guest.getState().roster).toEqual(['阿明', '小華']);
    expect(game.guest.getState().away).toEqual([]);

    await playSteps([game.guest, t.a.guest], 1); // 還原後局面照樣往下走
    expect(game.host.step()).toBe(stepBefore + 1);
    game.host.close();
  });

  it('中繼說房間已經關了：回報原因，不留下半成品；存檔壞掉回報 broken', async () => {
    const t = await started();
    await playSteps([t.game.guest, t.a.guest], 2);
    const core = t.saves.filter((s) => s !== null).at(-1)!;
    const save = { ...core, version: 1, relay: 'x', savedAt: Date.now() } as Parameters<
      typeof resumeHostGame
    >[1];
    t.game.host.close();
    const gone: ResumeRoom = async () => ({ ok: false, reason: 'no-room' });
    expect(await resumeHostGame(gone, save, deps(manualTimers().timers))).toEqual({
      ok: false,
      reason: 'no-room',
    });
    const broken = {
      ...save,
      snapshot: { ...save.snapshot, history: [{ type: 'nope', player: 0 }] },
    } as unknown as typeof save;
    expect(await resumeHostGame(t.relay.resume, broken, deps(manualTimers().timers))).toEqual({
      ok: false,
      reason: 'broken',
    });
  });

  it('房主明確離開一局進行中的房間：存檔清掉；還沒開局就取消不動存檔', async () => {
    const t = await started();
    t.opened.lobby.close();
    expect(t.saves.at(-1)).toBeNull();

    const relay = fakeRelay();
    const saves: Parameters<HostPersist>[0][] = [];
    const idle = await openHostLobby(relay.open, settings(2), '', deps(manualTimers().timers), {
      persist: (core) => void saves.push(core),
    });
    if (!idle.ok) throw new Error('開房失敗');
    idle.lobby.close();
    expect(saves).toEqual([]);
  });
});
