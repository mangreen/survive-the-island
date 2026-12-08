# ADR-0006：peerhost 如何支援回合制以外的遊戲（已搬走）

- 狀態：**已搬到 peerhost 自己的 repo**（2026-12-08，擁有者同意：函式庫的設計決策跟著函式庫走）
- 新位置：[mangreen/peerhost `docs/adr/0002-other-genres.md`](https://github.com/mangreen/peerhost/blob/main/docs/adr/0002-other-genres.md)
- 結論摘要：連線層通用；輪替制套件綁回合制；其他玩法（同時行動、Tick、鎖步、競速的客人權威模式）以獨立套件加在連線層上。
  方向已核准；批 1（網路模擬器、RTT、廣播反壓）排進 M4；下一款遊戲會是適合 P2P 的非回合制遊戲，所以不可靠／二進位傳送（批 2）與 Tick 套件的優先度上升。
- 本專案這邊保留的只有：M4 要做批 1、2，見 ADR-0005 與開發計畫。
