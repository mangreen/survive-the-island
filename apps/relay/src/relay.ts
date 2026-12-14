/**
 * 中繼伺服器：房號登記與訊息轉發。**不看也不改訊息內容**（`body` 是不透明的 JSON），也不留任何紀錄。
 * 房主開房得到房號；客人用房號加入；客人只能和房主講話，彼此之間不通。
 * 房主一斷線就關房、通知客人；開房時帶了「房主金鑰」的，房主斷線後房間會保留一小段時間（`hostResumeMs`），
 * 房主頁面重整後用房號與金鑰接回同一間房（中繼只在記憶體裡存金鑰的雜湊，不存金鑰）。
 */
import { createHash, randomInt as cryptoRandomInt, timingSafeEqual } from 'node:crypto';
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
  readonly perIp?: {
    readonly maxConnections: number;
    readonly roomsPerMinute: number;
    /** 每個 IP 每分鐘加入房間的嘗試次數（含失敗的，防止拿房號亂試）；預設 30 */
    readonly joinsPerMinute?: number;
  };
  /**
   * 前面有幾層你信任的反向代理（Render、Railway 都是 1）。0 = 直接用連線的 IP。
   * 設錯會出事：設太小，所有人看起來都是代理的 IP，一個人被限制全部人都被限制；
   * 設太大，用戶可以自己偽造 X-Forwarded-For 來躲開限制。
   */
  readonly trustProxy?: number;
  /** 每條連線的位元組流量上限（客人；房主乘以客人數上限）。要大於單則訊息上限 */
  readonly bytes?: { readonly burst: number; readonly perSecond: number };
  /**
   * 全域流量預算：最近一小時內轉發的位元組總量上限（以未壓縮計；連回覆與通知也算）。
   * 用到 80% 就不收新房間與新客人（`busy`）；用到 90% 先關用量最大的房間；到頂時關碰到上限的房間（原因 `busy`）。
   * 目的是不要把免費主機的流量額度燒光而被整個停掉
   */
  readonly budgetBytesPerHour?: number;
  /**
   * 全域每日預算：最近 24 小時轉發的位元組總量（以未壓縮計；實際送出的流量因壓縮會小很多，
   * 所以這是偏保守的估計）。預設 512 MiB。規則與每小時預算相同
   */
  readonly budgetBytesPerDay?: number;
  /** 單一房間每小時的位元組上限（預設 48 MiB）；超過的房間被關閉（`busy`），不影響別的房間 */
  readonly budgetBytesPerRoomHour?: number;
  /** 單一 IP 每小時送出的位元組上限（預設 96 MiB）；超過就斷開那個 IP 的連線，不影響別人 */
  readonly budgetBytesPerIpHour?: number;
  /**
   * WebSocket 壓縮（permessage-deflate）：超過 1 KiB 的訊息壓縮後再送，遊戲的 JSON 約可縮到兩成。
   * 預設開啟；預算仍以未壓縮的大小計算。設 `false` 關閉（例如代理出問題時）
   */
  readonly compress?: boolean;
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
  /**
   * 房主金鑰：開房時帶了金鑰的房間，房主斷線後保留這麼久（毫秒），讓房主重整頁面後用金鑰接回；
   * 時間到房間就關。沒帶金鑰的房間照舊，房主一斷線就關。預設 2 分鐘（暫訂）
   */
  readonly hostResumeMs?: number;
  /**
   * 房主換人（peerhost ADR-0005）：預設 false；遊戲（`games` 的設定）可以各自開關。
   * 開了之後，房主可以把「備份鑰匙」託管在中繼的記憶體（不存密文、不存遊戲內容、不持久化），
   * 房主不見超過 `claimAfterMs`，持有接手憑證的客人可以領走鑰匙並接手這間房；舊房主的金鑰同時作廢。
   * 中繼重啟鑰匙就沒了，那一局退回只能等房主接回。
   */
  readonly escrow?: boolean;
  /** 房主不見多久之後客人才可以接手；預設 45 秒（暫訂） */
  readonly claimAfterMs?: number;
  /** 託管了鑰匙的房間，房主不見之後保留多久；預設 10 分鐘（暫訂）。沒託管的房間仍用 `hostResumeMs` */
  readonly escrowKeepMs?: number;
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
  /** 這款遊戲是否啟用房主換人的備份鑰匙託管（預設用全域的 `escrow`，再預設 false） */
  readonly escrow?: boolean;
  /** 房主不見多久之後客人才可以接手（毫秒；預設用全域的 `claimAfterMs`） */
  readonly claimAfterMs?: number;
  /** 託管了鑰匙的房間，房主不見之後保留多久等人接手或接回（毫秒；預設用全域的 `escrowKeepMs`） */
  readonly escrowKeepMs?: number;
}

