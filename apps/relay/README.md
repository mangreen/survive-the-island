# @sti/relay — 中繼伺服器

只負責「房號配對」與「轉送訊息」，不懂遊戲規則，看不到也不解讀訊息內容。
房主與客人都主動連到這裡（socket.io），所以雙方不需要開 port、也不需要 WebRTC。

## 本機執行

```
pnpm --filter @sti/relay start    # 預設 127.0.0.1:8787
```

環境變數的**完整說明、預設值、範圍、Render 設定步驟與確認方法**在
[`docs/relay-operations.md`](../../docs/relay-operations.md)（部署與維護手冊）。常用的：

| 變數 | 說明 |
| ---- | ---- |
| `PORT`、`HOST` | 預設 8787、127.0.0.1 |
| `GAME` + `ORIGINS` | **正式用法**：只有這一款遊戲能開房，`ORIGINS` 是它的網頁來源（逗號分隔） |
| `GAMES` | 多款遊戲的 JSON，各有自己的來源與限額 |
| 只有 `ORIGINS` 或都不設 | 開放模式（開發用） |
| `TRUST_PROXY` | 前面有幾層可信的反向代理（Render、Railway 是 1） |
| `HOST_RESUME_SECONDS` | 房主重整後房間保留多久（預設 120） |
| `ESCROW`、`CLAIM_AFTER_SECONDS`、`ESCROW_KEEP_SECONDS` | 房主換人（預設關；45 秒；600 秒） |
| `BUDGET_MB_PER_HOUR`、`BUDGET_MB_PER_DAY`、`BUDGET_MB_PER_ROOM_HOUR`、`BUDGET_MB_PER_IP_HOUR`、`MAX_CONNECTIONS_PER_IP`、`ROOMS_PER_IP_PER_MIN`、`JOINS_PER_IP_PER_MIN` | 流量預算（全域每小時／每日、每房、每 IP）與每 IP 限制 |
| `COMPRESS` | `0` 關閉 WebSocket 壓縮（預設開） |
| `ALLOW_INSECURE_ORIGINS` | 只給測試環境，正式環境不要開 |

## 事件

| 方向            | 事件                                                       |
| --------------- | ---------------------------------------------------------- |
| 客戶端 → 伺服器 | `host:create` `host:resume` `host:close` `host:escrow` `host:claim` `guest:join` `to-host` `to-peer` `kick` |
| 伺服器 → 客戶端 | `peer-open` `peer-msg` `peer-close` `host-msg` `host-down` `room-closed` |

## 防護（M3 本機版）

- 每則事件用 zod 驗證，格式不對一律忽略。
- 流量限制（token bucket）：客人每條連線 burst 60、每秒 30；房主放大 maxGuests 倍。連續超限 50 次斷線。
- 單則訊息上限 256 KB；房間數上限 200；每房客人上限 7。
- 有帶 Origin 的連線必須在白名單內（瀏覽器 WebSocket 不受 CORS 限制，所以要在伺服器檢查）。
  **這不是認證**：沒帶 Origin 的程式（curl、Node）不檢查，帶了也能偽造。它擋的是「別的網站上的瀏覽器」。
- **遊戲代號**（嚴格模式）：開房時要帶遊戲代號，沒列出的拒絕（`unknown-game`）；來源要符合那款遊戲的清單（`forbidden`）；各款遊戲有自己的房間數、每房人數、單則大小、流量上限，互不影響。
  注意：同一個網域底下所有頁面的 Origin 相同（例如 `mangreen.github.io` 下的每個 repo），所以代號是「分類與限額」，不是「只有這個 repo 的網頁才能用」。要硬分開就用各自的網域。
