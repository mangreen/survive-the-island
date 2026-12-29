/** 能力板塊的使用（ISL-A1～A5）：划槳、海豚、潛水、生物骰、驅趕；都在自己的行動階段使用，不用掉移動。 */
import { createRandom } from '../random';
import { neighbors, rescueIslandsNextTo, SPACES, type CellKey } from './board';
import { hexKey } from '../board';
import { afterRoll } from './creatures';
import { landing, raftDestination } from './movement';
import {
  adventurersAt,
  canControl,
  cellOf,
  creaturesAt,
  isWater,
  passengersOf,
  raftAt,
} from './queries';
import { boardSwimmers } from './resolve';
import { DIE_FACES, type IslandAbilityKind } from './tiles';
import type {
  AdventurerDestination,
  IslandAction,
  IslandActionResult,
  IslandAdventurer,
  IslandEvent,
  IslandRejectReason,
  IslandState,
  PlayerId,
  TurnPhase,
} from './types';

const reject = (reason: IslandRejectReason): IslandActionResult => ({ ok: false, reason });

type ActionPhase = Extract<TurnPhase, { step: 'action' }>;

/** 自己的行動階段、手上有這種能力板塊才能用 */
function usable(
  state: IslandState,
  player: PlayerId,
  kind: IslandAbilityKind,
): ActionPhase | IslandRejectReason {
  const { phase } = state;
  if (phase.kind !== 'turn' || phase.step !== 'action') return 'wrong-phase';
  if (phase.player !== player) return 'not-your-turn';
  if (!state.hands[player]!.includes(kind)) return 'no-ability';
  return phase;
}

/** 用掉一片：從手牌丟棄（只拿掉一片） */
function spend(state: IslandState, player: PlayerId, kind: IslandAbilityKind): IslandState {
  const hand = state.hands[player]!;
  const at = hand.indexOf(kind);
  return {
    ...state,
    hands: state.hands.map((h, p) => (p === player ? h.filter((_, i) => i !== at) : h)),
  };
}

const samePath = <T>(a: readonly T[], b: readonly T[]): boolean =>
  a.length === b.length && JSON.stringify(a) === JSON.stringify(b);

/* ---------- 划槳 ---------- */

/** 筏 1～2 格的所有走法；空筏走進海蛇的格子會被吃掉，只能當最後一步 */
export function raftPaths(state: IslandState, raft: number): CellKey[][] {
  const walk = (current: IslandState, taken: CellKey[]): CellKey[][] => {
    const here = current.rafts.find((r) => r.id === raft)!.cell;
    return neighbors(here).flatMap((cell) => {
      if (taken.includes(cell)) return [];
      const target = raftDestination(current, raft, cell);
      if (!target.ok) return [];
      const path = [...taken, cell];
      if (target.eliminated || path.length >= 2) return [path];
      const moved: IslandState = {
        ...current,
        rafts: current.rafts.map((r) => (r.id === raft ? { ...r, cell } : r)),
      };
      return [path, ...walk(moved, path)];
    });
  };
  return walk(state, []);
}

export function usePaddles(
  state: IslandState,
  action: Extract<IslandAction, { type: 'usePaddles' }>,
): IslandActionResult {
  const phase = usable(state, action.player, 'paddles');
  if (typeof phase === 'string') return reject(phase);
  const raft = state.rafts.find((r) => r.id === action.raft);
  if (!raft) return reject('unknown-raft');
  if (!canControl(state, action.player, raft.id)) return reject('not-controller');
  if (!raftPaths(state, raft.id).some((path) => samePath(path, action.path))) {
    return reject('bad-path');
  }
  const to = action.path.at(-1)!;
  const events: IslandEvent[] = [
    { type: 'abilityUsed', player: action.player, kind: 'paddles' },
    {
      type: 'raftMoved',
      cause: 'paddles',
      player: action.player,
      raftId: raft.id,
      from: raft.cell,
      to,
      ...(action.path.length > 1 ? { via: action.path.slice(0, -1) } : {}),
    },
  ];
  const spent = spend(state, action.player, 'paddles');
  const eaten =
    passengersOf(spent, raft.id).length === 0 &&
    creaturesAt(spent, to).some((c) => c.kind === 'serpent');
  if (eaten) {
    events.push({ type: 'raftEliminated', cause: 'serpent', raftId: raft.id, cell: to });
    return {
      ok: true,
      state: { ...spent, rafts: spent.rafts.filter((r) => r.id !== raft.id) },
      events,
    };
  }
  const moved: IslandState = {
    ...spent,
    rafts: spent.rafts.map((r) => (r.id === raft.id ? { ...r, cell: to } : r)),
  };
  const boarded = boardSwimmers(moved, raft.id, phase);
  return { ok: true, state: boarded.state, events: [...events, ...boarded.events] };
}

