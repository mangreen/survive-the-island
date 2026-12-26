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
import {
  diveActions,
  diveForcedProblem,
  diveMove,
  diveRandom,
  diveSwitch,
  rollDive,
  skipDive,
} from './dive';
import { exposedSwimmersAt, idleDolphinsAt } from './dolphins';
import { miniActions, miniMove, miniOrRoll, miniSkip } from './mini';
import { joined, protectActions, protectPhase, protectSwimmers, resolveProtect } from './protect';
import {
  boarderActions,
  chooseBoarders,
  driftActions,
  driftBoat,
  sinkActions,
  sinkRandom,
  sinkTile,
} from './sinking';
import { ruleOptions } from './rules';
import {
  creatureRandomSquid,
  declineSquid,
  defendSquid,
  moveSquid,
  placeSquid,
  placeSquidActions,
  playSquidDive,
  squidDiveActions,
  squidDieActions,
  squidForcedActions,
  squidForcedProblem,
  squidEat,
  squidEatActions,
} from './squid';
import { finalResult } from './scoring';
import type {
  Action,
  ActionResult,
  Explorer,
  GameEvent,
  GameSettings,
  GameState,
  Phase,
  PlayerId,
  TurnPhase,
} from './types';

export { createGame };

const wrongPhase: ActionResult = { ok: false, reason: 'wrong-phase' };

/** 不合法的動作回傳原因，原本的狀態不變 */
export function applyAction(state: GameState, action: Action): ActionResult {
  const turnPlayer = state.phase.kind === 'turn' ? state.phase.player : undefined;
  return settle(applyRaw(state, action), turnPlayer);
}

const onBoard = ({ at }: Explorer): boolean =>
  at.kind === 'tile' || at.kind === 'sea' || at.kind === 'boat';

/**
 * 每個動作做完之後統一檢查（M8 挑戰規則）：
 * - 挑戰 #2：場上最後一個人物離場（獲救、被生物或漩渦帶走）遊戲就結束
 * - 板塊全沉光了（只有 #2 沒開 #4 時才會發生）就略過沉板塊這一步（ADR-0011 C2）
 */
function settle(result: ActionResult, turnPlayer?: PlayerId): ActionResult {
  if (!result.ok) return result;
  const { state } = result;
  const { phase } = state;
  if (state.pendingProtect) return settleProtect(result, turnPlayer);
  if (phase.kind !== 'turn') return result;
  if (ruleOptions(state.settings).lastStand && !state.explorers.some(onBoard)) {
    const events: GameEvent[] = [...result.events, { type: 'gameEnded', cause: 'lastExplorer' }];
    const over: Phase = { kind: 'over', cause: 'lastExplorer', result: finalResult(state) };
    return { ok: true, state: { ...state, phase: over }, events };
  }
  if (phase.step === 'roll' && state.pendingMini) {
    // 挑戰 #5：板塊背面處理完了，落水人物依序用 1 點迷你移動，再擲生物骰
    const { pendingMini, ...rest } = state;
    return { ...result, state: { ...rest, phase: miniOrRoll(rest, phase, pendingMini) } };
  }
  if (phase.step === 'sink' && Object.keys(state.tiles).length === 0) {
    const { player, movesLeft, spent } = phase;
    const skipped: Phase = { kind: 'turn', player, step: 'roll', movesLeft, spent };
    return { ...result, state: { ...state, phase: skipped } };
  }
  return result;
}

/**
 * 海豚：這一步有一格的落水泳者比空閒海豚多。還在回合中就先停下來問當前回合玩家選誰受保護
 * （選完才咬），遊戲已經結束就不用選了。
 */
function settleProtect(result: ActionResult & { ok: true }, turnPlayer?: PlayerId): ActionResult {
  const { pendingProtect, ...state } = result.state;
  const { phase } = state;
  if (!pendingProtect || phase.kind !== 'turn') return settle({ ...result, state });
  const exposed = exposedSwimmersAt(state, pendingProtect.cell);
  const slots = idleDolphinsAt(state, pendingProtect.cell).length;
  if (exposed.length > slots && slots > 0) {
    const next = protectPhase(state, phase, pendingProtect, turnPlayer ?? phase.player);
    return { ...result, state: { ...state, phase: next } };
  }
  // 中途狀況變了，已經不用選
  return settle(
    joined(result.events, resolveProtect(state, phase, pendingProtect, exposed.slice(0, slots))),
  );
}

