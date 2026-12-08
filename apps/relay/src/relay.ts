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
   * 允許連線的網頁來源（例如 https://mangreen.github.io）。瀏覽器的 WebSocket 不受 CORS 保護，
   * 所以有帶 Origin 的連線一律要在清單內；沒帶 Origin 的（非瀏覽器程式）不檢查。
   */
  readonly origins: readonly string[];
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

export interface Relay {
  readonly port: number;
  stats(): { readonly rooms: number; readonly guests: number };
  close(): Promise<void>;
}

const DEFAULTS = {
  maxRooms: 200,
  maxGuests: 7,
  maxMessageBytes: 256 * 1024,
  rate: { burst: 60, perSecond: 30 },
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
  take(): boolean {
    const t = this.now();
    this.tokens = Math.min(this.burst, this.tokens + ((t - this.last) / 1000) * this.perSecond);
    this.last = t;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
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

export async function startRelay(options: RelayOptions): Promise<Relay> {
  const problems = checkRelayConfig(options);
  if (problems.length > 0)
    throw new Error(`中繼伺服器設定不安全或不合理：\n- ${problems.join('\n- ')}`);
  const maxRooms = options.maxRooms ?? DEFAULTS.maxRooms;
  const maxGuests = options.maxGuests ?? DEFAULTS.maxGuests;
  const rate = options.rate ?? DEFAULTS.rate;
  const codeLength = options.roomCodeLength ?? DEFAULTS.roomCodeLength;
  const randomInt = options.randomInt ?? ((max: number) => cryptoRandomInt(max));
  const now = options.now ?? Date.now;
  const origins = new Set(options.origins);
  const idleRoomMs = options.idleRoomMs ?? DEFAULTS.idleRoomMs;
  const idleSweepMs = options.idleSweepMs ?? Math.min(60_000, Math.max(10, idleRoomMs / 2));

  const rooms = new Map<string, Room>();
  const roomOf = new WeakMap<Socket, { role: 'host' | 'guest'; room: Room; peer: number }>();

  const http = createServer((req, res) => {
    if (req.url === '/healthz') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    } else {
      res.writeHead(404).end();
    }
  });
  const io = new Server(http, {
    maxHttpBufferSize: options.maxMessageBytes ?? DEFAULTS.maxMessageBytes,
    serveClient: false,
    cors: { origin: [...origins] },
    // 瀏覽器的 WebSocket 不受 CORS 限制：有帶 Origin 但不在清單內的一律拒絕
    allowRequest: (req, callback) => {
      const origin = req.headers.origin;
      callback(null, origin === undefined || origins.has(origin));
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

  io.on('connection', (socket) => {
    const bucket = new TokenBucket(rate.burst, rate.perSecond, now);
    // 房主每一步要發給每位客人，額度放大 maxGuests 倍
    const hostBucket = new TokenBucket(rate.burst * maxGuests, rate.perSecond * maxGuests, now);
    let violations = 0;
    /** 每則收到的訊息先過流量檢查；超過太多次就斷線 */
    const allowed = (): boolean => {
      if ((roomOf.get(socket)?.role === 'host' ? hostBucket : bucket).take()) return true;
      if (++violations >= MAX_VIOLATIONS) socket.disconnect(true);
      return false;
    };
    // 房主與客人各自只能做自己的事
    const as = (role: 'host' | 'guest') => {
      const entry = roomOf.get(socket);
      return entry?.role === role ? entry : null;
    };

    socket.on('host:create', (raw: unknown, ack: unknown) => {
      if (!allowed()) return;
      const reply = asAck(ack);
      const input = hostCreate.safeParse(raw);
      if (!input.success || roomOf.has(socket)) return reply({ ok: false, reason: 'bad-request' });
      if (rooms.size >= maxRooms) return reply({ ok: false, reason: 'too-many-rooms' });
      const code = newCode();
      if (code === null) return reply({ ok: false, reason: 'too-many-rooms' });
      const room: Room = {
        code,
        game: input.data.game,
        host: socket,
        guests: new Map(),
        nextPeer: 1,
        lastActive: now(),
      };
      rooms.set(code, room);
      roomOf.set(socket, { role: 'host', room, peer: 0 });
      reply({ ok: true, code });
    });

    socket.on('guest:join', (raw: unknown, ack: unknown) => {
      if (!allowed()) return;
      const reply = asAck(ack);
      const input = guestJoin.safeParse(raw);
      if (!input.success || roomOf.has(socket)) return reply({ ok: false, reason: 'bad-request' });
      const room = rooms.get(input.data.code.toUpperCase());
      if (!room) return reply({ ok: false, reason: 'no-room' });
      if (room.guests.size >= maxGuests) return reply({ ok: false, reason: 'room-full' });
      const peer = room.nextPeer++;
      room.lastActive = now();
      room.guests.set(peer, socket);
      roomOf.set(socket, { role: 'guest', room, peer });
      // 先讓房主知道有人來了，再回覆客人：客人的第一則訊息一定排在後面
      room.host.emit('peer-open', { peer });
      reply({ ok: true, peer });
    });

    socket.on('to-host', (raw: unknown) => {
      if (!allowed()) return;
      const guest = as('guest');
      const input = toHost.safeParse(raw);
      if (guest && input.success) {
        guest.room.lastActive = now();
        guest.room.host.emit('peer-msg', { peer: guest.peer, body: input.data.body });
      }
    });

    socket.on('to-peer', (raw: unknown) => {
      if (!allowed()) return;
      const host = as('host');
      const input = toPeer.safeParse(raw);
      if (host && input.success) {
        host.room.lastActive = now();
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
  });

  await new Promise<void>((resolve, reject) => {
    http.once('error', reject);
    http.listen(options.port ?? 0, options.host ?? '127.0.0.1', resolve);
  });
  const address = http.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;

  // 閒置房間定期清掉（unref：不會因為這個計時器讓程式關不掉）
  const sweeper = setInterval(() => {
    const t = now();
    for (const room of [...rooms.values()]) {
      if (t - room.lastActive <= idleRoomMs) continue;
      rooms.delete(room.code);
      const everyone = [room.host, ...room.guests.values()];
      for (const socket of everyone) {
        roomOf.delete(socket);
        socket.emit('room-closed', { reason: 'idle' });
        socket.disconnect(true);
      }
      room.guests.clear();
    }
  }, idleSweepMs);
  sweeper.unref();

  return {
    port,
    stats: () => ({
      rooms: rooms.size,
      guests: [...rooms.values()].reduce((sum, room) => sum + room.guests.size, 0),
    }),
    close: () =>
      new Promise<void>((resolve) => {
        clearInterval(sweeper);
        void io.close(() => resolve());
      }),
  };
}
