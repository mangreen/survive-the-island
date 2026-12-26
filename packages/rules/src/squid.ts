/**
 * 巨型烏賊（擴充規則書「The Giant Squid」，ADR-0011 S1–S8）。
 *
 * 烏賊是獨立的棋子（`state.squids`），不併進 `Creature`：翻出鯨魚板塊時一起放上場（「加入」），
 * 或取代鯨魚（「取代」）。鯨魚骰面、鯨魚潛行板塊、潛水骰的鯨魚面都能改動烏賊；
 * 鯨魚防禦板塊也能防禦烏賊（S4）。
 */
import { CELLS, hexKey, neighbors, type CellKey } from './board';
import { createEffects, crewOf, type Effects } from './effects';
import { diveCells, endTurn, type DefendPhase, type Reach, type TurnInfo } from './creatures';
import { targetProblem, useTile } from './hand';
import { seaProblem } from './movement';
import { leaders } from './nature';
import { pathProblem, paths } from './path';
import { createRandom, type Random } from './random';
import { ruleOptions } from './rules';
import { moveStart } from './turn';
import type {
  Action,
  ActionResult,
  GameState,
  Phase,
  Piece,
  RejectReason,
  Resume,
  TurnPhase,
} from './types';

/** 烏賊標記一共 5 個，和鯨魚板塊的片數一樣（ADR-0011 D1） */
export const SQUID_TOKENS = 5;
/** 擲骰移動烏賊最多走幾格（和鯨魚一樣） */
export const SQUID_STEPS = 3;
/** 電腦（自然模式）有得吃的時候，去吃的百分比 */
const EAT_PERCENT = 60;

type SquidDefend = DefendPhase;
type SquidEatPhase = Extract<TurnPhase, { step: 'squidEat' }>;
type MoveCreature = Extract<Action, { type: 'moveCreature' }>;
type CreaturePhase = Extract<TurnPhase, { step: 'creature' }>;
type PlaySquidDive = Extract<Action, { type: 'playDive' }>;
type PlaceSquid = Extract<Action, { type: 'placeSquid' }>;
type SquidEat = Extract<Action, { type: 'squidEat' }>;

export const squidsOf = (state: GameState): readonly Piece[] => state.squids ?? [];

const whalesIn = (state: GameState, cell: CellKey): Piece[] =>
  state.whales.filter((piece) => piece.cell === cell);

/** 相鄰陸地板塊上的人物（烏賊吃得到） */
function onLand(state: GameState, cell: CellKey): number[] {
  const around = new Set(neighbors(cell).filter((next) => Object.hasOwn(state.tiles, next)));
  return state.explorers
    .filter(({ at }) => at.kind === 'tile' && around.has(at.cell))
    .map(({ id }) => id);
}

/** 同格載人的船上的人物 */
const onBoats = (state: GameState, cell: CellKey): number[] =>
  state.boats
    .filter((boat) => boat.cell === cell)
    .flatMap((boat) => crewOf(state, boat.id).map(({ id }) => id));

/** 烏賊停在這格能吃的人物：相鄰陸地上的，或同格船上的（S5：兩處擇一個人） */
export const victimsAt = (state: GameState, cell: CellKey): number[] => [
  ...onLand(state, cell),
  ...onBoats(state, cell),
];

/** 烏賊在這格會發動什麼（有人可吃，或有鯨魚可以趕走） */
const hasPrey = (state: GameState, cell: CellKey): boolean =>
  victimsAt(state, cell).length > 0 || whalesIn(state, cell).length > 0;

/** S6：進到有人的船、有鯨魚、或相鄰有人的陸地的格子就停下 */
export const squidStops = (state: GameState) => (cell: CellKey) => hasPrey(state, cell);

const isSea = (state: GameState) => (cell: CellKey) => seaProblem(state, cell) === null;

/** 放上場的位置：相鄰陸地、沒有人物也沒有船的海格（S1；其他生物可以同格） */
/** 這格有沒有任何海洋生物（海蛇、鯊魚、鯨魚、海豚、烏賊） */
const creatureAt = (state: GameState, cell: CellKey): boolean =>
  [state.serpents, state.sharks, state.whales, state.dolphins ?? [], state.squids ?? []].some(
    (pieces) => pieces.some((piece) => piece.cell === cell),
  );