export interface Relay {
  readonly port: number;
  stats(): {
    readonly rooms: number;
    readonly guests: number;
    readonly connections: number;
    /** 最近一小時已轉發的位元組 */
    readonly bytesLastHour: number;
    /** 最近 24 小時已轉發的位元組 */
    readonly bytesLastDay: number;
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
  perIp: { maxConnections: 20, roomsPerMinute: 10, joinsPerMinute: 30 },
  // 暫訂：每小時 200 MB、每日 512 MB（以未壓縮計；開壓縮後實際流量約兩成）。依主機的流量額度調整
  budgetBytesPerHour: 200 * 1024 * 1024,
  budgetBytesPerDay: 512 * 1024 * 1024,
  // 暫訂：實測六人一整局約 8 MB（未壓縮），所以一間房一小時 48 MB、一個 IP 96 MB 有很大餘裕
  budgetBytesPerRoomHour: 48 * 1024 * 1024,
  budgetBytesPerIpHour: 96 * 1024 * 1024,
  roomCodeLength: 5,
  idleRoomMs: 30 * 60 * 1000,
  // 暫訂：重整頁面或瀏覽器重開通常幾十秒內回得來
  hostResumeMs: 2 * 60 * 1000,
  // 暫訂（peerhost ADR-0005）：房主切 App 通常 20～40 秒內回來；託管鑰匙的房間保留久一點才來得及換人
  claimAfterMs: 45 * 1000,
  escrowKeepMs: 10 * 60 * 1000,
} as const;

/** 超過流量上限這麼多次就斷線 */
const MAX_VIOLATIONS = 50;

/** 房主金鑰：客人端用安全亂數產生，至少 32 字元（128 位元以上）才收，猜不到 */
const hostKey = z.string().min(32).max(128);
const hostCreate = z.object({ game: z.string().min(1).max(40), hostKey: hostKey.optional() });
const hostResume = z.object({ code: z.string().min(1).max(12), hostKey });
/** 備份鑰匙託管（peerhost ADR-0005）：`key` 是房主的備份鑰匙（base64），`claimHash` 是接手憑證的 SHA-256（十六進位） */
const hostEscrow = z.object({
  key: z.string().min(16).max(64),
  claimHash: z.string().regex(/^[0-9a-f]{64}$/),
});
const hostClaim = z.object({
  code: z.string().min(1).max(12),
  claimSecret: z.string().min(32).max(128),
  /** 新房主自己產生的新房主金鑰（舊的作廢） */
  hostKey,
});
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

/** 一個時間窗內的流量：分成固定長度的格子（預設每分鐘一格、共 60 格＝一小時） */
class RollingBudget {
  private readonly limit: number;
  private readonly now: () => number;
  private readonly bucketMs: number;
  private readonly buckets: number;
  private readonly slots = new Map<number, number>();
  constructor(limit: number, now: () => number, bucketMs = 60_000, buckets = 60) {
    this.limit = limit;
    this.now = now;
    this.bucketMs = bucketMs;
    this.buckets = buckets;
  }
  private slot(): number {
    return Math.floor(this.now() / this.bucketMs);
  }
  used(): number {
    const current = this.slot();
    let total = 0;
    for (const [slot, bytes] of this.slots) {
      if (slot <= current - this.buckets) this.slots.delete(slot);
      else total += bytes;
    }
    return total;
  }
  /** 再用 `bytes` 還在上限內嗎（不記帳） */
  fits(bytes: number): boolean {
    return this.used() + bytes <= this.limit;
  }
  /** 用量佔上限的比例（0～1 以上） */
  fraction(): number {
    return this.used() / this.limit;
  }
  /** 一定記帳（不能拒絕的回覆與通知也要算進流量） */
  charge(bytes: number): void {
    const slot = this.slot();
    this.slots.set(slot, (this.slots.get(slot) ?? 0) + bytes);
  }
  /** 還在上限內就記帳並回傳 true；沒有就回傳 false（不記帳） */
  spend(bytes: number): boolean {
    if (!this.fits(bytes)) return false;
    this.charge(bytes);
    return true;
  }
  /** 用量已經到頂：連已在進行的房主接回都先擋 */
  exhausted(): boolean {
    return this.used() >= this.limit;
  }
  private crowdedNow = false;
  /**
   * 用到八成以上就不收新房間與新客人；掉到六成以下才恢復，避免一直在邊緣進進出出。
   * 這樣在額度真的用完（要關房）之前，已經先停止接新的流量
   */
  crowded(): boolean {
    const used = this.used();
    if (used >= this.limit * 0.8) this.crowdedNow = true;
    else if (used < this.limit * 0.6) this.crowdedNow = false;
    return this.crowdedNow;
  }
}

/** 每一則轉發或回覆除了內容以外的框架大小（socket.io 與 WebSocket 的標頭，粗估） */
const FRAME_BYTES = 48;
/** 一則回覆（ack）的大小：JSON 長度加框架 */
const replySize = (reply: unknown): number =>
  Buffer.byteLength(JSON.stringify(reply) ?? '') + FRAME_BYTES;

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

/** 金鑰只留雜湊（比對用）；金鑰本身不存 */
const hashKey = (key: string): Buffer => createHash('sha256').update(key).digest();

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
  /** 房主的連線；null＝房主暫時離開（只有開房時帶了金鑰的房間會這樣），等他帶金鑰回來 */
  host: Socket | null;
  /** 房主金鑰的 SHA-256；沒帶金鑰的房間是 null。金鑰本身不留 */
  hostKeyHash: Buffer | null;
  /** 房主離開的時間（用 now()）；有房主在就是 null */
  orphanedAt: number | null;
  /** 託管的備份鑰匙與接手憑證的雜湊（只在記憶體；接手時鑰匙交出去就清掉，新房主重新託管） */
  escrow: { readonly key: string; readonly claimHash: Buffer } | null;
  /** 這間房換過房主：舊房主帶舊金鑰回來會得到 `replaced` */
  claimed: boolean;
  readonly guests: Map<number, Socket>;
  nextPeer: number;
  /** 最後一次有訊息的時間（用 now()） */
  lastActive: number;
  /** 這間房最近一小時轉發的位元組（超過每房上限就關房；全域吃緊時用來挑最大的關） */
  readonly spent: RollingBudget;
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
  readonly escrow: boolean;
  readonly claimAfterMs: number;
  readonly escrowKeepMs: number;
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
  const hostResumeMs = options.hostResumeMs ?? DEFAULTS.hostResumeMs;
  const globalEscrow = options.escrow ?? false;
  const globalClaimAfterMs = options.claimAfterMs ?? DEFAULTS.claimAfterMs;
  const globalEscrowKeepMs = options.escrowKeepMs ?? DEFAULTS.escrowKeepMs;
  const idleSweepMs =
    options.idleSweepMs ?? Math.min(60_000, Math.max(10, idleRoomMs / 2), hostResumeMs / 2);
  const budget = new RollingBudget(options.budgetBytesPerHour ?? DEFAULTS.budgetBytesPerHour, now);
  const dailyBudget = new RollingBudget(
    options.budgetBytesPerDay ?? DEFAULTS.budgetBytesPerDay,
    now,
    10 * 60_000,
    144,
  );
  const roomHourLimit = options.budgetBytesPerRoomHour ?? DEFAULTS.budgetBytesPerRoomHour;
  const ipHourLimit = options.budgetBytesPerIpHour ?? DEFAULTS.budgetBytesPerIpHour;
  const joinsPerMinute = perIp.joinsPerMinute ?? DEFAULTS.perIp.joinsPerMinute;
  const compress = options.compress ?? true;
  const ipBudgets = new Map<string, RollingBudget>();
  const ipBudget = (ip: string): RollingBudget => {
    let entry = ipBudgets.get(ip);
    if (!entry) {
      entry = new RollingBudget(ipHourLimit, now);
      ipBudgets.set(ip, entry);
    }
    return entry;
  };
  /** 全域（小時與每日）都還容得下 `bytes` */
  const globalFits = (bytes: number) => budget.fits(bytes) && dailyBudget.fits(bytes);
  /** 全域吃緊：用到八成以上就不收新房間與新客人 */
  const globalCrowded = () => budget.crowded() || dailyBudget.crowded();
  const globalExhausted = () => budget.exhausted() || dailyBudget.exhausted();
  const chargeGlobal = (bytes: number) => {
    budget.charge(bytes);
    dailyBudget.charge(bytes);
  };

