import { request } from 'node:http';
import { io, type Socket } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';
import { checkRelayConfig } from './config.ts';
import { startRelay, type Relay, type RelayOptions } from './relay.ts';

const ORIGIN = 'https://game.example';
const MIB = 1024 * 1024;
let relay: Relay | null = null;
const sockets: Socket[] = [];

// 測試沒有真人的節奏：每條連線的位元組額度放寬，才測得到預算本身
const FAST = {
  bytes: { burst: 50 * MIB, perSecond: 50 * MIB },
  rate: { burst: 1e6, perSecond: 1e6 },
} as const;

async function start(options: Partial<RelayOptions> = {}) {
  relay = await startRelay({ origins: [ORIGIN], ...options });
  return relay;
}
afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.disconnect();
  await relay?.close();
  relay = null;
});

const connected = async (): Promise<Socket> => {
  const socket = io(`http://127.0.0.1:${relay!.port}`, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
  });
  sockets.push(socket);
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });
  return socket;
};
const ask = <T>(socket: Socket, event: string, data: unknown): Promise<T> =>
  new Promise((resolve) => void socket.emit(event, data, resolve));
const next = <T>(socket: Socket, event: string): Promise<T> =>
  new Promise((resolve) => void socket.once(event, resolve));
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function openRoom() {
  const host = await connected();
  const created = await ask<{ ok: true; code: string }>(host, 'host:create', { game: 'g' });
  const guest = await connected();
  await ask(guest, 'guest:join', { code: created.code });
  return { host, guest, code: created.code };
}
/** 客人連發 n 則約 100 KB 的訊息，等房主收到（或房間被關）才回來 */
const flood = async (guest: Socket, count: number) => {
  for (let i = 0; i < count; i++) guest.emit('to-host', { body: 'z'.repeat(100_000) });
  await sleep(300);
};
const healthz = async () =>
  (await (await fetch(`http://127.0.0.1:${relay!.port}/healthz`)).json()) as Record<
    string,
    unknown
  >;

describe('加入的嘗試限流', () => {
  it('同一個 IP 一分鐘內嘗試加入太多次（含失敗的）就被擋，過一分鐘恢復', async () => {
    let t = 1_000_000;
    await start({
      now: () => t,
      perIp: { maxConnections: 20, roomsPerMinute: 10, joinsPerMinute: 3 },
    });
    const guest = await connected();
    for (let i = 0; i < 3; i++)
      expect(await ask(guest, 'guest:join', { code: 'ZZZZZ' })).toEqual({
        ok: false,
        reason: 'no-room',
      });
    expect(await ask(guest, 'guest:join', { code: 'ZZZZZ' })).toEqual({
      ok: false,
      reason: 'rate-limited',
    });
    t += 61_000;
    expect(await ask(guest, 'guest:join', { code: 'ZZZZZ' })).toEqual({
      ok: false,
      reason: 'no-room',
    });
  });

  it('預設一分鐘 30 次：正常加入不受影響', async () => {
    await start();
    const guest = await connected();
    for (let i = 0; i < 30; i++) await ask(guest, 'guest:join', { code: 'ZZZZZ' });
    expect(await ask(guest, 'guest:join', { code: 'ZZZZZ' })).toMatchObject({
      reason: 'rate-limited',
    });
  });
});

describe('回覆也算流量', () => {
  it('被拒絕的請求也記進預算（不再是免費的）', async () => {
    await start();
    const guest = await connected();
    expect(relay!.stats().bytesLastHour).toBe(0);
    for (let i = 0; i < 5; i++) await ask(guest, 'guest:join', { code: 'ZZZZZ' });
    // 每則回覆至少有 JSON 本身（`{"ok":false,"reason":"no-room"}`）加框架
    expect(relay!.stats().bytesLastHour).toBeGreaterThanOrEqual(5 * 70);
    expect(relay!.stats().bytesLastDay).toBe(relay!.stats().bytesLastHour);
  });

  it('/healthz 帶最近一小時與一天的流量與壓縮狀態（沒有秘密）', async () => {
    await start();
    const guest = await connected();
    await ask(guest, 'guest:join', { code: 'ZZZZZ' });
    const body = await healthz();
    expect(body).toMatchObject({ ok: true, rooms: 0, escrow: false, compress: true });
    expect(body['bytesLastHour']).toBeGreaterThan(0);
    expect(body['bytesLastDay']).toBeGreaterThan(0);
    expect(Object.keys(body).sort()).toEqual(
      ['bytesLastDay', 'bytesLastHour', 'compress', 'escrow', 'ok', 'rooms'].sort(),
    );
  });
});

