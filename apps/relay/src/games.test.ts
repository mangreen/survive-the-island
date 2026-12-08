import { io, type Socket } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';
import { clientIp, startRelay, type Relay, type RelayOptions } from './relay.ts';

const A = 'https://a.example';
const B = 'https://b.example';
let relay: Relay | null = null;
const sockets: Socket[] = [];

async function start(options: Partial<RelayOptions>) {
  relay = await startRelay({ ...options });
  return relay;
}
afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.disconnect();
  await relay?.close();
  relay = null;
});

function client(origin?: string, headers: Record<string, string> = {}): Socket {
  const socket = io(`http://127.0.0.1:${relay!.port}`, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    extraHeaders: { ...(origin ? { Origin: origin } : {}), ...headers },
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
const connected = async (origin?: string, headers?: Record<string, string>) => {
  const socket = client(origin, headers);
  await ready(socket);
  return socket;
};
const next = <T>(socket: Socket, event: string): Promise<T> =>
  new Promise((resolve) => void socket.once(event, resolve));

describe('嚴格模式：遊戲代號', () => {
  const games = { alpha: { origins: [A] }, beta: { origins: [B], maxRooms: 1, maxGuests: 1 } };

  it('沒列出的遊戲代號不能開房', async () => {
    await start({ games });
    const host = await connected(A);
    expect(await ask(host, 'host:create', { game: 'gamma' })).toEqual({
      ok: false,
      reason: 'unknown-game',
    });
    expect(await ask(host, 'host:create', { game: 'alpha' })).toMatchObject({ ok: true });
  });

  it('來源要符合那款遊戲：A 的網頁不能開 beta 的房，也不能加入 beta 的房', async () => {
    await start({ games });
    const fromA = await connected(A);
    expect(await ask(fromA, 'host:create', { game: 'beta' })).toEqual({
      ok: false,
      reason: 'forbidden',
    });
    const hostB = await connected(B);
    const room = await ask<{ ok: true; code: string }>(hostB, 'host:create', { game: 'beta' });
    expect(room.ok).toBe(true);
    expect(await ask(fromA, 'guest:join', { code: room.code })).toEqual({
      ok: false,
      reason: 'forbidden',
    });
    const guestB = await connected(B);
    expect(await ask(guestB, 'guest:join', { code: room.code })).toMatchObject({ ok: true });
  });

  it('握手時不在任何一款遊戲的來源清單裡，連線就被拒絕', async () => {
    await start({ games });
    await expect(connected('https://evil.example')).rejects.toBeDefined();
  });

  it('每款遊戲各自的限額：房間數、每房人數', async () => {
    await start({ games });
    const hostB = await connected(B);
    const room = await ask<{ ok: true; code: string }>(hostB, 'host:create', { game: 'beta' });
    const second = await connected(B);
    expect(await ask(second, 'host:create', { game: 'beta' })).toEqual({
      ok: false,
      reason: 'too-many-rooms',
    });
    // alpha 沒有受 beta 的房間上限影響
    const hostA = await connected(A);
    expect(await ask(hostA, 'host:create', { game: 'alpha' })).toMatchObject({ ok: true });
    const g1 = await connected(B);
    const g2 = await connected(B);
    expect(await ask(g1, 'guest:join', { code: room.code })).toMatchObject({ ok: true });
    expect(await ask(g2, 'guest:join', { code: room.code })).toEqual({
      ok: false,
      reason: 'room-full',
    });
  });

  it('單則訊息超過那款遊戲的上限就不轉發', async () => {
    await start({ games: { alpha: { origins: [A], maxMessageBytes: 2048 } } });
    const host = await connected(A);
    const room = await ask<{ ok: true; code: string }>(host, 'host:create', { game: 'alpha' });
    const guest = await connected(A);
    await ask(guest, 'guest:join', { code: room.code });
    const got: unknown[] = [];
    host.on('peer-msg', (m) => got.push(m));
    guest.emit('to-host', { body: 'x'.repeat(3000) });
    guest.emit('to-host', { body: 'ok' });
    await new Promise((r) => setTimeout(r, 150));
    expect(got).toEqual([{ peer: 1, body: 'ok' }]);
  });

  it('沒帶 Origin 的非瀏覽器程式不檢查來源，但遊戲代號與限額照樣適用', async () => {
    await start({ games });
    const script = await connected();
    expect(await ask(script, 'host:create', { game: 'nope' })).toMatchObject({
      reason: 'unknown-game',
    });
  });
});

describe('每個 IP 的限制', () => {
  it('同時連線太多條就斷線，斷線後空出名額', async () => {
    await start({ origins: [A], perIp: { maxConnections: 2, roomsPerMinute: 10 } });
    const one = await connected(A);
    const two = await connected(A);
    const three = client(A);
    const dropped = next(three, 'disconnect');
    await dropped;
    one.disconnect();
    await new Promise((r) => setTimeout(r, 100));
    expect(relay!.stats().connections).toBe(1);
    const again = await connected(A);
    expect(again.connected).toBe(true);
    void two;
  });

  it('一分鐘內開房太多次就拒絕（時間往後走就恢復）', async () => {
    let t = 1_000_000;
    await start({
      origins: [A],
      now: () => t,
      perIp: { maxConnections: 10, roomsPerMinute: 2 },
    });
    const sockets3 = [await connected(A), await connected(A), await connected(A)];
    expect(await ask(sockets3[0]!, 'host:create', { game: 'x' })).toMatchObject({ ok: true });
    expect(await ask(sockets3[1]!, 'host:create', { game: 'x' })).toMatchObject({ ok: true });
    expect(await ask(sockets3[2]!, 'host:create', { game: 'x' })).toEqual({
      ok: false,
      reason: 'rate-limited',
    });
    t += 61_000;
    expect(await ask(sockets3[2]!, 'host:create', { game: 'x' })).toMatchObject({ ok: true });
  });

  it('信任代理時用 X-Forwarded-For 區分來源；不信任時偽造的標頭沒有用', async () => {
    expect(clientIp('9.9.9.9, 1.2.3.4', '10.0.0.1', 1)).toBe('1.2.3.4');
    expect(clientIp('6.6.6.6, 9.9.9.9, 1.2.3.4', '10.0.0.1', 2)).toBe('9.9.9.9');
    expect(clientIp('1.2.3.4', '10.0.0.1', 0)).toBe('10.0.0.1');
    expect(clientIp(undefined, '10.0.0.1', 1)).toBe('10.0.0.1');
    expect(clientIp('1.2.3.4', '10.0.0.1', 3)).toBe('10.0.0.1');
    // 信任一層代理：同一個 X-Forwarded-For 只能算一個 IP；換標頭就是另一個 IP
    await start({
      origins: [A],
      trustProxy: 1,
      perIp: { maxConnections: 1, roomsPerMinute: 10 },
    });
    const a = await connected(A, { 'X-Forwarded-For': '203.0.113.1' });
    const sameIp = client(A, { 'X-Forwarded-For': '203.0.113.1' });
    await next(sameIp, 'disconnect');
    const other = await connected(A, { 'X-Forwarded-For': '203.0.113.2' });
    expect(other.connected && a.connected).toBe(true);
  });
});

describe('流量限制與預算', () => {
  it('每條連線的位元組額度用完就不轉發', async () => {
    await start({ origins: [A], bytes: { burst: 4096, perSecond: 1 } });
    const host = await connected(A);
    const room = await ask<{ ok: true; code: string }>(host, 'host:create', { game: 'x' });
    const guest = await connected(A);
    await ask(guest, 'guest:join', { code: room.code });
    const got: unknown[] = [];
    host.on('peer-msg', (m) => got.push(m));
    for (let i = 0; i < 5; i++) guest.emit('to-host', { body: 'y'.repeat(1500) });
    await new Promise((r) => setTimeout(r, 200));
    expect(got).toHaveLength(2); // 4096 位元組只夠兩則
  });

  it('全域預算用完：新房間與新客人被拒絕（busy），還在送訊息的房間被關閉', async () => {
    let t = 5_000_000;
    await start({
      origins: [A],
      now: () => t,
      budgetBytesPerHour: 1024 * 1024,
      bytes: { burst: 20 * 1024 * 1024, perSecond: 20 * 1024 * 1024 },
    });
    const host = await connected(A);
    const room = await ask<{ ok: true; code: string }>(host, 'host:create', { game: 'x' });
    const guest = await connected(A);
    await ask(guest, 'guest:join', { code: room.code });
    const closed = next<{ reason: string }>(guest, 'room-closed');
    // 每則約 100 KB，11 則超過 1 MB
    for (let i = 0; i < 11; i++) guest.emit('to-host', { body: 'z'.repeat(100_000) });
    expect(await closed).toEqual({ reason: 'busy' });
    const late = await connected(A);
    expect(await ask(late, 'host:create', { game: 'x' })).toEqual({ ok: false, reason: 'busy' });
    expect(relay!.stats().bytesLastHour).toBeGreaterThan(900_000);
    // 一小時後額度恢復
    t += 61 * 60_000;
    expect(await ask(late, 'host:create', { game: 'x' })).toMatchObject({ ok: true });
  });
});
