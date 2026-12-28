/** Island 2024 行動階段的移動（ISL-M）：冒險者一格移動、筏移動與控制、自動上筏、抵達救援島。 */
import { neighbors, rescueIslandsNextTo, type CellKey } from './board';
import {
  canControl,
  creaturesAt,
  isActive,
  isOpenSpace,
  isWater,
  passengersOf,
  raftAt,
  raftRoom,
  swimmersAt,
} from './queries';
import type {
  AdventurerAt,
  AdventurerDestination,
  IslandAction,
  IslandActionResult,
  IslandAdventurer,
  IslandEvent,
  IslandRejectReason,
  IslandState,
  TurnPhase,
} from './types';

const reject = (reason: IslandRejectReason): IslandActionResult => ({ ok: false, reason });

const cellOf = (state: IslandState, { at }: IslandAdventurer): CellKey | undefined => {
  if (at.kind === 'tile' || at.kind === 'sea') return at.cell;
  if (at.kind === 'raft') return state.rafts.find((raft) => raft.id === at.raft)?.cell;
  return undefined;
};

type Landing =
  | { readonly ok: true; readonly at: AdventurerAt; readonly swim: boolean }
  | { readonly ok: false; readonly reason: IslandRejectReason };

/**
 * 冒險者走到 `to` 會落在哪裡。禁止自殺移動（Q14 暫訂，比照 Atlantis）：不能走進海蛇所在的格子，
 * 也不能以泳者身分走進鯊魚所在的格子；怪獸所在的格子什麼都不能進（ISL-C3）。
 */
function landing(
  state: IslandState,
  adventurer: IslandAdventurer,
  to: AdventurerDestination,
): Landing {
  const from = cellOf(state, adventurer);
  if (from === undefined) return { ok: false, reason: 'adventurer-gone' };
  // 出發點在水裡（泳者）就算游泳；進了水裡沒上筏也算游泳
  const startsSwimming = adventurer.at.kind === 'sea';
  if (to.kind === 'rescue') {
    if (!rescueIslandsNextTo(from).includes(to.island))
      return { ok: false, reason: 'not-adjacent' };
    return { ok: true, at: { kind: 'rescued', island: to.island }, swim: startsSwimming };
  }
  const cell = to.cell;
  if (!neighbors(from).includes(cell)) return { ok: false, reason: 'not-adjacent' };
  if (!isOpenSpace(state, cell)) return { ok: false, reason: 'blocked' };
  const here = creaturesAt(state, cell);
  if (here.some((c) => c.kind === 'kaiju')) return { ok: false, reason: 'blocked' };
  if (here.some((c) => c.kind === 'serpent')) return { ok: false, reason: 'unsafe' };
  const raft = raftAt(state, cell);
  if (raft && raftRoom(state, raft.id) > 0) {
    return { ok: true, at: { kind: 'raft', raft: raft.id }, swim: startsSwimming };
  }
  if (cell in state.tiles) return { ok: true, at: { kind: 'tile', cell }, swim: startsSwimming };
  if (here.some((c) => c.kind === 'shark')) return { ok: false, reason: 'unsafe' };
  return { ok: true, at: { kind: 'sea', cell }, swim: true };
}

function actionPhase(state: IslandState, player: number): TurnPhase | IslandRejectReason {
  const { phase } = state;
  if (phase.kind !== 'turn' || phase.step !== 'action') return 'wrong-phase';
  if (phase.player !== player) return 'not-your-turn';
  return phase;
}

