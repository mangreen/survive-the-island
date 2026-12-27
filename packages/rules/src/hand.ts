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

/** HAND-1（使用者 12-26 改禁止、12-27 改成可經過不可停留）：泳者不能停在有海蛇或鯊魚的海格 */
const eatsSwimmer = (state: GameState) => (cell: CellKey) => eats(state, cell);

/** 載人的船不能停在有巨型烏賊的格子（擴充規則書；可以經過） */
const squidBlocks = (state: GameState) => (cell: CellKey) => isAt(state.squids ?? [], cell);

/** HAND-2（使用者 12-26 改禁止、12-27 改成可經過不可停留）：載人的船不能停在有海蛇或鯨魚的海格 */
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
  return pathProblem(
    state,
    swimmer.at.cell,
    path,
    () => false,
    () => false,
    MAX_STEPS,
    eatsSwimmer(state),
  );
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
  const noStop = (cell: CellKey) => squidBlocks(state)(cell) || wrecksBoat(state)(cell);
  return pathProblem(
    state,
    piece.cell,
    path,
    otherBoat(state, boat),
    () => false,
    MAX_STEPS,
    noStop,
  );
}

const piecesFor = (state: GameState, tile: DiveKind): readonly Piece[] =>
  state[`${DIVE_CREATURE[tile]}s`];

/** 這格有沒有任何海洋生物（海蛇、鯊魚、鯨魚、海豚、烏賊） */
export const creatureAt = (state: GameState, cell: CellKey): boolean =>
  [state.serpents, state.sharks, state.whales, state.dolphins ?? [], state.squids ?? []].some(
    (pieces) => isAt(pieces, cell),
  );

/**
 * HAND-4（使用者 12-27 統一）：「空海格」＝沒有人物（泳者）、沒有船，也沒有任何海洋生物的海格。
 * 潛行牌、潛水骰 D、烏賊放置（SQ-1）、烏賊潛行共用這一個定義
 */
export function targetProblem(state: GameState, cell: CellKey): RejectReason | null {
  const problem = seaProblem(state, cell);
  if (problem) return problem;
  const swimmer = state.explorers.some(({ at }) => at.kind === 'sea' && at.cell === cell);
  return swimmer || isAt(state.boats, cell) || creatureAt(state, cell) ? 'space-blocked' : null;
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
    for (const [i, cell] of path.entries()) {
      const from = effects.state().explorers[id]!.at;
      effects.events.push({
        type: 'explorerMoved',
        cause: 'tile',
        player,
        explorerId: id,
        from,
        to: { kind: 'sea', cell },
      });
      // 只有停下的那一格才咬人、才受海豚保護；經過的格子不算（使用者 12-27）
      if (i === path.length - 1) effects.swim(id, cell);
      else effects.put(id, { kind: 'sea', cell });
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
  });
}

/** 打手牌步驟所有合法的動作；候選動作用同一套判斷過濾 */
export function playActions(state: GameState, { player }: TurnPhase): Action[] {
  const actions: Action[] = [{ type: 'skipPlay', player }];
  const isSea = (cell: CellKey) => seaProblem(state, cell) === null;

  if (holds(state, player, 'dolphin')) {
    for (const { id, owner, at } of state.explorers) {
      if (owner !== player || at.kind !== 'sea') continue;
      for (const path of paths(
        at.cell,
        isSea,
        () => false,
        MAX_STEPS,
        at.cell,
        eatsSwimmer(state),
      )) {
        actions.push({ type: 'playDolphin', player, explorer: id, path });
      }
    }
  }
  if (holds(state, player, 'boatMove')) {
    for (const boat of state.boats) {
      const free = (cell: CellKey) => isSea(cell) && !otherBoat(state, boat.id)(cell);
      const noStop = (cell: CellKey) => squidBlocks(state)(cell) || wrecksBoat(state)(cell);
      for (const path of paths(boat.cell, free, () => false, MAX_STEPS, boat.cell, noStop)) {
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
