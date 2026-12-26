/** 回合開始打出的手牌：海豚、船移動、三種潛行（HAND-1～4）。 */
import { CELLS, hexKey, type CellKey } from './board';
import { pathProblem, paths } from './path';
import { boatOf, createEffects, crewOf, isAt, type Effects } from './effects';
import { controls, eatsSwimmer as eats, seaProblem, wrecksCrewedBoat as wrecks } from './movement';
import { DIVE_CREATURE, type DiveKind, type HandKind } from './tiles';
import { moveStart } from './turn';
import type {
  Action,
  ActionResult,
  GameState,
  Piece,
  PlayerId,
  RejectReason,
  TurnPhase,
} from './types';

type PlayDolphin = Extract<Action, { type: 'playDolphin' }>;
type PlayBoatMove = Extract<Action, { type: 'playBoatMove' }>;
type PlayDive = Extract<Action, { type: 'playDive' }>;

const MAX_STEPS = 3;

const holds = (state: GameState, player: PlayerId, tile: HandKind): boolean =>
  state.hands[player]!.includes(tile);

/** HAND-1（使用者 12-26 改禁止）：泳者不能走進有海蛇或鯊魚的海格，路徑也不能經過 */
const eatsSwimmer = (state: GameState) => (cell: CellKey) => eats(state, cell);

/** 載人的船不能開進有巨型烏賊的格子（擴充規則書） */
const squidBlocks = (state: GameState) => (cell: CellKey) => isAt(state.squids ?? [], cell);

/** HAND-2（使用者 12-26 改禁止）：載人的船不能開進有海蛇或鯨魚的海格，路徑也不能經過 */
const wrecksBoat = (state: GameState) => (cell: CellKey) => wrecks(state, cell);

/** 一格最多 1 艘船（自己不算） */
const otherBoat = (state: GameState, id: number) => (cell: CellKey) =>
  state.boats.some((boat) => boat.id !== id && boat.cell === cell);

function dolphinProblem(
  state: GameState,
  { player, explorer, path }: PlayDolphin,
): RejectReason | null {
  if (!holds(state, player, 'dolphin')) return 'tile-not-in-hand';
  const swimmer = state.explorers[explorer];
  if (!swimmer) return 'unknown-explorer';
  if (swimmer.owner !== player) return 'not-your-explorer';
  if (swimmer.at.kind !== 'sea') return 'not-swimmer';
  return pathProblem(state, swimmer.at.cell, path, eatsSwimmer(state), () => false, MAX_STEPS);
}

function boatMoveProblem(
  state: GameState,
  { player, boat, path }: PlayBoatMove,
): RejectReason | null {
  if (!holds(state, player, 'boatMove')) return 'tile-not-in-hand';
  const piece = boatOf(state, boat);
  if (!piece) return 'unknown-boat';
  // HAND-2：空船沒有控制者
  if (crewOf(state, boat).length === 0 || !controls(state, player, boat)) return 'not-controller';
  const blocked = (cell: CellKey) =>
    otherBoat(state, boat)(cell) || squidBlocks(state)(cell) || wrecksBoat(state)(cell);
  return pathProblem(state, piece.cell, path, blocked, () => false, MAX_STEPS);
}

const piecesFor = (state: GameState, tile: DiveKind): readonly Piece[] =>
  state[`${DIVE_CREATURE[tile]}s`];

/** HAND-4：沒有人物也沒有船的海格；其他生物不算 */
export function targetProblem(state: GameState, cell: CellKey): RejectReason | null {
  const problem = seaProblem(state, cell);
  if (problem) return problem;
  const swimmer = state.explorers.some(({ at }) => at.kind === 'sea' && at.cell === cell);
  return swimmer || isAt(state.boats, cell) ? 'space-blocked' : null;
}

function diveProblem(
  state: GameState,
  { player, tile, creature, cell }: PlayDive,
): RejectReason | null {
  if (!Object.hasOwn(DIVE_CREATURE, tile) || !holds(state, player, tile)) {
    return 'tile-not-in-hand';
  }
  const piece = piecesFor(state, tile).find((p) => p.id === creature);
  if (!piece) return 'unknown-creature';
  if (piece.cell === cell) return 'same-cell';
  return targetProblem(state, cell);
}

/** 打出板塊：移出手牌、公開、做完效果後進到移動 */
export function useTile(
  state: GameState,
  phase: TurnPhase,
  tile: HandKind,
  run: (effects: Effects) => void,
  /** 有給的話，做完效果後改由它決定接下來的階段（例如烏賊要先結算攻擊） */
  after?: (effects: Effects) => ActionResult,
): ActionResult {
  const { player } = phase;
  const effects = createEffects(state, phase.spent);
  const hand = [...state.hands[player]!];
  hand.splice(hand.indexOf(tile), 1);
  effects.patch({ hands: state.hands.map((cards, i) => (i === player ? hand : cards)) });
  effects.events.push({ type: 'tilePlayed', cause: 'tile', player, tile });
  run(effects);
  if (after) return after(effects);
  const next = effects.state();
  return {
    ok: true,
    state: { ...next, phase: moveStart(next, player) },
    events: effects.events,
  };
}