describe('分層預算', () => {
  it('每間房的上限：超過的那一間被關，別的房間不受影響', async () => {
    await start({ ...FAST, budgetBytesPerRoomHour: 1 * MIB });
    const a = await openRoom();
    const b = await openRoom();
    const closed = next<{ reason: string }>(a.guest, 'room-closed');
    await flood(a.guest, 11); // 約 1.1 MB，超過 1 MiB
    expect(await closed).toEqual({ reason: 'busy' });
    expect(relay!.stats().rooms).toBe(1);
    const got = next(b.host, 'peer-msg');
    b.guest.emit('to-host', { body: 'still fine' });
    expect(await got).toMatchObject({ body: 'still fine' });
  });

  it('每個 IP 的上限：斷開那個 IP 的連線，房間本身還在', async () => {
    await start({ ...FAST, budgetBytesPerIpHour: 1 * MIB });
    const room = await openRoom();
    const dropped = next(room.guest, 'disconnect');
    await flood(room.guest, 11);
    await dropped;
    // 上限是以 IP 算的：同一台機器上的房主也一起被限，所以房間隨之收掉；重點是中繼自己沒事、不會被拖垮
    expect((await healthz())['ok']).toBe(true);
  });

  it('全域用到九成時，先關用量最大的那間房（它即使沒在送訊息），其他房間繼續玩完', async () => {
    await start({ ...FAST, budgetBytesPerHour: 3 * MIB });
    const big = await openRoom();
    const small = await openRoom();
    await flood(big.guest, 20); // 約 2 MB：這間最大
    const bigClosed = next<{ reason: string }>(big.guest, 'room-closed');
    const received: unknown[] = [];
    small.host.on('peer-msg', (m) => received.push(m));
    let smallClosed = false;
    small.guest.on('room-closed', () => (smallClosed = true));
    await flood(small.guest, 10); // 約 1 MB：加起來到 95%，中途跨過九成
    expect(await bigClosed).toEqual({ reason: 'busy' });
    expect(smallClosed).toBe(false);
    expect(received).toHaveLength(10);
    expect(relay!.stats().rooms).toBe(1);
  });

  it('每日預算：用到八成就不收新房間；一天後恢復', async () => {
    let t = 10_000_000;
    await start({ ...FAST, now: () => t, budgetBytesPerDay: 1 * MIB });
    const room = await openRoom();
    await flood(room.guest, 9); // 約 0.9 MB ＞ 80%
    const late = await connected();
    expect(await ask(late, 'host:create', { game: 'g' })).toEqual({ ok: false, reason: 'busy' });
    // 一小時後每小時預算早就恢復，但每日預算還在
    t += 61 * 60_000;
    expect(await ask(late, 'host:create', { game: 'g' })).toEqual({ ok: false, reason: 'busy' });
    t += 24 * 60 * 60_000;
    expect(await ask(late, 'host:create', { game: 'g' })).toMatchObject({ ok: true });
  });

  it('已經在進行的房主接回不被「八成」擋住（只有用完才擋）', async () => {
    await start({ ...FAST, budgetBytesPerHour: 2 * MIB });
    const host = await connected();
    const key = 'k'.repeat(40);
    const created = await ask<{ ok: true; code: string }>(host, 'host:create', {
      game: 'g',
      hostKey: key,
    });
    const guest = await connected();
    await ask(guest, 'guest:join', { code: created.code });
    await flood(guest, 17); // 約 1.7 MB，在 80%～100% 之間
    const again = await connected();
    expect(await ask(again, 'host:resume', { code: created.code, hostKey: key })).toMatchObject({
      ok: true,
    });
  });
});

describe('WebSocket 壓縮', () => {
  /** 用最原始的 HTTP 升級請求看伺服器回了什麼擴充（不依賴任何 WebSocket 函式庫） */
  const negotiated = () =>
    new Promise<string | undefined>((resolve, reject) => {
      const req = request({
        host: '127.0.0.1',
        port: relay!.port,
        path: '/socket.io/?EIO=4&transport=websocket',
        headers: {
          Connection: 'Upgrade',
          Upgrade: 'websocket',
          'Sec-WebSocket-Version': '13',
          'Sec-WebSocket-Key': Buffer.from('0123456789abcdef').toString('base64'),
          'Sec-WebSocket-Extensions': 'permessage-deflate; client_max_window_bits',
        },
      });
      req.on('upgrade', (res, socket) => {
        const header = res.headers['sec-websocket-extensions'];
        socket.destroy();
        resolve(Array.isArray(header) ? header.join(',') : header);
      });
      req.on('response', () => resolve(undefined));
      req.on('error', reject);
      req.end();
    });

  it('預設開：握手回 permessage-deflate，而且不保留壓縮上下文（省記憶體）', async () => {
    await start();
    const extension = await negotiated();
    expect(extension).toContain('permessage-deflate');
    expect(extension).toContain('server_no_context_takeover');
  });

  it('compress:false 關閉：握手不帶壓縮', async () => {
    await start({ compress: false });
    expect(await negotiated()).toBeUndefined();
    expect((await healthz())['compress']).toBe(false);
  });

  it('開壓縮時大訊息照樣完整轉發', async () => {
    await start(FAST);
    const room = await openRoom();
    const got = next<{ body: string }>(room.host, 'peer-msg');
    const body = JSON.stringify({
      rows: Array.from({ length: 2000 }, (_, i) => ({ i, name: 'x' })),
    });
    room.guest.emit('to-host', { body });
    expect((await got).body).toBe(body);
  });
});

describe('設定檢查', () => {
  it('新的預算設定要在合理範圍內', () => {
    const base = { origins: [ORIGIN] };
    expect(
      checkRelayConfig({
        ...base,
        budgetBytesPerDay: 10 * MIB,
        budgetBytesPerRoomHour: 10 * MIB,
        budgetBytesPerIpHour: 10 * MIB,
        perIp: { maxConnections: 20, roomsPerMinute: 10, joinsPerMinute: 30 },
      }),
    ).toEqual([]);
    for (const field of ['budgetBytesPerDay', 'budgetBytesPerRoomHour', 'budgetBytesPerIpHour']) {
      expect(checkRelayConfig({ ...base, [field]: 100 }).join()).toContain(field);
    }
    expect(
      checkRelayConfig({
        ...base,
        perIp: { maxConnections: 20, roomsPerMinute: 10, joinsPerMinute: 0 },
      }).join(),
    ).toContain('joinsPerMinute');
  });
});
