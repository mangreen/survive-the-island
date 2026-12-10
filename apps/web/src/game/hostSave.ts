/**
 * 房主的線上房間存檔：房主頁面重整（或瀏覽器重開）後，用它還原局面並接回自己的房間。
 * 只放在房主自己的瀏覽器（localStorage），**不上傳**；內容含座位憑證、房主金鑰與亂數種子（看得到隱藏資訊），
 * 所以和單機存檔一樣，只防得了別人，防不了這台裝置的主人。中繼只拿得到房主金鑰的雜湊（而且只在記憶體裡）。
 * 日誌格式沿用單機存檔（`RoomSetup` 加動作日誌，重播得到同一個局面），沒有新的存檔格式。
 */
import type { HostSnapshot } from '@sti/peerhost';
import type { RoomSetup } from '@sti/room';
import type { Action } from '@sti/rules';
import { browserStore, type Store } from './save';

export const HOST_SAVE_KEY = 'survive-the-island.host';
const VERSION = 1;
/** 存檔放太久就不再提示接回（中繼只保留幾分鐘，這只是不讓提示永遠掛著；暫訂） */
export const HOST_SAVE_MAX_AGE_MS = 60 * 60 * 1000;

/** 開局後房主要存的東西（不含中繼位址與時間，那兩項寫入時才補） */
export interface HostSaveCore {
  readonly code: string;
  /** 房主金鑰：只存在這台裝置，接回房間時用 */
  readonly hostKey: string;
  readonly setup: RoomSetup;
  /** 房主自己的座位 */
  readonly seat: number;
  readonly hostName: string;
  readonly turnLimitMs: number;
  readonly snapshot: HostSnapshot<Action>;
}

export interface HostSave extends HostSaveCore {
  readonly version: typeof VERSION;
  readonly relay: string;
  readonly savedAt: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 讀回來的文字長得像不像存檔（不信任儲存空間裡的東西：可能被舊版或別人改過） */
export function decodeHostSave(text: string | null, now = Date.now()): HostSave | null {
  if (text === null) return null;
  try {
    const raw: unknown = JSON.parse(text);
    if (!isRecord(raw) || raw['version'] !== VERSION) return null;
    const { code, hostKey, relay, seat, hostName, turnLimitMs, savedAt, setup, snapshot } = raw;
    if (typeof code !== 'string' || !/^[A-HJ-NP-Z2-9]{4,12}$/.test(code)) return null;
    if (typeof hostKey !== 'string' || hostKey.length < 32) return null;
    if (typeof relay !== 'string' || typeof hostName !== 'string') return null;
    if (!Number.isInteger(seat) || typeof turnLimitMs !== 'number') return null;
    if (typeof savedAt !== 'number' || now - savedAt > HOST_SAVE_MAX_AGE_MS) return null;
    if (!isRecord(setup) || !isRecord(snapshot)) return null;
    if (!Array.isArray(snapshot['history']) || !Array.isArray(snapshot['tokens'])) return null;
    if (!Array.isArray(snapshot['profiles']) || !Array.isArray(snapshot['auto'])) return null;
    return raw as unknown as HostSave;
  } catch {
    return null;
  }
}

export function loadHostSave(
  store: Store | null = browserStore(),
  now = Date.now(),
): HostSave | null {
  try {
    return decodeHostSave(store?.getItem(HOST_SAVE_KEY) ?? null, now);
  } catch {
    return null;
  }
}

/** 存不進去（空間滿了或被封鎖）不影響這一局 */
export function writeHostSave(
  core: HostSaveCore,
  relay: string,
  store: Store | null = browserStore(),
  now = Date.now(),
): void {
  try {
    const save: HostSave = { ...core, version: VERSION, relay, savedAt: now };
    store?.setItem(HOST_SAVE_KEY, JSON.stringify(save));
  } catch {
    // 存不進去不影響這局
  }
}

export function clearHostSave(store: Store | null = browserStore()): void {
  try {
    store?.removeItem(HOST_SAVE_KEY);
  } catch {
    // 清不掉也不影響這局
  }
}
