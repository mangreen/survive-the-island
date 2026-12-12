# 中繼伺服器（relay）部署與維護手冊

給**部署者與維護者**看：怎麼設定、怎麼部署、怎麼確認有生效、出問題怎麼查。
協定與防護機制的說明在 [`apps/relay/README.md`](../apps/relay/README.md)；設計理由在 peerhost ADR-0003、ADR-0005。

> 中繼只轉送訊息，**沒有任何機密**：不需要金鑰、資料庫、磁碟；房間與託管鑰匙只存在記憶體，重啟就消失。
> 環境變數裡也沒有機密（來源網址、遊戲代號、數字），可以放心寫進文件與截圖。

程式碼目前在這個 repo 的 `apps/relay`，穩定後會跟著 `packages/peerhost` 一起搬到 `mangreen/peerhost`；搬家後這份文件跟著搬。

## 1. 環境變數一覽（全部，共 14 個）

> 想快速知道**現在實際生效的是什麼**：開 `https://你的中繼網址/config`（見 1.7）。

`apps/relay/src/main.ts` 讀取的環境變數就這些。**有測試把關**：`main.ts` 讀了新變數卻沒寫進這份文件（或文件寫了不存在的變數），測試會失敗。
設定不合理時中繼**不會啟動**，並在日誌印出所有問題（例如「HOST_RESUME_SECONDS …」「escrowKeepMs 要比 claimAfterMs 長」）。

### 1.1 位址與開放給誰

| 變數 | 預設 | 範圍／格式 | 說明 |
| ---- | ---- | ---------- | ---- |
| `PORT` | `8787` | 0～65535 整數 | 監聽的埠。Render 會自己提供 `PORT`，不用設 |
| `HOST` | `127.0.0.1`（Docker 映像：`0.0.0.0`） | 位址 | 綁定位址。綁在本機以外時，一定要明確給 `GAMES` 或 `GAME`＋`ORIGINS`，否則不啟動 |
| `GAME` | 無（Docker 映像：`survive-the-island`） | 小寫英數與連字號，1～40 字 | **單款遊戲的簡寫**：只有這個遊戲代號能開房。要和 `ORIGINS` 一起用 |
| `ORIGINS` | 無（Docker 映像：`https://mangreen.github.io`） | 逗號分隔的來源，例如 `https://a.github.io,https://b.example` | 允許連線的**網頁來源**（只有網域，沒有路徑、結尾斜線、萬用字元；非本機的必須 `https`）。單獨設（沒有 `GAME`）= 開放模式，任何遊戲代號都收，**只給開發用** |
| `GAMES` | 無 | JSON，見 1.4 | **多款遊戲**（嚴格模式）：每款各有自己的來源與限額。設了就不能再設 `GAME`／`ORIGINS` |
| `ALLOW_INSECURE_ORIGINS` | 關 | 只認 `1` | 允許**非本機的 `http://` 來源**（例如用區網手機連開發機）。**正式環境不要開**：http 上的房號與憑證沒有加密。啟動時會印警告。`docker-compose.yml`（開發用）有開，Render 不需要 |

三種模式擇一：`GAMES`（正式、多款）／`GAME`＋`ORIGINS`（正式、一款）／只有 `ORIGINS` 或都不設（開放，開發用）。

### 1.2 代理與流量保護

| 變數 | 預設 | 範圍 | 說明 |
| ---- | ---- | ---- | ---- |
| `TRUST_PROXY` | `0`（Docker 映像：`1`） | 0～5 整數 | 中繼前面有幾層**可信的**反向代理。Render、Railway 都是 **1**。看「每個 IP」的限制用的。**設錯會出事**：在代理後面卻設 0，所有玩家看起來是同一個 IP，一個人被限流全部人都被限；沒有代理卻設 1，玩家可以偽造標頭躲過限流。**Render 上不要設 0**（變數名稱要拼對，是 `TRUST_PROXY`） |
| `BUDGET_MB_PER_HOUR` | `200`（暫訂） | 1～1048576 | 全域流量預算：最近一小時轉發的總 MB。用完就不收新房間與新客人（`busy`），還在傳訊息的房間會被關（`room-closed`／`busy`），降到一半以下才恢復。依主機的流量額度調整 |
| `MAX_CONNECTIONS_PER_IP` | `20` | 1～100000 | 每個 IP 同時連線數，超過直接斷線。同一個家用網路的朋友共用一個 IP，別設太小 |
| `ROOMS_PER_IP_PER_MIN` | `10`（暫訂） | 1～100000 | 每個 IP 每分鐘開房數；房主接回與接手的嘗試次數另外限（接回是 3 倍） |

