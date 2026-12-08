import {
  createGuest,
  createHost,
  joinRelayRoom,
  openRelayRoom,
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
    expect(await response.json()).toEqual({ ok: true, rooms: 0 });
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
