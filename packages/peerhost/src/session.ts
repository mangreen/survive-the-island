/**
 * 連線層：身分、憑證、接回、協定版本。遊戲無關，**訊息內容完全不透明**——
 * 遊戲照自己的協定（任何 JSON）收發，這一層只管「誰連上來了、是不是同一個人回來」。
 * 輪替制遊戲套件（host.ts、guest.ts）建在它上面，king-of-tokyo 這類自有協定的遊戲可以直接用它。
 */
import type { Link } from './link';
import {
  DEFAULT_MAX_BUFFERED,
  resolveHeartbeat,
  systemTimers,
  type HeartbeatSetting,
  type Timers,
} from './options';

/** 玩家身分：座位號碼或任何字串，由遊戲決定 */
export type PeerId = string | number;

export type DenyReason = 'full' | 'bad-token' | 'bad-version' | 'bad-message';

/** 客人 → 房主 */
export type ToHub =
  /** 打招呼：沒帶憑證就領一個新身分；帶了就接回原來的 */
  | {
      readonly t: 'hello';
      readonly v: number;
      readonly token?: string;
      readonly meta?: unknown;
      /** 這位客人支援的選用能力（ADR-0006）；沒帶就是沒有。舊版房主不認得這個欄位，直接忽略 */
      readonly caps?: readonly string[];
    }
  | { readonly t: 'msg'; readonly body: unknown }
  /** 回應心跳（只有對方開了心跳才會用到；收到不認得的訊息一律忽略，所以不改版本號）。`ts` 是 ping 帶來的時間戳，原樣送回 */
  | { readonly t: 'pong'; readonly ts?: number }
  /** 客人量來回時間：`ts` 是客人自己的時鐘，房主原樣用 `pong` 送回 */
  | { readonly t: 'ping'; readonly ts?: number };

/** 房主 → 客人 */
export type FromHub<Body> =
  | { readonly t: 'hi'; readonly id: PeerId; readonly token: string; readonly resumed: boolean }
  | { readonly t: 'denied'; readonly reason: DenyReason }
  | { readonly t: 'msg'; readonly body: Body }
  | { readonly t: 'ping'; readonly ts?: number }
  /** 回應客人的 ping，`ts` 原樣送回 */
  | { readonly t: 'pong'; readonly ts?: number };