export function moveAdventurer(
  state: IslandState,
  action: Extract<IslandAction, { type: 'moveAdventurer' }>,
): IslandActionResult {
  const phase = actionPhase(state, action.player);
  if (typeof phase === 'string') return reject(phase);
  if (phase.movesLeft <= 0) return reject('no-moves-left');
  const adventurer = state.adventurers.find((a) => a.id === action.adventurer);
  if (!adventurer) return reject('unknown-adventurer');
  if (adventurer.owner !== action.player) return reject('not-your-adventurer');
  if (!isActive(adventurer)) return reject('adventurer-gone');
  const result = landing(state, adventurer, action.to);
  if (!result.ok) return reject(result.reason);
  if (result.swim && phase.swum.includes(adventurer.id)) return reject('already-swum');

  const events: IslandEvent[] = [
    {
      type: 'adventurerMoved',
      cause: 'move',
      player: action.player,
      adventurerId: adventurer.id,
      from: adventurer.at,
      to: result.at,
      swim: result.swim,
    },
  ];
  if (result.at.kind === 'raft') {
    events.push({ type: 'boarded', adventurerId: adventurer.id, raftId: result.at.raft });
  }
  const next: TurnPhase = {
    ...phase,
    movesLeft: phase.movesLeft - 1,
    swum: result.swim ? [...phase.swum, adventurer.id] : phase.swum,
  };
  return {
    ok: true,
    state: {
      ...state,
      adventurers: state.adventurers.map((a) => (a === adventurer ? { ...a, at: result.at } : a)),
      phase: next,
    },
    events,
  };
}

/** 筏停在某格：那格的泳者自動上筏；空位不夠就停下來等當前回合玩家選（ISL-M4） */
export function boardSwimmers(
  state: IslandState,
  raft: number,
  phase: TurnPhase,
): { state: IslandState; events: IslandEvent[] } {
  const cell = state.rafts.find((r) => r.id === raft)!.cell;
  const swimmers = swimmersAt(state, cell);
  const room = raftRoom(state, raft);
  if (swimmers.length === 0 || room <= 0) return { state, events: [] };
  if (swimmers.length > room) {
    const choose: TurnPhase = {
      ...phase,
      step: 'board',
      raft,
      slots: room,
      candidates: swimmers.map((a) => a.id),
    };
    return { state: { ...state, phase: choose }, events: [] };
  }
  const ids = new Set(swimmers.map((a) => a.id));
  return {
    state: {
      ...state,
      adventurers: state.adventurers.map((a) =>
        ids.has(a.id) ? { ...a, at: { kind: 'raft', raft } } : a,
      ),
    },
    events: swimmers.map((a): IslandEvent => ({
      type: 'boarded',
      adventurerId: a.id,
      raftId: raft,
    })),
  };
}

export function moveRaft(
  state: IslandState,
  action: Extract<IslandAction, { type: 'moveRaft' }>,
): IslandActionResult {
  const phase = actionPhase(state, action.player);
  if (typeof phase === 'string') return reject(phase);
  if (phase.movesLeft <= 0) return reject('no-moves-left');
  const raft = state.rafts.find((r) => r.id === action.raft);
  if (!raft) return reject('unknown-raft');
  if (!canControl(state, action.player, raft.id)) return reject('not-controller');
  const result = raftDestination(state, raft.id, action.cell);
  if (!result.ok) return reject(result.reason);

  const next: TurnPhase = { ...phase, movesLeft: phase.movesLeft - 1 };
  const events: IslandEvent[] = [
    {
      type: 'raftMoved',
      cause: 'move',
      player: action.player,
      raftId: raft.id,
      from: raft.cell,
      to: action.cell,
    },
  ];
  if (result.eliminated) {
    events.push({ type: 'raftEliminated', cause: 'serpent', raftId: raft.id, cell: action.cell });
    return {
      ok: true,
      state: { ...state, rafts: state.rafts.filter((r) => r !== raft), phase: next },
      events,
    };
  }
  const moved: IslandState = {
    ...state,
    rafts: state.rafts.map((r) => (r === raft ? { ...r, cell: action.cell } : r)),
    phase: next,
  };
  const boarded = boardSwimmers(moved, raft.id, next);
  return { ok: true, state: boarded.state, events: [...events, ...boarded.events] };
}

type RaftTarget =
  | { readonly ok: true; readonly eliminated: boolean }
  | { readonly ok: false; readonly reason: IslandRejectReason };

