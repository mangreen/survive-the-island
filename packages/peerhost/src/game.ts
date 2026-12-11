/**
 * peerhost 對遊戲的要求。遊戲不必知道連線怎麼運作；peerhost 也不知道遊戲的內容，
 * 所有 Setup／Action／View／Event 對它都只是可以轉成 JSON 的資料。
 */

export type SeatKind = 'human' | 'bot';

export type StepResult<Event> =
  | { readonly ok: true; readonly events: readonly Event[] }
  | { readonly ok: false; readonly reason: string };

/** 一局進行中的遊戲。房主持有它，客人永遠碰不到。 */
export interface GameInstance<Action, View, Event> {
  /** 每個座位是真人還是電腦；整局不變 */
  readonly seats: readonly SeatKind[];
  /** 現在輪到誰；終局是 null */
  actor(): number | null;
  /**
   * 這個座位看得到的畫面，**已經濾掉看不到的隱藏資訊**。
   * 只有這份資料會送出房主；這是整個連線設計的隱藏資訊防線。
   */
  view(seat: number): View;
  /** 真人座位送出動作；不合法時回傳原因，遊戲狀態不變 */
  submit(seat: number, action: Action): StepResult<Event>;
  /** 輪到電腦時走一步；沒輪到電腦回傳 null */
  stepBot(): StepResult<Event> | null;
  /**
   * 選用：不管輪到的是真人還是電腦，都由電腦替**目前輪到的人**走這一步（限時到了用）。
   * 只影響這一步，不改變座位種類；沒實作的遊戲就不支援限時。
   */
  autoStep?(): StepResult<Event> | null;
  /**
   * 選用：讓電腦暫時代打某個**真人**座位（他離線時）。`on = false` 還給真人。
   * 開著的座位輪到時 `stepBot()` 會替他走；沒實作這兩個方法的遊戲就不支援代打，離線的人只能等。
   * 代打只影響之後誰來走，不改變已經發生的步驟，所以動作日誌與重放不受影響。
   */
  setAutoplay?(seat: number, on: boolean): void;
  autoplay?(seat: number): boolean;
  /**
   * 選用：到目前為止所有動作（含電腦與代打走的），依序。拿它加上 `setup` 呼叫 `create(setup, history)`
   * 必須重建出同一個局面——規則是確定性的遊戲才能支援。沒實作就不能做房主重整接回（`Host.snapshot()` 回傳 null）。
   */
  history?(): readonly Action[];
}

export interface HostedGame<Setup, Action, View, Event> {
  /** 用設定（與可選的動作日誌）建立一局；日誌套不上就丟錯誤 */
  create(setup: Setup, history?: readonly Action[]): GameInstance<Action, View, Event>;
  /**
   * 檢查從網路收到的動作長得像不像動作，不像就回傳 null。
   * peerhost 不信任客人傳來的任何東西；是否「合法」仍由 `submit` 判斷。
   */
  parseAction(raw: unknown): Action | null;
}
