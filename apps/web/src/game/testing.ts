/** 測試用：讓排在佇列裡的非同步呼叫（Session 對房間的呼叫）都跑完 */
export async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}
