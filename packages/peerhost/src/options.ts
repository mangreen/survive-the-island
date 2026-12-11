/**
 * 選項與預設值。原則：每個入口的選項都是「必要的 + 選用的」，選用的沒傳就用這裡的預設值；
 * 預設值都匯出，遊戲可以讀、可以在它的設定畫面顯示。
 */

/** 計時器由呼叫端提供（測試用手動推進；peerhost 預設不碰時間） */
export interface Timers {
  set(run: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

type TimerGlobals = {
  setTimeout?: (run: () => void, ms: number) => unknown;
  clearTimeout?: (handle: unknown) => void;
};

/** 用瀏覽器或 Node 內建的 setTimeout；需要心跳或閒置偵測、又沒傳計時器時才會用到 */
export const systemTimers: Timers = {
  set(run, ms) {
    const g = globalThis as TimerGlobals;
    if (!g.setTimeout) throw new Error('這個環境沒有 setTimeout，請傳入 timers');
    return g.setTimeout(run, ms);
  },
  clear(handle) {
    (globalThis as TimerGlobals).clearTimeout?.(handle);
  },
};

export interface HeartbeatOptions {
  /** 房主多久發一次 ping（毫秒） */
  readonly intervalMs: number;
  /** 超過這麼久沒聽到對方任何訊息就當作斷線；必須大於 intervalMs */
  readonly timeoutMs: number;
}

/**
 * 心跳預設值。注意：預設**不啟用**——經過中繼的連線（socket.io）自己就有 ping/pong；
 * 沒有的傳輸（例如之後的 WebRTC 資料通道）才需要開。
 */
export const DEFAULT_HEARTBEAT: HeartbeatOptions = { intervalMs: 10_000, timeoutMs: 25_000 };

/** `false`／沒傳 = 不啟用；`true` = 用預設；物件 = 預設值再蓋掉你指定的 */
export type HeartbeatSetting = boolean | Partial<HeartbeatOptions>;

/** 把「沒傳的欄位（含明確傳 undefined）」換成預設值 */
export function withDefaults<T extends object>(defaults: T, given?: Partial<T>): T {
  const out = { ...defaults };
  if (given) {
    for (const key of Object.keys(given) as (keyof T)[]) {
      const value = given[key];
      if (value !== undefined) out[key] = value as T[keyof T];
    }
  }
  return out;
}

export function resolveHeartbeat(setting: HeartbeatSetting | undefined): HeartbeatOptions | null {
  if (setting === undefined || setting === false) return null;
  const resolved = withDefaults(DEFAULT_HEARTBEAT, setting === true ? {} : setting);
  const { intervalMs, timeoutMs } = resolved;
  if (!(intervalMs > 0) || !Number.isFinite(intervalMs) || !(timeoutMs > intervalMs)) {
    throw new RangeError('heartbeat：intervalMs 要大於 0，timeoutMs 要大於 intervalMs');
  }
  return resolved;
}

/** 廣播反壓的預設門檻（位元組）：256 KB。連線的送出佇列超過它，可丟的訊息就不再送給那位客人 */
export const DEFAULT_MAX_BUFFERED = 262_144;

/** 真人座位離線後，房主等他回來的寬限（毫秒）：60 秒（暫訂，平衡測試後再評估） */
export const DEFAULT_AWAY_GRACE_MS = 60_000;

/** 房主端（輪替制套件）的限制預設值 */
export interface HostLimits {
  /** 客人一次最多送幾個動作（超過整批拒絕），擋住用超大批次拖垮房主 */
  readonly maxBatchActions: number;
}
export const DEFAULT_HOST_LIMITS: HostLimits = { maxBatchActions: 64 };