/**
 * 放烏賊的格子（S1，使用者 12-20 裁定）：相鄰陸地、而且是「空」海格——
 * 沒有泳者、船，也沒有別的海洋生物（鯨魚剛放在剛沉沒的那格，所以也不能放在那裡）
 */
export function placeCells(state: GameState): CellKey[] {
  return CELLS.map(hexKey).filter(
    (cell) =>
      targetProblem(state, cell) === null &&
      !creatureAt(state, cell) &&
      neighbors(cell).some((next) => Object.hasOwn(state.tiles, next)),
  );
}

/** 烏賊停下後接下去：和防禦、吃人共用 */
function resumeTo(effects: Effects, turn: TurnInfo, resume: Resume): ActionResult {
  if (resume === 'nextTurn') return endTurn(effects, turn.player);
  const state = effects.state();
  const phase: Phase =
    resume === 'move'
      ? moveStart(state, turn.player)
      : {
          kind: 'turn',
          player: turn.player,
          step: 'roll',
          movesLeft: turn.movesLeft,
          spent: turn.spent,
        };
  return { ok: true, state: { ...state, phase }, events: effects.events };
}

/** 被烏賊吃掉的人物 */
function eat(effects: Effects, explorer: number, squid: number) {
  const state = effects.state();
  const { at } = state.explorers[explorer]!;
  const cell =
    at.kind === 'tile'
      ? at.cell
      : at.kind === 'boat'
        ? state.boats.find((b) => b.id === at.boat)!.cell
        : '';
  effects.lose(explorer, 'squid', cell, squid);
}

/** 自然模式：電腦挑被吃的人，較常挑領先者的人物（比照鯊魚，S5） */
function natureVictim(state: GameState, candidates: readonly number[], random: Random): number {
  const ahead = new Set(leaders(state));
  const onLeaders = candidates.filter((id) => ahead.has(state.explorers[id]!.owner));
  const pool = onLeaders.length > 0 && random.int(100) < EAT_PERCENT ? onLeaders : candidates;
  return pool[random.int(pool.length)]!;
}

/** 烏賊遇到鯨魚：鯨魚離場 */
function banishWhales(effects: Effects, cell: CellKey) {
  const state = effects.state();
  const gone = whalesIn(state, cell);
  if (gone.length === 0) return;
  effects.patch({ whales: state.whales.filter((piece) => piece.cell !== cell) });
  for (const { id } of gone) {
    effects.events.push({
      type: 'creatureRemoved',
      cause: 'squid',
      creature: 'whale',
      id,
      cell,
    });
  }
}

/** 防禦也問完了之後的結算：趕走鯨魚，吃掉選定的那個人物（沒有人可吃就只趕鯨魚），再接下去 */
function resolveStrike(
  effects: Effects,
  turn: TurnInfo,
  squid: number,
  cell: CellKey,
  resume: Resume,
  victim: number | undefined,
  placed: boolean,
): ActionResult {
  if (!placed) banishWhales(effects, cell);
  if (victim !== undefined) eat(effects, victim, squid);
  return resumeTo(effects, turn, resume);
}

/** 受害者定了：只問這位人物的主人要不要用鯨魚防禦（12-22 使用者：不問不相干的人） */
function askDefense(
  effects: Effects,
  turn: TurnInfo,
  squid: number,
  cell: CellKey,
  resume: Resume,
  victim: number,
  placed: boolean,
): ActionResult {
  const state = effects.state();
  const { player, movesLeft, spent } = turn;
  const phase: SquidDefend = {
    kind: 'turn',
    player,
    step: 'defend',
    die: 'whale',
    creature: squid,
    cell,
    ask: [state.explorers[victim]!.owner],
    resume,
    squid: true,
    victim,
    movesLeft,
    spent,
    ...(placed && { placed: true as const }),
  };
  return { ok: true, state: { ...state, phase }, events: effects.events };
}

