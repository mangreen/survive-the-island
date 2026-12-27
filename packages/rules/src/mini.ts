/** 挑戰 #5（大擁擠）：沉板塊後，落水人物的主人各有 1 點迷你移動（ADR-0011 C6）。 */
import { createEffects } from './effects';
import { explorerMoves, moveExplorer } from './movement';
import type {
  Action,
  ActionResult,
  GameEvent,
  GameState,
  MiniMove,
  Phase,
  TurnPhase,
} from './types';

type MiniPhase = Extract<TurnPhase, { step: 'mini' }>;
type MoveExplorer = Extract<Action, { type: 'moveExplorer' }>;

/** 還在場上（在海裡或船上）的人物才能用這 1 點移動；被生物或漩渦帶走的就沒有了 */
function stillAround(state: GameState, queue: readonly MiniMove[]): MiniMove[] {
  return queue.flatMap(({ player, explorers }) => {
    const alive = explorers.filter((id) => {
      const { kind } = state.explorers[id]!.at;
      return kind === 'sea' || kind === 'boat';
    });
    return alive.length > 0 ? [{ player, explorers: alive }] : [];
  });
}

/** 還有人要用迷你移動就進到 mini 步驟，沒有就擲生物骰 */
export function miniOrRoll(state: GameState, turn: TurnPhase, queue: readonly MiniMove[]): Phase {
  const { player, movesLeft, spent } = turn;
  const waiting = stillAround(state, queue);
  return waiting.length > 0
    ? { kind: 'turn', player, step: 'mini', queue: waiting, movesLeft, spent }
    : { kind: 'turn', player, step: 'roll', movesLeft, spent };
}

/** 迷你移動時，當事人用一般的單步移動規則 */
const asMove = (phase: MiniPhase): TurnPhase => ({
  kind: 'turn',
  player: phase.queue[0]!.player,
  step: 'move',
  movesLeft: 1,
  spent: phase.spent,
});

export function miniActions(state: GameState, phase: MiniPhase): Action[] {
  const head = phase.queue[0]!;
  return [
    ...head.explorers.flatMap((id) => explorerMoves(state, asMove(phase), id)),
    { type: 'endMove', player: head.player },
  ];
}

export function miniMove(state: GameState, phase: MiniPhase, action: MoveExplorer): ActionResult {
  const head = phase.queue[0]!;
  if (action.player !== head.player) return { ok: false, reason: 'not-your-turn' };
  if (!head.explorers.includes(action.explorer)) return { ok: false, reason: 'not-your-explorer' };
  const result = moveExplorer(state, asMove(phase), action);
  if (!result.ok) return result;
  const events = result.events.filter((event) => event.type !== 'moveEnded');
  const spent = (result.state.phase as TurnPhase).spent;
  return next({ ...result.state }, { ...phase, spent }, events);
}

export function miniSkip(state: GameState, phase: MiniPhase): ActionResult {
  const player = phase.queue[0]!.player;
  const effects = createEffects(state, phase.spent);
  effects.events.push({ type: 'moveEnded', cause: 'player', player });
  return next(state, phase, effects.events);
}

/** 這位用完（或放棄）了，換下一位；都做完就擲生物骰 */
function next(state: GameState, phase: MiniPhase, events: readonly GameEvent[]): ActionResult {
  const rest = phase.queue.slice(1);
  return { ok: true, state: { ...state, phase: miniOrRoll(state, phase, rest) }, events };
}
