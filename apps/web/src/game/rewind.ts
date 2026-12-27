/**
 * 開發者模式（單人離線）：回到上一個決定／回到回合開始前。
 * 做法：遊戲存檔本來就是「開局設定＋動作紀錄」，回溯就是把紀錄截短，再用讀檔的流程重建房間。
 * 這裡只算「要留幾個動作」，不碰房間；亂數狀態由紀錄重播得來，所以不需要新的存檔欄位。
 */
import type { GameRecord } from '@sti/room';
import { applyAction, createGame } from '@sti/rules';
import { viewerOf } from './save';

export type RewindUnit = 'decision' | 'turn';

/** 各單位要留下的動作數；null = 現在沒有可退的 */
export type RewindTargets = Readonly<Record<RewindUnit, number | null>>;

export function rewindTargets(record: GameRecord): RewindTargets {
  const viewer = viewerOf(record.setup.seats);
  let state = createGame(record.setup.settings, record.setup.seed);
  /** 我自己每個回合的第一個動作（以回合數為鍵） */
  const starts = new Map<number, number>();
  let lastOwn: number | null = null;
  for (const [index, action] of record.actions.entries()) {
    const { phase } = state;
    if (phase.kind === 'turn' && phase.player === viewer && !starts.has(state.turnCount)) {
      starts.set(state.turnCount, index);
    }
    if (action.player === viewer) lastOwn = index;
    const result = applyAction(state, action);
    if (!result.ok) throw new Error(`紀錄第 ${index + 1} 步套不上：${result.reason}`);
    state = result.state;
  }
  // 現在正輪到我、而且這回合已經動過：回到這回合的第一步；否則回到最近一個我的回合開始前
  const now = state.phase;
  const current =
    now.kind === 'turn' && now.player === viewer ? starts.get(state.turnCount) : undefined;
  const turn = current ?? [...starts.values()].at(-1) ?? null;
  return { decision: lastOwn, turn };
}

/** 截到只剩前 `keep` 個動作 */
export const truncate = (record: GameRecord, keep: number): GameRecord => ({
  setup: record.setup,
  actions: record.actions.slice(0, keep),
});
