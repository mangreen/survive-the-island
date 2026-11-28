/** 回合中的移動：人物、船，以及移動途中遇到的生物。 */
import { SAFE_ISLES, hexKey, isCell, neighbors, type CellKey } from './board';
import type {
  Action,
  ActionResult,
  Destination,
  Explorer,
  ExplorerAt,
  GameEvent,
  GameState,
  Phase,
  Piece,
  PlayerId,
  RejectReason,
} from './types';

type TurnPhase = Extract<Phase, { kind: 'turn' }>;
type MoveExplorer = Extract<Action, { type: 'moveExplorer' }>;
type MoveBoat = Extract<Action, { type: 'moveBoat' }>;

const BOAT_CAPACITY = 3;

/** 安全島旁可以上岸的格子 */
const LANDINGS: ReadonlySet<CellKey> = new Set(SAFE_ISLES.flat().map(hexKey));

const isAt = (pieces: readonly Piece[], cell: CellKey): boolean =>
  pieces.some((piece) => piece.cell === cell);

const adjacent = (from: CellKey, to: CellKey): boolean => neighbors(from).includes(to);

const boatOf = (state: GameState, id: number): Piece | undefined =>
  state.boats.find((boat) => boat.id === id);

const crewOf = (state: GameState, boat: number): Explorer[] =>
  state.explorers.filter(({ at }) => at.kind === 'boat' && at.boat === boat);

/** 在棋盤上的人物所在格子 */
function cellOf(state: GameState, at: ExplorerAt): CellKey | undefined {
  if (at.kind === 'tile' || at.kind === 'sea') return at.cell;
  return at.kind === 'boat' ? boatOf(state, at.boat)?.cell : undefined;
}

/** MOVE-12：人最多的玩家（含平手）控制船；空船誰都能開 */
function controls(state: GameState, player: PlayerId, boat: number): boolean {
  const counts = new Map<PlayerId, number>();
  for (const { owner } of crewOf(state, boat)) counts.set(owner, (counts.get(owner) ?? 0) + 1);
  return counts.size === 0 || counts.get(player) === Math.max(...counts.values());
}

function seaProblem(state: GameState, cell: CellKey): RejectReason | null {
  if (!isCell(cell)) return 'unknown-cell';
  return Object.hasOwn(state.tiles, cell) ? 'not-sea' : null;
}

function destinationProblem(
  state: GameState,
  from: ExplorerAt,
  here: CellKey,
  to: Destination,
): RejectReason | null {
  switch (to.kind) {
    case 'tile':
      if (from.kind !== 'tile') return 'left-island';
      if (!Object.hasOwn(state.tiles, to.cell)) return 'no-tile';
      return adjacent(here, to.cell) ? null : 'not-adjacent';
    case 'sea': {
      const problem = seaProblem(state, to.cell);
      if (problem) return problem;
      // MOVE-5：從船上只能跳進同一格
      const reachable = from.kind === 'boat' ? to.cell === here : adjacent(here, to.cell);
      return reachable ? null : 'not-adjacent';
    }
    case 'boat': {
      const boat = boatOf(state, to.boat);
      if (!boat) return 'unknown-boat';
      // MOVE-7：泳者只能上同一格的船
      const reachable = from.kind === 'sea' ? boat.cell === here : adjacent(here, boat.cell);
      if (!reachable) return 'not-adjacent';
      return crewOf(state, boat.id).length < BOAT_CAPACITY ? null : 'boat-full';
    }
    case 'safe':
      return from.kind !== 'tile' && LANDINGS.has(here) ? null : 'not-landing';
    default:
      return 'unknown-cell';
  }
}

function explorerProblem(
  state: GameState,
  phase: TurnPhase,
  { player, explorer, to }: MoveExplorer,
): RejectReason | null {
  const mover = state.explorers[explorer];
  if (!mover) return 'unknown-explorer';
  if (mover.owner !== player) return 'not-your-explorer';
  const here = cellOf(state, mover.at);
  if (here === undefined) return 'explorer-gone';
  if (phase.spent.includes(explorer)) return 'already-moved';
  return destinationProblem(state, mover.at, here, to);
}

function boatProblem(state: GameState, { player, boat, cell }: MoveBoat): RejectReason | null {
  const mover = boatOf(state, boat);
  if (!mover) return 'unknown-boat';
  if (!controls(state, player, boat)) return 'not-controller';
  const problem = seaProblem(state, cell);
  if (problem) return problem;
  if (!adjacent(mover.cell, cell)) return 'not-adjacent';
  return isAt(state.boats, cell) ? 'space-blocked' : null;
}

