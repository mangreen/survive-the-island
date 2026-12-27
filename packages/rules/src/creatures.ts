/** 生物骰、生物移動、防禦和回合交接（CREA-1～7、DEF-1～3）。 */
import { CELLS, hexKey, type CellKey } from './board';
import { exposedSwimmersAt } from './dolphins';
import { createEffects, crewOf, type Effects } from './effects';
import { targetProblem } from './hand';
import { seaProblem } from './movement';
import { leaders } from './nature';
import { pathProblem, paths } from './path';
import { createRandom, type Random } from './random';
import { moveStart, turnStart } from './turn';
import type {
  Action,
  ActionResult,
  Creature,
  ForcedRoll,
  GameState,
  Phase,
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

/** 這格上會被海蛇和鯊魚攻擊的泳者（受海豚保護的不算） */
const swimmersAt = (state: GameState, cell: CellKey) =>
  exposedSwimmersAt(state, cell).map((id) => state.explorers[id]!);

/** 這格上載人的船裡的乘客 */
const passengersAt = (state: GameState, cell: CellKey) =>
  state.boats.filter((boat) => boat.cell === cell).flatMap((boat) => crewOf(state, boat.id));

/** 這種生物走進這格會攻擊到的人物 */
function targets(state: GameState, creature: Creature, cell: CellKey) {
  if (creature === 'shark') return swimmersAt(state, cell);
  if (creature === 'whale') return passengersAt(state, cell);
  return [...swimmersAt(state, cell), ...passengersAt(state, cell)];
}

/** 鯨魚走進有巨型烏賊的格子也要停下，並把烏賊趕走（擴充規則書） */
const squidHere = (state: GameState, cell: CellKey) =>
  (state.squids ?? []).some((piece) => piece.cell === cell);

/** CREA-3～5：有目標的格子，進去就停下 */
export const stopsAt = (state: GameState, creature: Creature) => (cell: CellKey) =>
  targets(state, creature, cell).length > 0 || (creature === 'whale' && squidHere(state, cell));

/** 潛水（D）能去的格子：空海格＝沒有人物、船，也沒有任何海洋生物（HAND-4，12-27 統一） */
export const diveCells = (state: GameState): CellKey[] =>
  CELLS.map(hexKey).filter((cell) => targetProblem(state, cell) === null);

/** 回合結束，換下一位（END-4：場上沒人也繼續輪） */
export function endTurn(effects: Effects, current: PlayerId): ActionResult {
  const state = effects.state();
  const player = (current + 1) % state.settings.playerCount;
  effects.events.push({ type: 'turnStarted', cause: 'turn', player });
  return {
    ok: true,
    state: { ...state, turnCount: state.turnCount + 1, phase: turnStart(state, player) },
    events: effects.events,
  };
}

/** 一個動作能走幾格：數字，或潛水（D） */
export type Reach = number | 'dive';

export function rollDie(state: GameState, phase: TurnPhase, force?: ForcedRoll): ActionResult {
  const { player, movesLeft, spent } = phase;
  const random = createRandom.resume(state.rng);
  const rolled = FACES[random.int(FACES.length)]!;
  const die = force?.die ?? rolled;
  const effects = createEffects(state, spent);
  effects.patch({ rng: random.state() });
  effects.events.push({ type: 'dieRolled', cause: 'die', player, die });
  // CREA-1：場上沒有這種生物就略過（鯨魚面也能動巨型烏賊，所以有烏賊就不算沒有）
  const squids = die === 'whale' ? (state.squids ?? []).length : 0;
  if (state[`${die}s`].length + squids === 0) return endTurn(effects, player);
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
  if (creature === 'whale' && squidHere(state, cell)) {
    // 鯨魚遇到巨型烏賊：烏賊離場（同格有載人的船時，船照常被撞毀）
    const squids = state.squids ?? [];
    for (const squid of squids.filter((s) => s.cell === cell)) {
      effects.events.push({ type: 'squidRemoved', cause: 'whale', id: squid.id, cell });
    }
    effects.patch({ squids: squids.filter((s) => s.cell !== cell) });
  }
  const boat = state.boats.find((b) => b.cell === cell);
  // CREA-3、CREA-6：空船留下。鯨魚撞出來的泳者還能對同格的鯊魚防禦（Q15）
  if (boat && crewOf(state, boat.id).length > 0) {
    effects.wreck(boat, creature, creature === 'whale');
  }
  // 海豚：撞毀的船落水的人比海豚多時，要等選完誰受保護才咬
  if (creature === 'serpent' && !effects.state().pendingProtect) {
    for (const { id } of swimmersAt(effects.state(), cell)) effects.lose(id, 'serpent', cell);
  }
}

/** DEF-3：能防禦的人（含當回合玩家，Q13），從當回合玩家起依回合順序排（Q14） */
export function defenders(
  state: GameState,
  current: PlayerId,
  creature: Creature,
  cell: CellKey,
): PlayerId[] {
  if (creature === 'serpent') return [];
  const owners = new Set(targets(state, creature, cell).map((explorer) => explorer.owner));
  const count = state.settings.playerCount;
  return Array.from({ length: count }, (_, i) => (current + i) % count).filter((p) =>
    owners.has(p),
  );
}

export type TurnInfo = Pick<TurnPhase, 'player' | 'movesLeft' | 'spent'>;

/** DEF-3：有人要被攻擊就回傳等待回應的階段，沒有人能回應時回傳 null */
export function defensePhase(
  state: GameState,
  { player, movesLeft, spent }: TurnInfo,
  die: Creature,
  creature: number,
  cell: CellKey,
  resume: DefendPhase['resume'],
): DefendPhase | null {
  const ask = defenders(state, player, die, cell);
  if (ask.length === 0) return null;
  return {
    kind: 'turn',
    player,
    step: 'defend',
    die,
    creature,
    cell,
    ask,
    resume,
    movesLeft,
    spent,
  };
}

/**
 * 一次攻擊生效或被擋下之後：同格還有鯊魚威脅泳者（撞船落水、或鯊魚不只一隻）
 * 就再問一輪，否則回到原本的流程。
 */
export function afterAttack(
  effects: Effects,
  turn: TurnInfo,
  cell: CellKey,
  resume: DefendPhase['resume'],
): ActionResult {
  const state = effects.state();
  const shark = state.sharks.find((piece) => piece.cell === cell);
  const asking = shark && defensePhase(state, turn, 'shark', shark.id, cell, resume);
  if (!asking && resume === 'nextTurn') return endTurn(effects, turn.player);
  const { player, movesLeft, spent } = turn;
  // 打手牌（鯨魚潛行板塊）造成的攻擊，結算完回到移動步驟
  const next: Phase =
    asking ??
    (resume === 'move'
      ? moveStart(state, player)
      : { kind: 'turn', player, step: 'roll', movesLeft, spent });
  return { ok: true, state: { ...state, phase: next }, events: effects.events };
}

/** 自然模式有得攻擊時，攻擊的百分比 */
const ATTACK_PERCENT = 60;

/**
 * ROOM-4：回傳電腦要走的路，null 表示不動。一種走法用「起點＋停止點」區分
 * （Q11，所以疊在同一格的同種生物算同一種），路取最短的一條；只用公開資訊決定。
 */
export function natureChoice(
  state: GameState,
  die: Creature,
  random: Random,
  reach: Reach = MAX_STEPS[die],
) {
  const outcomes = new Map<string, ReturnType<typeof creatureMoves>[number]>();
  for (const move of creatureMoves(state, die, reach)) {
    const end = move.path.at(-1)!;
    // 繞回原地等於不動
    if (end === move.start) continue;
    const key = `${move.start}>${end}`;
    const known = outcomes.get(key);
    if (!known || move.path.length < known.path.length) outcomes.set(key, move);
  }
  const all = [...outcomes.values()];
  const prey = (move: (typeof all)[number]) => targets(state, die, move.path.at(-1)!);
  const attacks = all.filter((move) => prey(move).length > 0);
  const pick = <T>(pool: readonly T[]): T => pool[random.int(pool.length)]!;

  if (attacks.length > 0 && random.int(100) < ATTACK_PERCENT) {
    const ahead = new Set(leaders(state));
    const onLeaders = attacks.filter((move) => prey(move).some((e) => ahead.has(e.owner)));
    return pick(onLeaders.length > 0 ? onLeaders : attacks);
  }
  return pick([null, ...all.filter((move) => prey(move).length === 0)]);
}

/** 照路徑移動生物；停在有目標的格子時，先問能防禦的人 */
export function advance(
  effects: Effects,
  phase: TurnInfo,
  die: Creature,
  id: number,
  path: readonly CellKey[],
  plunge = false,
): ActionResult {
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
      ...(plunge ? { plunge: true as const } : {}),
    });
  }

  const cell = path.at(-1)!;
  const asking = defensePhase(effects.state(), phase, die, id, cell, 'nextTurn');
  if (asking) {
    return { ok: true, state: { ...effects.state(), phase: asking }, events: effects.events };
  }
  if (stopsAt(effects.state(), die)(cell)) attack(effects, die, cell);
  return afterAttack(effects, phase, cell, 'nextTurn');
}

