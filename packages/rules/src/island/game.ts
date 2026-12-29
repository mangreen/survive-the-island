/** Island 2024 引擎入口：套用動作、列出合法動作、重播。 */
import type { Seed } from '../random';
import { chooseBoarders, endActions, moveAdventurer, moveRaft, movementActions } from './movement';
import {
  abilityActions,
  useCreatureDie,
  useDive,
  useDolphin,
  usePaddles,
  useRepel,
} from './abilities';
import { advanceTurn, creatureActions, moveCreature, rollDie } from './creatures';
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

/** 動作做完之後：ISL-F1 沒有冒險者還能被救就結束；否則回合結束了就換下一位玩家 */
function settle(result: IslandActionResult): IslandActionResult {
  if (!result.ok) return result;
  const { state, events } = result;
  if (state.phase.kind !== 'turn') return result;
  if (!state.adventurers.some(isActive)) {
    return {
      ok: true,
      state: endGameFor(state),
      events: [...events, { type: 'gameEnded', cause: 'allSettled' }],
    };
  }
  if (state.phase.step !== 'endTurn') return result;
  const next = advanceTurn(state);
  return { ok: true, state: next.state, events: [...events, ...next.events] };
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
    case 'usePaddles':
      return usePaddles(state, action);
    case 'useDolphin':
      return useDolphin(state, action);
    case 'useDive':
      return useDive(state, action);
    case 'useCreatureDie':
      return useCreatureDie(state, action);
    case 'useRepel':
      return useRepel(state, action);
    case 'rollDie':
      return rollDie(state, action);
    case 'moveCreature':
      return moveCreature(state, action);
  }
}

/** 現在輪到的玩家的合法動作（其餘階段在後續 PR 補上） */
export function islandLegalActions(state: IslandState): IslandAction[] {
  return [
    ...setupActions(state),
    ...movementActions(state),
    ...sinkingActions(state),
    ...creatureActions(state),
    ...abilityActions(state),
  ];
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
