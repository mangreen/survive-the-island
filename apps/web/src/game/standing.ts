import type { PlayerView } from '@sti/rules';

/** 玩家資訊卡的數字：上岸、場上剩下的人物（還在海上或板塊上，沒上岸也沒出局） */
export function standingOf(view: PlayerView, player: number): { rescued: number; left: number } {
  const mine = view.explorers.filter((e) => e.owner === player);
  return {
    rescued: mine.filter((e) => e.at.kind === 'safe').length,
    left: mine.filter((e) => e.at.kind !== 'safe' && e.at.kind !== 'lost').length,
  };
}