/**
 * 烏賊要發動攻擊：先決定吃誰（只有一個可吃就是他；自然模式電腦挑；否則由移動烏賊的人挑，S5），
 * 再問被選中的人物的主人要不要用鯨魚防禦板塊（S4）。用了：烏賊離場、攻擊取消；不用才結算。
 */
export function strike(
  effects: Effects,
  turn: TurnInfo,
  squid: number,
  cell: CellKey,
  resume: Resume,
  placed = false,
): ActionResult {
  const candidates = victimsAt(effects.state(), cell);
  if (candidates.length === 0)
    return resolveStrike(effects, turn, squid, cell, resume, undefined, placed);
  // SQ-4（使用者 12-25：先打飛鯨魚，才進行吃人的選擇）：烏賊一到就趕走同格的鯨魚，
  // 之後才挑被吃的人、問防禦；這樣打飛的演出在任何詢問之前
  if (!placed) banishWhales(effects, cell);
  const state = effects.state();
  if (candidates.length === 1) {
    return askDefense(effects, turn, squid, cell, resume, candidates[0]!, placed);
  }
  if (state.settings.creatures === 'nature') {
    const random = createRandom.resume(state.rng);
    const victim = natureVictim(state, candidates, random);
    effects.patch({ rng: random.state() });
    return askDefense(effects, turn, squid, cell, resume, victim, placed);
  }
  const { player, movesLeft, spent } = turn;
  return {
    ok: true,
    state: {
      ...state,
      phase: {
        kind: 'turn',
        player,
        step: 'squidEat',
        squid,
        cell,
        candidates,
        resume,
        movesLeft,
        spent,
        ...(placed && { placed: true as const }),
      },
    },
    events: effects.events,
  };
}

/** 防禦板塊擋下烏賊 */
export function defendSquid(state: GameState, phase: SquidDefend): ActionResult {
  const responder = phase.ask[0]!;
  const index = state.hands[responder]!.indexOf('whaleDefense');
  if (index < 0) return { ok: false, reason: 'tile-not-in-hand' };
  const effects = createEffects(state, phase.spent);
  effects.patch({
    hands: state.hands.map((cards, i) =>
      i === responder ? cards.filter((_, card) => card !== index) : cards,
    ),
    squids: squidsOf(state).filter((piece) => piece.id !== phase.creature),
  });
  effects.events.push(
    { type: 'tilePlayed', cause: 'tile', player: responder, tile: 'whaleDefense' },
    { type: 'squidRemoved', cause: 'defense', id: phase.creature, cell: phase.cell },
  );
  return resumeTo(effects, phase, phase.resume);
}

export function declineSquid(state: GameState, phase: SquidDefend): ActionResult {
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
  return resolveStrike(
    effects,
    phase,
    phase.creature,
    phase.cell,
    phase.resume,
    phase.victim,
    phase.placed === true,
  );
}

/** S5：移動烏賊（或翻板）的人挑被吃的人物；挑完才問那位人物的主人要不要防禦 */
export function squidEat(state: GameState, phase: SquidEatPhase, action: SquidEat): ActionResult {
  if (!phase.candidates.includes(action.explorer)) return { ok: false, reason: 'bad-squid-victim' };
  const effects = createEffects(state, phase.spent);
  return askDefense(
    effects,
    phase,
    phase.squid,
    phase.cell,
    phase.resume,
    action.explorer,
    phase.placed === true,
  );
}

export function squidEatActions(phase: SquidEatPhase): Action[] {
  return phase.candidates.map((explorer): Action => ({
    type: 'squidEat',
    player: phase.player,
    explorer,
  }));
}

/** 烏賊移動：逐格走，停下後結算攻擊（S6：原地不動也算移動） */
export function advanceSquid(
  effects: Effects,
  turn: TurnInfo,
  id: number,
  path: readonly CellKey[],
  resume: Resume,
  options: { cause?: 'die' | 'tile'; plunge?: boolean } = {},
): ActionResult {
  const { cause = 'die', plunge = false } = options;
  for (const cell of path) {
    const squids = squidsOf(effects.state());
    const from = squids.find((p) => p.id === id)!.cell;
    effects.patch({ squids: squids.map((p) => (p.id === id ? { id, cell } : p)) });
    effects.events.push({
      type: 'squidMoved',
      cause,
      id,
      from,
      to: cell,
      ...(plunge ? { plunge: true as const } : {}),
    });
  }
  const cell = squidsOf(effects.state()).find((p) => p.id === id)!.cell;
  return strike(effects, turn, id, cell, resume);
}

