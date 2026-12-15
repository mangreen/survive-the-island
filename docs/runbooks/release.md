# 發布、回滾與事故處理

## 1. 發布前檢查（每次 main 要發布前）

| # | 檢查 | 怎麼做 |
| - | ---- | ------ |
| 1 | CI 全過 | PR 的四項檢查（check Node 22／24、docker 22／24） |
| 2 | 完整檢查 | `make check` 或 `node tools/quiet-check.mjs` |
| 3 | 依賴漏洞 | `pnpm audit --prod`：不得有 high／critical |
| 4 | 沒有機密 | GitHub 的 secret scanning 沒有警示；`git grep -nEi "(secret|token|password|api[_-]?key)\s*[:=]"` 看不到真實值 |
| 5 | 中繼有改？ | `git diff <上次發布> -- apps/relay packages/peerhost`：有改就要擁有者重新部署 Render，並確認 `/healthz` |
| 6 | 文件 | README 的狀態、`docs/deployment.md`、環境變數文件與實際一致 |
| 7 | 驗收 | 擁有者在真機完成該里程碑的驗收清單 |

## 2. 發布

1. 擁有者驗收後同意，把里程碑分支併入 `main`（PR，CI 全過）。
2. 網頁：若變更了網頁相關檔案，`Deploy Pages` 自動跑；到 Actions 頁確認成功。沒觸發就手動 Run workflow。
3. 中繼：需要重新部署時，擁有者在 Render 按 **Manual Deploy → Deploy latest commit**；做 [relay-operations.md](../relay-operations.md) 第 4 節的確認。**不要在有人玩的時候部署**（進行中的房間會消失）。
4. 打 tag（`m6`、`v1.0.0` 等）：擁有者決定；tag 只標在 `main` 上。

## 3. 回滾

| 要回滾的 | 做法 |
| -------- | ---- |
| 網頁（最快） | 在 `gh-pages` 上做一個**還原提交**：`git revert <壞的 deploy commit>` 後 push（不要強制推，改寫歷史要擁有者同意）。已開過網頁的裝置要按「更新」或重新整理兩次 |
| 網頁（正規） | 在 `main` 還原造成問題的 PR（revert PR，CI 全過）；`Deploy Pages` 會自動部署 |
| 中繼 | Render → Deploys → 選上一次成功的部署 → **Rollback**。環境變數的變更要自己改回去；回滾後進行中的房間一樣會消失 |
| 中繼設定 | Render → Environment 改回原值（`docs/relay-operations.md` 第 2 節有建議值）→ Save |

回滾後在 Issue 或進度文件記一筆：壞了什麼、為什麼、怎麼回復。

## 4. 事故處理

| 現象 | 先看 | 處理 |
| ---- | ---- | ---- |
| 玩家連不上線上房間 | `https://peerhost-relay.onrender.com/healthz` | 沒回應：可能在休眠（等約 1 分鐘）或沒起來，看 Render Logs。回應但 `forbidden`：來源白名單；`busy`：流量預算，看 `bytesLastHour`／`bytesLastDay` |
| 流量逼近額度（Render 用量頁） | `/healthz` 的 bytes 欄位、Render Bandwidth | 調低 `BUDGET_MB_PER_DAY`（或接受 `busy` 暫停收新房）；長期方案：換有明確額度的主機（見 ADR-0010 的未來選項） |
| 疑似被濫用（陌生人大量開房） | Render Logs（限流與拒絕訊息）、`/healthz` rooms | 調低每 IP 限額；確認 `TRUST_PROXY=1`；必要時暫停服務（Render Suspend）並通知擁有者 |
| 網頁壞了（白畫面） | 瀏覽器 Console | 先回滾網頁（第 3 節）；Console 有 `Content Security Policy` 錯誤就是 CSP 擋到新資源，修 `apps/web/pwa/csp.ts` |
| 回報安全漏洞 | [SECURITY.md](../../SECURITY.md) | 先確認影響；需要修的走小 PR（含連線安全的等擁有者同意）；修完部署並更新 SECURITY.md |
| 發現有機密被提交 | GitHub secret scanning | 立刻在服務端撤銷並換發新的（這個專案設計上沒有機密，所以多半是誤放）；從工作樹移除；**改寫歷史要擁有者同意** |

## 5. 版本與 tag

- 里程碑 tag：`m0`…；v1.0 = M0–M7 完成並驗收後的 `main`。
- peerhost 套件有自己的語意化版本規則（peerhost ADR-0007）；在程式搬出去之前不打 tag。