/** 筏移到 `cell`：相鄰、沒有別的筏的水格；怪獸的格子不能進；有人的筏不能自己開進海蛇的格子（Q14 暫訂） */
function raftDestination(state: IslandState, raft: number, cell: CellKey): RaftTarget {
  const from = state.rafts.find((r) => r.id === raft)!.cell;
  if (!neighbors(from).includes(cell)) return { ok: false, reason: 'not-adjacent' };
  if (!isWater(state, cell) || raftAt(state, cell)) return { ok: false, reason: 'blocked' };
  const here = creaturesAt(state, cell);
  if (here.some((c) => c.kind === 'kaiju')) return { ok: false, reason: 'blocked' };
  if (here.some((c) => c.kind === 'serpent')) {
    if (passengersOf(state, raft).length > 0) return { ok: false, reason: 'unsafe' };
    return { ok: true, eliminated: true };
  }
  return { ok: true, eliminated: false };
}

export function chooseBoarders(
  state: IslandState,
  action: Extract<IslandAction, { type: 'chooseBoarders' }>,
): IslandActionResult {
  const { phase } = state;
  if (phase.kind !== 'turn' || phase.step !== 'board') return reject('wrong-phase');
  if (phase.player !== action.player) return reject('not-your-turn');
  const chosen = new Set(action.adventurers);
  if (
    chosen.size !== phase.slots ||
    action.adventurers.length !== phase.slots ||
    action.adventurers.some((id) => !phase.candidates.includes(id))
  ) {
    return reject('bad-boarders');
  }
  const { raft } = phase;
  return {
    ok: true,
    state: {
      ...state,
      adventurers: state.adventurers.map((a) =>
        chosen.has(a.id) ? { ...a, at: { kind: 'raft', raft } } : a,
      ),
      phase: {
        kind: 'turn',
        player: phase.player,
        step: 'action',
        movesLeft: phase.movesLeft,
        swum: phase.swum,
      },
    },
    events: action.adventurers.map((id): IslandEvent => ({
      type: 'boarded',
      adventurerId: id,
      raftId: raft,
    })),
  };
}

export function endActions(
  state: IslandState,
  action: Extract<IslandAction, { type: 'endActions' }>,
): IslandActionResult {
  const phase = actionPhase(state, action.player);
  if (typeof phase === 'string') return reject(phase);
  const next: TurnPhase = { ...phase, step: 'sink' };
  return {
    ok: true,
    state: { ...state, phase: next },
    events: [{ type: 'actionsEnded', player: action.player }],
  };
}

/** 行動階段的合法動作 */
export function movementActions(state: IslandState): IslandAction[] {
  const { phase } = state;
  if (phase.kind !== 'turn') return [];
  const { player } = phase;
  if (phase.step === 'board') {
    return combinations(phase.candidates, phase.slots).map((adventurers): IslandAction => ({
      type: 'chooseBoarders',
      player,
      adventurers,
    }));
  }
  if (phase.step !== 'action') return [];
  const actions: IslandAction[] = [];
  if (phase.movesLeft > 0) {
    for (const adventurer of state.adventurers) {
      if (adventurer.owner !== player || !isActive(adventurer)) continue;
      const from = cellOf(state, adventurer);
      if (from === undefined) continue;
      const targets: AdventurerDestination[] = [
        ...neighbors(from).map((cell): AdventurerDestination => ({ kind: 'cell', cell })),
        ...rescueIslandsNextTo(from).map((island): AdventurerDestination => ({
          kind: 'rescue',
          island,
        })),
      ];
      for (const to of targets) {
        const result = landing(state, adventurer, to);
        if (result.ok && !(result.swim && phase.swum.includes(adventurer.id))) {
          actions.push({ type: 'moveAdventurer', player, adventurer: adventurer.id, to });
        }
      }
    }
    for (const raft of state.rafts) {
      if (!canControl(state, player, raft.id)) continue;
      for (const cell of neighbors(raft.cell)) {
        if (raftDestination(state, raft.id, cell).ok) {
          actions.push({ type: 'moveRaft', player, raft: raft.id, cell });
        }
      }
    }
  }
  actions.push({ type: 'endActions', player });
  return actions;
}

function combinations<T>(items: readonly T[], size: number): T[][] {
  if (size === 0) return [[]];
  if (items.length < size) return [];
  const [head, ...rest] = items as [T, ...T[]];
  return [
    ...combinations(rest, size - 1).map((tail) => [head, ...tail]),
    ...combinations(rest, size),
  ];
}