const wrongMode: ActionResult = { ok: false, reason: 'wrong-creature-mode' };

export function moveCreature(
  state: GameState,
  phase: CreaturePhase,
  action: MoveCreature,
): ActionResult {
  if (state.settings.creatures !== 'player') return wrongMode;
  const problem = creatureProblem(state, phase, action);
  if (problem) return { ok: false, reason: problem };
  return advance(createEffects(state, phase.spent), phase, phase.die, action.creature, action.path);
}

export function skipCreature(state: GameState, { player, spent }: TurnPhase): ActionResult {
  if (state.settings.creatures !== 'player') return wrongMode;
  const effects = createEffects(state, spent);
  effects.events.push({ type: 'creatureSkipped', cause: 'player', player });
  return endTurn(effects, player);
}

export function creatureRandom(state: GameState, phase: CreaturePhase): ActionResult {
  if (state.settings.creatures !== 'nature') return wrongMode;
  const random = createRandom.resume(state.rng);
  const choice = natureChoice(state, phase.die, random);
  const effects = createEffects(state, phase.spent);
  effects.patch({ rng: random.state() });
  if (choice) return advance(effects, phase, phase.die, choice.creature, choice.path);
  effects.events.push({ type: 'creatureSkipped', cause: 'die', player: phase.player });
  return endTurn(effects, phase.player);
}

