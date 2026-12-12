import {
  createGuest,
  createHost,
  type Host,
  joinRelayRoom,
  openRelayRoom,
  resumeRelayRoom,
  type Guest,
  type FromHub,
  type KitToGuest,
  type Link,
  type SocketLike,
  type ToHub,
} from '@sti/peerhost';
import {
  chooseAction,
  createRoom,
  survivePeerGame,
  type RoomSetup,
  type SeatState,
} from '@sti/room';
import { createRandom, type Action, type GameEvent } from '@sti/rules';
import { settings } from '@sti/rules/testing';
import { createHash } from 'node:crypto';
import { io, type Socket } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startRelay, type Relay, type RelayOptions } from './relay.ts';

const ORIGIN = 'https://game.example';
let relay: Relay;
const sockets: Socket[] = [];

async function start(extra: Partial<RelayOptions> = {}) {
  relay = await startRelay({ origins: [ORIGIN], ...extra });
}
beforeEach(() => start());
afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.disconnect();
  await relay.close();
});

const url = () => `http://127.0.0.1:${relay.port}`;
function client(headers: Record<string, string> = {}): Socket {
  const socket = io(url(), {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    extraHeaders: headers,
  });
  sockets.push(socket);
  return socket;
}
const ready = (socket: Socket) =>
  new Promise<void>((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });
const ask = <T>(socket: Socket, event: string, data: unknown): Promise<T> =>
  new Promise((resolve) => void socket.emit(event, data, resolve));
const next = <T>(socket: Socket, event: string): Promise<T> =>
  new Promise((resolve) => void socket.once(event, resolve));

async function openRoom() {
  const host = client();
  await ready(host);
  const created = await ask<{ ok: true; code: string }>(host, 'host:create', { game: 'survive' });
  return { host, code: created.code };
}

describe('開房與加入', () => {
  it('房主開房得到房號；客人用房號加入，房主收到通知', async () => {
    const { host, code } = await openRoom();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{5}$/);
    const opened = next<{ peer: number }>(host, 'peer-open');
    const guest = client();
    await ready(guest);
    const joined = await ask<{ ok: true; peer: number }>(guest, 'guest:join', {
      code: code.toLowerCase(),
    });
    expect(joined).toEqual({ ok: true, peer: 1 });
    expect(await opened).toEqual({ peer: 1 });
    expect(relay.stats()).toMatchObject({ rooms: 1, guests: 1 });
  });

  it('找不到房號、滿了、房間太多都明確拒絕', async () => {
    await relay.close();
    await start({ maxRooms: 1, maxGuests: 1 });
    const { host, code } = await openRoom();
    const second = client();
    await ready(second);
    expect(await ask(second, 'host:create', { game: 'x' })).toEqual({
      ok: false,
      reason: 'too-many-rooms',
    });
    const nobody = client();
    await ready(nobody);
    expect(await ask(nobody, 'guest:join', { code: 'ZZZZZ' })).toEqual({
      ok: false,
      reason: 'no-room',
    });
    const a = client();
    await ready(a);
    expect(await ask(a, 'guest:join', { code })).toMatchObject({ ok: true });
    expect(await ask(nobody, 'guest:join', { code })).toEqual({ ok: false, reason: 'room-full' });
    void host;
  });

  it('同一條連線不能開第二間房，也不能又開房又加入', async () => {
    const { host, code } = await openRoom();
    expect(await ask(host, 'host:create', { game: 'x' })).toEqual({
      ok: false,
      reason: 'bad-request',
    });
    expect(await ask(host, 'guest:join', { code })).toEqual({ ok: false, reason: 'bad-request' });
  });
});