/** 來回時間的平滑：第一次直接採用，之後 EWMA（新樣本占 1/4）；負數（時鐘不一致）當 0 */
const smooth = (previous: number | null, sample: number): number => {
  const s = Math.max(0, sample);
  return previous === null ? s : previous * 0.75 + s * 0.25;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// ---------- 房主端 ----------

export interface HubOptions {
  /** 協定版本；客人打招呼時版本不同就拒絕 */
  readonly version: number;
  /** 憑證由呼叫端用安全亂數產生（peerhost 自己不抽） */
  readonly newToken: () => string;
  /** 還原：房主重整後帶回之前發出去的憑證（身分 → 憑證），這些身分的客人帶憑證來就能接回 */
  readonly tokens?: ReadonlyMap<PeerId, string>;
  /** 新客人（沒有憑證）要領什麼身分；`taken` 是已經有人領走的；回傳 null 代表滿了 */
  readonly admit: (taken: ReadonlySet<PeerId>) => PeerId | null;
  /** 客人入座（`resumed` 代表是帶著憑證回來的）。這時可以開始送訊息給他 */
  /** `meta` 是客人打招呼時附的自我介紹（任何 JSON，沒帶就是 undefined）；不可信，使用前要自己檢查 */
  readonly onJoin: (id: PeerId, resumed: boolean, meta?: unknown) => void;
  // （這位客人聲明的能力用 `hub.caps(id)` 取得）
  readonly onMessage: (id: PeerId, body: unknown) => void;
  /** 連線斷了；身分與憑證仍保留，客人可以帶憑證回來 */
  readonly onLeave?: (id: PeerId) => void;
  /** 心跳：定期 ping 每位客人，太久沒聽到就關掉那條連線（會觸發 onLeave）。預設不啟用 */
  readonly heartbeat?: HeartbeatSetting;
  /**
   * 閒置偵測：客人連著，但超過這麼久（毫秒）沒送任何**應用訊息**（心跳不算）就呼叫 onIdle 一次；
   * 他再送訊息之後才會重新計時。peerhost 只通知，要不要讓電腦代打、要不要踢人由遊戲決定。預設不啟用
   */
  readonly idleMs?: number;
  readonly onIdle?: (id: PeerId) => void;
  /** 心跳與閒置偵測用的計時器與時鐘；沒傳就用系統的 setTimeout 與 Date.now */
  readonly timers?: Timers;
  readonly now?: () => number;
  /**
   * 反壓門檻（位元組）：連線的 `buffered()` 超過這個數，「可丟」的訊息（`droppable: true`）就不送給他，
   * 慢的客人不會拖垮房主。預設 `DEFAULT_MAX_BUFFERED`；連線沒有 `buffered()` 就不做反壓
   */
  readonly maxBuffered?: number;
}

/** `send`／`broadcast` 的選項 */
export interface SendOptions {
  /** 這則訊息可以丟（例如即時快照，下一則會蓋掉它）：對方的送出佇列塞住時就不送。預設 false＝一定送 */
  readonly droppable?: boolean;
}

export interface Hub<Out> {
  attach(link: Link<ToHub, FromHub<Out>>): void;
  /** 送給某個身分；他目前沒連線（或可丟的訊息遇到反壓）就丟掉，回傳有沒有送出 */
  send(id: PeerId, body: Out, options?: SendOptions): boolean;
  /** 送給目前連線中的每個身分（可排除一位）；回傳實際送出與被反壓丟掉的身分 */
  broadcast(
    body: Out,
    options?: SendOptions & { readonly except?: PeerId },
  ): { readonly sent: PeerId[]; readonly dropped: PeerId[] };
  /** 這位客人的來回時間（毫秒，平滑後）；還沒量到、或沒連線就是 null。需要開心跳才會量 */
  rtt(id: PeerId): number | null;
  /** 目前發出去的憑證（身分 → 憑證），給房主存起來以便重整後還原 */
  tokens(): ReadonlyMap<PeerId, string>;
  /** 這位客人打招呼時聲明的選用能力（沒聲明、或沒連線就是空集合） */
  caps(id: PeerId): ReadonlySet<string>;
  /** 目前連線中的身分 */
  connected(): PeerId[];
  close(): void;
}

const NO_CAPS: ReadonlySet<string> = new Set();
/** 客人聲明的能力：不可信，只收少量短字串 */
function parseCaps(raw: unknown): ReadonlySet<string> {
  if (!Array.isArray(raw)) return NO_CAPS;
  return new Set(
    raw.filter((cap): cap is string => typeof cap === 'string' && cap.length <= 32).slice(0, 16),
  );
}

export function createHub<Out>(options: HubOptions): Hub<Out> {
  type HubLink = Link<ToHub, FromHub<Out>>;
  let closed = false;
  const tokens = new Map<PeerId, string>(options.tokens);
  const links = new Map<PeerId, HubLink>();
  const idOf = new Map<HubLink, PeerId>();
  const capsOf = new Map<PeerId, ReadonlySet<string>>();
  const heartbeat = resolveHeartbeat(options.heartbeat);
  const idleMs = options.idleMs;
  if (idleMs !== undefined && !(idleMs > 0)) throw new RangeError('idleMs 要大於 0');
  const now = options.now ?? (() => Date.now());
  /** 每條連線：最後聽到任何訊息的時間、最後一次應用訊息的時間、是否已通知過閒置 */
  const seen = new Map<
    HubLink,
    { heard: number; acted: number; idle: boolean; rtt: number | null }
  >();
  const maxBuffered = options.maxBuffered ?? DEFAULT_MAX_BUFFERED;
  let lastPing = now();
  let tickHandle: unknown = null;
  const tickMs = Math.min(
    heartbeat?.intervalMs ?? Infinity,
    idleMs === undefined ? Infinity : Math.max(1, idleMs / 2),
  );
  const timers = options.timers ?? systemTimers;

  function drop(link: HubLink) {
    seen.delete(link);
    const id = idOf.get(link);
    idOf.delete(link);
    if (id !== undefined && links.get(id) === link) {
      links.delete(id);
      options.onLeave?.(id);
    }
  }

  function tick() {
    tickHandle = null;
    if (closed) return;
    const t = now();
    const pingNow = heartbeat !== null && t - lastPing >= heartbeat.intervalMs;
    if (pingNow) lastPing = t;
    for (const [id, link] of [...links]) {
      const info = seen.get(link);
      if (!info) continue;
      if (heartbeat && t - info.heard > heartbeat.timeoutMs) {
        link.close();
        drop(link); // 不等傳輸層回報
        continue;
      }
      if (pingNow) link.send({ t: 'ping', ts: t });
      if (idleMs !== undefined && !info.idle && t - info.acted > idleMs) {
        info.idle = true;
        options.onIdle?.(id);
      }
    }
    schedule();
  }
  function schedule() {
    if (tickHandle === null && !closed && Number.isFinite(tickMs))
      tickHandle = timers.set(tick, tickMs);
  }

  function hello(link: HubLink, version: unknown, token: unknown, meta: unknown, caps: unknown) {
    if (version !== options.version) return void link.send({ t: 'denied', reason: 'bad-version' });
    let id: PeerId | null;
    let resumed = false;
    if (token !== undefined) {
      if (typeof token !== 'string') return void link.send({ t: 'denied', reason: 'bad-message' });
      id = [...tokens].find(([, t]) => t === token)?.[0] ?? null;
      if (id === null) return void link.send({ t: 'denied', reason: 'bad-token' });
      resumed = true;
      links.get(id)?.close(); // 同一個身分只留最新的連線
    } else {
      id = options.admit(new Set(tokens.keys()));
      if (id === null) return void link.send({ t: 'denied', reason: 'full' });
      tokens.set(id, options.newToken());
    }
    links.set(id, link);
    idOf.set(link, id);
    capsOf.set(id, parseCaps(caps));
    const t = now();
    seen.set(link, { heard: t, acted: t, idle: false, rtt: null });
    schedule();
    link.send({ t: 'hi', id, token: tokens.get(id)!, resumed });
    options.onJoin(id, resumed, meta);
  }

  return {
    attach(link) {
      link.onMessage((message) => {
        if (closed || !isRecord(message)) return;
        const id = idOf.get(link);
        if (id === undefined) {
          // 還沒打招呼的連線，除了 hello 什麼都不理
          if (message['t'] === 'hello')
            hello(link, message['v'], message['token'], message['meta'], message['caps']);
          return;
        }
        const info = seen.get(link);
        if (info) info.heard = now();
        if (message['t'] === 'msg') {
          if (info) Object.assign(info, { acted: info.heard, idle: false });
          options.onMessage(id, message['body']);
        } else if (message['t'] === 'pong') {
          const ts = message['ts'];
          if (info && typeof ts === 'number') info.rtt = smooth(info.rtt, info.heard - ts);
        } else if (message['t'] === 'ping') {
          const ts = message['ts'];
          link.send(typeof ts === 'number' ? { t: 'pong', ts } : { t: 'pong' });
        }
      });
      link.onClose(() => drop(link));
    },
    send: (id, body, sendOptions) => {
      const link = links.get(id);
      if (!link) return false;
      if (sendOptions?.droppable && (link.buffered?.() ?? 0) > maxBuffered) return false;
      link.send({ t: 'msg', body });
      return true;
    },
    broadcast(body, sendOptions) {
      const sent: PeerId[] = [];
      const dropped: PeerId[] = [];
      for (const [id, link] of links) {
        if (sendOptions?.except !== undefined && id === sendOptions.except) continue;
        if (sendOptions?.droppable && (link.buffered?.() ?? 0) > maxBuffered) dropped.push(id);
        else {
          link.send({ t: 'msg', body });
          sent.push(id);
        }
      }
      return { sent, dropped };
    },
    rtt: (id) => {
      const link = links.get(id);
      return (link && seen.get(link)?.rtt) ?? null;
    },
    caps: (id) => (links.has(id) ? (capsOf.get(id) ?? NO_CAPS) : NO_CAPS),
    connected: () => [...links.keys()],
    tokens: () => new Map(tokens),
    close() {
      closed = true;
      if (tickHandle !== null) timers.clear(tickHandle);
      tickHandle = null;
      for (const link of links.values()) link.close();
    },
  };
}

// ---------- 客人端 ----------

export type PeerStatus = 'connecting' | 'ready' | 'denied' | 'closed';

export interface PeerClient<In, Out> {
  readonly status: PeerStatus;
  readonly denied: DenyReason | null;
  readonly id: PeerId | null;
  /** 房主發的憑證；存起來斷線後帶著它可以接回原來的身分 */
  readonly token: string | null;
  readonly resumed: boolean;
  /** 到房主的來回時間（毫秒，平滑後）；沒開心跳、或還沒量到就是 null */
  readonly rtt: number | null;
  /** 還沒 ready 時送出會被丟掉，回傳 false */
  send(body: Out): boolean;
  /** 收到房主的訊息 */
  onMessage(handler: (body: In) => void): void;
  /** 狀態改變（含已經入座、被拒、斷線） */
  onStatus(handler: () => void): void;
  close(): void;
}

export interface PeerClientOptions {
  readonly version: number;
  readonly token?: string;
  /** 打招呼時附上的自我介紹（例如暱稱），任何 JSON；房主端的 `onJoin` 會收到 */
  readonly meta?: unknown;
  /** 這位客人支援的選用能力（ADR-0006），例如 `BACKUP_CAP`；房主有同樣的能力才會用 */
  readonly caps?: readonly string[];
  /** 太久沒聽到房主任何訊息就當作斷線。客人會定期送 ping 而房主會回，所以只開客人這邊就夠（舊版房主不回 ping，要房主也開心跳）。預設不啟用 */
  readonly heartbeat?: HeartbeatSetting;
  readonly timers?: Timers;
  readonly now?: () => number;
}

export function createPeerClient<In, Out>(
  link: Link<FromHub<In>, ToHub>,
  options: PeerClientOptions,
): PeerClient<In, Out> {
  const messageHandlers: ((body: In) => void)[] = [];
  const statusHandlers: (() => void)[] = [];
  const state = {
    status: 'connecting' as PeerStatus,
    denied: null as DenyReason | null,
    id: null as PeerId | null,
    token: options.token ?? null,
    resumed: false,
    rtt: null as number | null,
  };
  const changed = () => {
    for (const handler of statusHandlers) handler();
  };
  const heartbeat = resolveHeartbeat(options.heartbeat);
  const now = options.now ?? (() => Date.now());
  const timers = options.timers ?? systemTimers;
  let heard = now();
  let watch: unknown = null;
  const stopWatch = () => {
    if (watch !== null) timers.clear(watch);
    watch = null;
  };
  const closeNow = () => {
    stopWatch();
    if (state.status === 'closed') return;
    state.status = 'closed';
    changed();
  };
  function check() {
    watch = null;
    if (state.status === 'closed' || heartbeat === null) return;
    if (now() - heard > heartbeat.timeoutMs) {
      link.close();
      closeNow(); // 不等傳輸層回報
      return;
    }
    if (state.status === 'ready') link.send({ t: 'ping', ts: now() });
    watch = timers.set(check, heartbeat.intervalMs);
  }
  if (heartbeat !== null) watch = timers.set(check, heartbeat.intervalMs);

  link.onMessage((message) => {
    heard = now();
    if (message.t === 'ping') {
      link.send(typeof message.ts === 'number' ? { t: 'pong', ts: message.ts } : { t: 'pong' });
    } else if (message.t === 'pong') {
      if (typeof message.ts === 'number') state.rtt = smooth(state.rtt, heard - message.ts);
    } else if (message.t === 'hi') {
      Object.assign(state, {
        status: 'ready',
        id: message.id,
        token: message.token,
        resumed: message.resumed,
      });
      changed();
    } else if (message.t === 'denied') {
      Object.assign(state, { status: 'denied', denied: message.reason });
      changed();
    } else if (message.t === 'msg' && state.status === 'ready') {
      for (const handler of messageHandlers) handler(message.body);
    }
  });
  link.onClose(closeNow);
  link.send({
    t: 'hello',
    v: options.version,
    ...(options.token === undefined ? {} : { token: options.token }),
    ...(options.meta === undefined ? {} : { meta: options.meta }),
    ...(options.caps === undefined || options.caps.length === 0 ? {} : { caps: options.caps }),
  });

  return {
    get status() {
      return state.status;
    },
    get denied() {
      return state.denied;
    },
    get id() {
      return state.id;
    },
    get token() {
      return state.token;
    },
    get rtt() {
      return state.rtt;
    },
    get resumed() {
      return state.resumed;
    },
    send(body) {
      if (state.status !== 'ready') return false;
      link.send({ t: 'msg', body });
      return true;
    },
    onMessage: (handler) => void messageHandlers.push(handler),
    onStatus: (handler) => void statusHandlers.push(handler),
    close() {
      stopWatch();
      link.close();
    },
  };
}