const defenseTile = ({ die }: DefendPhase) => (die === 'serpent' ? undefined : DEFENSE[die]);

/** DEF-1、DEF-2：生物離場，被攻擊的人和船都留下；第一個使用的人生效 */
export function defend(state: GameState, phase: DefendPhase): ActionResult {
  const { die, creature: id, cell, spent } = phase;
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
  return afterAttack(effects, phase, cell, phase.resume);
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
  return afterAttack(effects, phase, phase.cell, phase.resume);
}

/** 擲到的生物所有合法的走法 */
export function creatureMoves(state: GameState, die: Creature, reach: Reach = MAX_STEPS[die]) {
  const isSea = (cell: CellKey) => seaProblem(state, cell) === null;
  return state[`${die}s`].flatMap(({ id, cell }) => {
    // 潛水（D）：直接到任一個空海格
    const routes =
      reach === 'dive'
        ? diveCells(state)
            .filter((to) => to !== cell)
            .map((to) => [to])
        : paths(cell, isSea, stopsAt(state, die), reach);
    return routes.map((path) => ({ creature: id, start: cell, path }));
  });
}

export function creatureActions(state: GameState, { player, die }: CreaturePhase): Action[] {
  if (state.settings.creatures === 'nature') return [{ type: 'creatureRandom', player }];
  const moves = creatureMoves(state, die).map(({ creature, path }): Action => ({
    type: 'moveCreature',
    player,
    creature,
    path,
  }));
  return [{ type: 'skipCreature', player }, ...moves];
}

export function defendActions(state: GameState, phase: DefendPhase): Action[] {
  const player = phase.ask[0]!;
  const tile = defenseTile(phase);
  const holds = tile !== undefined && state.hands[player]!.includes(tile);
  const decline: Action = { type: 'declineDefense', player };
  return holds ? [{ type: 'defend', player }, decline] : [decline];
}
