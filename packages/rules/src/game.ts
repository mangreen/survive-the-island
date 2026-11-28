/** 引擎入口：套用動作、列出合法動作、重播。 */
import { endMove, moveActions, moveBoat, moveExplorer } from './movement';
import type { Seed } from './random';
import { createGame, placeBoat, placeExplorer, setupActions } from './setup';
import type { Action, ActionResult, GameSettings, GameState } from './types';

export { createGame };

const wrongPhase: ActionResult = { ok: false, reason: 'wrong-phase' };

/** 不合法的動作回傳原因，原本的狀態不變 */
export function applyAction(state: GameState, action: Action): ActionResult {
  const { phase } = state;
  const notYours: ActionResult = { ok: false, reason: 'not-your-turn' };

  switch (action.type) {
    case 'placeExplorer':
      if (phase.kind !== 'placeExplorers') return wrongPhase;
      return phase.player === action.player ? placeExplorer(state, action) : notYours;
    case 'placeBoat':
      if (phase.kind !== 'placeBoats') return wrongPhase;
      return phase.player === action.player ? placeBoat(state, action) : notYours;
    case 'moveExplorer':
    case 'moveBoat':
    case 'endMove':
      if (phase.kind !== 'turn' || phase.step !== 'move') return wrongPhase;
      if (phase.player !== action.player) return notYours;
      if (action.type === 'moveExplorer') return moveExplorer(state, phase, action);
      return action.type === 'moveBoat' ? moveBoat(state, phase, action) : endMove(state, phase);
    default:
      return wrongPhase;
  }
}

/** 目前所有合法動作；機器人和隨機對局測試用。拆地形之後的步驟還沒實作。 */
export function legalActions(state: GameState): Action[] {
  const { phase } = state;
  if (phase.kind !== 'turn') return setupActions(state);
  return phase.step === 'move' ? moveActions(state, phase) : [];
}

export function replay(settings: GameSettings, seed: Seed, actions: readonly Action[]): GameState {
  return actions.reduce(
    (state, action, index) => {
      const result = applyAction(state, action);
      if (!result.ok) throw new Error(`第 ${index} 個動作不合法：${result.reason}`);
      return result.state;
    },
    createGame(settings, seed),
  );
}
