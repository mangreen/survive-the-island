/**
 * 輪替制遊戲套件（host.ts、guest.ts）在連線層（session.ts）之上用的訊息。
 * 遊戲相關的內容（動作、畫面、事件）對這一層都是不透明的 JSON。
 */

import type { SealedItem } from './backup';

/** 這個套件的協定版本；訊息格式有不相容的改動時加一 */
export const KIT_VERSION = 1;

/** 客人 → 房主 */
export type KitToHost =
  /** 依序送出一個或多個動作（例如一次走好幾步）；n 是客人自己編的號碼，回覆會帶回來 */
  { readonly t: 'act'; readonly n: number; readonly actions: readonly unknown[] };

/** 房主 → 客人 */
export type KitToGuest<View, Event> =
  /** 目前完整狀態（剛加入、接回時送一次） */
  | {
      readonly t: 'full';
      readonly step: number;
      readonly actor: number | null;
      readonly view: View;
      /** 這一步限時，到現在還剩多少毫秒；沒有限時就沒有這個欄位 */
      readonly clockMs?: number;
    }
  /**
   * 局面往前一步或好幾步。`events` 是這次發生的公開事件；`view` 是**收件人自己**的畫面。
   * 如果是這位客人自己送的動作造成的，`ack` 帶回他的編號和實際套用了幾個。
   */
  | {
      readonly t: 'step';
      readonly step: number;
      readonly actor: number | null;
      readonly events: readonly Event[];
      readonly view: View;
      readonly ack?: { readonly n: number; readonly applied: number };
      /** 這一步限時，到現在還剩多少毫秒（輪到的人是真人且有設限時）；沒有就沒有這個欄位 */
      readonly clockMs?: number;
      /** 這一步是時間到、由電腦替這個座位走的 */
      readonly timedOut?: number;
    }
  /**
   * 每個座位的自我介紹（座位順序，沒有就是 null，例如電腦座位）。有人入座時對所有人重送；
   * 內容是房主檢查過的 `profile`，客人可以直接顯示。
   */
  | { readonly t: 'roster'; readonly profiles: readonly unknown[] }
  /** 一個動作都沒套用 */
  | { readonly t: 'rejected'; readonly n: number; readonly reason: string }
  /**
   * 誰目前不在線上（座位順序不拘，沒人離線就是空陣列）。有人離線、回來、寬限到期、電腦接手時，對所有人重送一份。
   * 舊版客人看不懂就忽略。
   */
  | { readonly t: 'presence'; readonly away: readonly AwaySeat[] }
  /**
   * 封存備份（密文，客人只保管、讀不到；ADR-0005）。只送給打招呼時聲明了 `BACKUP_CAP` 的客人，
   * 其他客人不會收到。`full` 是整條鏈（剛加入、接回時），否則是接在後面的新項目。
   */
  | { readonly t: 'bk'; readonly items: readonly SealedItem[]; readonly full?: boolean }
  /**
   * 接手憑證（ADR-0005）：房主不見之後，持有它的客人才能向中繼取回備份鑰匙、成為新房主。
   * 只送給聲明了 `BACKUP_CAP` 的客人，而且只有房主開了備份並給了憑證才會送。
   */
  | { readonly t: 'claim'; readonly secret: string };

/**
 * 一位離線的真人座位：
 * - `away`：離線中，房主還在等他回來；`graceMs` 是收到訊息時還剩多少寬限（客人用自己的時鐘倒數）
 * - `expired`：寬限到了，房主還沒決定（或決定繼續等）
 * - `auto`：房主讓電腦暫時代打；他回來就接回座位
 */
export interface AwaySeat {
  readonly seat: number;
  readonly state: 'away' | 'expired' | 'auto';
  readonly graceMs?: number;
}