只設了其中一個 IP 限制時，另一個用預設值。

### 1.3 房主重整、接回與換人

| 變數 | 預設 | 範圍 | 說明 |
| ---- | ---- | ---- | ---- |
| `HOST_RESUME_SECONDS` | `120`（暫訂） | 0.1～3600 秒 | 房主頁面重整或網路斷掉後，房間保留多久等他用房主金鑰接回。時間到房間就關 |
| `ESCROW` | 關 | 只認 `1` | **開啟房主換人**（peerhost ADR-0005）：中繼在記憶體保管備份鑰匙，房主不見夠久後交給持有憑證的客人。**沒開時** `host:escrow`／`host:claim` 都回 `unsupported`，網頁自動退回「等房主接回」，行為和 M4 相同。`GAMES` 裡各遊戲可以用 `"escrow": true／false` 覆寫 |
| `CLAIM_AFTER_SECONDS` | `45`（暫訂） | 1～3600 秒 | 房主不見多久之後客人才能接手。太短會把只是網路慢的房主換掉，太長客人乾等。切 App 通常 20～40 秒內回來 |
| `ESCROW_KEEP_SECONDS` | `600`（暫訂） | 1～86400 秒，**必須大於 `CLAIM_AFTER_SECONDS`** | 託管了鑰匙的房間，房主不見後最多保留多久等人接手或接回（沒託管鑰匙的房間仍然用 `HOST_RESUME_SECONDS`） |

> 暫訂的數字（標「暫訂」）是還沒用實際遊玩資料驗證的初始值，依真機測試與主機額度調整，調整不需要改程式。

### 1.4 `GAMES` 的格式（多款遊戲）

```json
{
  "survive-the-island": { "origins": ["https://mangreen.github.io"], "maxRooms": 100, "maxGuests": 5, "escrow": true },
  "king-of-tokyo":      { "origins": ["https://mangreen.github.io"], "maxGuests": 5 }
}
```

每款遊戲的欄位：`origins`（必填）、`maxRooms`（1～100000，預設 200）、`maxGuests`（1～63，預設 7，不含房主）、`maxMessageBytes`（1024～8 MiB，預設 256 KiB）、`rate`（`{burst, perSecond}`，預設 60／30）、`escrow`、`claimAfterMs`（毫秒）、`escrowKeepMs`（毫秒）。沒寫的欄位用全域值（上面的環境變數）或預設。
注意：同一個網域下所有頁面的 Origin 相同（例如 `mangreen.github.io` 底下每個 repo），所以遊戲代號是「分類與限額」，不是「只有那個 repo 的網頁才能用」。

### 1.5 開發用（docker compose／Makefile 的變數，不是中繼本身讀的）

| 變數 | 預設 | 說明 |
| ---- | ---- | ---- |
| `RELAY_ORIGINS` | `http://localhost:5173,http://localhost:4173` | `make dev` 時傳給中繼的 `ORIGINS`；用區網手機連時加上 `http://區網位址:5173` |
| `BIND_ADDR` | `127.0.0.1` | 中繼與網頁對外綁的位址；給區網手機連時用 `0.0.0.0` |
| `RELAY_PORT` | `8787` | 中繼對外的埠 |
| `RELAY_IMAGE` | `survive-the-island-relay` | `make relay` 打包出的映像名稱 |

網頁端（建置時）另外有 `VITE_RELAY_URL`（中繼網址，`https://…`，socket.io 自己會升級成 `wss`）與 `PAGES_BASE`（GitHub Pages 子路徑，例如 `/survive-the-island/`），不是中繼的設定。

### 1.6 沒有環境變數、只能用程式選項調整的項目