/* ---------- 海豚 ---------- */

/** 泳者 1～2 步的所有走法：中途只能走水格，最後一步可以上岸、上筏或上救援島 */
export function dolphinPaths(
  state: IslandState,
  adventurer: IslandAdventurer,
): AdventurerDestination[][] {
  const walk = (current: IslandAdventurer, taken: AdventurerDestination[]) => {
    const from = cellOf(state, current)!;
    const targets: AdventurerDestination[] = [
      ...neighbors(from).map((cell): AdventurerDestination => ({ kind: 'cell', cell })),
      ...rescueIslandsNextTo(from).map((island): AdventurerDestination => ({
        kind: 'rescue',
        island,
      })),
    ];
    return targets.flatMap((to): AdventurerDestination[][] => {
      const result = landing(state, current, to);
      if (!result.ok) return [];
      const path = [...taken, to];
      const staysInWater = to.kind === 'cell' && result.at.kind === 'sea';
      if (!staysInWater || path.length >= 2) return [path];
      return [path, ...walk({ ...current, at: result.at }, path)];
    });
  };
  const start = adventurer.at.kind === 'sea' ? adventurer.at.cell : undefined;
  return walk(adventurer, []).filter(
    (path) => !(path.length === 2 && path[1]!.kind === 'cell' && path[1]!.cell === start),
  );
}

export function useDolphin(
  state: IslandState,
  action: Extract<IslandAction, { type: 'useDolphin' }>,
): IslandActionResult {
  const phase = usable(state, action.player, 'dolphin');
  if (typeof phase === 'string') return reject(phase);
  const adventurer = state.adventurers.find((a) => a.id === action.adventurer);
  if (!adventurer) return reject('unknown-adventurer');
  if (adventurer.owner !== action.player) return reject('not-your-adventurer');
  if (adventurer.at.kind !== 'sea') return reject('bad-pick');
  if (!dolphinPaths(state, adventurer).some((path) => samePath(path, action.path))) {
    return reject('bad-path');
  }
  // 逐步走到最後一格，才知道最後落在哪
  let current = adventurer;
  for (const to of action.path) {
    const result = landing(state, current, to);
    if (!result.ok) return reject(result.reason);
    current = { ...current, at: result.at };
  }
  const via = action.path.slice(0, -1).flatMap((to) => (to.kind === 'cell' ? [to.cell] : []));
  const spent = spend(state, action.player, 'dolphin');
  const events: IslandEvent[] = [
    { type: 'abilityUsed', player: action.player, kind: 'dolphin' },
    {
      type: 'adventurerMoved',
      cause: 'dolphin',
      player: action.player,
      adventurerId: adventurer.id,
      from: adventurer.at,
      to: current.at,
      swim: true,
      ...(via.length > 0 ? { via } : {}),
    },
  ];
  if (current.at.kind === 'raft') {
    events.push({ type: 'boarded', adventurerId: adventurer.id, raftId: current.at.raft });
  }
  return {
    ok: true,
    state: {
      ...spent,
      adventurers: spent.adventurers.map((a) => (a.id === adventurer.id ? current : a)),
    },
    events,
  };
}

/* ---------- 潛水 ---------- */

/** 空水格：沒有筏、冒險者與生物 */
export const emptyWaterCells = (state: IslandState): CellKey[] =>
  SPACES.map(hexKey).filter(
    (cell) =>
      isWater(state, cell) &&
      !raftAt(state, cell) &&
      adventurersAt(state, cell).length === 0 &&
      creaturesAt(state, cell).length === 0,
  );

