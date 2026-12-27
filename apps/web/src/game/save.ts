/**
 * 單機對局自動存在這個瀏覽器：開局設定加動作日誌，讀回時重播出整局和遊戲紀錄。
 * 存檔裡有亂數種子，翻瀏覽器資料看得到背面；單機只騙得到自己。
 */
import { createRoom, type GameRecord, type Room, type Seat } from '@sti/room';
import type { PlayerId, PlayerView } from '@sti/rules';
import type { LogStep } from './log';

export const SAVE_KEY = 'survive-the-island.solo';
const VERSION = 1;

export interface Replayed {
  readonly room: Room;
  readonly history: readonly LogStep[];
}

export type Loaded =
  | { readonly kind: 'none' }
  /** 有存檔但接不起來：內容壞掉，或改版後重播的結果不一樣 */
  | { readonly kind: 'broken' }
  | ({ readonly kind: 'ready' } & Replayed);

export type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** 真人坐哪個座位（開局可能隨機抽座位；舊存檔都是第一位） */
export function viewerOf(seats: readonly Seat[]): PlayerId {
  return Math.max(0, seats.indexOf('human'));
}

export function replay(record: GameRecord): Replayed {
  const history: LogStep[] = [];
  let held = 0;
  const viewer = viewerOf(record.setup.seats);
  const room = createRoom(
    record.setup,
    record.actions,
    (events, view) => {
      // 手牌多了代表自己收下一片板塊（加在最後面）
      const { hand } = view(viewer);
      const gained = hand.length > held ? hand.at(-1) : undefined;
      held = hand.length;
      history.push({ step: history.length + 1, events, ...(gained ? { gained } : {}) });
    },
    { dev: true },
  );
  return { room, history };
}

/** 盤面的檢查碼（FNV-1a）：規則改版後同一份日誌可能照樣套得上，卻走出不同的局面 */
function fingerprint(view: PlayerView): number {
  let hash = 0x811c9dc5;
  for (const char of JSON.stringify(view)) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193);
  }
  return hash >>> 0;
}

export function decodeSave(text: string | null): Loaded {
  if (text === null) return { kind: 'none' };
  try {
    const saved = JSON.parse(text) as { version: number; check: number; record: GameRecord };
    if (saved.version !== VERSION) return { kind: 'broken' };
    const game = replay(saved.record);
    const viewer = viewerOf(saved.record.setup.seats);
    const same = fingerprint(game.room.view(viewer)) === saved.check;
    if (!same || game.room.seats[viewer] !== 'human') return { kind: 'broken' };
    return { kind: 'ready', ...game };
  } catch {
    return { kind: 'broken' };
  }
}

/** 瀏覽器可能整個不給用（例如封鎖網站資料），連讀取屬性都會丟錯誤 */
export function browserStore(): Store | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadSave(store: Store | null = browserStore()): Loaded {
  try {
    return decodeSave(store?.getItem(SAVE_KEY) ?? null);
  } catch {
    return { kind: 'none' };
  }
}

/**
 * 把這局現在的樣子編成要存的文字；打完的局不用接續，回傳 null（代表要刪掉存檔）。
 * 房間在 Web Worker 裡時，編碼在 Worker 做，主執行緒只負責寫進瀏覽器（Worker 沒有 localStorage）。
 */
export function encodeSave(room: Room): string | null {
  if (room.actor() === null) return null;
  const record = room.record();
  const check = fingerprint(room.view(viewerOf(record.setup.seats)));
  return JSON.stringify({ version: VERSION, check, record });
}

/** 寫入編好的存檔（null = 刪掉）；存不進去（空間滿了或被封鎖）不影響這局 */
export function writeSave(text: string | null, store: Store | null = browserStore()): void {
  try {
    if (text === null) store?.removeItem(SAVE_KEY);
    else store?.setItem(SAVE_KEY, text);
  } catch {
    // 存不進去不影響這局
  }
}

/** 每走一步呼叫一次；打完的局不用接續，直接刪掉 */
export function keepSave(room: Room, store: Store | null = browserStore()): void {
  try {
    writeSave(encodeSave(room), store);
  } catch {
    // 編碼失敗也不影響這局
  }
}

/** 開局畫面用：存得進去才能跟玩家說會自動存檔 */
export function canSave(store: Store | null = browserStore()): boolean {
  try {
    const probe = `${SAVE_KEY}.probe`;
    store?.setItem(probe, '1');
    store?.removeItem(probe);
    return store !== null;
  } catch {
    return false;
  }
}
