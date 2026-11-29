/** 生物骰、生物移動、防禦和回合交接（CREA-1～7、DEF-1～3）。 */
import type { CellKey } from './board';
import { createEffects, crewOf, type Effects } from './effects';
import { seaProblem } from './movement';
import { pathProblem, paths } from './path';
import { createRandom } from './random';
import { turnStart } from './turn';
import type {
  Action,
  ActionResult,
  Creature,
  GameState,
  PlayerId,
  RejectReason,
  TurnPhase,
} from './types';

type CreaturePhase = Extract<TurnPhase, { step: 'creature' }>;
export type DefendPhase = Extract<TurnPhase, { step: 'defend' }>;
type MoveCreature = Extract<Action, { type: 'moveCreature' }>;

/** 生物骰 6 面，三種各 2 面，等於三選一 */
const FACES: readonly Creature[] = ['serpent', 'shark', 'whale'];

const MAX_STEPS: Readonly<Record<Creature, number>> = { serpent: 1, shark: 2, whale: 3 };

/** 海蛇不能防禦 */
const DEFENSE = { shark: 'sharkDefense', whale: 'whaleDefense' } as const;

const swimmersAt = (state: GameState, cell: CellKey) =>
  state.explorers.filter(({ at }) => at.kind === 'sea' && at.cell === cell);

/** 這格上載人的船裡的乘客 */
const passengersAt = (state: GameState, cell: CellKey) =>
  state.boats.filter((boat) => boat.cell === cell).flatMap((boat) => crewOf(state, boat.id));

/** 這種生物走進這格會攻擊到的人物 */
function targets(state: GameState, creature: Creature, cell: CellKey) {
  if (creature === 'shark') return swimmersAt(state, cell);
  if (creature === 'whale') return passengersAt(state, cell);
  return [...swimmersAt(state, cell), ...passengersAt(state, cell)];
}

/** CREA-3～5：有目標的格子，進去就停下 */
const stopsAt = (state: GameState, creature: Creature) => (cell: CellKey) =>
  targets(state, creature, cell).length > 0;

/** 回合結束，換下一位（END-4：場上沒人也繼續輪） */
function endTurn(effects: Effects, current: PlayerId): ActionResult {
  const state = effects.state();
  const player = (current + 1) % state.settings.playerCount;
  effects.events.push({ type: 'turnStarted', cause: 'turn', player });
  return {
    ok: true,
    state: { ...state, turnCount: state.turnCount + 1, phase: turnStart(state, player) },
    events: effects.events,
  };
}

export function rollDie(state: GameState, phase: TurnPhase): ActionResult {
  const { player, movesLeft, spent } = phase;
  const random = createRandom.resume(state.rng);
  const die = FACES[random.int(FACES.length)]!;
  const effects = createEffects(state, spent);
  effects.patch({ rng: random.state() });
  effects.events.push({ type: 'dieRolled', cause: 'die', player, die });
  // CREA-1：場上沒有這種生物就略過
  if (state[`${die}s`].length === 0) return endTurn(effects, player);
  return {
    ok: true,
    state: {
      ...effects.state(),
      phase: { kind: 'turn', player, step: 'creature', die, movesLeft, spent },
    },
    events: effects.events,
  };
}

function creatureProblem(
  state: GameState,
  { die }: CreaturePhase,
  { creature, path }: MoveCreature,
): RejectReason | null {
  const piece = state[`${die}s`].find((p) => p.id === creature);
  if (!piece) return 'unknown-creature';
  return pathProblem(state, piece.cell, path, () => false, stopsAt(state, die), MAX_STEPS[die]);
}

/** 生物停在有目標的格子後生效 */
function attack(effects: Effects, creature: Creature, cell: CellKey) {
  const state = effects.state();
  if (creature === 'shark') {
    for (const { id } of swimmersAt(state, cell)) effects.lose(id, 'shark', cell);
    return;
  }
  const boat = state.boats.find((b) => b.cell === cell);
  // CREA-3、CREA-6：空船留下
  if (boat && crewOf(state, boat.id).length > 0) effects.wreck(boat, creature);
  if (creature === 'serpent') {
    for (const { id } of swimmersAt(effects.state(), cell)) effects.lose(id, 'serpent', cell);
  }
}

