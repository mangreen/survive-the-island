/** 房主與客人之間的訊息。遊戲相關的內容（動作、畫面、事件）對這一層都是不透明的 JSON。 */

/** 客人 → 房主 */
export type ToHost =
  /** 加入：沒帶 token 就領一個空的真人座位；帶了就接回原來的座位 */
  | { readonly t: 'join'; readonly token?: string }
  /** 依序送出一個或多個動作（例如一次走好幾步）；n 是客人自己編的號碼，回覆會帶回來 */
  | { readonly t: 'act'; readonly n: number; readonly actions: readonly unknown[] };

export type DenyReason = 'full' | 'bad-token' | 'bad-message';

/** 房主 → 客人 */
export type ToGuest<View, Event> =
  | { readonly t: 'welcome'; readonly seat: number; readonly token: string }
  | { readonly t: 'denied'; readonly reason: DenyReason }
  /** 目前完整狀態（剛加入、接回時送一次） */
  | {
      readonly t: 'full';
      readonly step: number;
      readonly actor: number | null;
      readonly view: View;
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
    }
  /** 一個動作都沒套用 */
  | { readonly t: 'rejected'; readonly n: number; readonly reason: string };