describe('轉發與隔離', () => {
  it('客人 → 房主、房主 → 指定客人；客人彼此不通；客人不能冒充房主', async () => {
    const { host, code } = await openRoom();
    const a = client();
    const b = client();
    await Promise.all([ready(a), ready(b)]);
    await ask(a, 'guest:join', { code });
    await ask(b, 'guest:join', { code });

    const atHost = next<{ peer: number; body: unknown }>(host, 'peer-msg');
    a.emit('to-host', { body: { hi: 'from a' } });
    expect(await atHost).toEqual({ peer: 1, body: { hi: 'from a' } });

    const heardA: unknown[] = [];
    const heardB: unknown[] = [];
    a.on('host-msg', (m) => heardA.push(m));
    b.on('host-msg', (m) => heardB.push(m));
    host.emit('to-peer', { peer: 2, body: 'for b' });
    host.emit('to-peer', { peer: 99, body: 'nobody' }); // 不存在的客人：靜靜丟掉
    a.emit('to-peer', { peer: 2, body: 'a pretends to be host' }); // 客人不能用房主的事件
    await vi.waitFor(() => expect(heardB).toEqual([{ body: 'for b' }]));
    expect(heardA).toEqual([]);
  });

  it('客人斷線房主會知道；房主斷線房間關閉、客人被通知並斷開', async () => {
    const { host, code } = await openRoom();
    const a = client();
    await ready(a);
    await ask(a, 'guest:join', { code });
    const closed = next<{ peer: number }>(host, 'peer-close');
    a.disconnect();
    expect(await closed).toEqual({ peer: 1 });
    expect(relay.stats().guests).toBe(0);

    const b = client();
    await ready(b);
    await ask(b, 'guest:join', { code });
    const down = next(b, 'host-down');
    const dropped = next(b, 'disconnect');
    host.disconnect();
    await down;
    await dropped;
    expect(relay.stats()).toMatchObject({ rooms: 0, guests: 0 });
    const late = client();
    await ready(late);
    expect(await ask(late, 'guest:join', { code })).toEqual({ ok: false, reason: 'no-room' });
  });

  it('房主可以踢人', async () => {
    const { host, code } = await openRoom();
    const a = client();
    await ready(a);
    await ask(a, 'guest:join', { code });
    const dropped = next(a, 'disconnect');
    host.emit('kick', { peer: 1 });
    await dropped;
    expect(relay.stats().guests).toBe(0);
  });
});

describe('peerhost 的加入流程', () => {
  it('房號不存在、房間已滿時回報真正的原因（不是「連線中斷」）', async () => {
    const lost = client();
    await ready(lost);
    expect(await joinRelayRoom(lost as SocketLike, 'ZZZZZ')).toEqual({
      ok: false,
      reason: 'no-room',
    });
  });
});

describe('防濫用', () => {
  it('格式不對的事件一律忽略，伺服器照常運作', async () => {
    const { host, code } = await openRoom();
    const evil = client();
    await ready(evil);
    for (const junk of [null, 5, 'x', [], {}, { code: 5 }, { code: 'A'.repeat(500) }]) {
      expect(await ask(evil, 'guest:join', junk)).toEqual({ ok: false, reason: 'bad-request' });
    }
    evil.emit('to-host', 'nope');
    evil.emit('guest:join'); // 沒有 ack 函式也不會當掉
    expect(await ask(host, 'host:create', 1)).toEqual({ ok: false, reason: 'bad-request' });
    const ok = client();
    await ready(ok);
    expect(await ask(ok, 'guest:join', { code })).toMatchObject({ ok: true });
  });

  it('流量超過上限就斷線', async () => {
    await relay.close();
    const clock = 0;
    await start({ rate: { burst: 5, perSecond: 1 }, now: () => clock });
    const { host, code } = await openRoom();
    const flood = client();
    await ready(flood);
    await ask(flood, 'guest:join', { code });
    const dropped = next(flood, 'disconnect');
    for (let i = 0; i < 200; i++) flood.emit('to-host', { body: i });
    await dropped;
    expect(host.connected).toBe(true); // 房主不受影響
  });

  it('超過大小上限的訊息直接斷線', async () => {
    await relay.close();
    await start({ maxMessageBytes: 1024 });
    const { code } = await openRoom();
    const big = client();
    await ready(big);
    await ask(big, 'guest:join', { code });
    const dropped = next(big, 'disconnect');
    big.emit('to-host', { body: 'x'.repeat(5000) });
    await dropped;
  });

  it('房主的流量額度是客人的 maxGuests 倍（要同時發給每位客人）', async () => {
    await relay.close();
    await start({ rate: { burst: 5, perSecond: 1 }, maxGuests: 3, now: () => 0 });
    const { host, code } = await openRoom();
    const guest = client();
    await ready(guest);
    await ask(guest, 'guest:join', { code });
    const heard: unknown[] = [];
    guest.on('host-msg', (m) => heard.push(m));
    for (let i = 0; i < 15; i++) host.emit('to-peer', { peer: 1, body: i }); // 5 × 3
    for (let i = 15; i < 40; i++) host.emit('to-peer', { peer: 1, body: i }); // 超過的丟掉
    await vi.waitFor(() => expect(heard.length).toBeGreaterThanOrEqual(15));
    await new Promise((r) => setTimeout(r, 100));
    expect(heard).toHaveLength(15);
  });

  it('網頁來源不在清單內的連線被拒絕；沒帶來源的（非瀏覽器）可以', async () => {
    const evil = client({ Origin: 'https://evil.example' });
    await expect(ready(evil)).rejects.toBeDefined();
    const good = client({ Origin: ORIGIN });
    await ready(good);
    const none = client();
    await ready(none);
  });

  it('健康檢查', async () => {
    const response = await fetch(`${url()}/healthz`);
    expect(await response.json()).toEqual({ ok: true, rooms: 0, escrow: false });
    expect((await fetch(`${url()}/nope`)).status).toBe(404);
  });
});