- **每個 IP**：同時連線數上限（超過直接斷線）、每分鐘開房數上限（`rate-limited`）。IP 來源看 `TRUST_PROXY`：設 0 時用連線的位址；在代理後面要設成代理層數，取 `X-Forwarded-For` 由右數來第 N 個。**設錯會出事**：在代理後面卻設 0，所有玩家看起來都是代理的 IP，一個人被限制全部人都被限制；沒有代理卻設 1，玩家可以自己偽造標頭躲開限制。
- **每條連線的位元組流量**（客人每秒 128 KB、burst 512 KB，房主乘以客人數上限）。
- **多層預算**（以未壓縮的位元組計；每一則轉發、每一則回覆與通知都算，被拒絕的請求不是免費的）：每個 IP 每小時 96 MB（超過就斷開那個 IP）→ 每間房每小時 48 MB（超過只關那間）→ 全域每小時 200 MB 與每日 512 MB。全域用到 80% 就不收新房間與新客人（`busy`），降到 60% 以下才恢復；用到 90% 時先關**用量最大的那間房**（`room-closed`，原因 `busy`；每次爬升只關一間），讓其他房間有餘裕玩完，到 100% 才關碰到上限的那間。目的：不要把免費主機的流量額度燒光而被整個停掉。**暫訂的數字，要依你的主機額度調整**。
- **加入嘗試限流**：每個 IP 每分鐘 30 次（失敗的也算）。
- **WebSocket 壓縮**（permessage-deflate，超過 1 KiB 才壓，不保留上下文以省記憶體），預設開；`/healthz` 帶 `bytesLastHour`、`bytesLastDay`、`compress`（沒有秘密）供部署後對照 Render 的用量。
- 房主斷線：沒帶房主金鑰的房間立刻關閉；有帶的見下一項。
- **房主金鑰（接回房間）**：房主開房時可以附一把金鑰（客人端用安全亂數產生，至少 32 字元，只放在房主自己的裝置）。中繼只在**記憶體**裡留金鑰的 SHA-256 雜湊，不留金鑰、不寫磁碟。帶了金鑰的房間，房主斷線（例如重整頁面）後房間會保留 `HOST_RESUME_SECONDS`（預設 120 秒，暫訂）：客人被斷開，這段時間新客人進房會得到 `host-away`（稍後再試）；房主用房號＋金鑰送 `host:resume` 接回，客人再自動重連。時間到房間就關。猜金鑰沒有意義（128 位元），所以限的是濫用：同一個 IP 接回的嘗試次數是開房次數上限的 3 倍。房主明確離開會送 `host:close`，馬上關房。沒帶金鑰的房間和以前一樣，房主一斷線就關。舊版客戶端不受影響。
- **房主換人（鑰匙託管與接手，需 `ESCROW=1`）**：房主送 `host:escrow {key, claimHash}`，中繼只在**記憶體**放備份鑰匙與接手憑證的 SHA-256 雜湊（不寫磁碟、不看遊戲內容；鑰匙只能解開客人手上的加密備份）。房主不見 `CLAIM_AFTER_SECONDS` 之後，持有憑證的客人送 `host:claim {code, claimSecret, hostKey}`：憑證對、房主確實不在、時間夠久，才交出鑰匙，並把房主金鑰換成新的；先到先得，後到的得到 `taken`；舊房主帶舊金鑰回來得到 `replaced`。鑰匙交出就清掉，新房主要用新的鑰匙與憑證重新託管。接手有每 IP 限速。中繼重啟會丟掉鑰匙，這種房間退回「房主一不見就等他接回」的行為。
- 房間閒置關閉：`idleRoomMs`（預設 30 分鐘）內沒有任何轉發訊息就關房，通知（`room-closed`，原因 `idle`）並斷開所有人；底層 ping 不算活動。

## 啟動前的設定檢查（`config.ts`）

設定不安全或不合理就**不啟動**，並列出所有問題：

- 來源（`ORIGINS`）至少一個；不能有萬用字元、路徑、結尾斜線；非本機的來源必須是 `https`。
  - **測試環境可以放寬**：環境變數 `ALLOW_INSECURE_ORIGINS=1`（程式選項 `allowInsecureOrigins`）讓非本機的 `http://` 來源也通過，例如用區網的手機連開發機：`RELAY_ORIGINS=http://192.168.1.20:5173 BIND_ADDR=0.0.0.0 make dev`。啟動時會印警告。只放寬 http 這一條：萬用字元、路徑、結尾斜線照樣擋，來源仍要一個一個列。預設關閉，正式環境不要開（http 上的房號與憑證沒有加密）。
- 所有上限都要是有限的整數／數字，沒有「不限制」：房間數、客人數、單則大小、流量、房號長度（至少 4）、閒置時間。
- `main.ts`：`HOST` 不是本機位址時，必須明確設定 `ORIGINS`（不會套用開發用預設）；`PORT` 要是 0～65535 的整數。
- 不讀、不寫任何金鑰；沒有硬寫的憑證。

## 部署（打包成 docker image）

```sh
make relay      # 建出 survive-the-island-relay:latest（可用 RELAY_IMAGE=名稱 改名）
```

映像（`Dockerfile` 的 `relay` 階段）只裝中繼的正式依賴，用非 root 執行，內建健康檢查（`/healthz`）。
預設設定：`HOST=0.0.0.0`、`PORT=8787`、`GAME=survive-the-island`、`ORIGINS=https://mangreen.github.io`、`TRUST_PROXY=1`。
中繼沒有機密：不需要金鑰、資料庫或磁碟；房間只存在記憶體裡，重啟就消失。`ORIGINS` 與遊戲代號不是機密。

**網頁那邊**：Pages 版要在建置時指定 `VITE_RELAY_URL=https://你的中繼網址`（用 `https`，socket.io 會自己升級成 `wss`），再把建置結果推到 `gh-pages`。

### Render（免費 Web Service）

- 從 GitHub repo 建置時選 Docker；`Dockerfile` 最後一個階段就是中繼，不用指定 target。或用上面打包的映像推到映像庫再讓 Render 拉取。
- 它會自己提供 `PORT`；`TRUST_PROXY` 保持 1。要開房主換人再加 `ESCROW=1`。逐步操作、確認方法與常見問題見 [`docs/relay-operations.md`](../../docs/relay-operations.md)。
- 免費方案：閒置 15 分鐘沒有流量就休眠，**休眠後第一個連線要等約 1 分鐘**（網頁會顯示「中繼伺服器還沒回應…」）；有人在玩時不會睡（既有連線上的 WebSocket 訊息算流量）。每月 750 小時、任何時候可能重啟（房間會消失）、異常高的流量可能被暫停。
- 以上是 2026-12 查到的免費方案說明（<https://render.com/docs/free>），方案可能改，部署前再確認。

### Railway

- 同樣用 Dockerfile 建置，`TRUST_PROXY=1`。免費方案每月 $5 用量、閒置會休眠；要常駐需升級。細節見 <https://docs.railway.com/pricing/free-trial>。

### 部署之後檢查

1. `https://你的中繼網址/healthz` 回 `{"ok":true,…}`。
2. 用 Pages 上的網頁建房、用另一台裝置加入。
3. 從別的網址（不是 mangreen.github.io）的瀏覽器連看看，應該被拒絕。
