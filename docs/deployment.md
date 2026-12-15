# 部署

遊戲由兩個部分組成，各自部署：

| 部分 | 放在哪 | 怎麼更新 |
| ---- | ------ | -------- |
| 網頁（`apps/web` 打包成靜態檔） | GitHub Pages（`gh-pages` 分支），https | main 上網頁相關檔案有變更時由 CI 自動部署（見下）；也可手動 |
| 中繼伺服器（`apps/relay`，WebSocket） | Render 免費方案（Docker 映像）：`https://peerhost-relay.onrender.com` | **擁有者自己重新部署**（Render 從 `main` 部署） |

遊戲內容與房間資料不經過任何資料庫：中繼只在記憶體裡轉送訊息；單機存檔在玩家自己的瀏覽器。

## 網頁（GitHub Pages）

網址：`https://mangreen.github.io/survive-the-island/`。HTTPS 由 GitHub Pages 提供。

### 自動部署

`.github/workflows/pages.yml`：`main` 有推送、而且變更的檔案屬於「網頁會用到的」（`apps/web/`、`packages/`、根目錄的 `package.json`、`pnpm-lock.yaml`、`pnpm-workspace.yaml`、`tsconfig.base.json`，排除 `*.md` 與測試檔）時，建置並把成品提交到 `gh-pages`。中繼、文件、測試檔的變更不會觸發。也可以在 GitHub 的 Actions 頁手動觸發（Deploy Pages → Run workflow）。

- 只有這個工作有 `contents: write`；用內建的 `GITHUB_TOKEN`，沒有任何自訂金鑰。
- 建置時指定中繼網址 `VITE_RELAY_URL`（寫在工作流程裡，不是機密）與子路徑 `PAGES_BASE`。換中繼時改工作流程裡的網址。
- 推送前先比對：成品沒有變就不提交。
- GitHub Pages 來源設定要是「Deploy from a branch：`gh-pages` / root」（擁有者在 repo Settings → Pages 設定；已設好）。

### 手動部署（備案）

```sh
cd apps/web
VITE_RELAY_URL=https://peerhost-relay.onrender.com PAGES_BASE=/survive-the-island/ \
  npx --no-install vite build --outDir /tmp/pages-dist --emptyOutDir
git fetch -q origin +gh-pages:refs/remotes/origin/gh-pages
git worktree add /tmp/ghp origin/gh-pages --detach
cd /tmp/ghp && git rm -rq . && cp -R /tmp/pages-dist/. . && touch .nojekyll
git add -A && git commit -m "deploy: <說明>" && git push origin HEAD:gh-pages
```

### 確認

1. 開網頁，Console 沒有 `Content Security Policy` 紅字。
2. 已經開過網頁的裝置，重新整理後會提示「有新版本」，按「更新」才會換成剛部署的版本（網頁有 Service Worker 快取）；也可以在 Actions 頁看最近一次 Deploy Pages 成功的 commit。
3. 開一局離線單機；再開一個線上房間（會連中繼）。

### 為什麼網頁是靜態的

- 所有規則運算在玩家瀏覽器（房主的瀏覽器是裁判）。沒有自己的後端要維護。
- 離線可玩：Service Worker 快取全部檔案；斷網時單機照常。

## 中繼伺服器（Render）

設定、環境變數、部署步驟、確認與常見問題：[relay-operations.md](relay-operations.md)。重點：

- Docker 映像（`make relay`）已內建 `GAME=survive-the-island`、`ORIGINS=https://mangreen.github.io`、`TRUST_PROXY=1`；Render 上另外設 `ESCROW=1`（房主換人）。
- **改了 `apps/relay` 或 `packages/peerhost`，PR 必須註明「需要重新部署」**；只改網頁不需要。
- Render 免費方案限制（以官方文件 <https://render.com/docs/free> 為準；2026-12 查證）：閒置 15 分鐘休眠、冷啟動約 1 分鐘、每月 750 小時、出站流量計入額度（額度數字官方沒公布）、沒有持久磁碟、可能隨時重啟、單一實例。有人在玩時（WebSocket 有訊息）不算閒置。
- 中繼的流量預算（預設每日 512 MB、每小時 200 MB…）是用來在額度用完前先收新房間；`/healthz` 看 `bytesLastHour`／`bytesLastDay`。
- Render 前面還有一層 Cloudflare，會拿掉 WebSocket 壓縮協商（`permessage-deflate` 實測沒生效），所以預算是以「未壓縮」計，實際流量就等於預算。

## 之後共用同一個中繼

所有放在 `https://mangreen.github.io` 的遊戲預計共用 `peerhost-relay`。每款遊戲用自己的遊戲代號與限額（`GAMES` 設定，見 relay-operations.md 的 1.4）。同一個網域下的頁面 Origin 相同，所以代號是「分類與限額」，不是認證。

## 相關

- 發布、回滾與事故處理：[runbooks/release.md](runbooks/release.md)
- 威脅模型與防護：[../SECURITY.md](../SECURITY.md)
- 決策紀錄：[adr/0010-m7-release-plan.md](adr/0010-m7-release-plan.md)