/** 擲骰或潛水骰能走的所有走法；空路徑是原地不動（只在有東西可吃或可趕時提供） */
export function squidMoves(state: GameState, reach: Reach = SQUID_STEPS) {
  return squidsOf(state).flatMap(({ id, cell }) => {
    const routes =
      reach === 'dive'
        ? diveCells(state)
            .filter((to) => to !== cell)
            .map((to) => [to])
        : paths(cell, isSea(state), squidStops(state), reach);
    const stay: CellKey[][] = hasPrey(state, cell) ? [[]] : [];
    return [...routes, ...stay].map((path) => ({ creature: id, start: cell, path }));
  });
}

/** SQ-10：停在這格就有人可吃（或鯨魚可趕）的烏賊，輪到烏賊動時必須攻擊 */
export const engagedSquids = (state: GameState): number[] =>
  squidsOf(state)
    .filter((piece) => hasPrey(state, piece.cell))
    .map((piece) => piece.id);

/** SQ-10：有烏賊非攻擊不可時，能走的路只剩「那隻烏賊原地攻擊，或走到別處有東西可吃的格子」 */
export function mustAttackMoves(state: GameState, reach: Reach = SQUID_STEPS) {
  const engaged = new Set(engagedSquids(state));
  if (engaged.size === 0) return null;
  return squidMoves(state, reach).filter(
    (move) => engaged.has(move.creature) && hasPrey(state, move.path.at(-1) ?? move.start),
  );
}

/**
 * 紅骰鯨魚面（烏賊加入時可選鯨魚或烏賊）：有烏賊非攻擊不可、而場上又沒有鯨魚可選時，
 * 不能用「不移動」躲掉，清單只剩攻擊走法；其他情況回傳 null（照常列出）。
 * 「不移動」的意思是選鯨魚、移動 0 步（使用者 12-26）
 */
export function squidForcedActions(state: GameState, phase: CreaturePhase): Action[] | null {
  if (phase.die !== 'whale' || state.settings.creatures !== 'player') return null;
  if (state.whales.length > 0) return null;
  const forced = mustAttackMoves(state);
  if (!forced) return null;
  return forced.map(({ creature, path }): Action => ({
    type: 'moveCreature',
    player: phase.player,
    creature,
    path,
    squid: true,
  }));
}

/**
 * SQ-10（使用者 12-26 修正）：只有「選到烏賊」才強制——有烏賊停在有人可吃或有鯨魚可趕的格子時，
 * 選烏賊就只能走那幾隻的攻擊走法。選鯨魚（含不移動＝移動 0 步）不受影響，除非場上沒有鯨魚可選
 */
export function squidForcedProblem(
  state: GameState,
  phase: CreaturePhase,
  action: Action,
): RejectReason | null {
  if (phase.die !== 'whale' || state.settings.creatures !== 'player') return null;
  const forced = mustAttackMoves(state);
  if (!forced) return null;
  if (action.type === 'skipCreature') return state.whales.length === 0 ? 'squid-must-attack' : null;
  if (action.type !== 'moveCreature' || !action.squid) return null;
  const ok = forced.some(
    (move) =>
      move.creature === action.creature &&
      move.path.length === action.path.length &&
      move.path.every((cell, i) => cell === action.path[i]),
  );
  return ok ? null : 'squid-must-attack';
}

export function squidMoveProblem(
  state: GameState,
  id: number,
  path: readonly CellKey[],
  reach: Reach,
): RejectReason | null {
  const piece = squidsOf(state).find((p) => p.id === id);
  if (!piece) return 'unknown-creature';
  if (!Array.isArray(path)) return 'bad-path';
  if (path.length === 0) return null;
  if (reach === 'dive') {
    if (path.length !== 1) return 'bad-path';
    const end = path[0]!;
    const problem = seaProblem(state, end);
    if (problem) return problem;
    if (!diveCells(state).includes(end)) return 'space-blocked';
    return end === piece.cell ? 'same-cell' : null;
  }
  return pathProblem(state, piece.cell, path, () => false, squidStops(state), reach);
}

