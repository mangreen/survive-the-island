/**
 * 輪替制遊戲套件（host.ts、guest.ts）在連線層（session.ts）之上用的訊息。
 * 遊戲相關的內容（動作、畫面、事件）對這一層都是不透明的 JSON。
 */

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
  /**
   * 每個座位的自我介紹（座位順序，沒有就是 null，例如電腦座位）。有人入座時對所有人重送；
   * 內容是房主檢查過的 `profile`，客人可以直接顯示。
   */
  | { readonly t: 'roster'; readonly profiles: readonly unknown[] }
  /** 一個動作都沒套用 */
  | { readonly t: 'rejected'; readonly n: number; readonly reason: string };
