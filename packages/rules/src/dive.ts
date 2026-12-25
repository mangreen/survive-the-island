/**
 * 潛水骰（挑戰 #6，ADR-0011 D2–D4、D7–D8、D10、D11）：取代生物骰的兩顆藍骰。
 * 第一顆決定能動哪一種（海蛇、鯊魚、鯨魚、海豚、空船，海星任選）；
 * 第二顆決定最多走幾格（1、1、2、2、3），或潛水（D）到任一個沒有人物也沒有船的海格。
 */
import type { CellKey } from './board';
import {
  advance,
  creatureMoves,
  diveCells,
  endTurn,
  natureChoice,
  stopsAt,
  type Reach,
} from './creatures';
import {
  clearProtection,
  dolphinsOf,
  exposedSwimmersAt,
  protectedOf,
  withDolphin,
} from './dolphins';
import { createEffects, crewOf, type Effects } from './effects';
import { seaProblem } from './movement';
import { pathProblem, paths } from './path';
import { createRandom } from './random';
import {
  advanceSquid,
  engagedSquids,
  mustAttackMoves,
  squidMoveProblem,
  squidMoves,
  squidNatureChoice,
  squidsOf,
} from './squid';
import type {
  Action,
  ActionResult,
  Creature,
  DiveFace,
  DivePiece,
  DiveReach,
  GameState,
  RejectReason,
  TurnPhase,
} from './types';

type DivePhase = Extract<TurnPhase, { step: 'dive' }>;
type DiveMove = Extract<Action, { type: 'diveMove' }>;
type DiveSwitch = Extract<Action, { type: 'diveSwitch' }>;

/** 第一顆骰 6 面：三種生物、海豚、空船、海星 */
export const DIVE_FACES: readonly DiveFace[] = [
  'serpent',
  'shark',
  'whale',
  'dolphin',
  'boat',
  'starfish',
];
/** 第二顆骰 6 面：1、1、2、2、3、D */
export const DIVE_REACHES: readonly DiveReach[] = [1, 1, 2, 2, 3, 'dive'];

const CREATURES: readonly Creature[] = ['serpent', 'shark', 'whale'];

/** 自然模式（D10）：生物面和海星由電腦動；海豚面和空船面是玩家的工具，仍由擲骰的玩家決定 */
const natureDecides = (state: GameState, face: DiveFace): boolean =>
  state.settings.creatures === 'nature' && face !== 'dolphin' && face !== 'boat';

const reachOf = (reach: DiveReach): Reach => reach;

/** 這個點數現在有哪些棋子能動（D2：船只能是空船；D11：沒有就什麼都不發生） */
export function divePieces(state: GameState, face: DiveFace): DivePiece[] {
  // 海星是「任選」：烏賊也是海裡的生物，場上有烏賊就能選（使用者 12-21 回報，推翻 S8）
  const squid: DivePiece['kind'][] = squidsOf(state).length > 0 ? ['squid'] : [];
  const kinds: DivePiece['kind'][] =
    face === 'starfish'
      ? state.settings.creatures === 'nature'
        ? [...CREATURES, ...squid]
        : [...CREATURES, ...squid, 'dolphin', 'boat']
      : face === 'whale'
        ? ['whale', ...squid]
        : [face];
  return kinds.flatMap((kind): DivePiece[] => {
    if (kind === 'dolphin') return dolphinsOf(state).map(({ id }) => ({ kind, id }));
    if (kind === 'boat') {
      return state.boats
        .filter((b) => crewOf(state, b.id).length === 0)
        .map(({ id }) => ({ kind, id }));
    }
    return piecesOf(state, kind).map(({ id }) => ({ kind, id }));
  });
}

/** 生物或烏賊的棋子清單 */
const piecesOf = (state: GameState, kind: Creature | 'squid') =>
  kind === 'squid' ? squidsOf(state) : state[`${kind}s`];

export function rollDive(state: GameState, phase: TurnPhase): ActionResult {
  const { player, movesLeft, spent } = phase;
  const random = createRandom.resume(state.rng);
  const face = DIVE_FACES[random.int(DIVE_FACES.length)]!;
  const reach = DIVE_REACHES[random.int(DIVE_REACHES.length)]!;
  const effects = createEffects(state, spent);
  effects.patch({ rng: random.state() });
  effects.events.push({ type: 'diveRolled', cause: 'die', player, face, reach });
  // 沒有能動的棋子就略過（和生物骰一樣）
  if (divePieces(state, face).length === 0) return endTurn(effects, player);
  return {
    ok: true,
    state: {
      ...effects.state(),
      phase: { kind: 'turn', player, step: 'dive', face, reach, movesLeft, spent },
    },
    events: effects.events,
  };
}