export function skipPlay(state: GameState, { player }: TurnPhase): ActionResult {
  return {
    ok: true,
    state: { ...state, phase: moveStart(state, player) },
    events: [{ type: 'playSkipped', cause: 'player', player }],
  };
}

export function playDolphin(state: GameState, phase: TurnPhase, action: PlayDolphin): ActionResult {
  const problem = dolphinProblem(state, action);
  if (problem) return { ok: false, reason: problem };

  const { player, explorer: id, path } = action;
  return useTile(state, phase, 'dolphin', (effects) => {
    for (const cell of path) {
      const from = effects.state().explorers[id]!.at;
      effects.events.push({
        type: 'explorerMoved',
        cause: 'tile',
        player,
        explorerId: id,
        from,
        to: { kind: 'sea', cell },
      });
      effects.swim(id, cell);
    }
  });
}

export function playBoatMove(
  state: GameState,
  phase: TurnPhase,
  action: PlayBoatMove,
): ActionResult {
  const problem = boatMoveProblem(state, action);
  if (problem) return { ok: false, reason: problem };

  const { player, boat: id, path } = action;
  return useTile(state, phase, 'boatMove', (effects) => {
    for (const cell of path) {
      const from = boatOf(effects.state(), id)!.cell;
      effects.sail(id, cell);
      effects.events.push({
        type: 'boatMoved',
        cause: 'tile',
        player,
        boatId: id,
        from,
        to: cell,
      });
      const cause = effects.attacker(cell);
      if (cause) effects.wreck({ id, cell }, cause);
    }
  });
}

export function playDive(state: GameState, phase: TurnPhase, action: PlayDive): ActionResult {
  const problem = diveProblem(state, action);
  if (problem) return { ok: false, reason: problem };

  const { tile, creature: id, cell } = action;
  const creature = DIVE_CREATURE[tile];
  return useTile(state, phase, tile, (effects) => {
    const pieces = piecesFor(effects.state(), tile);
    const from = pieces.find((p) => p.id === id)!.cell;
    effects.patch({
      [`${creature}s`]: pieces.map((p) => (p.id === id ? { id, cell } : p)),
    });
    effects.events.push({ type: 'creatureMoved', cause: 'tile', creature, id, from, to: cell });
    // 鯨魚潛到有巨型烏賊的格子：烏賊離場（擴充規則書）
    if (creature === 'whale') {
      const squids = effects.state().squids ?? [];
      for (const squid of squids.filter((s) => s.cell === cell)) {
        effects.events.push({ type: 'squidRemoved', cause: 'whale', id: squid.id, cell });
      }
      if (squids.some((s) => s.cell === cell)) {
        effects.patch({ squids: squids.filter((s) => s.cell !== cell) });
      }
    }
  });
}

/** 打手牌步驟所有合法的動作；候選動作用同一套判斷過濾 */
export function playActions(state: GameState, { player }: TurnPhase): Action[] {
  const actions: Action[] = [{ type: 'skipPlay', player }];
  const isSea = (cell: CellKey) => seaProblem(state, cell) === null;

  if (holds(state, player, 'dolphin')) {
    for (const { id, owner, at } of state.explorers) {
      if (owner !== player || at.kind !== 'sea') continue;
      const free = (cell: CellKey) => isSea(cell) && !eatsSwimmer(state)(cell);
      for (const path of paths(at.cell, free, () => false, MAX_STEPS)) {
        actions.push({ type: 'playDolphin', player, explorer: id, path });
      }
    }
  }
  if (holds(state, player, 'boatMove')) {
    for (const boat of state.boats) {
      const free = (cell: CellKey) =>
        isSea(cell) &&
        !otherBoat(state, boat.id)(cell) &&
        !squidBlocks(state)(cell) &&
        !wrecksBoat(state)(cell);
      for (const path of paths(boat.cell, free, () => false, MAX_STEPS)) {
        const action: PlayBoatMove = { type: 'playBoatMove', player, boat: boat.id, path };
        if (boatMoveProblem(state, action) === null) actions.push(action);
      }
    }
  }
  for (const tile of Object.keys(DIVE_CREATURE) as DiveKind[]) {
    if (!holds(state, player, tile)) continue;
    const targets = CELLS.map(hexKey).filter((cell) => targetProblem(state, cell) === null);
    for (const { id, cell: from } of piecesFor(state, tile)) {
      for (const cell of targets) {
        if (cell !== from) actions.push({ type: 'playDive', player, tile, creature: id, cell });
      }
    }
  }
  return actions;
}
