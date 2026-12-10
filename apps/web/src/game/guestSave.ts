/**
 * 房客的線上房間存檔：房客不小心按到上一頁、關掉分頁或重整後，用它回到自己的座位。
 * 座位綁在「座位憑證」上（只輸入房號進不了原來的座位，會被當成新來的人），所以憑證要記在這台裝置。
 * 只放在房客自己的瀏覽器（localStorage），**不上傳**；只有房號、中繼位址、暱稱與座位憑證，沒有遊戲內容。
 * 憑證只能接回座位、看自己座位的畫面，看不到別人的隱藏資訊。
 */
import { browserStore, type Store } from './save';

export const GUEST_SAVE_KEY = 'survive-the-island.guest';
const VERSION = 1;
/**
 * 存檔放太久就不再提示回到房間（暫訂）。房主的離線寬限過了之後座位會由電腦代打、回來仍可接回，
 * 所以這裡比房主的存檔長；只是不讓提示永遠掛著。
 */
export const GUEST_SAVE_MAX_AGE_MS = 3 * 60 * 60 * 1000;

/** 開局後房客要存的東西（中繼位址與時間在寫入時才補） */
export interface GuestSaveCore {
  readonly code: string;
  readonly name: string;
  /** 座位憑證：只存在這台裝置，回到房間時用 */
  readonly token: string;
}

export interface GuestSave extends GuestSaveCore {
  readonly version: typeof VERSION;
  readonly relay: string;
  readonly savedAt: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 讀回來的文字長得像不像存檔（不信任儲存空間裡的東西） */
export function decodeGuestSave(text: string | null, now = Date.now()): GuestSave | null {
  if (text === null) return null;
  try {
    const raw: unknown = JSON.parse(text);
    if (!isRecord(raw) || raw['version'] !== VERSION) return null;
    const { code, name, token, relay, savedAt } = raw;
    if (typeof code !== 'string' || !/^[A-HJ-NP-Z2-9]{5}$/.test(code)) return null;
    if (typeof token !== 'string' || token.length === 0 || token.length > 200) return null;
    if (typeof name !== 'string' || name.length > 32 || typeof relay !== 'string') return null;
    if (typeof savedAt !== 'number' || now - savedAt > GUEST_SAVE_MAX_AGE_MS) return null;
    return { version: VERSION, code, name, token, relay, savedAt };
  } catch {
    return null;
  }
}

export function loadGuestSave(
  store: Store | null = browserStore(),
  now = Date.now(),
): GuestSave | null {
  try {
    return decodeGuestSave(store?.getItem(GUEST_SAVE_KEY) ?? null, now);
  } catch {
    return null;
  }
}

/** 存不進去（空間滿了或被封鎖）不影響這一局 */
export function writeGuestSave(
  core: GuestSaveCore,
  relay: string,
  store: Store | null = browserStore(),
  now = Date.now(),
): void {
  try {
    const save: GuestSave = { ...core, version: VERSION, relay, savedAt: now };
    store?.setItem(GUEST_SAVE_KEY, JSON.stringify(save));
  } catch {
    // 存不進去不影響這局
  }
}

/** `code`：只清這間房間的存檔（存的是別間房間就不動它） */
export function clearGuestSave(store: Store | null = browserStore(), code?: string): void {
  try {
    if (code !== undefined) {
      const kept = decodeGuestSave(store?.getItem(GUEST_SAVE_KEY) ?? null, 0);
      if (kept && kept.code !== code) return;
    }
    store?.removeItem(GUEST_SAVE_KEY);
  } catch {
    // 清不掉也不影響這局
  }
}
