/** 拆板塊（ISL-W）與拆板塊流程裡玩家要做的決定：驅趕詢問、推去哪、選筏、選怪獸。 */
import type { CellKey } from './board';
import { creaturesAt } from './queries';
import {
  answerPickKaiju,
  answerPickRaft,
  answerPush,
  answerRepellent,
  runTasks,
  type Flow,
} from './resolve';
import { isEffectKind } from './tiles';
import { nextSink, thinnestTerrain } from './turn';
import type {
  IslandAction,
  IslandActionResult,
  IslandEvent,
  IslandRejectReason,
  IslandState,
  ResolveTask,
  TurnPhase,
} from './types';

const reject = (reason: IslandRejectReason): IslandActionResult => ({ ok: false, reason });

const done = (flow: Flow | IslandRejectReason): IslandActionResult =>
  typeof flow === 'string' ? reject(flow) : { ok: true, state: flow.state, events: flow.events };

type StepOf<S extends TurnPhase['step']> = Extract<TurnPhase, { step: S }>;

function stepPhase<S extends TurnPhase['step']>(
  state: IslandState,
  step: S,
): StepOf<S> | undefined {
  const { phase } = state;
  return phase.kind === 'turn' && phase.step === step ? (phase as StepOf<S>) : undefined;
}

/** 現在的拆板塊步驟：最薄的板塊中挑一片 */
export function sinkTile(
  state: IslandState,
  action: Extract<IslandAction, { type: 'sinkTile' }>,
): IslandActionResult {
  const phase = stepPhase(state, 'sink');
  if (!phase) return reject('wrong-phase');
  if (phase.player !== action.player) return reject('not-your-turn');
  const tile = state.tiles[action.cell];
  if (!tile) return reject('no-tile');
  if (tile.terrain !== thinnestTerrain(state)) return reject('not-thinnest');

  const tiles = Object.fromEntries(Object.entries(state.tiles).filter(([c]) => c !== action.cell));
  const fallen = state.adventurers.filter((a) => a.at.kind === 'tile' && a.at.cell === action.cell);
  const events: IslandEvent[] = [
    {
      type: 'tileSunk',
      cause: 'sink',
      player: action.player,
      cell: action.cell,
      terrain: tile.terrain,
      fallen: fallen.map((a) => a.id),
    },
  ];
  const ids = new Set(fallen.map((a) => a.id));
  let hands = state.hands;
  let pendingEffect: IslandState['pendingEffect'] = null;
  const { back } = tile;
  if (isEffectKind(back)) {
    pendingEffect = { cell: action.cell, kind: back };
  } else {
    hands = hands.map((hand, p) => (p === action.player ? [...hand, back] : hand));
    events.push({ type: 'abilityGained', player: action.player });
  }
  const sunk: IslandState = {
    ...state,
    tiles,
    hands,
    pendingEffect,
    adventurers: state.adventurers.map((a) =>
      ids.has(a.id) ? { ...a, at: { kind: 'sea', cell: action.cell } } : a,
    ),
  };
  // 掉下去的人與原本在這格的生物先互動，再套用背面效果（ISL-W2、W3）
  const tasks: ResolveTask[] = creaturesAt(sunk, action.cell).map((c): ResolveTask => ({
    type: 'interact',
    creature: c.id,
  }));
  const flow = runTasks(sunk, tasks, nextSink(sunk, phase, phase.left - 1));
  return { ok: true, state: flow.state, events: [...events, ...flow.events] };
}

export function pickRaft(
  state: IslandState,
  action: Extract<IslandAction, { type: 'pickRaft' }>,
): IslandActionResult {
  const phase = stepPhase(state, 'pickRaft');
  if (!phase) return reject('wrong-phase');
  if (phase.player !== action.player) return reject('not-your-turn');
  return done(answerPickRaft(state, phase, action.raft));
}

export function pickKaiju(
  state: IslandState,
  action: Extract<IslandAction, { type: 'pickKaiju' }>,
): IslandActionResult {
  const phase = stepPhase(state, 'pickKaiju');
  if (!phase) return reject('wrong-phase');
  if (phase.player !== action.player) return reject('not-your-turn');
  return done(answerPickKaiju(state, phase, action.creature));
}

export function answerRepellentAction(
  state: IslandState,
  action: Extract<IslandAction, { type: 'useRepellent' | 'declineRepellent' }>,
): IslandActionResult {
  const phase = stepPhase(state, 'repellent');
  if (!phase) return reject('wrong-phase');
  return done(answerRepellent(state, phase, action.player, action.type === 'useRepellent'));
}

export function choosePush(
  state: IslandState,
  action: Extract<IslandAction, { type: 'choosePush' }>,
): IslandActionResult {
  const phase = stepPhase(state, 'push');
  if (!phase) return reject('wrong-phase');
  if (phase.player !== action.player) return reject('not-your-turn');
  return done(answerPush(state, phase, action.to));
}

/** 拆板塊流程中的合法動作 */
export function sinkingActions(state: IslandState): IslandAction[] {
  const { phase } = state;
  if (phase.kind !== 'turn') return [];
  const { player } = phase;
  switch (phase.step) {
    case 'sink': {
      const terrain = thinnestTerrain(state);
      return Object.entries(state.tiles)
        .filter(([, tile]) => tile.terrain === terrain)
        .map(([cell]): IslandAction => ({ type: 'sinkTile', player, cell }))
        .sort((a, b) => (a as { cell: CellKey }).cell.localeCompare((b as { cell: CellKey }).cell));
    }
    case 'pickRaft':
      return phase.candidates.map((raft): IslandAction => ({ type: 'pickRaft', player, raft }));
    case 'pickKaiju':
      return phase.candidates.map((creature): IslandAction => ({
        type: 'pickKaiju',
        player,
        creature,
      }));
    case 'repellent': {
      const responder = phase.ask[0]!;
      const holds = state.hands[responder]!.includes('repellent');
      return [
        ...(holds ? [{ type: 'useRepellent', player: responder } as const] : []),
        { type: 'declineRepellent', player: responder },
      ];
    }
    case 'push':
      return phase.options.map((to): IslandAction => ({ type: 'choosePush', player, to }));
    default:
      return [];
  }
}
