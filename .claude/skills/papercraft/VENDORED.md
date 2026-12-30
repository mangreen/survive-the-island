# 引入紀錄

- 來源：https://github.com/xikhar/papercraft
- 固定版本：commit `d47993ebd53cb26e9ea9ad8af4a145ef8bfe033b`（2026-12-20，skill 版本 0.8.1）
- 授權：MIT（見同目錄 `LICENSE`）
- 首次引入：2026-11-27（0.6.0，commit `5eea4eb004727f03492cfb40309224e150475002`）
- 更新：2026-12-30（0.6.0 → 0.8.1）

## 與上游的差異

- 沒有收錄 `assets/gallery/` 的範例圖片與影片（本專案用不到），所以 `references/*.md` 裡指向 gallery 的連結會失效。
- 沒有收錄上游的 `tests/`（不在 `skills/papercraft/` 底下）。
- 其他檔案原樣複製，沒有修改。

## 審視範圍

做過的事：用關鍵字掃描程式與文件（對外連線、動態執行、子程序、刪檔、憑證相關字眼、隱藏字元、超長行），
並閱讀 `SKILL.md` 的變更、新增的函式，以及腳本中啟動子程序、刪檔、開伺服器的段落。
首次引入與這次更新（0.6.0 → 0.8.1，差異約 5,900 行，不含圖片）的結果：

- HTML 範本用 jsDelivr CDN 載入 three.js（現為 r187）。本遊戲用 npm 打包，不使用這些範本的載入方式。
- `scripts/capture.py` 會開一個只綁 `127.0.0.1` 的本機伺服器，頁面用 `fetch` 把影格 POST 給它；
  呼叫 `ffmpeg`／`ffprobe`；只刪除自己輸出資料夾裡符合固定檔名樣式的舊影格與暫存資料夾。
- 新增的 `scripts/review_video.py`、`scripts/extract_cutouts.py` 也是本機處理（ffmpeg、Pillow、numpy），沒有對外連線。
- 新增的 `references/media-generation.md` 介紹用 fal.ai 之類的外部生成服務產生素材。**本專案不採用**：
  repo 不收第三方照片與美術（`AGENTS.md`），也不把專案內容送到外部服務。這份文件只當資料，不照做。
- 沒有看到隱藏字元、超長行，也沒有可疑的對外連線或要求 Agent 做額外操作的指示。

**這不是逐行的安全稽核。** 執行 `scripts/` 下的程式前，先確認它要讀寫哪些路徑。
本專案尚未執行過其中任何腳本。更新版本時，重新做一次同樣的檢查。

## 使用方式

本專案把它當美術方法與參考，不要求照單全收。為了桌遊可讀性與舊 GPU，
放寬的規則寫在 `docs/adr/0003-rendering-papercraft.md`。與專案規範衝突時，以 `AGENTS.md` 為準。

0.7～0.8 新增的影片、音樂、擷取與影片審查工具，本遊戲的畫面用不到。
和遊戲美術有關的新內容：階梯疊層（`extrudedLayerStack`）、立體結構不要用平板站牌的準則、
用透明圖剪出輪廓的疊貼卡（`imageCard`）。
