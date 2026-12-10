# peerhost

房主權威的多人連線核心：**零外部依賴，不依賴任何遊戲**（lint 會擋）。目前暫放在 survive-the-island 的 `packages/peerhost/`，穩定後抽到 [mangreen/peerhost](https://github.com/mangreen/peerhost)。

## 它做什麼、不做什麼

- 做：房間裡誰是房主、誰是客人（座位）、身分憑證與斷線接回、協定版本、心跳與閒置偵測、把「房間 = 規則引擎」的回合制遊戲接上網路，並替每個座位濾掉看不到的資訊。
- 不做：遊戲規則、畫面、怎麼找到對方（配對靠中繼或你自己的 signaling）、帳號。

**一句話：房主持有完整遊戲；每位玩家（包括房主自己）都是「客人」，只拿得到自己座位看得到的畫面。**

## 適用範圍（先看這個）

| 遊戲類型                             | 能用嗎                       | 用哪一層                                                         |
| ------------------------------------ | ---------------------------- | ---------------------------------------------------------------- |
| 回合制（棋類、桌遊、卡牌）           | ✅ 開箱即用                  | 輪替制套件                                                       |
| 有自己協定的遊戲（如 king-of-tokyo） | ✅                           | 連線層                                                           |
| 同時行動但不即時（同時蓋牌、競標）   | ⚠ 連線層可用；套件要小幅擴充 | 規劃中（peerhost ADR-0002）                                      |
| 競速（瑪利歐賽車類）                 | ❌ 現在不適合                | 要 WebRTC 不可靠傳送＋Tick 套件的客人權威模式（ADR-0002 §4.2.1） |
| 動作、射擊、即時戰略、格鬥           | ❌ 現在不適合                | 要另加 Tick／鎖步套件（peerhost 的 ADR-0002 有規劃）             |

為什麼即時遊戲不行：輪替制套件假設「同一時間只有一位行動者、動作一個一個送出並等房主回覆、每步廣播一次」；
而且目前的連線只有「可靠、依序」的 JSON（沒有不可靠傳送、沒有時鐘同步）。細節與路線圖見 [peerhost 的 ADR-0002](https://github.com/mangreen/peerhost/blob/main/docs/adr/0002-other-genres.md)。

## 兩層

| 層                                      | 給誰用                                          | 入口                                      |
| --------------------------------------- | ----------------------------------------------- | ----------------------------------------- |
| 連線層（`session.ts`）                  | 任何有自己協定的遊戲                            | `createHub`、`createPeerClient`           |
| 輪替制遊戲套件（`host.ts`、`guest.ts`） | 回合制：房間 = 規則引擎，每步把畫面推給每位玩家 | `createHost`、`createGuest`、`HostedGame` |

兩層都只認 `Link`（雙向傳 JSON 的連線）；`loopbackPair()` 是記憶體迴路，測試與單人離線用。

## 教學：10 分鐘做出一個線上回合制遊戲

下面的程式會在 `src/tutorial.test.ts` 裡原封不動地跑，所以不會過期。

**第 1 步：實作 `HostedGame`**——告訴 peerhost 怎麼建一局、怎麼檢查動作、每個座位看得到什麼。
**第 2 步：房主 `createHost`**——持有完整遊戲。
**第 3 步：每位玩家 `createGuest`**——接上一條 `Link`，送動作、收畫面。

```ts
import {
  createGuest,
  createHost,
  loopbackPair,
  type FromHub,
  type GameInstance,
  type HostedGame,
  type KitToGuest,
  type ToHub,
} from '@sti/peerhost';

interface Setup {
  goal: number;
}
interface Action {
  type: 'add';
  n: number;
}
interface View {
  total: number;
  goal: number;
  you: number;
  turn: number | null;
  winner: number | null;
}
interface Event {
  type: 'added';
  seat: number;
  n: number;
}

// 兩人輪流把 1～3 加到共同的總數，先到目標的人贏
const game: HostedGame<Setup, Action, View, Event> = {
  create(setup, history) {
    if (history?.length) throw new Error('這個範例遊戲不支援重播');
    let total = 0;
    let turn: number | null = 0;
    let winner: number | null = null;
    const instance: GameInstance<Action, View, Event> = {
      seats: ['human', 'human'],
      actor: () => turn,
      // 每個座位只拿得到「自己看得到」的畫面；有隱藏資訊就在這裡濾掉
      view: (seat) => ({ total, goal: setup.goal, you: seat, turn, winner }),
      submit(seat, action) {
        if (turn !== seat) return { ok: false, reason: 'not-your-turn' };
        if (![1, 2, 3].includes(action.n)) return { ok: false, reason: 'bad-number' };
        total += action.n;
        if (total >= setup.goal) {
          winner = seat;
          turn = null;
        } else turn = 1 - seat;
        return { ok: true, events: [{ type: 'added', seat, n: action.n }] };
      },
      stepBot: () => null, // 這個遊戲沒有電腦座位
    };
    return instance;
  },
  // 從網路收到的東西一律不信任：長得不像動作就回傳 null
  parseAction(raw) {
    const a = raw as { type?: unknown; n?: unknown } | null;
    return a?.type === 'add' && typeof a.n === 'number' ? { type: 'add', n: a.n } : null;
  },
};

function play() {
  // 房主：持有完整的遊戲。計時器與亂數由呼叫端提供（這個遊戲沒有電腦，用不到計時器）
  const host = createHost({
    game,
    setup: { goal: 10 },
    timers: { set: () => 0, clear: () => {} },
    newToken: () => Math.random().toString(36).slice(2),
  });
  // 每位玩家（包括房主自己）都是「客人」：接上一條 Link。
  // 這裡用記憶體迴路；實際使用時換成中繼或 WebRTC 的 Link
  const join = () => {
    const [guestEnd, hostEnd] = loopbackPair<ToHub, FromHub<KitToGuest<View, Event>>>();
    host.attach(hostEnd);
    return createGuest<Action, View, Event>(guestEnd);
  };
  return { host, a: join(), b: join() };
}
```

接著在畫面裡用（`me` 是某位玩家的 `createGuest` 結果）：

```ts
me.subscribe(() => render(me.getState().view)); // 只會看到自己座位的畫面
const result = await me.submit({ type: 'add', n: 2 }); // 房主回覆後完成：{ ok: true, applied } 或 { ok: false, reason }
```

**第 4 步：換成真的網路。** `loopbackPair` 換成能連到對方的 `Link`。本專案用 `apps/relay`（socket.io 中繼，只轉送訊息）：

```ts
import {
  joinRelayRoom,
  openRelayRoom,
  type FromHub,
  type KitToGuest,
  type ToHub,
} from '@sti/peerhost';

type FromHost = FromHub<KitToGuest<View, Event>>;

// 房主：開房拿房號；每位客人進來時給一條 Link，接到房主上
const opened = await openRelayRoom<ToHub, FromHost>(socket, { game: 'my-game' }, (link) =>
  host.attach(link),
);
// 客人：用房號加入，拿到一條 Link，給 createGuest
const joined = await joinRelayRoom<FromHost, ToHub>(socket, code); // code = 房主給的房號
```

房主自己的玩家用 `loopbackPair` 接（也是客人）。完整的大廳流程（等人、開局、座位分配）可以參考本專案的 `apps/web/src/game/lobby.ts`。

## 只用連線層（有自己的協定）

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

## 玩家自我介紹（暱稱）

客人打招呼時可以附一份自我介紹（`createGuest` 的 `meta`，任何 JSON）。房主端的 `profile(meta, taken)` 負責**檢查並整理**成可以給大家看的樣子（長度、字元、重名都在這裡處理，`meta` 來自網路，不可信），回傳值放進名單；有人入座時，所有人都會收到一份新的名單，客人從 `getState().roster` 讀（座位順序，沒有介紹的座位是 `null`，例如電腦）。

```ts
const host = createHost({
  game,
  setup,
  timers,
  newToken,
  profile: (meta, taken) => uniqueName(cleanName(meta?.name) ?? '玩家', taken),
});
const guest = createGuest(link, { meta: { name: '小明' } });
// guest.getState().roster → ['小明', '小華', null]
```

房主沒給 `profile` 就不收任何介紹、也不送名單。帶憑證接回原座位時不會被新的介紹蓋掉。這是新增的選用欄位和訊息，沒用到的一端行為不變，協定版本不變。

## 來回時間、廣播與壞網路測試

- **來回時間**：開了心跳（`heartbeat: true`）之後，房主端 `hub.rtt(id)`、客人端 `client.rtt` 會給出平滑後的來回毫秒數；還沒量到是 `null`。客人會定期送帶時間戳的 `ping`，房主原樣用 `pong` 送回；對方是舊版（不回時間戳）也不會壞，只是量不到。
- **廣播**：`hub.broadcast(body, { except?, droppable? })` 送給每位連線中的客人，回傳 `{ sent, dropped }`。`hub.send(id, body, { droppable })` 同理。
- **反壓**：標 `droppable: true` 的訊息（例如之後即時遊戲的快照，下一則會蓋掉它）遇到「送出佇列塞住」的客人就不送。判斷靠 `Link.buffered?()`（位元組；WebSocket 與資料通道的 `bufferedAmount`），門檻是 `maxBuffered`，預設 `DEFAULT_MAX_BUFFERED`（256 KB）。沒有 `buffered()` 的連線不做反壓。不標 `droppable` 的訊息一律送。
- **壞網路測試**：`manualClock()`（虛擬時鐘）與 `simulatedPair({ timers, now, latencyMs, jitterMs, lossRate, reliable })`。可靠模式像 TCP（抖動只會讓後面的一起等，依序、不掉）；`reliable: false` 才會掉包與亂序。回傳的第三個值可以 `cut()`／`heal()`（黑洞：訊息默默消失、連線不關）、`drop()`（立刻斷線）、`set()`（中途改狀況）。亂數用種子，結果可重現。

## 客人離線、電腦代打與接回

- 真人座位的連線斷了（或心跳判斷太久沒回應），房主會把他列為**離線**，並對所有人送 `presence`：客人端 `getState().away`（`away`＝等他回來，帶收到當下剩餘的寬限 `graceMs`，倒數用 `awaySince`；`expired`＝寬限到了；`auto`＝電腦代打中）。
- 局面自然停在他那一步（輪到他才需要他）；電腦座位照常走。寬限預設 60 秒（`awayGraceMs`、`DEFAULT_AWAY_GRACE_MS`，暫訂）。
- 寬限到了：沒給 `onAwayExpired` 就直接讓電腦代打；有給就交給遊戲決定（例如問房主），遊戲呼叫 `host.takeOver(seat)` 或 `host.keepWaiting(seat)`。代打要遊戲實作 `GameInstance.setAutoplay`／`autoplay`（沒實作就只能等）；代打只決定之後誰來走，動作日誌不變，重放不受影響。
- 他帶著憑證回來（`token`，同一條路：新連線＋打招呼）就接回座位、代打結束。客人端：建立時給 `resumable: true`，入座後連線意外斷掉狀態會是 `offline` 而不是 `closed`，之後用 `guest.rebind(新連線)` 接回；憑證對不上（房間已不存在）就是 `denied`。自己呼叫 `close()` 仍是 `closed`。

## 每一步的限時

`turnLimitMs`（房主選項，0 或不給＝不限時）：輪到**真人**時開始倒數，每一步重新計。時間到由電腦替他走這一步（遊戲要實作 `GameInstance.autoStep`，沒實作就不支援），之後他還是自己玩；電腦座位與代打中的座位不倒數。每則 `full`／`step` 都附 `clockMs`（到現在還剩多少毫秒），客人端 `getState().clock = { actor, ms, since }`，所有人看到同一個時間限制；`lastTimeout = { seat, step }` 告訴畫面「剛剛是逾時代打」。重連回來拿到的是剩餘時間，不是重新計。

## 房主重整後接回

房主的頁面重整（或瀏覽器當掉重開）時，局面可以從房主**自己裝置**上的存檔回來：

```ts
// 平常：局面一有變動就存（onChange 在走一步、有人入座、改代打時呼叫）
const host = createHost({ game, setup, timers, newToken, onChange: () => save(host.snapshot()) });

// 重整後：把存下來的日誌與憑證交回去
const snap = load();
const host = createHost({
  game,
  setup,
  timers,
  newToken,
  history: snap.history,
  restore: { tokens: snap.tokens, profiles: snap.profiles, auto: snap.auto },
});
```

- 遊戲要實作 `GameInstance.history()`（所有動作的日誌，用它重建要得到同一個局面）；沒實作時 `snapshot()` 是 `null`。
- 還原後每個有憑證的座位一開始都算離線，各有一份寬限；帶著原憑證回來就接回原座位，沒人認領的憑證不會發給新來的人。
- 代打中的座位繼續代打，回來才還給他；每步限時從第一位真人回來開始重新計時。
- **快照含座位憑證與（遊戲日誌裡的）隱藏資訊，只能存在房主自己的裝置**，不要上傳。
- 這一層只管房主端；客人怎麼找到重新上線的房主（中繼的房主憑證）是另一件事，見中繼的說明。

## 背景升級成 WebRTC 直連

`upgradeLink(base, { role, rtc, timers })` 把一條可靠連線（通常是經過中繼的 WebSocket）包起來：兩端都有 `rtc` 時，在背景用同一條連線交換信令、打通資料通道，然後**各個方向分別切換**，切換前後的訊息不丟、不重、不亂序（做法與失敗處理見 peerhost ADR-0004 §6）。回傳的連線多兩個方法：`route()`（`'relay'`／`'direct'`）與 `onRoute(handler)`，介面可以據此顯示「直連／中繼」。

- 提出方（建議客人）用 `role: 'offer'`，回應方（建議房主）用 `'answer'`；任何一端沒有 `rtc`（瀏覽器不支援、使用者關掉）就維持原樣。
- `rtc` 是你把 `RTCPeerConnection` 包成 `RtcPeer` 的工廠；peerhost 本身不依賴 WebRTC 型別。STUN／TURN 設定在你的工廠裡，peerhost 不內建任何伺服器位址。
- 還沒切換就失敗（打不通、逾時）：默默留在原本的連線。**切換之後**才失敗：整條連線當作中斷，走一般的斷線重連。
- 測試用 `simulatedRtc({ timers, now })`：在虛擬時鐘下重現協商、打通、延遲、斷線，不碰真的網路。
- 直連沒有中繼的 ping/pong：要偵測「無聲斷掉」請開 `heartbeat`。

## 規則（遊戲作者要知道）

- 房主不信任任何客人傳來的東西：格式錯誤、讓遊戲丟錯誤都只回拒絕，不會讓房主當掉。
- 隱藏資訊的防線是 `GameInstance.view(seat)`：只有它的結果會離開房主；事件（`Event`）是公開的，別放隱藏資訊。
- 電腦座位由房主走：實作 `stepBot`，節奏用 `createHost` 的 `pace`。
- 協定有不相容的改動時，把版本號加一（連線層：`HubOptions.version`；套件：`KIT_VERSION`）。
- 只從 `index.ts` import；不要 import 內部檔案。

## 常見問題

- **房主關掉頁面會怎樣？** 目前房間結束（中繼會通知客人）；斷線接回與換房主排在 M4／M5。
- **客人斷線？** 憑證保留座位，帶憑證回來拿回座位與目前畫面（連線層已支援）。
- **能不能放在伺服器上跑房主？** 可以：房主是純程式，不依賴瀏覽器。