/** 自然模式：回傳電腦要走的路，null 表示不動（有得吃時較常去吃，吃領先者） */
export function squidNatureChoice(state: GameState, random: Random, reach: Reach = SQUID_STEPS) {
  const best = new Map<string, ReturnType<typeof squidMoves>[number]>();
  for (const move of squidMoves(state, reach)) {
    const end = move.path.at(-1) ?? move.start;
    const key = `${move.start}>${end}`;
    const known = best.get(key);
    if (!known || move.path.length < known.path.length) best.set(key, move);
  }
  const all = [...best.values()];
  const endOf = (move: (typeof all)[number]) => move.path.at(-1) ?? move.start;
  const attacks = all.filter((move) => hasPrey(state, endOf(move)));
  const pick = <T>(pool: readonly T[]): T => pool[random.int(pool.length)]!;
  // SQ-10：已經停在有東西可吃的格子上，這一步非攻擊不可
  const engaged = new Set(engagedSquids(state));
  const forced = attacks.filter((move) => engaged.has(move.creature));
  if (forced.length > 0) {
    const ahead = new Set(leaders(state));
    const onLeaders = forced.filter((move) =>
      victimsAt(state, endOf(move)).some((id) => ahead.has(state.explorers[id]!.owner)),
    );
    return pick(onLeaders.length > 0 ? onLeaders : forced);
  }
  if (attacks.length > 0 && random.int(100) < EAT_PERCENT) {
    const ahead = new Set(leaders(state));
    const onLeaders = attacks.filter((move) =>
      victimsAt(state, endOf(move)).some((id) => ahead.has(state.explorers[id]!.owner)),
    );
    return pick(onLeaders.length > 0 ? onLeaders : attacks);
  }
  const quiet = all.filter((move) => !hasPrey(state, endOf(move)) && move.path.length > 0);
  return pick([null, ...quiet]);
}

/** 紅骰（或潛水骰）擲到鯨魚面時，可以改動烏賊（player 模式） */
export function moveSquid(
  state: GameState,
  phase: CreaturePhase,
  action: MoveCreature,
): ActionResult {
  if (state.settings.creatures !== 'player') return { ok: false, reason: 'wrong-creature-mode' };
  if (phase.die !== 'whale') return { ok: false, reason: 'unknown-creature' };
  const problem = squidMoveProblem(state, action.creature, action.path, SQUID_STEPS);
  if (problem) return { ok: false, reason: problem };
  return advanceSquid(
    createEffects(state, phase.spent),
    phase,
    action.creature,
    action.path,
    'nextTurn',
  );
}

/** 紅骰的鯨魚面還有烏賊可以動時，player 模式多出來的走法 */
export function squidDieActions(state: GameState, phase: CreaturePhase): Action[] {
  if (phase.die !== 'whale' || state.settings.creatures === 'nature') return [];
  return (mustAttackMoves(state) ?? squidMoves(state)).map(({ creature, path }): Action => ({
    type: 'moveCreature',
    player: phase.player,
    creature,
    path,
    squid: true,
  }));
}

/** 鯨魚潛行板塊：把烏賊移到任一個沒有人物也沒有船的海格，然後結算攻擊 */
export function playSquidDive(
  state: GameState,
  phase: TurnPhase,
  action: PlaySquidDive,
): ActionResult {
  const { player, creature: id, cell } = action;
  if (action.tile !== 'whaleDive' || !state.hands[player]!.includes('whaleDive')) {
    return { ok: false, reason: 'tile-not-in-hand' };
  }
  const piece = squidsOf(state).find((p) => p.id === id);
  if (!piece) return { ok: false, reason: 'unknown-creature' };
  if (piece.cell === cell) return { ok: false, reason: 'same-cell' };
  const problem = targetProblem(state, cell);
  if (problem) return { ok: false, reason: problem };
  return useTile(
    state,
    phase,
    'whaleDive',
    (effects) => {
      const squids = squidsOf(effects.state());
      effects.patch({ squids: squids.map((p) => (p.id === id ? { id, cell } : p)) });
      effects.events.push({ type: 'squidMoved', cause: 'tile', id, from: piece.cell, to: cell });
    },
    (effects) => strike(effects, phase, id, cell, 'move'),
  );
}

