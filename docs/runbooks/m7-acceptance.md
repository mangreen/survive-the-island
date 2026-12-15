# M7 驗收步驟（v1.0 發布）

驗收條件（計畫表）：**朋友從不同網路完成一局。** 通過後，才把 `m7-release` 併入 `main`。

M7 範圍：部署（HTTPS）、安全檢查、說明文件、runbook。設計與決定：[ADR-0010](../adr/0010-m7-release-plan.md)。

## 1. 部署前準備（你做）

1. 確認 `main` 已包含 M6，Render 部署的是最新的 `main`。M7 沒有改中繼程式，**不需要重新部署 Render**；若你想確認，開 `https://peerhost-relay.onrender.com/healthz` 要看到 `"ok":true`、`"escrow":true`、`bytesLastHour`。
2. 確認 GitHub Pages 網頁是最新版：Actions 頁 `Deploy Pages` 最近一次成功，或我已手動推 `gh-pages`。
3. （建議）repo Settings → Code security → 開 **Private vulnerability reporting**，SECURITY.md 的回報方式才有效。

## 2. 單人先看（手機或電腦）

1. 開 <https://mangreen.github.io/survive-the-island/>，開發者工具 Console：**沒有** `Content Security Policy` 或其他紅字。
2. 離線單機開一局，玩幾步；重新整理後可「繼續上一局」。
3. 線上對戰開一個房間，看得到房號與分享連結（代表連得上中繼）。

## 3. 跨網路完整一局（驗收主體）

至少 **3 個人、3 台裝置、至少 2 種不同網路**（例如：房主家用 Wi-Fi、朋友 A 手機行動網路、朋友 B 另一個地方的 Wi-Fi）。

1. 房主建房，把連結傳給朋友；朋友用連結（或房號）加入，填暱稱。
2. 房主開始遊戲。**從開局玩到結束**（火山翻出，或所有人都處理完）。過程中至少看過：沉板塊、一次生物攻擊或被防禦、有人上安全島。
3. 結束畫面：名次與計分正確；按「離開」回開局畫面。
4. 玩的時候順便看：
   - 連線方式那一行：顯示直連或經中繼（兩種都算正常）。
   - 每一步都有倒數，時間到電腦代走該步。
   - 手機直式與橫式、平板、電腦版面沒有跑掉。
5. 選做：一位朋友切到別的 App 再回來，自動接回座位。

### 紀錄用（驗收完貼給我）

| 項目 | 結果 |
| ---- | ---- |
| 裝置與網路（不用寫識別資訊，例如「iPhone 行動網路」） | |
| 玩了幾分鐘、幾回合 | |
| 連線方式（直連／中繼） | |
| 卡頓、斷線、錯誤訊息 | |
| `/healthz` 玩前與玩後的 `bytesLastHour` | |

## 4. 冷啟動體驗（可選，約 20 分鐘）

1. 中繼放著 15 分鐘以上沒人用（讓它休眠）。
2. 用手機開網頁、建房：應該看到「中繼伺服器還沒回應…」之類的提示，約 1 分鐘內連上。
3. 感覺這個等待可不可接受；不能的話看 ADR-0010 的未來選項。

## 5. 沙盒已驗證／需要你測／未測

- **沙盒已驗證**：CI 4/4；`pnpm audit --prod` 無已知漏洞；CSP 單元測試，並在正式打包版跑 ui-check（`move`）與 online-check（真中繼＋兩個 Chromium）無 CSP 錯誤；Pages 工作流程的推送步驟用本機 bare repo 模擬過。
- **需要你測**：以上第 2～4 節全部（真實網路、真機瀏覽器、Pages 上的 CSP、手機行動網路下的直連與中繼、`Deploy Pages` 在 GitHub Actions 上真的跑成功）。
- **未測**：iOS Safari（沒有 iOS 裝置）；Render 流量額度真的用到上限時的行為。
