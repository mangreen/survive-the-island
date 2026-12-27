/**
 * 開發者模式（單人離線）：在「紀錄」點一件事，回到那件事剛發生之後。
 * 做法：遊戲存檔本來就是「開局設定＋動作紀錄」，回溯就是把紀錄截短，再用讀檔的流程重建房間。
 * 紀錄每一列的 step 就是「做完第幾個動作」，所以直接截到那個數字；
 * 亂數狀態由紀錄重播得來，不需要新的存檔欄位。
 */
import type { GameRecord } from '@sti/room';

/** 截到只剩前 `keep` 個動作 */
export const truncate = (record: GameRecord, keep: number): GameRecord => ({
  setup: record.setup,
  actions: record.actions.slice(0, keep),
});
