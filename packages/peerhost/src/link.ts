/**
 * 一條可以雙向傳 JSON 訊息的連線。WebSocket、WebRTC、Worker 訊息、記憶體迴路都用同一個形狀，
 * 所以房主和客人不知道也不在乎對面在哪裡。
 * `In` 是這一端收到的訊息，`Out` 是這一端送出的訊息。
 */
export interface Link<In, Out> {
  send(message: Out): void;
  onMessage(handler: (message: In) => void): void;
  onClose(handler: () => void): void;
  close(): void;
  /**
   * 選用：已經交給傳輸層、但對方還沒收到的資料量（位元組，WebSocket 與資料通道的 `bufferedAmount`）。
   * 沒有這個方法的連線視為 0（不做反壓）。
   */
  buffered?(): number;
}

/**
 * 記憶體裡的一對連線，給測試與單人離線用。
 * 為了和真的傳輸一樣：訊息會先轉成 JSON 再還原（抓得出不能序列化或共用物件的錯誤），
 * 而且一定是非同步、依序送達。
 */
export function loopbackPair<A, B>(): [Link<B, A>, Link<A, B>] {
  type Side<In> = { onMessage: ((m: In) => void)[]; onClose: (() => void)[]; open: boolean };
  const left: Side<B> = { onMessage: [], onClose: [], open: true };
  const right: Side<A> = { onMessage: [], onClose: [], open: true };

  const end = <In, Out>(self: Side<In>, other: Side<Out>): Link<In, Out> => ({
    send(message) {
      if (!self.open || !other.open) return;
      const copy = JSON.parse(JSON.stringify(message)) as Out;
      void Promise.resolve().then(() => {
        if (!other.open) return;
        for (const handler of other.onMessage) handler(copy);
      });
    },
    onMessage: (handler) => void self.onMessage.push(handler),
    onClose: (handler) => void self.onClose.push(handler),
    close() {
      if (!self.open) return;
      self.open = false;
      const wasOpen = other.open;
      other.open = false;
      void Promise.resolve().then(() => {
        for (const handler of self.onClose) handler();
        if (wasOpen) for (const handler of other.onClose) handler();
      });
    },
  });
  // left 收 B、送 A；right 收 A、送 B
  return [end<B, A>(left, right), end<A, B>(right, left)] as [Link<B, A>, Link<A, B>];
}
