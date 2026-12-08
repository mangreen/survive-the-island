/**
 * 中繼伺服器：房號登記與訊息轉發。**不看也不改訊息內容**（`body` 是不透明的 JSON），也不留任何紀錄。
 * 房主開房得到房號；客人用房號加入；客人只能和房主講話，彼此之間不通。
 * 房主一斷線就關房、通知客人（斷線接回留給之後的版本）。
 */
import { randomInt as cryptoRandomInt } from 'node:crypto';
import { createServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { z } from 'zod';
import { checkRelayConfig } from './config.ts';

/** 沒有容易混淆的字元（0／O、1／I） */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface RelayOptions {
  /** 0 = 讓系統挑一個空的埠（測試用） */
  readonly port?: number;
  readonly host?: string;
  /**
   * 開放模式（開發與測試用）：任何遊戲代號都收，來源白名單共用一份。
   * 正式環境請改用 `games`。`origins` 和 `games` 要二選一。
   *
   * 來源（例如 https://mangreen.github.io）：瀏覽器的 WebSocket 不受 CORS 保護，
   * 所以有帶 Origin 的連線一律要在清單內；沒帶 Origin 的（非瀏覽器程式）不檢查，
   * 所以這不是認證，擋的是「別的網站上的瀏覽器」。
   */
  readonly origins?: readonly string[];
  /**
   * 嚴格模式：只有列出的遊戲代號能開房，各自有來源白名單與限額（沒寫的用下面的全域預設）。
   * 注意：同一個網域下的所有頁面來源（Origin）相同，例如 mangreen.github.io 底下的每個 repo，
   * 所以來源分不出是哪款遊戲；要分開就用各自的網域，或接受「遊戲代號只是分類與限額，不是認證」。
   */
  readonly games?: Readonly<Record<string, GameLimits>>;
  /** 每個 IP 的限制（防止一個來源佔滿中繼）；之後的來源 IP 看 `trustProxy` */
  readonly perIp?: { readonly maxConnections: number; readonly roomsPerMinute: number };
  /**
   * 前面有幾層你信任的反向代理（Render、Railway 都是 1）。0 = 直接用連線的 IP。
   * 設錯會出事：設太小，所有人看起來都是代理的 IP，一個人被限制全部人都被限制；
   * 設太大，用戶可以自己偽造 X-Forwarded-For 來躲開限制。
   */
  readonly trustProxy?: number;
  /** 每條連線的位元組流量上限（客人；房主乘以客人數上限）。要大於單則訊息上限 */
  readonly bytes?: { readonly burst: number; readonly perSecond: number };
  /**
   * 全域流量預算：最近一小時內轉發的位元組總量上限。用完就不收新房間與新客人，
   * 還在送訊息的房間會被關閉（原因 `busy`）。目的是不要把免費主機的流量額度燒光而被整個停掉
   */
  readonly budgetBytesPerHour?: number;
  /**
   * 只給測試環境：允許非本機的 `http://` 來源（例如用區網的手機連開發機）。預設關閉，
   * 正式環境不要開——http 上的連線內容（房號、憑證）沒有加密。萬用字元等其他檢查不變。
   */
  readonly allowInsecureOrigins?: boolean;
  readonly maxRooms?: number;
  /** 每間房最多幾位客人（不含房主） */
  readonly maxGuests?: number;
  readonly maxMessageBytes?: number;
  /** 每條連線的流量上限：最多連發 burst 則，之後每秒補 perSecond 則。房主要同時發給每位客人，所以房主的額度是這個數字乘以客人數上限 */
  readonly rate?: { readonly burst: number; readonly perSecond: number };
  readonly roomCodeLength?: number;
  /**
   * 房間閒置關閉：超過這麼久（毫秒）沒有任何轉發訊息（開房、加入、房主或客人送訊息才算；
   * 底層的 ping 不算）就關房，通知並斷開所有人。預設 30 分鐘
   */
  readonly idleRoomMs?: number;
  /** 多久檢查一次閒置房間（毫秒）；預設 idleRoomMs 的一半，最多 60 秒 */
  readonly idleSweepMs?: number;
  /** 回傳 [0, max) 的整數；正式環境用安全亂數 */
  readonly randomInt?: (max: number) => number;
  readonly now?: () => number;
}

/** 一款遊戲的設定；沒寫的欄位用全域預設 */
export interface GameLimits {
  readonly origins: readonly string[];
  readonly maxRooms?: number;
  readonly maxGuests?: number;
  readonly maxMessageBytes?: number;
  readonly rate?: { readonly burst: number; readonly perSecond: number };
}

export interface Relay {
  readonly port: number;
  stats(): {
    readonly rooms: number;
    readonly guests: number;
    readonly connections: number;
    /** 最近一小時已轉發的位元組 */
    readonly bytesLastHour: number;
  };
  close(): Promise<void>;
}

const DEFAULTS = {
  maxRooms: 200,
  maxGuests: 7,
  maxMessageBytes: 256 * 1024,
  rate: { burst: 60, perSecond: 30 },
  // 暫訂：單則上限 256 KB，burst 要比它大；每秒 128 KB 對 JSON 的遊戲訊息很寬鬆
  bytes: { burst: 512 * 1024, perSecond: 128 * 1024 },
  perIp: { maxConnections: 20, roomsPerMinute: 10 },
  // 暫訂：每小時 200 MB（約每月 144 GB 的上限）。依主機的流量額度調整
  budgetBytesPerHour: 200 * 1024 * 1024,
  roomCodeLength: 5,
  idleRoomMs: 30 * 60 * 1000,
} as const;

/** 超過流量上限這麼多次就斷線 */
const MAX_VIOLATIONS = 50;

const hostCreate = z.object({ game: z.string().min(1).max(40) });
const guestJoin = z.object({ code: z.string().min(1).max(12) });
const toHost = z.object({ body: z.json() });
const toPeer = z.object({ peer: z.number().int().nonnegative(), body: z.json() });
const kick = z.object({ peer: z.number().int().nonnegative() });

class TokenBucket {
  // 不用建構子的參數屬性：Node 的 --experimental-strip-types 只拿掉型別，不支援那種語法
  private readonly burst: number;
  private readonly perSecond: number;
  private readonly now: () => number;
  private tokens: number;
  private last: number;
  constructor(burst: number, perSecond: number, now: () => number) {
    this.burst = burst;
    this.perSecond = perSecond;
    this.now = now;
    this.tokens = burst;
    this.last = now();
  }
  take(cost = 1): boolean {
    const t = this.now();
    this.tokens = Math.min(this.burst, this.tokens + ((t - this.last) / 1000) * this.perSecond);
    this.last = t;
    if (this.tokens < cost) return false;
    this.tokens -= cost;
    return true;
  }
}

/** 最近一小時的流量：每分鐘一格，共 60 格 */
class HourlyBudget {
  private readonly limit: number;
  private readonly now: () => number;
  private readonly minutes = new Map<number, number>();
  constructor(limit: number, now: () => number) {
    this.limit = limit;
    this.now = now;
  }
  private minute(): number {
    return Math.floor(this.now() / 60_000);
  }
  used(): number {
    const current = this.minute();
    let total = 0;
    for (const [minute, bytes] of this.minutes) {
      if (minute <= current - 60) this.minutes.delete(minute);
      else total += bytes;
    }
    return total;
  }
  /** 有訊息被擋下來過：用量掉到一半以下才恢復收新房間，避免一直在額度邊緣進進出出 */
  private blocked = false;
  /** 還有額度就記帳並回傳 true；沒有就回傳 false（不記帳）並進入「用完」狀態 */
  spend(bytes: number): boolean {
    if (this.used() + bytes > this.limit) {
      this.blocked = true;
      return false;
    }
    const minute = this.minute();
    this.minutes.set(minute, (this.minutes.get(minute) ?? 0) + bytes);
    return true;
  }
  exhausted(): boolean {
    const used = this.used();
    if (this.blocked && used < this.limit / 2) this.blocked = false;
    return this.blocked || used >= this.limit;
  }
}

/** 一個 IP 一分鐘內能開幾間房：保留最近一分鐘的時間點 */
class RecentEvents {
  private readonly times = new Map<string, number[]>();
  /** 在 window 毫秒內已經發生不到 max 次就記一次並回傳 true */
  tryRecord(key: string, now: number, windowMs: number, max: number): boolean {
    const recent = (this.times.get(key) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= max) {
      this.times.set(key, recent);
      return false;
    }
    recent.push(now);
    this.times.set(key, recent);
    return true;
  }
  sweep(now: number, windowMs: number): void {
    for (const [key, list] of this.times) {
      const recent = list.filter((t) => now - t < windowMs);
      if (recent.length === 0) this.times.delete(key);
      else this.times.set(key, recent);
    }
  }
}

/** 連線的來源 IP：前面有 `trustProxy` 層可信的代理時，取 X-Forwarded-For 由右數來第 trustProxy 個 */
export function clientIp(
  forwardedFor: string | string[] | undefined,
  remote: string,
  trustProxy: number,
): string {
  if (trustProxy <= 0 || forwardedFor === undefined) return remote;
  const list = (Array.isArray(forwardedFor) ? forwardedFor.join(',') : forwardedFor)
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  return list[list.length - trustProxy] ?? remote;
}

interface Room {
  readonly code: string;
  readonly game: string;
  readonly host: Socket;
  readonly guests: Map<number, Socket>;
  nextPeer: number;
  /** 最後一次有訊息的時間（用 now()） */
  lastActive: number;
}

type Ack = (reply: unknown) => void;
const asAck = (value: unknown): Ack => (typeof value === 'function' ? (value as Ack) : () => {});

/** 解析後的一款遊戲設定 */
interface Game {
  readonly origins: ReadonlySet<string>;
  readonly maxRooms: number;
  readonly maxGuests: number;
  readonly maxMessageBytes: number;
  readonly rate: { readonly burst: number; readonly perSecond: number };
}

type Role = { role: 'host' | 'guest'; room: Room; peer: number };

export async function startRelay(options: RelayOptions): Promise<Relay> {
  const problems = checkRelayConfig(options);
  if (problems.length > 0)
    throw new Error(`中繼伺服器設定不安全或不合理：\n- ${problems.join('\n- ')}`);
  const maxRooms = options.maxRooms ?? DEFAULTS.maxRooms;
  const globalGuests = options.maxGuests ?? DEFAULTS.maxGuests;
  const globalBytes = options.maxMessageBytes ?? DEFAULTS.maxMessageBytes;
  const globalRate = options.rate ?? DEFAULTS.rate;
  const byteRate = options.bytes ?? DEFAULTS.bytes;
  const perIp = options.perIp ?? DEFAULTS.perIp;
  const trustProxy = options.trustProxy ?? 0;
  const codeLength = options.roomCodeLength ?? DEFAULTS.roomCodeLength;
  const randomInt = options.randomInt ?? ((max: number) => cryptoRandomInt(max));
  const now = options.now ?? Date.now;
  const idleRoomMs = options.idleRoomMs ?? DEFAULTS.idleRoomMs;
  const idleSweepMs = options.idleSweepMs ?? Math.min(60_000, Math.max(10, idleRoomMs / 2));
  const budget = new HourlyBudget(options.budgetBytesPerHour ?? DEFAULTS.budgetBytesPerHour, now);

  const resolve = (limits: GameLimits | undefined, origins: readonly string[]): Game => ({
    origins: new Set(origins),
    maxRooms: limits?.maxRooms ?? maxRooms,
    maxGuests: limits?.maxGuests ?? globalGuests,
    maxMessageBytes: limits?.maxMessageBytes ?? globalBytes,
    rate: limits?.rate ?? globalRate,
  });
  // 嚴格模式：只認列出的遊戲代號；開放模式：任何代號都用同一份設定
  const strict = options.games !== undefined;
  const games = new Map<string, Game>(
    Object.entries(options.games ?? {}).map(([id, limits]) => [
      id,
      resolve(limits, limits.origins),
    ]),
  );
  const open = resolve(undefined, options.origins ?? []);
  const gameFor = (id: string): Game | null => (strict ? (games.get(id) ?? null) : open);
  /** 握手時還不知道是哪款遊戲，所以先放行所有遊戲的來源，開房與加入時再依遊戲檢查 */
  const allOrigins = new Set<string>(
    strict ? [...games.values()].flatMap((g) => [...g.origins]) : open.origins,
  );

  const rooms = new Map<string, Room>();
  const roomOf = new WeakMap<Socket, Role>();
  const connectionsByIp = new Map<string, number>();
  const createdByIp = new RecentEvents();
  let connections = 0;

  const http = createServer((req, res) => {
    if (req.url === '/healthz') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    } else {
      res.writeHead(404).end();
    }
  });
  const io = new Server(http, {
    // 引擎層的硬上限用最大的那個；每款遊戲自己的上限在收到訊息時再檢查
    maxHttpBufferSize: Math.max(globalBytes, ...[...games.values()].map((g) => g.maxMessageBytes)),
    serveClient: false,
    cors: { origin: [...allOrigins] },
    // 瀏覽器的 WebSocket 不受 CORS 限制：有帶 Origin 但不在清單內的一律拒絕
    allowRequest: (req, callback) => {
      const origin = req.headers.origin;
      callback(null, origin === undefined || allOrigins.has(origin));
    },
  });

  function newCode(): string | null {
    for (let attempt = 0; attempt < 20; attempt++) {
      let code = '';
      for (let i = 0; i < codeLength; i++)
        code += ROOM_CODE_ALPHABET.charAt(randomInt(ROOM_CODE_ALPHABET.length));
      if (!rooms.has(code)) return code;
    }
    return null;
  }

  /** 關房：通知所有人（原因）再斷開 */
  function closeRoom(room: Room, reason: 'idle' | 'busy') {
    if (rooms.get(room.code) === room) rooms.delete(room.code);
    for (const socket of [room.host, ...room.guests.values()]) {
      roomOf.delete(socket);
      socket.emit('room-closed', { reason });
      socket.disconnect(true);
    }
    room.guests.clear();
  }

  const roomsOfGame = (id: string): number => {
    let count = 0;
    for (const room of rooms.values()) if (room.game === id) count++;
    return count;
  };

  io.on('connection', (socket) => {
    const ip = clientIp(
      socket.handshake.headers['x-forwarded-for'],
      socket.handshake.address,
      trustProxy,
    );
    const origin = socket.handshake.headers.origin;
    // 一個 IP 同時連太多條：直接斷線（先記帳再檢查，斷線時一定會扣回來）
    const connectionsNow = (connectionsByIp.get(ip) ?? 0) + 1;
    connectionsByIp.set(ip, connectionsNow);
    connections++;
    const refused = connectionsNow > perIp.maxConnections;

    let bucket = new TokenBucket(globalRate.burst, globalRate.perSecond, now);
    let bytes = new TokenBucket(byteRate.burst, byteRate.perSecond, now);
    let violations = 0;
    const violated = () => {
      if (++violations >= MAX_VIOLATIONS) socket.disconnect(true);
      return false;
    };
    /** 每則收到的訊息先過流量檢查；超過太多次就斷線 */
    const allowed = (): boolean => !refused && (bucket.take() ? true : violated());
    // 房主與客人各自只能做自己的事
    const as = (role: 'host' | 'guest') => {
      const entry = roomOf.get(socket);
      return entry?.role === role ? entry : null;
    };
    /** 這一則的大小與流量：太大、超過這條連線的位元組額度、或全域預算用完都不轉發 */
    const forward = (entry: Role, body: unknown): boolean => {
      const size = Buffer.byteLength(JSON.stringify(body) ?? '');
      const game = gameFor(entry.room.game);
      if (game && size > game.maxMessageBytes) return violated();
      if (!bytes.take(size)) return violated();
      if (!budget.spend(size)) {
        closeRoom(entry.room, 'busy');
        return false;
      }
      entry.room.lastActive = now();
      return true;
    };
    /** 這個來源能不能用這款遊戲（沒帶 Origin 的非瀏覽器程式不檢查，見 `origins` 的說明） */
    const originOk = (game: Game) => origin === undefined || game.origins.has(origin);

    socket.on('host:create', (raw: unknown, ack: unknown) => {
      if (!allowed()) return;
      const reply = asAck(ack);
      const input = hostCreate.safeParse(raw);
      if (!input.success || roomOf.has(socket)) return reply({ ok: false, reason: 'bad-request' });
      const id = input.data.game;
      const game = gameFor(id);
      if (!game) return reply({ ok: false, reason: 'unknown-game' });
      if (!originOk(game)) return reply({ ok: false, reason: 'forbidden' });
      if (budget.exhausted()) return reply({ ok: false, reason: 'busy' });
      if (rooms.size >= maxRooms || roomsOfGame(id) >= game.maxRooms)
        return reply({ ok: false, reason: 'too-many-rooms' });
      if (!createdByIp.tryRecord(ip, now(), 60_000, perIp.roomsPerMinute))
        return reply({ ok: false, reason: 'rate-limited' });
      const code = newCode();
      if (code === null) return reply({ ok: false, reason: 'too-many-rooms' });
      const room: Room = {
        code,
        game: id,
        host: socket,
        guests: new Map(),
        nextPeer: 1,
        lastActive: now(),
      };
      rooms.set(code, room);
      roomOf.set(socket, { role: 'host', room, peer: 0 });
      // 房主每一步要發給每位客人，額度放大客人數上限倍
      bucket = new TokenBucket(
        game.rate.burst * game.maxGuests,
        game.rate.perSecond * game.maxGuests,
        now,
      );
      bytes = new TokenBucket(
        byteRate.burst * game.maxGuests,
        byteRate.perSecond * game.maxGuests,
        now,
      );
      reply({ ok: true, code });
    });

    socket.on('guest:join', (raw: unknown, ack: unknown) => {
      if (!allowed()) return;
      const reply = asAck(ack);
      const input = guestJoin.safeParse(raw);
      if (!input.success || roomOf.has(socket)) return reply({ ok: false, reason: 'bad-request' });
      const room = rooms.get(input.data.code.toUpperCase());
      if (!room) return reply({ ok: false, reason: 'no-room' });
      const game = gameFor(room.game);
      if (!game || !originOk(game)) return reply({ ok: false, reason: 'forbidden' });
      if (budget.exhausted()) return reply({ ok: false, reason: 'busy' });
      if (room.guests.size >= game.maxGuests) return reply({ ok: false, reason: 'room-full' });
      const peer = room.nextPeer++;
      room.lastActive = now();
      room.guests.set(peer, socket);
      roomOf.set(socket, { role: 'guest', room, peer });
      bucket = new TokenBucket(game.rate.burst, game.rate.perSecond, now);
      // 先讓房主知道有人來了，再回覆客人：客人的第一則訊息一定排在後面
      room.host.emit('peer-open', { peer });
      reply({ ok: true, peer });
    });

    socket.on('to-host', (raw: unknown) => {
      if (!allowed()) return;
      const guest = as('guest');
      const input = toHost.safeParse(raw);
      if (guest && input.success && forward(guest, input.data.body)) {
        guest.room.host.emit('peer-msg', { peer: guest.peer, body: input.data.body });
      }
    });

    socket.on('to-peer', (raw: unknown) => {
      if (!allowed()) return;
      const host = as('host');
      const input = toPeer.safeParse(raw);
      if (host && input.success && forward(host, input.data.body)) {
        host.room.guests.get(input.data.peer)?.emit('host-msg', { body: input.data.body });
      }
    });

    socket.on('kick', (raw: unknown) => {
      if (!allowed()) return;
      const host = as('host');
      const input = kick.safeParse(raw);
      if (!host || !input.success) return;
      const guest = host.room.guests.get(input.data.peer);
      host.room.guests.delete(input.data.peer);
      if (guest) {
        roomOf.delete(guest);
        guest.disconnect(true);
      }
    });

    socket.on('disconnect', () => {
      connections--;
      const left = (connectionsByIp.get(ip) ?? 1) - 1;
      if (left <= 0) connectionsByIp.delete(ip);
      else connectionsByIp.set(ip, left);
      const entry = roomOf.get(socket);
      if (!entry) return;
      const { room } = entry;
      if (entry.role === 'guest') {
        if (room.guests.delete(entry.peer)) room.host.emit('peer-close', { peer: entry.peer });
        return;
      }
      // 房主離開：關房，通知並斷開所有客人
      rooms.delete(room.code);
      for (const guest of room.guests.values()) {
        roomOf.delete(guest);
        guest.emit('host-down');
        guest.disconnect(true);
      }
      room.guests.clear();
    });

    // 所有處理器都掛好之後才斷線，斷線時的記帳才一定會被扣回來
    if (refused) socket.disconnect(true);
  });

  await new Promise<void>((resolveListen, reject) => {
    http.once('error', reject);
    http.listen(options.port ?? 0, options.host ?? '127.0.0.1', resolveListen);
  });
  const address = http.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;

  // 閒置房間與過期的記帳定期清掉（unref：不會因為這個計時器讓程式關不掉）
  const sweeper = setInterval(() => {
    const t = now();
    for (const room of [...rooms.values()]) {
      if (t - room.lastActive > idleRoomMs) closeRoom(room, 'idle');
    }
    createdByIp.sweep(t, 60_000);
  }, idleSweepMs);
  sweeper.unref();

  return {
    port,
    stats: () => ({
      rooms: rooms.size,
      guests: [...rooms.values()].reduce((sum, room) => sum + room.guests.size, 0),
      connections,
      bytesLastHour: budget.used(),
    }),
    close: () =>
      new Promise<void>((resolveClose) => {
        clearInterval(sweeper);
        void io.close(() => resolveClose());
      }),
  };
}
