/** 生物階段（ISL-C1～C4）：擲骰、走一隻骰到的生物、互動，然後換下一位玩家。 */
import { createRandom } from '../random';
import { neighbors, type CellKey } from './board';
import { affects, runTasks } from './resolve';
import { creaturesAt, isOpenSpace, isWater } from './queries';
import { DIE_FACES, type IslandCreature } from './tiles';
import { startTurn, turnBase } from './turn';
import type {
  IslandAction,
  IslandActionResult,
  IslandCreaturePiece,
  IslandEvent,
  IslandRejectReason,
  IslandState,
  TurnPhase,
} from './types';

const reject = (reason: IslandRejectReason): IslandActionResult => ({ ok: false, reason });

/** 一次最多走幾格 */
const MAX_STEPS: Readonly<Record<IslandCreature, number>> = { serpent: 1, shark: 2, kaiju: 2 };

/**
 * 這隻生物所有合法的走法。海蛇與鯊魚只走水格，怪獸水陸都能走；
 * 除了怪獸，沒有生物能進怪獸的格子；碰到會互動的對象就停下來（ISL-C4），所以只有最後一格會互動。
 */
export function creaturePaths(state: IslandState, creature: IslandCreaturePiece): CellKey[][] {
  const max = MAX_STEPS[creature.kind];
  const canEnter = (cell: CellKey): boolean =>
    (creature.kind === 'kaiju' ? isOpenSpace(state, cell) : isWater(state, cell)) &&
    (creature.kind === 'kaiju' || !creaturesAt(state, cell).some((c) => c.kind === 'kaiju'));
  const walk = (from: CellKey, taken: CellKey[]): CellKey[][] =>
    neighbors(from)
      .filter((cell) => !taken.includes(cell) && canEnter(cell))
      .flatMap((cell) => {
        const path = [...taken, cell];
        const stops = affects(state, { ...creature, cell }) || path.length >= max;
        return stops ? [path] : [path, ...walk(cell, path)];
      });
  return walk(creature.cell, []);
}

const creaturesOfKind = (state: IslandState, kind: IslandCreature) =>
  state.creatures.filter((c) => c.kind === kind);

/** 骰到 kind 之後：有能走的生物就等當回合玩家選，沒有就直接做完 */
export function afterRoll(
  state: IslandState,
  phase: TurnPhase,
  kind: IslandCreature,
  resume: TurnPhase,
): IslandState {
  const movable = creaturesOfKind(state, kind).some((c) => creaturePaths(state, c).length > 0);
  return {
    ...state,
    phase: movable ? { ...turnBase(phase), step: 'creatureMove', face: kind, resume } : resume,
  };
}

export function rollDie(
  state: IslandState,
  action: Extract<IslandAction, { type: 'rollDie' }>,
): IslandActionResult {
  const { phase } = state;
  if (phase.kind !== 'turn' || phase.step !== 'creatures') return reject('wrong-phase');
  if (phase.player !== action.player) return reject('not-your-turn');
  const random = createRandom.resume(state.rng);
  const face = DIE_FACES[random.int(DIE_FACES.length)]!;
  const rolled: IslandState = { ...state, rng: random.state() };
  const resume: TurnPhase = { ...turnBase(phase), step: 'endTurn' };
  return {
    ok: true,
    state: afterRoll(rolled, phase, face, resume),
    events: [{ type: 'dieRolled', player: action.player, face }],
  };
}

export function moveCreature(
  state: IslandState,
  action: Extract<IslandAction, { type: 'moveCreature' }>,
): IslandActionResult {
  const { phase } = state;
  if (phase.kind !== 'turn' || phase.step !== 'creatureMove') return reject('wrong-phase');
  if (phase.player !== action.player) return reject('not-your-turn');
  const creature = state.creatures.find((c) => c.id === action.creature);
  if (!creature || creature.kind !== phase.face) return reject('bad-pick');
  const legal = creaturePaths(state, creature).some(
    (path) =>
      path.length === action.path.length && path.every((cell, i) => cell === action.path[i]),
  );
  if (!legal) return reject('bad-path');
  const to = action.path.at(-1)!;
  const events: IslandEvent[] = [
    {
      type: 'creatureMoved',
      cause: 'move',
      creatureId: creature.id,
      from: creature.cell,
      to,
      ...(action.path.length > 1 ? { via: action.path.slice(0, -1) } : {}),
    },
  ];
  const moved: IslandState = {
    ...state,
    creatures: state.creatures.map((c) => (c.id === creature.id ? { ...c, cell: to } : c)),
  };
  const flow = runTasks(moved, [{ type: 'interact', creature: creature.id }], phase.resume);
  return { ok: true, state: flow.state, events: [...events, ...flow.events] };
}

/** 回合結束，換下一位玩家（ISL-T1）：沒有冒險者可救的玩家照樣輪流，但只能拆板塊（ISL-T3） */
export function advanceTurn(state: IslandState): { state: IslandState; events: IslandEvent[] } {
  const { phase } = state;
  if (phase.kind !== 'turn') return { state, events: [] };
  const next = (phase.player + 1) % state.hands.length;
  const turn = state.turnCount + 1;
  const advanced: IslandState = {
    ...state,
    turnCount: turn,
    turnsTaken: state.turnsTaken.map((n, p) => (p === next ? n + 1 : n)),
  };
  return {
    state: { ...advanced, phase: startTurn(advanced, next) },
    events: [{ type: 'turnStarted', player: next, turn }],
  };
}

/** 生物階段的合法動作 */
export function creatureActions(state: IslandState): IslandAction[] {
  const { phase } = state;
  if (phase.kind !== 'turn') return [];
  if (phase.step === 'creatures') return [{ type: 'rollDie', player: phase.player }];
  if (phase.step !== 'creatureMove') return [];
  return creaturesOfKind(state, phase.face).flatMap((creature) =>
    creaturePaths(state, creature).map((path): IslandAction => ({
      type: 'moveCreature',
      player: phase.player,
      creature: creature.id,
      path,
    })),
  );
}