const positionOf = (state: GameState, { kind, id }: DivePiece): CellKey | undefined =>
  kind === 'dolphin'
    ? dolphinsOf(state).find((d) => d.id === id)?.cell
    : kind === 'boat'
      ? state.boats.find((b) => b.id === id)?.cell
      : piecesOf(state, kind).find((p) => p.id === id)?.cell;

const isSea = (state: GameState) => (cell: CellKey) => seaProblem(state, cell) === null;

/** 空船不能疊在另一艘船上 */
const otherBoat = (state: GameState, id: number) => (cell: CellKey) =>
  state.boats.some((boat) => boat.id !== id && boat.cell === cell);

/** 海豚或空船走得到的終點，每個終點留最短的一條路 */
function routesFor(state: GameState, piece: DivePiece, reach: Reach) {
  const from = positionOf(state, piece)!;
  if (reach === 'dive') {
    return diveCells(state)
      .filter((cell) => cell !== from)
      .map((cell) => [cell]);
  }
  const free = (cell: CellKey) =>
    isSea(state)(cell) && (piece.kind !== 'boat' || !otherBoat(state, piece.id)(cell));
  const shortest = new Map<CellKey, CellKey[]>();
  for (const path of paths(from, free, () => false, reach)) {
    const end = path.at(-1)!;
    if (end === from) continue;
    const known = shortest.get(end);
    if (!known || path.length < known.length) shortest.set(end, path);
  }
  return [...shortest.values()];
}

/** 海豚停下的格子上，沒受保護的泳者（它自己離開的那位不算） */
const candidatesAt = (state: GameState, cell: CellKey): number[] => exposedSwimmersAt(state, cell);

/**
 * SQ-10：鯨魚面（只能動鯨魚或烏賊）而且有烏賊非攻擊不可時，只准它去攻擊（不能跳過、不能改動鯨魚）。
 * 海星是「任選」，不在此列（使用者 12-25）：可以動任何棋子；只有選到非攻擊不可的烏賊時，那隻烏賊才必須攻擊
 */
function forcedSquidMoves(state: GameState, phase: DivePhase) {
  if (natureDecides(state, phase.face) || phase.face !== 'whale') return null;
  if (!divePieces(state, phase.face).some((p) => p.kind === 'squid')) return null;
  return mustAttackMoves(state, reachOf(phase.reach));
}

/** 烏賊非攻擊不可時，這個動作會不會躲掉攻擊 */
export function diveForcedProblem(
  state: GameState,
  phase: DivePhase,
  action: Action,
): RejectReason | null {
  const forced = forcedSquidMoves(state, phase);
  if (!forced) return starfishSquidProblem(state, phase, action);
  if (action.type === 'skipDive' || action.type === 'diveSwitch') return 'squid-must-attack';
  if (action.type !== 'diveMove') return null;
  const ok =
    action.piece.kind === 'squid' &&
    forced.some(
      (move) =>
        move.creature === action.piece.id &&
        move.path.length === action.path.length &&
        move.path.every((cell, i) => cell === action.path[i]),
    );
  return ok ? null : 'squid-must-attack';
}

/** 海星選到非攻擊不可的烏賊：那隻烏賊只能攻擊（原地或走到別處有東西可吃的格子） */
function starfishSquidProblem(
  state: GameState,
  phase: DivePhase,
  action: Action,
): RejectReason | null {
  if (phase.face !== 'starfish' || action.type !== 'diveMove' || action.piece.kind !== 'squid') {
    return null;
  }
  const id = action.piece.id;
  if (!engagedSquids(state).includes(id)) return null;
  const ok = (mustAttackMoves(state, reachOf(phase.reach)) ?? []).some(
    (move) =>
      move.creature === id &&
      move.path.length === action.path.length &&
      move.path.every((cell, i) => cell === action.path[i]),
  );
  return ok ? null : 'squid-must-attack';
}