export function squidDiveActions(state: GameState, { player }: TurnPhase): Action[] {
  if (!state.hands[player]!.includes('whaleDive')) return [];
  const targets = CELLS.map(hexKey).filter((cell) => targetProblem(state, cell) === null);
  return squidsOf(state).flatMap(({ id, cell: from }) =>
    targets
      .filter((cell) => cell !== from)
      .map((cell): Action => ({
        type: 'playDive',
        player,
        tile: 'whaleDive',
        creature: id,
        cell,
        squid: true,
      })),
  );
}

/** 紅骰鯨魚面（自然模式）：鯨魚和烏賊都在場時，各一半機會動哪一種；烏賊由這裡處理，回傳 null 表示交給鯨魚 */
export function creatureRandomSquid(state: GameState, phase: CreaturePhase): ActionResult | null {
  if (phase.die !== 'whale' || squidsOf(state).length === 0) return null;
  const random = createRandom.resume(state.rng);
  const useSquid = state.whales.length === 0 || random.int(2) === 0;
  if (!useSquid) return null;
  const choice = squidNatureChoice(state, random);
  const effects = createEffects(state, phase.spent);
  effects.patch({ rng: random.state() });
  if (choice) return advanceSquid(effects, phase, choice.creature, choice.path, 'nextTurn');
  effects.events.push({ type: 'creatureSkipped', cause: 'die', player: phase.player });
  return endTurn(effects, phase.player);
}

/** 翻出鯨魚板塊：依模式放烏賊，回傳接下來的階段 */
export function squidArrives(effects: Effects, turn: TurnInfo): Phase {
  const state = effects.state();
  const roll: Phase = {
    kind: 'turn',
    player: turn.player,
    step: 'roll',
    movesLeft: turn.movesLeft,
    spent: turn.spent,
  };
  if ((state.squidsPlaced ?? 0) >= SQUID_TOKENS || placeCells(state).length === 0) return roll;
  if (state.settings.creatures !== 'nature') {
    return { ...roll, step: 'squidPlace' };
  }
  const random = createRandom.resume(state.rng);
  const cells = placeCells(state);
  const strong = ruleOptions(state.settings).squidStrength === 'standard';
  const prey = cells.filter((cell) => onLand(state, cell).length > 0);
  const pool = strong && prey.length > 0 && random.int(100) < EAT_PERCENT ? prey : cells;
  const cell = pool[random.int(pool.length)]!;
  effects.patch({ rng: random.state() });
  return put(effects, turn, cell).state.phase;
}

/** 放上場；標準強度時馬上結算（S2：翻板的人挑一個陸地人物移除，變體 2 不移除） */
function put(effects: Effects, turn: TurnInfo, cell: CellKey): ActionResult & { ok: true } {
  const state = effects.state();
  const id = state.squidsPlaced ?? 0;
  effects.patch({
    squids: [...squidsOf(state), { id, cell }],
    squidsPlaced: id + 1,
  });
  effects.events.push({ type: 'squidPlaced', cause: 'sink', id, cell });
  const mild = ruleOptions(state.settings).squidStrength === 'mild';
  const result = mild
    ? resumeTo(effects, turn, 'roll')
    : strike(effects, turn, id, cell, 'roll', true);
  return result as ActionResult & { ok: true };
}

export function placeSquid(state: GameState, phase: TurnPhase, action: PlaceSquid): ActionResult {
  if (!placeCells(state).includes(action.cell)) return { ok: false, reason: 'bad-squid-cell' };
  return put(createEffects(state, phase.spent), phase, action.cell);
}

export function placeSquidActions(state: GameState, { player }: TurnPhase): Action[] {
  return placeCells(state).map((cell): Action => ({ type: 'placeSquid', player, cell }));
}