function applyRaw(state: GameState, action: Action): ActionResult {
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
      return inStep('roll', (turn) =>
        ruleOptions(state.settings).dolphins
          ? rollDive(state, turn, action.force)
          : rollDie(state, turn, action.force),
      );
    case 'diveMove':
      return inStep('dive', (turn) => {
        const forced = diveForcedProblem(state, turn, action);
        return forced ? { ok: false, reason: forced } : diveMove(state, turn, action);
      });
    case 'diveSwitch':
      return inStep('dive', (turn) => {
        const forced = diveForcedProblem(state, turn, action);
        return forced ? { ok: false, reason: forced } : diveSwitch(state, turn, action);
      });
    case 'skipDive':
      return inStep('dive', (turn) => {
        const forced = diveForcedProblem(state, turn, action);
        return forced ? { ok: false, reason: forced } : skipDive(state, turn);
      });
    case 'diveRandom':
      return inStep('dive', (turn) => diveRandom(state, turn));
    case 'moveCreature':
      return inStep('creature', (turn) => {
        const forced = squidForcedProblem(state, turn, action);
        if (forced) return { ok: false, reason: forced };
        return action.squid ? moveSquid(state, turn, action) : moveCreature(state, turn, action);
      });
    case 'skipCreature':
      return inStep('creature', (turn) => {
        const forced = squidForcedProblem(state, turn, action);
        if (forced) return { ok: false, reason: forced };
        return skipCreature(state, turn);
      });
    case 'creatureRandom':
      return inStep(
        'creature',
        (turn) => creatureRandomSquid(state, turn) ?? creatureRandom(state, turn),
      );
    case 'defend':
      return asked((turn) => (turn.squid ? defendSquid(state, turn) : defend(state, turn)));
    case 'declineDefense':
      return asked((turn) =>
        turn.squid ? declineSquid(state, turn) : declineDefense(state, turn),
      );
    case 'placeSquid':
      return inStep('squidPlace', (turn) => placeSquid(state, turn, action));
    case 'squidEat':
      return inStep('squidEat', (turn) => squidEat(state, turn, action));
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
      return inStep('play', (turn) =>
        action.squid ? playSquidDive(state, turn, action) : playDive(state, turn, action),
      );
    case 'moveExplorer':
      if (phase.kind === 'turn' && phase.step === 'mini') return miniMove(state, phase, action);
      return inStep('move', (turn) => moveExplorer(state, turn, action));
    case 'moveBoat':
      return inStep('move', (turn) => moveBoat(state, turn, action));
    case 'endMove':
      if (phase.kind === 'turn' && phase.step === 'mini') {
        return phase.queue[0]!.player === action.player ? miniSkip(state, phase) : notYours;
      }
      return inStep('move', (turn) => endMove(state, turn));
    case 'driftBoat':
      return inStep('drift', (turn) => driftBoat(state, turn, action));
    case 'sinkTile':
      return inStep('sink', (turn) => sinkTile(state, turn, action));
    case 'sinkRandom':
      return inStep('sink', (turn) => sinkRandom(state, turn));
    case 'chooseBoarders':
      return inStep('board', (turn) => chooseBoarders(state, turn, action));
    case 'protectSwimmers':
      return inStep('protect', (turn) => protectSwimmers(state, turn, action));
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
      return [...playActions(state, phase), ...squidDiveActions(state, phase)];
    case 'move':
      return moveActions(state, phase);
    case 'sink':
      return sinkActions(state, phase);
    case 'board':
      return boarderActions(state, phase);
    case 'drift':
      return driftActions(state, phase);
    case 'mini':
      return miniActions(state, phase);
    case 'protect':
      return protectActions(state, phase);
    case 'dive':
      return diveActions(state, phase);
    case 'roll':
      return [{ type: 'rollDie', player: phase.player }];
    case 'creature':
      return (
        squidForcedActions(state, phase) ?? [
          ...creatureActions(state, phase),
          ...squidDieActions(state, phase),
        ]
      );
    case 'squidPlace':
      return placeSquidActions(state, phase);
    case 'squidEat':
      return squidEatActions(phase);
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
