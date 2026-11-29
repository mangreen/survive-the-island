/** 引擎入口：套用動作、列出合法動作、重播。 */
import {
  creatureActions,
  creatureRandom,
  declineDefense,
  defend,
  defendActions,
  moveCreature,
  rollDie,
  skipCreature,
  type DefendPhase,
} from './creatures';
import { playActions, playBoatMove, playDive, playDolphin, skipPlay } from './hand';
import { endMove, moveActions, moveBoat, moveExplorer } from './movement';
import type { Seed } from './random';
import { createGame, placeBoat, placeExplorer, setupActions } from './setup';
import { boarderActions, chooseBoarders, sinkActions, sinkRandom, sinkTile } from './sinking';
import type { Action, ActionResult, GameSettings, GameState, TurnPhase } from './types';

export { createGame };

const wrongPhase: ActionResult = { ok: false, reason: 'wrong-phase' };

/** 不合法的動作回傳原因，原本的狀態不變 */
export function applyAction(state: GameState, action: Action): ActionResult {
  const { phase } = state;
  const notYours: ActionResult = { ok: false, reason: 'not-your-turn' };

  /** 回合中的動作：步驟和玩家都對了才執行 */
  const inStep = <S extends TurnPhase['step']>(
    step: S,
    run: (turn: Extract<TurnPhase, { step: S }>) => ActionResult,
  ): ActionResult => {
    if (phase.kind !== 'turn' || phase.step !== step) return wrongPhase;
    return phase.player === action.player
      ? run(phase as Extract<TurnPhase, { step: S }>)
      : notYours;
  };

  /** DEF-3：防禦由被問到的人回答 */
  const asked = (run: (turn: DefendPhase) => ActionResult): ActionResult => {
    if (phase.kind !== 'turn' || phase.step !== 'defend') return wrongPhase;
    return phase.ask[0] === action.player ? run(phase) : notYours;
  };

  switch (action.type) {
    case 'rollDie':
      return inStep('roll', (turn) => rollDie(state, turn));
    case 'moveCreature':
      return inStep('creature', (turn) => moveCreature(state, turn, action));
    case 'skipCreature':
      return inStep('creature', (turn) => skipCreature(state, turn));
    case 'creatureRandom':
      return inStep('creature', (turn) => creatureRandom(state, turn));
    case 'defend':
      return asked((turn) => defend(state, turn));
    case 'declineDefense':
      return asked((turn) => declineDefense(state, turn));
    case 'placeExplorer':
      if (phase.kind !== 'placeExplorers') return wrongPhase;
      return phase.player === action.player ? placeExplorer(state, action) : notYours;
    case 'placeBoat':
      if (phase.kind !== 'placeBoats') return wrongPhase;
      return phase.player === action.player ? placeBoat(state, action) : notYours;
    case 'skipPlay':
      return inStep('play', (turn) => skipPlay(state, turn));
    case 'playDolphin':
      return inStep('play', (turn) => playDolphin(state, turn, action));
    case 'playBoatMove':
      return inStep('play', (turn) => playBoatMove(state, turn, action));
    case 'playDive':
      return inStep('play', (turn) => playDive(state, turn, action));
    case 'moveExplorer':
      return inStep('move', (turn) => moveExplorer(state, turn, action));
    case 'moveBoat':
      return inStep('move', (turn) => moveBoat(state, turn, action));
    case 'endMove':
      return inStep('move', (turn) => endMove(state, turn));
    case 'sinkTile':
      return inStep('sink', (turn) => sinkTile(state, turn, action));
    case 'sinkRandom':
      return inStep('sink', (turn) => sinkRandom(state, turn));
    case 'chooseBoarders':
      return inStep('board', (turn) => chooseBoarders(state, turn, action));
    default:
      return wrongPhase;
  }
}

/** 目前所有合法動作；機器人和隨機對局測試用 */
export function legalActions(state: GameState): Action[] {
  const { phase } = state;
  if (phase.kind === 'over') return [];
  if (phase.kind !== 'turn') return setupActions(state);
  switch (phase.step) {
    case 'play':
      return playActions(state, phase);
    case 'move':
      return moveActions(state, phase);
    case 'sink':
      return sinkActions(state, phase);
    case 'board':
      return boarderActions(state, phase);
    case 'roll':
      return [{ type: 'rollDie', player: phase.player }];
    case 'creature':
      return creatureActions(state, phase);
    case 'defend':
      return defendActions(state, phase);
  }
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