/** 一個動作裡的連鎖結果：邊改狀態邊記事件。只改自己這份淺複本。 */
function createEffects(start: GameState, phase: TurnPhase) {
  let state = start;
  const spent = new Set(phase.spent);
  const events: GameEvent[] = [];

  const put = (id: number, at: ExplorerAt) => {
    state = { ...state, explorers: state.explorers.map((e) => (e.id === id ? { ...e, at } : e)) };
  };
  const lose = (id: number, cause: 'serpent' | 'shark', cell: CellKey) => {
    put(id, { kind: 'lost' });
    events.push({ type: 'explorerLost', cause, explorerId: id, cell });
  };
  /** MOVE-10：人物進到海裡時，海蛇和鯊魚立刻生效 */
  const swim = (id: number, cell: CellKey) => {
    put(id, { kind: 'sea', cell });
    if (isAt(state.serpents, cell)) lose(id, 'serpent', cell);
    else if (isAt(state.sharks, cell)) lose(id, 'shark', cell);
  };
  /** 船被撞毀：船上的人落水；海蛇同時吃掉該格所有泳者 */
  const wreck = (boat: Piece, cause: 'serpent' | 'whale'): number[] => {
    const crew = crewOf(state, boat.id).map((e) => e.id);
    state = { ...state, boats: state.boats.filter((b) => b.id !== boat.id) };
    events.push({ type: 'boatDestroyed', cause, boatId: boat.id, cell: boat.cell });
    for (const id of crew) {
      events.push({ type: 'explorerFellIn', cause, explorerId: id, cell: boat.cell });
      swim(id, boat.cell);
    }
    if (cause === 'serpent') {
      for (const { id, at } of state.explorers) {
        if (at.kind === 'sea' && at.cell === boat.cell) lose(id, 'serpent', boat.cell);
      }
    }
    return crew;
  };
  const attacker = (cell: CellKey): 'serpent' | 'whale' | undefined => {
    if (isAt(state.serpents, cell)) return 'serpent';
    return isAt(state.whales, cell) ? 'whale' : undefined;
  };

  return {
    events,
    spent,
    put,
    swim,
    wreck,
    attacker,
    state: () => state,
    sail(id: number, cell: CellKey) {
      state = { ...state, boats: state.boats.map((b) => (b.id === id ? { id, cell } : b)) };
    },
  };
}

/** 扣一點移動；用完就進到下一步 */
function finish(effects: ReturnType<typeof createEffects>, phase: TurnPhase): ActionResult {
  const movesLeft = phase.movesLeft - 1;
  if (movesLeft === 0) {
    effects.events.push({ type: 'moveEnded', cause: 'move', player: phase.player });
  }
  return {
    ok: true,
    state: {
      ...effects.state(),
      phase: {
        ...phase,
        step: movesLeft === 0 ? 'sink' : 'move',
        movesLeft,
        spent: [...effects.spent],
      },
    },
    events: effects.events,
  };
}

export function moveExplorer(
  state: GameState,
  phase: TurnPhase,
  action: MoveExplorer,
): ActionResult {
  const problem = explorerProblem(state, phase, action);
  if (problem) return { ok: false, reason: problem };

  const { player, explorer: id, to } = action;
  const from = state.explorers[id]!.at;
  const effects = createEffects(state, phase);
  effects.events.push({ type: 'explorerMoved', cause: 'move', player, explorerId: id, from, to });
  // MOVE-6：泳者這回合的任何動作，以及下水，都算用掉那一次
  if (from.kind === 'sea' || to.kind === 'sea') effects.spent.add(id);

  if (to.kind === 'sea') {
    effects.swim(id, to.cell);
  } else {
    effects.put(id, to);
    if (to.kind === 'safe') {
      effects.events.push({ type: 'explorerRescued', cause: 'move', explorerId: id });
    }
    if (to.kind === 'boat') {
      // MOVE-17、MOVE-18：上到海蛇或鯨魚旁的空船，立刻受攻擊
      const boat = boatOf(effects.state(), to.boat)!;
      const cause = effects.attacker(boat.cell);
      if (cause) {
        effects.wreck(boat, cause);
        effects.spent.add(id);
      }
    }
  }
  return finish(effects, phase);
}

export function moveBoat(state: GameState, phase: TurnPhase, action: MoveBoat): ActionResult {
  const problem = boatProblem(state, action);
  if (problem) return { ok: false, reason: problem };

  const { player, boat: id, cell } = action;
  const from = boatOf(state, id)!.cell;
  const effects = createEffects(state, phase);
  effects.sail(id, cell);
  effects.events.push({ type: 'boatMoved', cause: 'move', player, boatId: id, from, to: cell });
  // MOVE-13：只有載人的船會被撞
  const cause = effects.attacker(cell);
  if (cause && crewOf(effects.state(), id).length > 0) {
    effects.wreck({ id, cell }, cause);
  }
  return finish(effects, phase);
}

export function endMove(state: GameState, phase: TurnPhase): ActionResult {
  return {
    ok: true,
    state: { ...state, phase: { ...phase, step: 'sink' } },
    events: [{ type: 'moveEnded', cause: 'player', player: phase.player }],
  };
}

/** 移動步驟目前所有合法的動作；判斷和套用動作用同一套規則 */
export function moveActions(state: GameState, phase: TurnPhase): Action[] {
  const { player } = phase;
  const toBoats = state.boats.map((boat): Destination => ({ kind: 'boat', boat: boat.id }));
  const explorers = state.explorers.flatMap(({ id, at }) => {
    const here = cellOf(state, at);
    if (here === undefined) return [];
    const cells = [here, ...neighbors(here)];
    const destinations: Destination[] = [
      ...cells.flatMap((cell): Destination[] => [
        { kind: 'tile', cell },
        { kind: 'sea', cell },
      ]),
      ...toBoats,
      { kind: 'safe' },
    ];
    return destinations
      .map((to): MoveExplorer => ({ type: 'moveExplorer', player, explorer: id, to }))
      .filter((action) => explorerProblem(state, phase, action) === null);
  });
  const boats = state.boats.flatMap((boat) =>
    neighbors(boat.cell)
      .map((cell): MoveBoat => ({ type: 'moveBoat', player, boat: boat.id, cell }))
      .filter((action) => boatProblem(state, action) === null),
  );
  return [...explorers, ...boats, { type: 'endMove', player }];
}