describe('閒置關房', () => {
  it('沒有任何轉發訊息的房間到期就關閉，通知並斷開所有人；有訊息的不受影響', async () => {
    await relay.close();
    await start({ idleRoomMs: 400, idleSweepMs: 50 });
    const quiet = await openRoom();
    const busy = await openRoom();
    const guestQuiet = client();
    const guestBusy = client();
    await Promise.all([ready(guestQuiet), ready(guestBusy)]);
    await ask(guestQuiet, 'guest:join', { code: quiet.code });
    await ask(guestBusy, 'guest:join', { code: busy.code });

    const notice = next<{ reason: string }>(guestQuiet, 'room-closed');
    const hostNotice = next<{ reason: string }>(quiet.host, 'room-closed');
    const dropped = next(guestQuiet, 'disconnect');
    const timer = setInterval(() => guestBusy.emit('to-host', { body: 'still here' }), 100);
    try {
      expect(await notice).toEqual({ reason: 'idle' });
      expect(await hostNotice).toEqual({ reason: 'idle' });
      await dropped;
      expect(relay.stats()).toMatchObject({ rooms: 1, guests: 1 });
      expect(busy.host.connected).toBe(true);
    } finally {
      clearInterval(timer);
    }
    const late = client();
    await ready(late);
    expect(await ask(late, 'guest:join', { code: quiet.code })).toEqual({
      ok: false,
      reason: 'no-room',
    });
  });
});

describe('整局遊戲經過中繼', () => {
  it('房主＋兩位客人＋一個電腦，用真的 socket 打完整局；結果和單機重播一致', async () => {
    await relay.close();
    await start({ rate: { burst: 1e6, perSecond: 1e6 } }); // 測試沒有真人的節奏，流量遠高於實際遊玩
    const setup: RoomSetup = {
      settings: settings(3),
      seed: [5, 5, 5, 5],
      botSeed: 2,
      seats: ['bot', 'human', 'human'],
    };
    const jobs: (() => void)[] = [];
    let tokens = 0;
    const host = createHost({
      game: survivePeerGame,
      setup,
      timers: { set: (run) => jobs.push(run), clear: () => {} },
      newToken: () => `t${tokens++}`,
    });

    // 房主：房主自己的玩家也當一位客人，走同一條路（這裡用第一位客人代表）
    const hostSocket = client();
    await ready(hostSocket);
    const opened = await openRelayRoom<ToHub, FromHub<KitToGuest<SeatState, GameEvent>>>(
      hostSocket as SocketLike,
      { game: 'survive' },
      (link) => host.attach(link),
    );
    if (!opened.ok) throw new Error(opened.reason);

    const guests: Guest<Action, SeatState, GameEvent>[] = [];
    for (let i = 0; i < 2; i++) {
      const socket = client();
      await ready(socket);
      const joined = await joinRelayRoom<FromHub<KitToGuest<SeatState, GameEvent>>, ToHub>(
        socket as SocketLike,
        opened.room.code,
      );
      if (!joined.ok) throw new Error(joined.reason);
      guests.push(
        createGuest<Action, SeatState, GameEvent>(
          joined.link as Link<FromHub<KitToGuest<SeatState, GameEvent>>, ToHub>,
        ),
      );
    }
    await vi.waitFor(() =>
      expect(guests.every((g) => g.getState().status === 'playing')).toBe(true),
    );
    expect(guests.map((g) => g.getState().seat)).toEqual([1, 2]);

    const random = createRandom([1, 2, 3, 4]);
    const played: Action[][] = [];
    for (let guard = 0; guard < 4000; guard++) {
      const states = guests.map((g) => g.getState());
      if (states.every((s) => s.view?.view.phase.kind === 'over')) break;
      const turn = states.findIndex(
        (s) => s.view && s.view.actor === s.seat && s.view.actions.length > 0,
      );
      if (turn >= 0) {
        const { view } = states[turn]!;
        const far = view!.routes.find((route) => route.steps.length > 1);
        const steps = far ? far.steps : [chooseAction(view!.view, view!.actions, random)];
        expect((await guests[turn]!.submit(...steps)).ok).toBe(true);
        played.push([...steps]);
      } else if (jobs.length > 0) {
        jobs.shift()!();
        await new Promise((r) => setTimeout(r, 0));
      } else {
        await new Promise((r) => setTimeout(r, 1)); // 等網路上的更新
      }
    }
    const finals = guests.map((g) => g.getState());
    expect(finals.every((s) => s.view?.view.phase.kind === 'over')).toBe(true);

    const reference = createRoom(setup);
    const botsMove = () => {
      while (reference.actor() !== null && setup.seats[reference.actor()!] === 'bot')
        reference.stepBot();
    };
    for (const steps of played) {
      for (const action of steps) {
        botsMove();
        expect(reference.submit(action.player, action).ok).toBe(true);
      }
    }
    botsMove();
    for (const state of finals) expect(state.view!.view).toEqual(reference.view(state.seat!));
    host.close();
  }, 60_000);
});

