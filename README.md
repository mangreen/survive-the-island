# survive-the-island 沉島求生

可與朋友連線遊玩的純網頁 3D 紙藝風回合制桌遊（2–6 人，P2P 優先，也能一個人對電腦、斷網可玩）。
規則參考桌遊 *Survive: Escape from Atlantis!* 與 *Survive the Island*。

> 本專案為非官方的同好作品，與原作者及出版商無關。
> 倉庫內不收錄官方規則書、官方美術或其他第三方遊戲素材。

**試玩：** <https://mangreen.github.io/survive-the-island/>（用手機、平板或電腦瀏覽器開；Chrome 138 為基準）

## 目前狀態

M0–M8 已完成並驗收（M7 為 v1.0；M8 加入 Atlantis 擴充）：Atlantis 基本規則與 5–6 人（含 2 人各執兩色）、單人離線、線上對戰（中繼＋WebRTC 直連）、斷線重連、房主換人、紙藝 3D 美術與演出、音效與背景音樂、色弱友善的頭頂形狀；M8 新增海豚與潛水骰、巨型烏賊（加入或取代鯨魚、標準或溫和）、挑戰規則 #1–#5，每項都能在房間設定單獨開關。
M7（部署、安全檢查、文件）的驗收是「朋友從不同網路完成一局」，已通過（Wi‑Fi＋手機 5G）。

之後的計畫：M9 Survive the Island（2024 版）、M10 兩版融合、M11 提示與新手教學、M12 聊天與彈幕。

## 怎麼玩

見 [docs/how-to-play.md](docs/how-to-play.md)（開局、線上對戰、一回合流程、各種提示）。完整規則規格在 [docs/rules-spec.md](docs/rules-spec.md)。

## 架構一句話

`apps/web`（網頁，Vite＋React＋three.js）＋ `packages/rules`（規則引擎）＋ `packages/room`（房間與電腦對手）＋ `packages/peerhost`（連線函式庫，穩定後搬到 [mangreen/peerhost](https://github.com/mangreen/peerhost)）＋ `apps/relay`（中繼伺服器，只轉送訊息、不存任何東西）。
房主的瀏覽器是裁判；客人只收到自己看得到的畫面。部署方式見 [docs/deployment.md](docs/deployment.md)。

## 開發

需要 Docker（相容 Docker Desktop 4.12），主機不用裝 Node；或自己裝 Node 22+ 與 pnpm。

```sh
make dev     # http://localhost:5173
make check   # 格式、lint、型別、測試、build（提交前必跑）
make preview # 正式版預覽，可試斷網（埠 4173）
make relay   # 把中繼伺服器打包成 docker image（部署用）
```

工程規則、指令與合併授權在 [AGENTS.md](AGENTS.md)；重大決策在 [docs/adr/](docs/adr/)。

## 文件

| 文件 | 內容 |
| ---- | ---- |
| [docs/how-to-play.md](docs/how-to-play.md) | 玩家說明 |
| [docs/rules-spec.md](docs/rules-spec.md) | 規則規格（引擎照它實作） |
| [docs/deployment.md](docs/deployment.md) | 網頁與中繼怎麼部署、怎麼確認、怎麼回復 |
| [docs/relay-operations.md](docs/relay-operations.md) | 中繼的環境變數與維護 |
| [docs/runbooks/release.md](docs/runbooks/release.md) | 發布、回滾、事故處理 |
| [docs/runbooks/](docs/runbooks/) | 各里程碑的驗收步驟 |
| [SECURITY.md](SECURITY.md) | 威脅模型、已做的防護、回報漏洞 |
| [docs/adr/](docs/adr/) | 架構決策紀錄 |

## 分支規則

- `main` 只透過 Pull Request 更新。合併授權分級見 [AGENTS.md](AGENTS.md#git-與合併授權)。
- 里程碑分支併入 `main` 前，由專案擁有者驗收。
- 除 `main` 外，每個里程碑保留一支里程碑分支；里程碑內的小分支併入後刪除。

## 授權

[MIT](LICENSE)。

## 第三方內容

`.claude/skills/papercraft/` 引自 [xikhar/papercraft](https://github.com/xikhar/papercraft)（MIT），
版本與差異見該目錄的 `VENDORED.md`。