export function diveActions(state: GameState, phase: DivePhase): Action[] {
  const { player, face, reach } = phase;
  if (natureDecides(state, face)) return [{ type: 'diveRandom', player }];
  const forced = forcedSquidMoves(state, phase);
  if (forced) {
    return forced.map(({ creature, path }): Action => ({
      type: 'diveMove',
      player,
      piece: { kind: 'squid', id: creature },
      path,
    }));
  }
  const moves: Action[] = [];
  const dolphinsHere = new Set<number>();
  for (const piece of divePieces(state, face)) {
    if (piece.kind === 'dolphin') dolphinsHere.add(piece.id);
    if (piece.kind === 'squid') {
      for (const move of squidMoves(state, reachOf(reach))) {
        if (move.creature !== piece.id) continue;
        const action: Action = { type: 'diveMove', player, piece, path: move.path };
        if (starfishSquidProblem(state, phase, action) === null) moves.push(action);
      }
      continue;
    }
    if (piece.kind === 'serpent' || piece.kind === 'shark' || piece.kind === 'whale') {
      for (const move of creatureMoves(state, piece.kind, reachOf(reach))) {
        if (move.creature === piece.id) {
          moves.push({ type: 'diveMove', player, piece, path: move.path });
        }
      }
      continue;
    }
    for (const path of routesFor(state, piece, reachOf(reach))) {
      const waiting = piece.kind === 'dolphin' ? candidatesAt(state, path.at(-1)!) : [];
      if (waiting.length > 1) {
        for (const protect of waiting)
          moves.push({ type: 'diveMove', player, piece, path, protect });
      } else {
        moves.push({ type: 'diveMove', player, piece, path });
      }
    }
  }
  // 海豚面：同格有別的泳者，可以不動，改讓海豚保護另一位
  const switches = [...dolphinsHere].flatMap((id): Action[] => {
    const dolphin = dolphinsOf(state).find((d) => d.id === id)!;
    if (protectedOf(state, dolphin) === undefined) return [];
    return candidatesAt(state, dolphin.cell).map((swimmer): Action => ({
      type: 'diveSwitch',
      player,
      dolphin: id,
      swimmer,
    }));
  });
  return [{ type: 'skipDive', player }, ...moves, ...switches];
}

function moveProblem(state: GameState, phase: DivePhase, action: DiveMove): RejectReason | null {
  const { piece, path, protect } = action;
  if (!divePieces(state, phase.face).some((p) => p.kind === piece.kind && p.id === piece.id)) {
    return 'bad-dive-piece';
  }
  const from = positionOf(state, piece)!;
  const reach = reachOf(phase.reach);
  if (piece.kind === 'squid') {
    return protect === undefined
      ? squidMoveProblem(state, piece.id, path, reach)
      : 'bad-protection';
  }
  const creature = piece.kind === 'serpent' || piece.kind === 'shark' || piece.kind === 'whale';
  if (!Array.isArray(path) || path.length < 1) return 'bad-path';
  const end = path.at(-1)!;
  if (reach === 'dive') {
    if (path.length !== 1) return 'bad-path';
    const problem = seaProblem(state, end);
    if (problem) return problem;
    if (!diveCells(state).includes(end)) return 'space-blocked';
    if (end === from) return 'same-cell';
  } else {
    const blocked = piece.kind === 'boat' ? otherBoat(state, piece.id) : () => false;
    const stops = creature ? stopsAt(state, piece.kind as Creature) : () => false;
    const problem = pathProblem(state, from, path, blocked, stops, reach);
    if (problem) return problem;
    if (!creature && end === from) return 'same-cell';
  }
  if (piece.kind === 'dolphin') {
    const waiting = candidatesAt(state, end);
    if (
      waiting.length > 1
        ? protect === undefined || !waiting.includes(protect)
        : protect !== undefined
    ) {
      return 'bad-protection';
    }
  } else if (protect !== undefined) {
    return 'bad-protection';
  }
  return null;
}

/** 海豚游到新的格子：離開的那位失去保護（D7），到的那格沒受保護的泳者由玩家選一位保護 */
function swimDolphin(
  effects: Effects,
  id: number,
  path: readonly CellKey[],
  protect?: number,
  plunge = false,
) {
  const first = dolphinsOf(effects.state()).find((d) => d.id === id)!;
  const left = first.cell;
  for (const cell of path) {
    const from = dolphinsOf(effects.state()).find((d) => d.id === id)!.cell;
    effects.patch(withDolphin(effects.state(), id, { cell }));
    effects.events.push({
      type: 'dolphinMoved',
      cause: 'die',
      id,
      from,
      to: cell,
      ...(plunge ? { plunge: true as const } : {}),
    });
  }
  const end = path.at(-1)!;
  effects.patch(clearProtection(effects.state(), id));
  // D7：被別人移走，原本保護的泳者和攻擊泳者的生物同格就被吃掉
  effects.bite(left, false);
  const waiting = candidatesAt(effects.state(), end);
  const chosen = protect ?? (waiting.length === 1 ? waiting[0] : undefined);
  if (chosen !== undefined) effects.protect(chosen, end, 'die', id);
}