const KEY = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4';

describe('房主金鑰：重整頁面後接回房間', () => {
  const create = async (hostKey: string | null = KEY) => {
    const host = client();
    await ready(host);
    const created = await ask<{ ok: true; code: string }>(host, 'host:create', {
      game: 'survive',
      ...(hostKey === null ? {} : { hostKey }),
    });
    return { host, code: created.code };
  };
  const join = async (code: string) => {
    const guest = client();
    await ready(guest);
    return {
      guest,
      ack: await ask<{ ok: boolean; reason?: string }>(guest, 'guest:join', { code }),
    };
  };

  it('房主斷線：客人被通知並斷開；房間保留，新客人暫時進不去（host-away）', async () => {
    const { host, code } = await create();
    const first = await join(code);
    expect(first.ack.ok).toBe(true);
    const down = next(first.guest, 'host-down');
    const gone = next(first.guest, 'disconnect');
    host.disconnect();
    await down;
    await gone;
    await vi.waitFor(() => expect(relay.stats()).toMatchObject({ rooms: 1, guests: 0 }));
    expect((await join(code)).ack).toEqual({ ok: false, reason: 'host-away' });
  });

  it('用房號與金鑰接回：客人可以重新進來，訊息送到新的房主', async () => {
    const { host, code } = await create();
    host.disconnect();
    await vi.waitFor(() => expect(relay.stats().rooms).toBe(1));
    const back = client();
    await ready(back);
    expect(await ask(back, 'host:resume', { code: code.toLowerCase(), hostKey: KEY })).toEqual({
      ok: true,
      code,
    });
    const opened = next<{ peer: number }>(back, 'peer-open');
    const { guest, ack } = await join(code);
    expect(ack.ok).toBe(true);
    await opened;
    const heard = next<{ body: unknown }>(back, 'peer-msg');
    guest.emit('to-host', { body: 'hello again' });
    expect(await heard).toMatchObject({ body: 'hello again' });
    const reply = next<{ body: unknown }>(guest, 'host-msg');
    back.emit('to-peer', { peer: 1, body: 'welcome back' });
    expect(await reply).toEqual({ body: 'welcome back' });
  });

  it('金鑰不對、房號不存在、沒帶金鑰開的房間，都不能接回', async () => {
    const { host, code } = await create();
    const plain = await create(null);
    host.disconnect();
    plain.host.disconnect();
    await vi.waitFor(() => expect(relay.stats().rooms).toBe(1)); // 沒帶金鑰的房間照舊直接關
    const thief = client();
    await ready(thief);
    expect(await ask(thief, 'host:resume', { code, hostKey: 'x'.repeat(40) })).toEqual({
      ok: false,
      reason: 'forbidden',
    });
    expect(await ask(thief, 'host:resume', { code: 'ZZZZZ', hostKey: KEY })).toEqual({
      ok: false,
      reason: 'no-room',
    });
    expect(await ask(thief, 'host:resume', { code: plain.code, hostKey: KEY })).toEqual({
      ok: false,
      reason: 'no-room',
    });
    expect(await ask(thief, 'host:resume', { code, hostKey: 'short' })).toEqual({
      ok: false,
      reason: 'bad-request',
    });
    // 金鑰對的人還是接得回來（前面的嘗試沒有破壞房間）
    const owner = client();
    await ready(owner);
    expect(await ask(owner, 'host:resume', { code, hostKey: KEY })).toEqual({ ok: true, code });
  });

  it('金鑰太短的開房請求被拒絕（猜得到的金鑰沒有保護作用）', async () => {
    const host = client();
    await ready(host);
    expect(await ask(host, 'host:create', { game: 'survive', hostKey: 'short' })).toEqual({
      ok: false,
      reason: 'bad-request',
    });
  });

  it('舊的房主連線還沒被發現斷了：接回的新連線取代它，客人被斷開重連', async () => {
    const { host: old, code } = await create();
    const { guest } = await join(code);
    const gone = next(guest, 'disconnect');
    const oldGone = next(old, 'disconnect');
    const fresh = client();
    await ready(fresh);
    expect(await ask(fresh, 'host:resume', { code, hostKey: KEY })).toEqual({ ok: true, code });
    await gone;
    await oldGone;
    expect(relay.stats()).toMatchObject({ rooms: 1, guests: 0 });
  });

  it('房主明確離開（host:close）：馬上關房，不保留', async () => {
    const { host, code } = await create();
    const gone = next(host, 'disconnect');
    host.emit('host:close', {});
    await gone;
    await vi.waitFor(() => expect(relay.stats().rooms).toBe(0));
    expect((await join(code)).ack).toEqual({ ok: false, reason: 'no-room' });
  });

  it('房主離開太久沒接回：房間關閉，之後客人得到「沒有這間房」', async () => {
    await relay.close();
    await start({ hostResumeMs: 300, idleSweepMs: 50 });
    const { host, code } = await create();
    host.disconnect();
    await vi.waitFor(() => expect(relay.stats().rooms).toBe(1));
    expect((await join(code)).ack).toEqual({ ok: false, reason: 'host-away' });
    await vi.waitFor(() => expect(relay.stats().rooms).toBe(0), { timeout: 3000 });
    expect((await join(code)).ack).toEqual({ ok: false, reason: 'no-room' });
    const late = client();
    await ready(late);
    expect(await ask(late, 'host:resume', { code, hostKey: KEY })).toEqual({
      ok: false,
      reason: 'no-room',
    });
  });

  it('接回有次數限制：同一個 IP 一分鐘內嘗試太多次會被限流', async () => {
    await relay.close();
    await start({ perIp: { maxConnections: 20, roomsPerMinute: 1 } });
    const { host, code } = await create();
    host.disconnect();
    const results: string[] = [];
    for (let i = 0; i < 4; i++) {
      const thief = client();
      await ready(thief);
      const ack = await ask<{ ok: boolean; reason?: string }>(thief, 'host:resume', {
        code,
        hostKey: 'x'.repeat(40),
      });
      results.push(ack.reason ?? 'ok');
    }
    expect(results).toEqual(['forbidden', 'forbidden', 'forbidden', 'rate-limited']);
  });

  it('整合：真的 socket 打到一半房主重整，房主用快照還原，客人用原憑證接回同一座位，繼續打', async () => {
    await relay.close();
    await start({ rate: { burst: 1e6, perSecond: 1e6 } });
    type FromHost = FromHub<KitToGuest<SeatState, GameEvent>>;
    type Snapshot = NonNullable<ReturnType<Host<SeatState, GameEvent, Action>['snapshot']>>;
    const setup: RoomSetup = {
      settings: settings(2),
      seed: [4, 4, 4, 4],
      botSeed: 1,
      seats: ['human', 'human'],
    };
    const timers = { set: () => 0, clear: () => {} };
    let tokens = 0;
    const startHost = (snap?: Snapshot) =>
      createHost<RoomSetup, Action, SeatState, GameEvent>({
        game: survivePeerGame,
        setup,
        timers,
        newToken: () => `t${tokens++}`,
        ...(snap
          ? {
              history: snap.history,
              restore: { tokens: snap.tokens, profiles: snap.profiles, auto: snap.auto },
            }
          : {}),
      });
    const hostA = startHost();
    const socketA = client();
    await ready(socketA);
    const opened = await openRelayRoom<ToHub, FromHost>(
      socketA as SocketLike,
      { game: 'survive', hostKey: KEY },
      (link) => hostA.attach(link),
    );
    if (!opened.ok) throw new Error(opened.reason);
    const { code } = opened.room;

    const guests: Guest<Action, SeatState, GameEvent>[] = [];
    for (let i = 0; i < 2; i++) {
      const socket = client();
      await ready(socket);
      const joined = await joinRelayRoom<FromHost, ToHub>(socket as SocketLike, code);
      if (!joined.ok) throw new Error(joined.reason);
      guests.push(
        createGuest<Action, SeatState, GameEvent>(joined.link as Link<FromHost, ToHub>, {
          resumable: true,
        }),
      );
    }
    const allPlaying = () => guests.every((g) => g.getState().status === 'playing');
    await vi.waitFor(() => expect(allPlaying()).toBe(true));
    const random = createRandom([9, 9, 9, 9]);
    const playOne = async () => {
      await vi.waitFor(() =>
        expect(guests.some((g) => g.getState().view?.actions.length)).toBe(true),
      );
      const g = guests.find((x) => x.getState().view?.actions.length)!;
      const view = g.getState().view!;
      expect((await g.submit(chooseAction(view.view, view.actions, random))).ok).toBe(true);
    };
    for (let i = 0; i < 3; i++) await playOne();
    // 等到每位客人都收到最後一步的畫面
    await vi.waitFor(() =>
      expect(guests.map((g) => g.getState().step)).toEqual([hostA.step(), hostA.step()]),
    );
    const before = guests.map((g) => g.getState().view!.view);
    const seats = guests.map((g) => g.getState().seat);

    // 房主頁面重整：存下快照、關掉舊房主與連線
    const snap = JSON.parse(JSON.stringify(hostA.snapshot())) as Snapshot;
    hostA.close();
    socketA.disconnect();
    await vi.waitFor(() =>
      expect(guests.every((g) => g.getState().status === 'offline')).toBe(true),
    );

    // 新頁面：用金鑰接回房間、用快照還原房主
    const hostB = startHost(snap);
    const socketB = client();
    await ready(socketB);
    const resumed = await resumeRelayRoom<ToHub, FromHost>(
      socketB as SocketLike,
      { code, hostKey: KEY },
      (link) => hostB.attach(link),
    );
    expect(resumed.ok).toBe(true);
    expect(hostB.step()).toBe(snap.step);

    // 客人自動重連：重新連進房間，用原本的憑證接回座位
    for (const g of guests) {
      const socket = client();
      await ready(socket);
      const joined = await joinRelayRoom<FromHost, ToHub>(socket as SocketLike, code);
      if (!joined.ok) throw new Error(joined.reason);
      g.rebind(joined.link as Link<FromHost, ToHub>);
    }
    await vi.waitFor(() => expect(allPlaying()).toBe(true));
    expect(guests.map((g) => g.getState().seat)).toEqual(seats);
    expect(guests.map((g) => g.getState().view!.view)).toEqual(before);
    await playOne(); // 還原後局面照樣往下走
    expect(hostB.step()).toBe(snap.step + 1);
    hostB.close();
  }, 30_000);
});

