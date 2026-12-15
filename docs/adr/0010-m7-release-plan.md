# ADR-0010：M7 v1.0 發布計畫

- 狀態：**擁有者已於 2026-12-15 同意下列決定；實作與驗收進行中**
- 日期：2026-12-15
- 範圍：部署（HTTPS）、安全檢查、說明文件、runbook；驗收「朋友從不同網路完成一局」。

## 起點盤點（2026-12-15，M6 併入 main 之後）

- README 過時（寫「M1 完成，還不能玩」）。
- 沒有 LICENSE、SECURITY.md；`apps/web/index.html` 沒有 CSP。
- `pnpm audit --prod`：1 個高風險——`ws` 記憶體耗盡 DoS（GHSA-37g9-w4hg-h9qr，影響 ≥ 8.0.0、< 8.23.0），來自 `socket.io-client → engine.io-client → ws`（鎖定檔裡是 8.21.3；中繼側已是 8.23.1）。
- 追蹤中的檔案沒有金鑰或密碼。
- 網頁在 GitHub Pages（HTTPS）；中繼在 Render 免費方案，由擁有者手動部署。

## 已決定

| # | 決定 | 理由與後果 |
| - | ---- | ---------- |
| 1 | 授權：**MIT**（與 peerhost 相同，著作權人 mangreen） | 簡單、與 peerhost 一致；king-of-tokyo 合併時授權比照 |
| 2 | 中繼主機：**繼續用 Render 免費方案** | 見下「Render 免費方案的限制」；接受休眠與冷啟動。流量預算把額度用完的風險擋在前面 |
| 3 | **CI 自動部署 Pages：只有網頁相關檔案在 main 變更才部署** | `pages.yml` 用 `paths` 過濾（`apps/web`、`packages`、依賴檔，排除 `*.md` 與測試檔）；只有部署工作有 `contents: write`；不用第三方部署 action；也可手動觸發 |
| 4 | **`ws` 覆寫到 ≥ 8.23.0**（`pnpm.overrides`） | 鎖定檔只剩 ws 8.23.1；`pnpm audit --prod` 無已知漏洞。覆寫範圍是 `>=8.23.0`，之後若 socket.io 升級到自帶新版 ws，可移除 |
| 5 | **CSP 用 `<meta>`**，打包時才加入 | GitHub Pages 不能設回應標頭。meta 做不到 `frame-ancestors`（被嵌入的風險目前接受）。腳本只允許自己；連線只允許自己與 `VITE_RELAY_URL`（https＋wss）；開發模式不套用（Vite 熱更新要內嵌腳本） |

## Render 免費方案的限制（官方文件 <https://render.com/docs/free>，2026-12-15 讀取）

- 閒置 15 分鐘後休眠；既有 WebSocket 連線上有訊息算流量，所以有人在玩時不會睡。
- 休眠後第一個連線冷啟動約 1 分鐘（網頁已提示，連線逾時設 75 秒）。
- 每月 750 免費實例時數。
- 出站流量計入額度；額度數字文件沒有寫；沒有綁付款方式時，額度用完服務會被暫停。
- 沒有持久磁碟、可能隨時重啟、單一實例（重啟時進行中的房間與換人鑰匙消失）。

**未來選項（M7 沒有做，只記錄）**：若冷啟動或流量額度成了問題，可以：付費方案（有明確額度、不休眠）、或換別的主機（Fly.io、Railway 等；這次沒有逐項查證它們的現行條件，換之前要重查）。中繼是標準 Docker 映像（`make relay`），換主機只要改部署位置與網頁的 `VITE_RELAY_URL`／中繼白名單。

## 驗收

[docs/runbooks/m7-acceptance.md](../runbooks/m7-acceptance.md)：朋友從不同網路完成一局（需要擁有者與朋友的真機）。

## 不在 M7 的事

- 提示與新手教學（M11）、聊天與彈幕（M12）、規則擴充（M8–M10）。
- peerhost 程式搬出到 `mangreen/peerhost`、版本 tag：等穩定後另案（peerhost ADR-0007）。
- 把 Pages 改成官方 Pages Actions 部署（`actions/deploy-pages`）：目前沿用 `gh-pages` 分支，避免改 Pages 設定與新增第三方 action。