/** DEF-3：能防禦的人，從當回合玩家的下一位依序排；當回合玩家自己不能防禦 */
function defenders(
  state: GameState,
  current: PlayerId,
  creature: Creature,
  cell: CellKey,
): PlayerId[] {
  if (creature === 'serpent') return [];
  const owners = new Set(targets(state, creature, cell).map((explorer) => explorer.owner));
  const count = state.settings.playerCount;
  return Array.from({ length: count - 1 }, (_, i) => (current + i + 1) % count).filter((p) =>
    owners.has(p),
  );
}

export function moveCreature(
  state: GameState,
  phase: CreaturePhase,
  action: MoveCreature,
): ActionResult {
  const problem = creatureProblem(state, phase, action);
  if (problem) return { ok: false, reason: problem };

  const { die, player, movesLeft, spent } = phase;
  const { creature: id, path } = action;
  const effects = createEffects(state, spent);
  for (const cell of path) {
    const key = `${die}s` as const;
    const pieces = effects.state()[key];
    const from = pieces.find((p) => p.id === id)!.cell;
    effects.patch({ [key]: pieces.map((p) => (p.id === id ? { id, cell } : p)) });
    effects.events.push({
      type: 'creatureMoved',
      cause: 'die',
      creature: die,
      id,
      from,
      to: cell,
    });
  }

  const cell = path.at(-1)!;
  const ask = defenders(effects.state(), player, die, cell);
  if (ask.length > 0) {
    return {
      ok: true,
      state: {
        ...effects.state(),
        phase: {
          kind: 'turn',
          player,
          step: 'defend',
          die,
          creature: id,
          cell,
          ask,
          movesLeft,
          spent,
        },
      },
      events: effects.events,
    };
  }
  if (stopsAt(effects.state(), die)(cell)) attack(effects, die, cell);
  return endTurn(effects, player);
}

export function skipCreature(state: GameState, { player, spent }: TurnPhase): ActionResult {
  const effects = createEffects(state, spent);
  effects.events.push({ type: 'creatureSkipped', cause: 'player', player });
  return endTurn(effects, player);
}

const defenseTile = ({ die }: DefendPhase) => (die === 'serpent' ? undefined : DEFENSE[die]);

/** DEF-1、DEF-2：生物離場，被攻擊的人和船都留下；第一個使用的人生效 */
export function defend(state: GameState, phase: DefendPhase): ActionResult {
  const { die, creature: id, cell, player: current, spent } = phase;
  const responder = phase.ask[0]!;
  const tile = defenseTile(phase);
  const index = tile ? state.hands[responder]!.indexOf(tile) : -1;
  if (!tile || index < 0) return { ok: false, reason: 'tile-not-in-hand' };

  const effects = createEffects(state, spent);
  const key = `${die}s` as const;
  effects.patch({
    hands: state.hands.map((cards, i) =>
      i === responder ? cards.filter((_, card) => card !== index) : cards,
    ),
    [key]: state[key].filter((piece) => piece.id !== id),
  });
  effects.events.push(
    { type: 'tilePlayed', cause: 'tile', player: responder, tile },
    { type: 'creatureRemoved', cause: 'defense', creature: die, id, cell },
  );
  return endTurn(effects, current);
}

export function declineDefense(state: GameState, phase: DefendPhase): ActionResult {
  const [responder, ...rest] = phase.ask;
  const effects = createEffects(state, phase.spent);
  effects.events.push({ type: 'defenseDeclined', cause: 'player', player: responder! });
  if (rest.length > 0) {
    return {
      ok: true,
      state: { ...state, phase: { ...phase, ask: rest } },
      events: effects.events,
    };
  }
  attack(effects, phase.die, phase.cell);
  return endTurn(effects, phase.player);
}

export function creatureActions(state: GameState, { player, die }: CreaturePhase): Action[] {
  const isSea = (cell: CellKey) => seaProblem(state, cell) === null;
  const moves = state[`${die}s`].flatMap(({ id, cell }) =>
    paths(cell, isSea, stopsAt(state, die), MAX_STEPS[die]).map((path): Action => ({
      type: 'moveCreature',
      player,
      creature: id,
      path,
    })),
  );
  return [{ type: 'skipCreature', player }, ...moves];
}

export function defendActions(state: GameState, phase: DefendPhase): Action[] {
  const player = phase.ask[0]!;
  const tile = defenseTile(phase);
  const holds = tile !== undefined && state.hands[player]!.includes(tile);
  const decline: Action = { type: 'declineDefense', player };
  return holds ? [{ type: 'defend', player }, decline] : [decline];
}
