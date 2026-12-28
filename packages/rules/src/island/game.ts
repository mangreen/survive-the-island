/** Island 2024 引擎入口：套用動作、列出合法動作、重播。 */
import type { Seed } from '../random';
import { chooseBoarders, endActions, moveAdventurer, moveRaft, movementActions } from './movement';
import { endGameFor } from './resolve';
import { isActive } from './queries';
import { createIslandGame, placeAdventurer, placeRaft, setupActions } from './setup';
import {
  answerRepellentAction,
  choosePush,
  pickKaiju,
  pickRaft,
  sinkTile,
  sinkingActions,
} from './sinking';
import type { IslandAction, IslandActionResult, IslandState } from './types';

export { createIslandGame };

/** 不合法的動作回傳原因，原本的狀態不變 */
export function applyIslandAction(state: IslandState, action: IslandAction): IslandActionResult {
  return settle(dispatch(state, action));
}

/** ISL-F1：沒有任何冒險者還能被救，遊戲結束 */
function settle(result: IslandActionResult): IslandActionResult {
  if (!result.ok) return result;
  const { state } = result;
  if (state.phase.kind !== 'turn' || state.adventurers.some(isActive)) return result;
  const ended = endGameFor(state);
  return {
    ok: true,
    state: ended,
    events: [...result.events, { type: 'gameEnded', cause: 'allSettled' }],
  };
}

function dispatch(state: IslandState, action: IslandAction): IslandActionResult {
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
    case 'sinkTile':
      return sinkTile(state, action);
    case 'pickRaft':
      return pickRaft(state, action);
    case 'pickKaiju':
      return pickKaiju(state, action);
    case 'useRepellent':
    case 'declineRepellent':
      return answerRepellentAction(state, action);
    case 'choosePush':
      return choosePush(state, action);
  }
}

/** 現在輪到的玩家的合法動作（其餘階段在後續 PR 補上） */
export function islandLegalActions(state: IslandState): IslandAction[] {
  return [...setupActions(state), ...movementActions(state), ...sinkingActions(state)];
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
