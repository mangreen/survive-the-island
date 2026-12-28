/** Island 2024 引擎入口：套用動作、列出合法動作、重播。 */
import type { Seed } from '../random';
import { chooseBoarders, endActions, moveAdventurer, moveRaft, movementActions } from './movement';
import { createIslandGame, placeAdventurer, placeRaft, setupActions } from './setup';
import type { IslandAction, IslandActionResult, IslandState } from './types';

export { createIslandGame };

/** 不合法的動作回傳原因，原本的狀態不變 */
export function applyIslandAction(state: IslandState, action: IslandAction): IslandActionResult {
  switch (action.type) {
    case 'placeAdventurer':
      return placeAdventurer(state, action);
    case 'placeRaft':
      return placeRaft(state, action);
    case 'moveAdventurer':
      return moveAdventurer(state, action);
    case 'moveRaft':
      return moveRaft(state, action);
    case 'chooseBoarders':
      return chooseBoarders(state, action);
    case 'endActions':
      return endActions(state, action);
  }
}

/** 現在輪到的玩家的合法動作（其餘階段在後續 PR 補上） */
export function islandLegalActions(state: IslandState): IslandAction[] {
  return [...setupActions(state), ...movementActions(state)];
}

export function replayIsland(
  settings: IslandState['settings'],
  seed: Seed,
  actions: readonly IslandAction[],
): IslandState {
  return actions.reduce(
    (state, action, index) => {
      const result = applyIslandAction(state, action);
      if (!result.ok) throw new Error(`第 ${index} 個動作不合法：${result.reason}`);
      return result.state;
    },
    createIslandGame(settings, seed),
  );
}