describe('房主換人：備份鑰匙託管與接手（peerhost ADR-0005）', () => {
  const ESCROW_KEY = 'QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo='; // 測試用的假鑰匙（base64）
  const SECRET = 'c'.repeat(40);
  const claimHash = createHash('sha256').update(SECRET).digest('hex');
  const NEW_KEY = 'n'.repeat(40);
  let clock = 0;

  const room = async (extra: Partial<RelayOptions> = {}) => {
    clock = 1_000_000;
    await relay.close();
    await start({
      escrow: true,
      claimAfterMs: 45_000,
      escrowKeepMs: 600_000,
      now: () => clock,
      ...extra,
    });
    const host = client();
    await ready(host);
    const created = await ask<{ ok: true; code: string }>(host, 'host:create', {
      game: 'survive',
      hostKey: KEY,
    });
    return { host, code: created.code };
  };
  const escrowed = async (extra: Partial<RelayOptions> = {}) => {
    const r = await room(extra);
    expect(await ask(r.host, 'host:escrow', { key: ESCROW_KEY, claimHash })).toEqual({ ok: true });
    return r;
  };
  const claim = async (code: string, body: Record<string, unknown> = {}) => {
    const candidate = client();
    await ready(candidate);
    const ack = await ask<{
      ok: boolean;
      reason?: string;
      escrowKey?: string;
      code?: string;
      retryAfterMs?: number;
    }>(candidate, 'host:claim', { code, claimSecret: SECRET, hostKey: NEW_KEY, ...body });
    return { candidate, ack };
  };
  const hostLeaves = async (host: Socket) => {
    host.disconnect();
    await vi.waitFor(() => expect(relay.stats().connections).toBe(0));
  };

  it('託管、房主不見夠久之後接手：拿到鑰匙，成為新房主；客人再連進來訊息送到新房主', async () => {
    const { host, code } = await escrowed();
    await hostLeaves(host);
    clock += 46_000;
    const { candidate, ack } = await claim(code);
    expect(ack).toEqual({ ok: true, code, escrowKey: ESCROW_KEY });
    const guest = client();
    await ready(guest);
    const open = next<{ peer: number }>(candidate, 'peer-open');
    expect(await ask(guest, 'guest:join', { code })).toMatchObject({ ok: true });
    await open;
    const heard = next<{ peer: number; body: unknown }>(candidate, 'peer-msg');
    guest.emit('to-host', { body: { hello: 'new host' } });
    expect(await heard).toMatchObject({ body: { hello: 'new host' } });
  });

  it('房主不見還不夠久：被拒絕並告知還要等多久；鑰匙沒有交出去', async () => {
    const { host, code } = await escrowed();
    await hostLeaves(host);
    clock += 10_000;
    const { ack } = await claim(code);
    expect(ack).toMatchObject({ ok: false, reason: 'too-early', retryAfterMs: 35_000 });
    expect(ack.escrowKey).toBeUndefined();
  });

  it('接手憑證不對：被拒絕，鑰匙不外洩', async () => {
    const { host, code } = await escrowed();
    await hostLeaves(host);
    clock += 46_000;
    const { ack } = await claim(code, { claimSecret: 'x'.repeat(40) });
    expect(ack).toEqual({ ok: false, reason: 'forbidden' });
  });

  it('房主還在線上：不能接手', async () => {
    const { code } = await escrowed();
    clock += 120_000;
    expect((await claim(code)).ack).toEqual({ ok: false, reason: 'host-present' });
  });

  it('先到先得：第二個人接手得到 taken，不會有兩個房主', async () => {
    const { host, code } = await escrowed();
    await hostLeaves(host);
    clock += 46_000;
    const [first, second] = await Promise.all([claim(code), claim(code)]);
    const acks = [first.ack, second.ack];
    expect(acks.filter((ack) => ack.ok)).toHaveLength(1);
    expect(acks.find((ack) => !ack.ok)).toEqual({ ok: false, reason: 'taken' });
  });

  it('接手後舊房主帶舊金鑰回來：得到 replaced（不是 forbidden），不能奪回；新金鑰可以接回', async () => {
    const { host, code } = await escrowed();
    await hostLeaves(host);
    clock += 46_000;
    const { candidate } = await claim(code);
    const old = client();
    await ready(old);
    expect(await ask(old, 'host:resume', { code, hostKey: KEY })).toEqual({
      ok: false,
      reason: 'replaced',
    });
    // 新房主掉線再用新金鑰接回
    candidate.disconnect();
    await vi.waitFor(() => expect(relay.stats().connections).toBe(1));
    const back = client();
    await ready(back);
    expect(await ask(back, 'host:resume', { code, hostKey: NEW_KEY })).toEqual({ ok: true, code });
  });

  it('接手時鑰匙交出就清掉：新房主沒重新託管之前，再次不見也不能被接手', async () => {
    const { host, code } = await escrowed();
    await hostLeaves(host);
    clock += 46_000;
    const { candidate } = await claim(code);
    candidate.disconnect();
    await vi.waitFor(() => expect(relay.stats().connections).toBe(0));
    clock += 46_000;
    expect((await claim(code)).ack).toEqual({ ok: false, reason: 'no-escrow' });
  });

  it('沒託管鑰匙的房間：不能接手', async () => {
    const { host, code } = await room();
    await hostLeaves(host);
    clock += 46_000;
    expect((await claim(code)).ack).toEqual({ ok: false, reason: 'no-escrow' });
  });

  it('沒開 escrow 的中繼（預設）：託管與接手都回 unsupported，行為與以前相同', async () => {
    const r = await room({ escrow: false });
    expect(await ask(r.host, 'host:escrow', { key: ESCROW_KEY, claimHash })).toEqual({
      ok: false,
      reason: 'unsupported',
    });
    await hostLeaves(r.host);
    clock += 46_000;
    expect((await claim(r.code)).ack).toEqual({ ok: false, reason: 'unsupported' });
  });

  it('可以針對遊戲開關：只有開了的遊戲能託管', async () => {
    await relay.close();
    relay = await startRelay({
      games: {
        survive: { origins: [ORIGIN], escrow: true },
        other: { origins: [ORIGIN] },
      },
    });
    const a = client();
    await ready(a);
    const ca = await ask<{ code: string }>(a, 'host:create', { game: 'survive', hostKey: KEY });
    expect(await ask(a, 'host:escrow', { key: ESCROW_KEY, claimHash })).toEqual({ ok: true });
    const b = client();
    await ready(b);
    await ask<{ code: string }>(b, 'host:create', { game: 'other', hostKey: KEY });
    expect(await ask(b, 'host:escrow', { key: ESCROW_KEY, claimHash })).toEqual({
      ok: false,
      reason: 'unsupported',
    });
    expect(ca.code).toHaveLength(5);
  });

  it('託管了鑰匙的房間保留得比較久，過了就關；沒託管的照舊 2 分鐘', async () => {
    const { host, code } = await escrowed({
      hostResumeMs: 120_000,
      escrowKeepMs: 600_000,
      idleSweepMs: 50,
    });
    await hostLeaves(host);
    clock += 300_000; // 5 分鐘：超過 hostResumeMs，但託管的房間還在
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(relay.stats().rooms).toBe(1);
    clock += 400_000; // 超過 10 分鐘
    await vi.waitFor(() => expect(relay.stats().rooms).toBe(0), { timeout: 3000 });
    expect((await claim(code)).ack).toEqual({ ok: false, reason: 'no-room' });
  });

  it('房主明確離開（host:close）：房間與鑰匙一起消失', async () => {
    const { host, code } = await escrowed();
    host.emit('host:close');
    await vi.waitFor(() => expect(relay.stats().rooms).toBe(0));
    clock += 46_000;
    expect((await claim(code)).ack).toEqual({ ok: false, reason: 'no-room' });
  });

  it('格式不對或不是房主：託管被拒絕', async () => {
    const { host } = await room();
    expect(await ask(host, 'host:escrow', { key: 'short', claimHash })).toEqual({
      ok: false,
      reason: 'bad-request',
    });
    expect(await ask(host, 'host:escrow', { key: ESCROW_KEY, claimHash: 'zz' })).toEqual({
      ok: false,
      reason: 'bad-request',
    });
    const stranger = client();
    await ready(stranger);
    expect(await ask(stranger, 'host:escrow', { key: ESCROW_KEY, claimHash })).toEqual({
      ok: false,
      reason: 'bad-request',
    });
  });

  it('接手有次數限制：同一個 IP 一分鐘內嘗試太多次會被限流', async () => {
    const { host, code } = await escrowed({ perIp: { maxConnections: 50, roomsPerMinute: 2 } });
    await hostLeaves(host);
    clock += 46_000;
    const reasons: (string | undefined)[] = [];
    for (let i = 0; i < 8; i++) {
      reasons.push((await claim(code, { claimSecret: 'y'.repeat(40) })).ack.reason);
    }
    expect(reasons).toContain('rate-limited');
  });
});

