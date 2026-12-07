# peerhost（暫放在本專案，穩定後抽到 mangreen/peerhost）

房主權威的回合制多人連線核心。**零外部依賴，不依賴任何遊戲**（lint 會擋）。分兩層：

| 層                                      | 給誰用                                          | 入口                                      |
| --------------------------------------- | ----------------------------------------------- | ----------------------------------------- |
| 連線層（`session.ts`）                  | 任何有自己協定的遊戲（例如 king-of-tokyo）      | `createHub`、`createPeerClient`           |
| 輪替制遊戲套件（`host.ts`、`guest.ts`） | 「房間 = 規則引擎、每步推畫面」的遊戲，開箱即用 | `createHost`、`createGuest`、`HostedGame` |

連線層只管身分、憑證、斷線接回、協定版本；訊息內容完全不透明（任何 JSON）。
兩層都只認 `Link`（雙向傳 JSON 的連線）；`loopbackPair()` 是記憶體迴路，測試與單人離線用。

## 最小範例：輪替制遊戲

```ts
import { createGuest, createHost, loopbackPair, type HostedGame } from '@sti/peerhost';

// 1. 遊戲實作 HostedGame：建立一局、檢查網路來的動作、替每個座位算出看得到的畫面
const game: HostedGame<Setup, Action, View, Event> = {
  create: (setup, history) => myRules(setup, history), // { seats, actor, view, submit, stepBot }
  parseAction: (raw) => (looksLikeAction(raw) ? (raw as Action) : null),
};

// 2. 房主：持有完整遊戲。timers 與 newToken 由呼叫端提供（peerhost 不碰時間與亂數）
const host = createHost({ game, setup, timers, newToken: () => crypto.randomUUID() });

// 3. 每位玩家（包括房主自己）都是客人：接上一條 Link
const [guestEnd, hostEnd] = loopbackPair(); // 實際使用時換成 WebSocket／WebRTC 的 Link
host.attach(hostEnd);
const me = createGuest<Action, View, Event>(guestEnd);

me.subscribe(() => render(me.getState().view)); // 只會看到自己座位的畫面
await me.submit(action1, action2); // 一次送好幾個，房主回覆後完成
```

## 最小範例：只用連線層（自有協定）

```ts
import { createHub, createPeerClient } from '@sti/peerhost';

const hub = createHub<MyOut>({
  version: 1, // 版本不同的客人會被拒絕
  newToken: () => crypto.randomUUID(),
  admit: (taken) => pickFreeId(taken), // 回傳 null 代表滿了
  onJoin: (id, resumed) => hub.send(id, welcomeMessage(id)),
  onMessage: (id, body) => handleMyProtocol(id, body), // body 是不透明的 JSON，自己驗證
});
hub.attach(hostEnd);

const client = createPeerClient<MyOut, MyIn>(guestEnd, { version: 1, token: savedToken });
client.onMessage((body) => handleFromHost(body));
```

## 選項與預設值

每個入口都是「必要欄位＋選用欄位」，**選用欄位沒傳就用預設值**，預設值都從 `@sti/peerhost` 匯出（`DEFAULT_HEARTBEAT`、`DEFAULT_HOST_LIMITS`），遊戲可以讀、可以放進設定畫面。`withDefaults(預設, 你的設定)` 是同一套合併規則（沒傳或傳 `undefined` 都用預設）。

| 選項                                                       | 入口                                                         | 預設                        | 說明                                                                                                                                                 |
| ---------------------------------------------------------- | ------------------------------------------------------------ | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `heartbeat`                                                | `createHub`、`createHost`、`createPeerClient`、`createGuest` | 不啟用                      | `true` 用預設（每 10 秒 ping、25 秒沒聲音就斷）、物件可部分覆蓋。socket.io 自己有 ping/pong，所以經過中繼時不必開；沒有的傳輸（WebRTC 資料通道）才開 |
| `idleMs` / `onIdle`（套件：`guestIdleMs` / `onGuestIdle`） | `createHub`、`createHost`                                    | 不偵測                      | 客人連著卻太久沒送**應用訊息**（心跳不算）時通知一次；peerhost 只通知，要不要讓電腦代打、踢人由遊戲決定                                              |
| `limits.maxBatchActions`                                   | `createHost`                                                 | 64                          | 客人一次最多送幾個動作，超過整批拒絕（`too-many-actions`）                                                                                           |
| `timers`、`now`                                            | 有心跳或閒置偵測的入口                                       | 系統的 setTimeout／Date.now | 測試用虛擬時鐘                                                                                                                                       |

```ts
const host = createHost({
  game,
  setup,
  timers,
  newToken,
  heartbeat: { intervalMs: 5000 }, // 其餘用預設
  guestIdleMs: 60_000,
  onGuestIdle: (seat) => markAway(seat),
  limits: { maxBatchActions: 20 },
});
```

心跳是連線層的 `ping`／`pong`，不認得的訊息一律忽略，所以沒有開心跳的另一端不受影響，協定版本不變。

## 規則

- 房主不信任任何客人傳來的東西：格式錯誤、讓遊戲丟錯誤都只回拒絕，不會讓房主當掉。
- 隱藏資訊的防線是 `GameInstance.view(seat)`：只有它的結果會離開房主。
- 協定有不相容的改動時，把版本號加一（連線層：`HubOptions.version`；套件：`KIT_VERSION`）。