  const resolve = (limits: GameLimits | undefined, origins: readonly string[]): Game => ({
    origins: new Set(origins),
    maxRooms: limits?.maxRooms ?? maxRooms,
    maxGuests: limits?.maxGuests ?? globalGuests,
    maxMessageBytes: limits?.maxMessageBytes ?? globalBytes,
    rate: limits?.rate ?? globalRate,
    escrow: limits?.escrow ?? globalEscrow,
    claimAfterMs: limits?.claimAfterMs ?? globalClaimAfterMs,
    escrowKeepMs: limits?.escrowKeepMs ?? globalEscrowKeepMs,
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
  const resumedByIp = new RecentEvents();
  const joinedByIp = new RecentEvents();
  let connections = 0;

  const http = createServer((req, res) => {
    if (req.url === '/healthz') {
      res.writeHead(200, { 'content-type': 'application/json' });
      // escrow：有沒有任何遊戲開了房主換人（部署後用來確認 ESCROW=1 真的生效；不含任何秘密）
      const escrow = strict ? [...games.values()].some((g) => g.escrow) : open.escrow;
      // 最近一小時與一天的流量（以未壓縮計）：部署後用來看實際用量，不含任何秘密
      res.end(
        JSON.stringify({
          ok: true,
          rooms: rooms.size,
          escrow,
          bytesLastHour: budget.used(),
          bytesLastDay: dailyBudget.used(),
          compress,
        }),
      );
    } else {
      res.writeHead(404).end();
    }
  });
  const io = new Server(http, {
    // 引擎層的硬上限用最大的那個；每款遊戲自己的上限在收到訊息時再檢查
    maxHttpBufferSize: Math.max(globalBytes, ...[...games.values()].map((g) => g.maxMessageBytes)),
    serveClient: false,
    // 明確指定壓縮（引擎預設是關的）：超過 1 KiB 才壓；兩邊都不保留壓縮的上下文，
    // 每條連線的記憶體小（免費主機只有 512 MB），遊戲訊息很大時單則壓縮的效果仍然很好
    perMessageDeflate: compress
      ? {
          threshold: 1024,
          serverNoContextTakeover: true,
          clientNoContextTakeover: true,
          zlibDeflateOptions: { level: 3 },
        }
      : false,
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
      if (!socket) continue;
      roomOf.delete(socket);
      socket.emit('room-closed', { reason });
      socket.disconnect(true);
    }
    room.guests.clear();
  }

  /** 通知並斷開房間裡所有客人（房主離開或被取代） */
  function dropGuests(room: Room) {
    for (const guest of room.guests.values()) {
      roomOf.delete(guest);
      guest.emit('host-down');
      guest.disconnect(true);
    }
    room.guests.clear();
  }

  const roomsOfGame = (id: string): number => {
    let count = 0;
    for (const room of rooms.values()) if (room.game === id) count++;
    return count;
  };

  /** 全域用到這個比例時，先關用量最大的房間（每次爬升一次）；掉到 `SHED_RESET` 以下才再度啟動 */
  const SHED_AT = 0.9;
  const SHED_RESET = 0.6;
  let shedArmed = true;
  /** 最近一小時轉發最多的房間 */
  const heaviestRoom = (): Room | undefined => {
    let top: Room | undefined;
    let topBytes = -1;
    for (const room of rooms.values()) {
      const used = room.spent.used();
      if (used > topBytes) {
        top = room;
        topBytes = used;
      }
    }
    return top;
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

    const mine = ipBudget(ip);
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
    /**
     * 這一則的大小與流量：太大、超過這條連線的位元組額度，都不轉發。
     * 預算由小到大檢查：這個 IP → 這間房 → 全域（小時與每日）。
     * 全域用到九成時，先關用量最大的那間房（每次爬升只關一間），讓其他房間有餘裕玩完；
     * 真的到頂時才關碰到上限的那間。
     */
    const forward = (entry: Role, body: unknown): boolean => {
      const size = Buffer.byteLength(JSON.stringify(body) ?? '');
      const game = gameFor(entry.room.game);
      if (game && size > game.maxMessageBytes) return violated();
      if (!bytes.take(size)) return violated();
      const cost = size + FRAME_BYTES;
      if (!mine.spend(cost)) {
        socket.disconnect(true);
        return false;
      }
      if (!entry.room.spent.spend(cost)) {
        closeRoom(entry.room, 'busy');
        return false;
      }
      const load = Math.max(budget.fraction(), dailyBudget.fraction());
      if (load < SHED_RESET) shedArmed = true;
      else if (load >= SHED_AT && shedArmed) {
        shedArmed = false;
        const top = heaviestRoom();
        if (top) closeRoom(top, 'busy');
        if (top === entry.room) return false;
      }
      if (!globalFits(cost)) {
        closeRoom(entry.room, 'busy');
        return false;
      }
      chargeGlobal(cost);
      entry.room.lastActive = now();
      return true;
    };
    /** 回覆（ack）也算流量：被拒絕的請求不能是免費的 */
    const ackOf = (value: unknown): Ack => {
      const send = asAck(value);
      return (reply) => {
        const cost = replySize(reply);
        chargeGlobal(cost);
        mine.charge(cost);
        send(reply);
      };
    };
    /** 通知（peer-open、peer-close）也算流量 */
    const notified = () => {
      chargeGlobal(FRAME_BYTES + 16);
      mine.charge(FRAME_BYTES + 16);
    };
    /** 這個來源能不能用這款遊戲（沒帶 Origin 的非瀏覽器程式不檢查，見 `origins` 的說明） */
    const originOk = (game: Game) => origin === undefined || game.origins.has(origin);

    socket.on('host:create', (raw: unknown, ack: unknown) => {
      if (!allowed()) return;
      const reply = ackOf(ack);
      const input = hostCreate.safeParse(raw);
      if (!input.success || roomOf.has(socket)) return reply({ ok: false, reason: 'bad-request' });
      const id = input.data.game;
      const game = gameFor(id);
      if (!game) return reply({ ok: false, reason: 'unknown-game' });
      if (!originOk(game)) return reply({ ok: false, reason: 'forbidden' });
      if (globalCrowded()) return reply({ ok: false, reason: 'busy' });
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
        hostKeyHash: input.data.hostKey ? hashKey(input.data.hostKey) : null,
        orphanedAt: null,
        escrow: null,
        claimed: false,
        guests: new Map(),
        nextPeer: 1,
        lastActive: now(),
        spent: new RollingBudget(roomHourLimit, now),
      };
      rooms.set(code, room);
      becomeHost(room, game);
      reply({ ok: true, code });
    });

    /** 這條連線成為房間的房主（開房或接回） */
    const becomeHost = (room: Room, game: Game) => {
      room.host = socket;
      room.orphanedAt = null;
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
    };

    // 房主頁面重整後帶房號與金鑰接回同一間房。金鑰對才接；舊的房主連線（如果還沒被中繼發現斷了）被取代，
    // 客人一律斷線重連（房主端的客人身分是新的連線，接回座位靠遊戲層的座位憑證，不靠中繼的編號）
    socket.on('host:resume', (raw: unknown, ack: unknown) => {
      if (!allowed()) return;
      const reply = ackOf(ack);
      const input = hostResume.safeParse(raw);
      if (!input.success || roomOf.has(socket)) return reply({ ok: false, reason: 'bad-request' });
      const room = rooms.get(input.data.code.toUpperCase());
      if (!room?.hostKeyHash) return reply({ ok: false, reason: 'no-room' });
      const game = gameFor(room.game);
      if (!game || !originOk(game)) return reply({ ok: false, reason: 'forbidden' });
      if (globalExhausted()) return reply({ ok: false, reason: 'busy' });
      // 猜金鑰沒有意義（128 位元），這裡限的是濫用：同一個 IP 一分鐘內的嘗試次數
      if (!resumedByIp.tryRecord(ip, now(), 60_000, perIp.roomsPerMinute * 3))
        return reply({ ok: false, reason: 'rate-limited' });
      if (!timingSafeEqual(hashKey(input.data.hostKey), room.hostKeyHash))
        return reply({ ok: false, reason: room.claimed ? 'replaced' : 'forbidden' });
      const old = room.host;
      if (old) {
        roomOf.delete(old);
        old.disconnect(true);
      }
      dropGuests(room);
      room.lastActive = now();
      becomeHost(room, game);
      reply({ ok: true, code: room.code });
    });

    // 房主把備份鑰匙託管在中繼的記憶體（ADR-0005）。只有開了 escrow 的遊戲、帶了房主金鑰的房間可以
    socket.on('host:escrow', (raw: unknown, ack: unknown) => {
      if (!allowed()) return;
      const reply = ackOf(ack);
      const host = as('host');
      const input = hostEscrow.safeParse(raw);
      if (!host || !input.success || !host.room.hostKeyHash)
        return reply({ ok: false, reason: 'bad-request' });
      const game = gameFor(host.room.game);
      if (!game?.escrow) return reply({ ok: false, reason: 'unsupported' });
      host.room.escrow = {
        key: input.data.key,
        claimHash: Buffer.from(input.data.claimHash, 'hex'),
      };
      reply({ ok: true });
    });

    // 房主不見夠久之後，持有接手憑證的客人領走鑰匙、接手這間房；先到先得（單執行緒，第一個成功後房主就不是 null）
    socket.on('host:claim', (raw: unknown, ack: unknown) => {
      if (!allowed()) return;
      const reply = ackOf(ack);
      const input = hostClaim.safeParse(raw);
      if (!input.success || roomOf.has(socket)) return reply({ ok: false, reason: 'bad-request' });
      const room = rooms.get(input.data.code.toUpperCase());
      if (!room) return reply({ ok: false, reason: 'no-room' });
      const game = gameFor(room.game);
      if (!game || !originOk(game)) return reply({ ok: false, reason: 'forbidden' });
      if (!game.escrow) return reply({ ok: false, reason: 'unsupported' });
      if (globalExhausted()) return reply({ ok: false, reason: 'busy' });
      if (!resumedByIp.tryRecord(ip, now(), 60_000, perIp.roomsPerMinute * 3))
        return reply({ ok: false, reason: 'rate-limited' });
      if (room.host !== null)
        return reply({ ok: false, reason: room.claimed ? 'taken' : 'host-present' });
      const escrow = room.escrow;
      if (!escrow || room.orphanedAt === null) return reply({ ok: false, reason: 'no-escrow' });
      const claimHash = createHash('sha256').update(input.data.claimSecret).digest();
      if (!timingSafeEqual(claimHash, escrow.claimHash))
        return reply({ ok: false, reason: 'forbidden' });
      const waited = now() - room.orphanedAt;
      if (waited < game.claimAfterMs)
        return reply({ ok: false, reason: 'too-early', retryAfterMs: game.claimAfterMs - waited });
      room.hostKeyHash = hashKey(input.data.hostKey);
      room.escrow = null;
      room.claimed = true;
      room.lastActive = now();
      becomeHost(room, game);
      reply({ ok: true, code: room.code, escrowKey: escrow.key });
    });

    // 房主明確離開（不是重整）：馬上關房，不保留
    socket.on('host:close', () => {
      const host = as('host');
      if (!host) return;
      host.room.hostKeyHash = null;
      host.room.escrow = null;
      socket.disconnect(true);
    });

    socket.on('guest:join', (raw: unknown, ack: unknown) => {
      if (!allowed()) return;
      const reply = ackOf(ack);
      const input = guestJoin.safeParse(raw);
      if (!input.success || roomOf.has(socket)) return reply({ ok: false, reason: 'bad-request' });
      // 失敗的嘗試也算（拿房號亂試）：先限流再查房間
      if (!joinedByIp.tryRecord(ip, now(), 60_000, joinsPerMinute))
        return reply({ ok: false, reason: 'rate-limited' });
      const room = rooms.get(input.data.code.toUpperCase());
      if (!room) return reply({ ok: false, reason: 'no-room' });
      const game = gameFor(room.game);
      if (!game || !originOk(game)) return reply({ ok: false, reason: 'forbidden' });
      if (globalCrowded()) return reply({ ok: false, reason: 'busy' });
      if (room.guests.size >= game.maxGuests) return reply({ ok: false, reason: 'room-full' });
      // 房主重整中（保留期間）：客人先等，稍後再試
      if (!room.host) return reply({ ok: false, reason: 'host-away' });
      const peer = room.nextPeer++;
      room.lastActive = now();
      room.guests.set(peer, socket);
      roomOf.set(socket, { role: 'guest', room, peer });
      bucket = new TokenBucket(game.rate.burst, game.rate.perSecond, now);
      // 先讓房主知道有人來了，再回覆客人：客人的第一則訊息一定排在後面
      room.host.emit('peer-open', { peer });
      notified();
      reply({ ok: true, peer });
    });

    socket.on('to-host', (raw: unknown) => {
      if (!allowed()) return;
      const guest = as('guest');
      const input = toHost.safeParse(raw);
      if (guest && input.success && forward(guest, input.data.body)) {
        guest.room.host?.emit('peer-msg', { peer: guest.peer, body: input.data.body });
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
        if (room.guests.delete(entry.peer)) {
          room.host?.emit('peer-close', { peer: entry.peer });
          notified();
        }
        return;
      }
      // 房主離開：通知並斷開所有客人；有房主金鑰的房間保留一小段時間等他接回，沒有的就關房
      dropGuests(room);
      if (room.hostKeyHash && rooms.get(room.code) === room) {
        room.host = null;
        room.orphanedAt = now();
      } else {
        rooms.delete(room.code);
      }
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
      // 房主離開太久沒接回：房間不留了（客人重連時會得到「沒有這間房」）
      const keepMs = room.escrow
        ? (gameFor(room.game)?.escrowKeepMs ?? hostResumeMs)
        : hostResumeMs;
      if (room.orphanedAt !== null && t - room.orphanedAt > Math.max(keepMs, hostResumeMs))
        closeRoom(room, 'idle');
      else if (t - room.lastActive > idleRoomMs) closeRoom(room, 'idle');
    }
    createdByIp.sweep(t, 60_000);
    resumedByIp.sweep(t, 60_000);
    joinedByIp.sweep(t, 60_000);
    // 沒有連線、最近一小時也沒用量的 IP 不留記帳
    for (const [ip, entry] of ipBudgets)
      if (!connectionsByIp.has(ip) && entry.used() === 0) ipBudgets.delete(ip);
  }, idleSweepMs);
  sweeper.unref();

  return {
    port,
    stats: () => ({
      rooms: rooms.size,
      guests: [...rooms.values()].reduce((sum, room) => sum + room.guests.size, 0),
      connections,
      bytesLastHour: budget.used(),
      bytesLastDay: dailyBudget.used(),
    }),
    close: () =>
      new Promise<void>((resolveClose) => {
        clearInterval(sweeper);
        void io.close(() => resolveClose());
      }),
  };
}