`idleRoomMs`（房間閒置 30 分鐘關閉）、`roomCodeLength`（房號 5 碼）、全域的 `rate`／`bytes`（連線流量）、`maxRooms` 等全域值：預設值已寫在 `apps/relay/src/relay.ts` 的 `DEFAULTS`。需要調整時，用 `GAMES` 的各遊戲欄位（1.4），或改程式後重新部署。

### 1.7 檢視目前生效的設定：`GET /config`

不用翻 Render 後台，瀏覽器直接開 `https://你的中繼網址/config`（或 `curl`）就會得到 JSON：

```json
{
  "ok": true,
  "build": "e96947d…",
  "mode": "strict",
  "effective": { "trustProxy": 1, "hostResumeMs": 120000, "escrow": true, "claimAfterMs": 45000, "escrowKeepMs": 600000, "budgetBytesPerHour": 209715200, "perIp": { "maxConnections": 20, "roomsPerMinute": 10 }, "…": "…" },
  "games": { "survive-the-island": { "origins": ["https://mangreen.github.io"], "maxRooms": 200, "maxGuests": 7, "escrow": true, "…": "…" } },
  "env": { "PORT": null, "GAME": "survive-the-island", "TRUST_PROXY": "1", "ESCROW": "1", "…": "…" }
}
```

- `build`：現在部署的 commit（讀主機平台提供的 `RENDER_GIT_COMMIT`，或 `GIT_COMMIT`；這兩個不用自己設，也不是中繼的設定；沒有就是 `null`）。可以和 GitHub 上的 commit 對照，確認重新部署真的換成新版。
- `mode`：`strict`（正式）或 `open`（開發）。
- `effective`：套用預設值之後**實際生效**的全域設定（單位寫在名字裡，例如 `Ms`＝毫秒）。
- `games`：每款遊戲各自生效的設定（開放模式只有一個 `*`）。
- `env`：上面第 1 節那 14 個變數**你有沒有設**：有設就是設定的值，`null` ＝沒設（用預設）。
- 只有設定值：沒有房間、房號、金鑰、連線數等執行中的資料，也**不會**列出白名單以外的環境變數（主機平台環境裡可能有別的機密，所以不是把 `process.env` 整包倒出來）。回應帶 `cache-control: no-store`，沒有 CORS 標頭（只能直接開網址或 `curl` 看，別人的網頁讀不到）。
- 這是公開的端點（和 `/healthz` 一樣不用認證）。裡面的內容（來源白名單、限額）本來就不是機密，但會讓別人知道限額多少；介意的話可以在前面加平台的存取控制，或之後改成需要權杖。**不要把機密放進這 14 個變數**。
- `/healthz` 維持精簡（`ok`、房間數、`escrow`），給存活探測用。

## 2. 目前正式環境（Render）的建議設定

Docker 映像已經內建 `HOST=0.0.0.0`、`PORT=8787`、`GAME=survive-the-island`、`ORIGINS=https://mangreen.github.io`、`TRUST_PROXY=1`。
所以在 Render 的 Environment 裡**只需要再加**：

| 變數 | 值 | 為什麼 |
| ---- | -- | ------ |
| `ESCROW` | `1` | 開啟房主換人（M5） |
| `CLAIM_AFTER_SECONDS` | `45` | 可以不設（就是預設值）；寫出來方便日後調整 |
| `ESCROW_KEEP_SECONDS` | `600` | 同上 |

**不要設**：
- `ALLOW_INSECURE_ORIGINS`：正式環境不需要，GitHub Pages 是 https。如果已經設了，請刪掉。
- `TRUST_PROXY=0`：Render 前面有一層代理，要保持 `1`（不設就是映像預設的 1）。注意名稱是 `TRUST_PROXY`，不是 `RUST_PROXY`；拼錯的變數不會有任何作用，也不會報錯。

## 3. 在 Render 上改設定與重新部署