describe('設定一覽 GET /config', () => {
  it('嚴格模式：列出生效的全域值、每款遊戲的設定、白名單環境變數與部署 commit；沒設的環境變數是 null', async () => {
    await relay.close();
    relay = await startRelay({
      games: {
        'survive-the-island': { origins: [ORIGIN], escrow: true, maxGuests: 5 },
      },
      trustProxy: 1,
      info: { env: { TRUST_PROXY: '1', ESCROW: null }, build: 'e96947d' },
    });
    const response = await fetch(`${url()}/config`);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = (await response.json()) as Record<string, unknown> & {
      games: Record<string, unknown>;
    };
    expect(body).toMatchObject({
      ok: true,
      build: 'e96947d',
      mode: 'strict',
      effective: { trustProxy: 1, escrow: true, claimAfterMs: 45_000, escrowKeepMs: 600_000 },
      env: { TRUST_PROXY: '1', ESCROW: null },
    });
    expect(body.games['survive-the-island']).toMatchObject({
      origins: [ORIGIN],
      maxGuests: 5,
      escrow: true,
    });
  });

  it('開放模式、沒給 info：照樣有生效值；build 是 null、env 是空的；不含任何執行中的資料', async () => {
    const body = (await (await fetch(`${url()}/config`)).json()) as Record<string, unknown> & {
      games: Record<string, unknown>;
    };
    expect(body).toMatchObject({ ok: true, build: null, mode: 'open', env: {} });
    expect(Object.keys(body.games)).toEqual(['*']);
    // 房間、房號、金鑰、連線數都不在裡面
    const host = client();
    await ready(host);
    const created = await ask<{ code: string }>(host, 'host:create', { game: 'x', hostKey: KEY });
    const after = JSON.stringify(await (await fetch(`${url()}/config`)).json());
    expect(after).not.toContain(created.code);
    expect(after).not.toContain(KEY);
    expect(after).not.toContain('"rooms"');
  });
});