export function diveMove(state: GameState, phase: DivePhase, action: DiveMove): ActionResult {
  if (natureDecides(state, phase.face)) return { ok: false, reason: 'wrong-creature-mode' };
  const problem = moveProblem(state, phase, action);
  if (problem) return { ok: false, reason: problem };
  const { piece, path, protect } = action;
  const effects = createEffects(state, phase.spent);
  if (piece.kind === 'dolphin') {
    swimDolphin(effects, piece.id, path, protect, phase.reach === 'dive');
    return endTurn(effects, phase.player);
  }
  if (piece.kind === 'boat') {
    for (const cell of path) {
      const from = effects.state().boats.find((b) => b.id === piece.id)!.cell;
      effects.sail(piece.id, cell);
      effects.events.push({
        type: 'boatMoved',
        cause: 'die',
        player: phase.player,
        boatId: piece.id,
        from,
        to: cell,
      });
    }
    return endTurn(effects, phase.player);
  }
  if (piece.kind === 'squid') {
    const plunge = phase.reach === 'dive' && path.length > 0;
    return advanceSquid(effects, phase, piece.id, path, 'nextTurn', { plunge });
  }
  return advance(effects, phase, piece.kind, piece.id, path, phase.reach === 'dive');
}

export function diveSwitch(state: GameState, phase: DivePhase, action: DiveSwitch): ActionResult {
  if (natureDecides(state, phase.face)) return { ok: false, reason: 'wrong-creature-mode' };
  const { dolphin: id, swimmer } = action;
  const piece = dolphinsOf(state).find((d) => d.id === id);
  const allowed = divePieces(state, phase.face).some((p) => p.kind === 'dolphin' && p.id === id);
  if (!piece || !allowed) return { ok: false, reason: 'bad-dive-piece' };
  if (protectedOf(state, piece) === undefined) return { ok: false, reason: 'no-dolphin' };
  if (!candidatesAt(state, piece.cell).includes(swimmer))
    return { ok: false, reason: 'bad-protection' };
  const effects = createEffects(state, phase.spent);
  effects.protect(swimmer, piece.cell, 'die', id);
  // 原本被保護的那位現在沒人罩了
  effects.bite(piece.cell, false);
  return endTurn(effects, phase.player);
}

export function skipDive(state: GameState, phase: DivePhase): ActionResult {
  if (natureDecides(state, phase.face)) return { ok: false, reason: 'wrong-creature-mode' };
  const effects = createEffects(state, phase.spent);
  effects.events.push({ type: 'creatureSkipped', cause: 'player', player: phase.player });
  return endTurn(effects, phase.player);
}

/** 自然模式：電腦動生物（海星時先在有的生物裡挑一種），可以選擇不動 */
export function diveRandom(state: GameState, phase: DivePhase): ActionResult {
  if (!natureDecides(state, phase.face)) return { ok: false, reason: 'wrong-creature-mode' };
  const random = createRandom.resume(state.rng);
  const kinds = [
    ...new Set(divePieces(state, phase.face).map((p) => p.kind as Creature | 'squid')),
  ];
  const kind = kinds[random.int(kinds.length)]!;
  const effects = createEffects(state, phase.spent);
  if (kind === 'squid') {
    const choice = squidNatureChoice(state, random, reachOf(phase.reach));
    effects.patch({ rng: random.state() });
    if (choice) {
      const plunge = phase.reach === 'dive' && choice.path.length > 0;
      return advanceSquid(effects, phase, choice.creature, choice.path, 'nextTurn', { plunge });
    }
    effects.events.push({ type: 'creatureSkipped', cause: 'die', player: phase.player });
    return endTurn(effects, phase.player);
  }
  const choice = natureChoice(state, kind, random, reachOf(phase.reach));
  effects.patch({ rng: random.state() });
  if (choice) {
    return advance(effects, phase, kind, choice.creature, choice.path, phase.reach === 'dive');
  }
  effects.events.push({ type: 'creatureSkipped', cause: 'die', player: phase.player });
  return endTurn(effects, phase.player);
}