export function useDive(
  state: IslandState,
  action: Extract<IslandAction, { type: 'useDive' }>,
): IslandActionResult {
  const phase = usable(state, action.player, 'dive');
  if (typeof phase === 'string') return reject(phase);
  const creature = state.creatures.find((c) => c.id === action.creature);
  if (!creature) return reject('bad-pick');
  if (!emptyWaterCells(state).includes(action.to)) return reject('bad-path');
  const spent = spend(state, action.player, 'dive');
  return {
    ok: true,
    state: {
      ...spent,
      creatures: spent.creatures.map((c) => (c.id === creature.id ? { ...c, cell: action.to } : c)),
    },
    events: [
      { type: 'abilityUsed', player: action.player, kind: 'dive' },
      {
        type: 'creatureMoved',
        cause: 'dive',
        creatureId: creature.id,
        from: creature.cell,
        to: action.to,
      },
    ],
  };
}

/* ---------- 生物骰 ---------- */

export function useCreatureDie(
  state: IslandState,
  action: Extract<IslandAction, { type: 'useCreatureDie' }>,
): IslandActionResult {
  const phase = usable(state, action.player, 'creatureDie');
  if (typeof phase === 'string') return reject(phase);
  const spent = spend(state, action.player, 'creatureDie');
  const random = createRandom.resume(spent.rng);
  const face = DIE_FACES[random.int(DIE_FACES.length)]!;
  const rolled: IslandState = { ...spent, rng: random.state() };
  return {
    ok: true,
    // 移動完回到行動階段；回合結束時的生物階段照常再擲一次
    state: afterRoll(rolled, phase, face, phase),
    events: [
      { type: 'abilityUsed', player: action.player, kind: 'creatureDie' },
      { type: 'dieRolled', player: action.player, face },
    ],
  };
}

/* ---------- 驅趕（主動使用） ---------- */

/** 這位玩家有冒險者與它同格的鯊魚或怪獸 */
export const repelTargets = (state: IslandState, player: PlayerId): number[] =>
  state.creatures
    .filter(
      (c) => c.kind !== 'serpent' && adventurersAt(state, c.cell).some((a) => a.owner === player),
    )
    .map((c) => c.id);

export function useRepel(
  state: IslandState,
  action: Extract<IslandAction, { type: 'useRepel' }>,
): IslandActionResult {
  const phase = usable(state, action.player, 'repellent');
  if (typeof phase === 'string') return reject(phase);
  if (!repelTargets(state, action.player).includes(action.creature)) return reject('bad-pick');
  const creature = state.creatures.find((c) => c.id === action.creature)!;
  const spent = spend(state, action.player, 'repellent');
  return {
    ok: true,
    state: { ...spent, creatures: spent.creatures.filter((c) => c.id !== creature.id) },
    events: [
      { type: 'repellentUsed', player: action.player, creatureId: creature.id },
      {
        type: 'creatureRemoved',
        cause: 'repellent',
        creatureId: creature.id,
        kind: creature.kind,
        cell: creature.cell,
      },
    ],
  };
}

/* ---------- 合法動作 ---------- */

export function abilityActions(state: IslandState): IslandAction[] {
  const { phase } = state;
  if (phase.kind !== 'turn' || phase.step !== 'action') return [];
  const { player } = phase;
  const hand = new Set(state.hands[player]!);
  const actions: IslandAction[] = [];
  if (hand.has('paddles')) {
    for (const raft of state.rafts) {
      if (!canControl(state, player, raft.id)) continue;
      for (const path of raftPaths(state, raft.id)) {
        actions.push({ type: 'usePaddles', player, raft: raft.id, path });
      }
    }
  }
  if (hand.has('dolphin')) {
    for (const adventurer of state.adventurers) {
      if (adventurer.owner !== player || adventurer.at.kind !== 'sea') continue;
      for (const path of dolphinPaths(state, adventurer)) {
        actions.push({ type: 'useDolphin', player, adventurer: adventurer.id, path });
      }
    }
  }
  if (hand.has('dive')) {
    const cells = emptyWaterCells(state);
    for (const creature of state.creatures) {
      for (const to of cells) actions.push({ type: 'useDive', player, creature: creature.id, to });
    }
  }
  if (hand.has('creatureDie')) actions.push({ type: 'useCreatureDie', player });
  if (hand.has('repellent')) {
    for (const creature of repelTargets(state, player)) {
      actions.push({ type: 'useRepel', player, creature });
    }
  }
  return actions;
}