1. 打開 Render Dashboard → 你的 Web Service（`peerhost-relay`）→ **Environment**。
2. 新增或修改變數 → **Save Changes**。Render 會自動用新設定重新部署（約 1～3 分鐘，期間連線會中斷、**進行中的房間會消失**，所以請在沒人玩的時候做）。
3. 程式有更新（`apps/relay` 或 `packages/peerhost` 有改）：**Manual Deploy → Deploy latest commit**（或你設定的自動部署分支）。Dashboard 上會顯示目前部署的 commit，可以和 GitHub 上的 commit 對照。
4. 部署完成，Logs 會有：`中繼伺服器啟動：埠 …，遊戲 …，允許來源 …`。
5. 做第 4 節的確認。

回復：Render 的 **Deploys** 頁籤可以挑上一次成功的部署按 **Rollback**。環境變數的變更要自己改回去。

> 免費方案會在閒置約 15 分鐘後休眠，休眠後第一個連線要等約 1 分鐘（網頁會顯示「中繼伺服器還沒回應…」）；有人在玩時不會睡。方案內容可能改，以 <https://render.com/docs/free> 為準。

## 4. 部署之後怎麼確認

1. 瀏覽器開 `https://你的中繼網址/config`：`build` 是剛部署的 commit、`env` 是你設的那幾個、`effective.escrow` 是 `true`（要開換人時）。再開 `https://你的中繼網址/healthz` 確認活著：
   ```json
   {"ok":true,"rooms":0,"escrow":true}
   ```
   - `escrow` 是 `true` 表示房主換人已啟用；`false` 表示 `ESCROW=1` 沒生效（變數名稱拼錯、沒存檔、還沒部署完成）。
   - `escrow` 欄位與 `/config` 在 M5-2 之後的版本才有；舊版只回 `{"ok":true,"rooms":N}`、`/config` 是 404，所以看不到也代表部署的還是舊版。
2. 用 GitHub Pages 的網頁建房，另一台裝置加入。
3. 從別的網址（不是允許的來源）的瀏覽器連線，應該被拒絕（`forbidden`）。

## 5. 常見問題

| 現象 | 可能原因 | 處理 |
| ---- | -------- | ---- |
| 中繼啟動失敗，日誌有「中繼伺服器無法啟動」或「設定不安全或不合理」 | 變數格式或範圍不對 | 照日誌列出的問題逐項修正（1 的範圍表） |
| 網頁一直顯示「中繼伺服器還沒回應…」 | 免費方案休眠中，或中繼沒起來 | 等約 1 分鐘；看 Render 的 Logs 與 `/healthz` |
| 所有玩家都被限流（`rate-limited`）、或朋友一個人開房其他人也開不了 | `TRUST_PROXY` 設成 0，所有人都被當成同一個 IP | 設成 `1` |
| 網頁連線被拒（`forbidden`） | 網頁的網域不在 `ORIGINS`／`GAMES` 的 `origins` | 把它加進來（只有網域，不含路徑；必須 https） |
| `unknown-game` | 網頁用的遊戲代號和 `GAME`／`GAMES` 的不一致 | 對齊代號 |
| 開房被拒 `busy` | 一小時流量預算用完 | 等一下，或調高 `BUDGET_MB_PER_HOUR`（注意主機的流量額度） |
| 房主不見後客人一直等、沒有人接手 | `ESCROW` 沒開（`/healthz` 的 `escrow` 是 `false`），或中繼剛重啟（鑰匙在記憶體，重啟就沒了） | 確認變數並重新部署；重啟前已經存在的房間不會換人 |
| `/healthz` 沒有 `escrow` 欄位、`/config` 是 404 | 部署的是舊版 | 重新部署最新 commit，再看 `/config` 的 `build` 對照 |

## 6. 維護者備忘

- **新增環境變數時**：寫在 `main.ts` 開頭的註解、這份文件的第 1 節、`config-report.ts` 的 `ENV_NAMES`（`GET /config` 的白名單）；`relay-docs.test.ts` 會檢查 `main.ts` 讀到的變數都有寫在文件、也都在白名單。
- **改了中繼程式或協定** → 一定要告訴擁有者重新部署（專案規則）；PR 要寫清楚「需要重新部署」「需要新增／修改哪些環境變數」。
- **安全相關**（來源白名單、`TRUST_PROXY`、託管鑰匙）的變更要擁有者同意後才合併。
- 中繼不存、不看遊戲內容；不要為了除錯把訊息內容寫進日誌。
