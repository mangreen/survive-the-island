/** 拆地形和翻開的板塊效果（SINK-1～9、ROOM-6）。 */
import { TERRAINS, neighbors, type CellKey } from './board';
import { defensePhase } from './creatures';
import { createEffects, crewOf, type Effects } from './effects';
import { createRandom } from './random';
import { ruleOptions } from './rules';
import { finalResult } from './scoring';
import { isImmediate, type ImmediateKind } from './tiles';
import type { Action, ActionResult, GameState, Phase, RejectReason, TurnPhase } from './types';

type BoardPhase = Extract<TurnPhase, { step: 'board' }>;
type SinkTile = Extract<Action, { type: 'sinkTile' }>;
type ChooseBoarders = Extract<Action, { type: 'chooseBoarders' }>;

const BOAT_CAPACITY = 3;

/** 挑戰 #2（撐到最後）或 #4（全島沉沒）開著時，翻出火山當作大漩渦 */
const volcanoIsWhirlpool = (state: GameState): boolean => {
  const { lastStand, sunkIsland } = ruleOptions(state.settings);
  return lastStand || sunkIsland;
};

const isLand = (state: GameState, cell: CellKey): boolean => Object.hasOwn(state.tiles, cell);

/** SINK-1、SINK-2：目前能拆的板塊 */
function sinkable(state: GameState): CellKey[] {
  const entries = Object.entries(state.tiles);
  const terrain = TERRAINS.find((t) => entries.some(([, tile]) => tile.terrain === t));
  const cells = entries.filter(([, tile]) => tile.terrain === terrain).map(([cell]) => cell);
  const coast = cells.filter((cell) => neighbors(cell).some((other) => !isLand(state, other)));
  return coast.length > 0 ? coast : cells;
}

function sinkProblem(state: GameState, cell: CellKey): RejectReason | null {
  if (!isLand(state, cell)) return 'no-tile';
  const legal = sinkable(state);
  if (legal.includes(cell)) return null;
  return state.tiles[cell]!.terrain === state.tiles[legal[0]!]!.terrain
    ? 'not-coast'
    : 'wrong-terrain';
}

const afterSink = ({ player, movesLeft, spent }: TurnPhase): Phase => ({
  kind: 'turn',
  player,
  step: 'roll',
  movesLeft,
  spent,
});

/** SINK-8：該格和相鄰海格上的東西全部離場 */
function whirlpool(effects: Effects, center: CellKey) {
  const state = effects.state();
  const area = new Set([center, ...neighbors(center).filter((cell) => !isLand(state, cell))]);

  for (const boat of state.boats.filter((b) => area.has(b.cell))) {
    const crew = crewOf(effects.state(), boat.id);
    effects.patch({ boats: effects.state().boats.filter((b) => b.id !== boat.id) });
    effects.events.push({
      type: 'boatDestroyed',
      cause: 'whirlpool',
      boatId: boat.id,
      cell: boat.cell,
    });
    for (const { id } of crew) effects.lose(id, 'whirlpool', boat.cell);
  }
  for (const { id, at } of effects.state().explorers) {
    if (at.kind === 'sea' && area.has(at.cell)) effects.lose(id, 'whirlpool', at.cell);
  }
  for (const creature of ['serpent', 'shark', 'whale'] as const) {
    const key = `${creature}s` as const;
    for (const { id, cell } of state[key].filter((piece) => area.has(piece.cell))) {
      effects.events.push({ type: 'creatureRemoved', cause: 'whirlpool', creature, id, cell });
    }
    effects.patch({ [key]: state[key].filter((piece) => !area.has(piece.cell)) });
  }
}

function placeCreature(effects: Effects, creature: 'shark' | 'whale', cell: CellKey) {
  const state = effects.state();
  const key = `${creature}s` as const;
  const id = state.nextIds[creature];
  effects.patch({
    [key]: [...state[key], { id, cell }],
    nextIds: { ...state.nextIds, [creature]: id + 1 },
  });
  effects.events.push({ type: 'creaturePlaced', cause: 'sink', creature, id, cell });
}

const swimmersAt = (state: GameState, cell: CellKey): number[] =>
  state.explorers
    .filter(({ at }) => at.kind === 'sea' && at.cell === cell)
    .map((explorer) => explorer.id);

function board(effects: Effects, explorers: readonly number[], boatId: number) {
  for (const id of explorers) {
    effects.put(id, { kind: 'boat', boat: boatId });
    effects.events.push({ type: 'explorerBoarded', cause: 'sink', explorerId: id, boatId });
  }
}

/** 立即類板塊的效果，回傳接下來的階段 */
function resolve(effects: Effects, phase: TurnPhase, cell: CellKey, back: ImmediateKind): Phase {
  switch (back) {
    case 'shark': {
      const id = effects.state().nextIds.shark;
      placeCreature(effects, 'shark', cell);
      // SINK-5：格子上有泳者就先問鯊魚防禦（Q15），沒人擋才離場
      const asking = defensePhase(effects.state(), phase, 'shark', id, cell, 'roll');
      if (asking) return asking;
      break;
    }
    case 'whale':
      placeCreature(effects, 'whale', cell);
      break;
    case 'boat': {
      const state = effects.state();
      const id = state.nextIds.boat;
      effects.patch({
        boats: [...state.boats, { id, cell }],
        nextIds: { ...state.nextIds, boat: id + 1 },
      });
      effects.events.push({
        type: 'boatPlaced',
        cause: 'sink',
        player: phase.player,
        boatId: id,
        cell,
      });
      const swimmers = swimmersAt(effects.state(), cell);
      if (swimmers.length > BOAT_CAPACITY) {
        const { player, movesLeft, spent } = phase;
        return { kind: 'turn', player, step: 'board', boat: id, movesLeft, spent };
      }
      board(effects, swimmers, id);
      break;
    }
    case 'whirlpool':
      whirlpool(effects, cell);
      break;
    case 'volcano':
      // 挑戰 #2、#4：火山不爆發，當作大漩渦，遊戲照常進行
      if (volcanoIsWhirlpool(effects.state())) {
        whirlpool(effects, cell);
        break;
      }
      effects.events.push({ type: 'gameEnded', cause: 'volcano' });
      return { kind: 'over', cause: 'volcano', result: finalResult(effects.state()) };
  }
  return afterSink(phase);
}

function endIsland(effects: Effects): ActionResult {
  effects.events.push({ type: 'gameEnded', cause: 'islandSunk' });
  const state = effects.state();
  const phase: Phase = { kind: 'over', cause: 'islandSunk', result: finalResult(state) };
  return { ok: true, state: { ...state, phase }, events: effects.events };
}

function sink(state: GameState, phase: TurnPhase, cell: CellKey): ActionResult {
  const { player } = phase;
  const { terrain, back } = state.tiles[cell]!;
  const effects = createEffects(state, phase.spent);
  const tiles = Object.fromEntries(Object.entries(state.tiles).filter(([key]) => key !== cell));
  effects.patch({ tiles });
  effects.events.push({ type: 'tileSunk', cause: 'sink', player, cell, terrain });
  // SINK-3：板塊上原本沒有生物和船，落海不會立刻被攻擊
  for (const { id, at } of state.explorers) {
    if (at.kind !== 'tile' || at.cell !== cell) continue;
    effects.put(id, { kind: 'sea', cell });
    effects.events.push({ type: 'explorerFellIn', cause: 'sink', explorerId: id, cell });
  }

  // 挑戰 #4：最後一片板塊一移走遊戲就結束，不再處理板塊背面
  const lastTile = ruleOptions(state.settings).sunkIsland && Object.keys(tiles).length === 0;
  const asWhirlpool = back === 'volcano' && volcanoIsWhirlpool(state);
  let next: Phase;
  if (isImmediate(back)) {
    effects.events.push({
      type: 'tileRevealed',
      cause: 'sink',
      cell,
      back,
      ...(asWhirlpool && { asWhirlpool: true as const }),
    });
    if (lastTile) return endIsland(effects);
    next = resolve(effects, phase, cell, back);
  } else if (lastTile) {
    return endIsland(effects);
  } else {
    // SINK-4
    effects.patch({
      hands: state.hands.map((hand, i) => (i === player ? [...hand, back] : hand)),
    });
    effects.events.push({ type: 'tileKept', cause: 'sink', player });
    next = afterSink(phase);
  }
  return { ok: true, state: { ...effects.state(), phase: next }, events: effects.events };
}

export function sinkTile(state: GameState, phase: TurnPhase, { cell }: SinkTile): ActionResult {
  if (state.settings.sinking !== 'player') return { ok: false, reason: 'wrong-sinking-mode' };
  const problem = sinkProblem(state, cell);
  return problem ? { ok: false, reason: problem } : sink(state, phase, cell);
}

/** ROOM-6：在合法板塊中均勻抽一片 */
export function sinkRandom(state: GameState, phase: TurnPhase): ActionResult {
  if (state.settings.sinking !== 'nature') return { ok: false, reason: 'wrong-sinking-mode' };
  const legal = sinkable(state);
  const random = createRandom.resume(state.rng);
  const cell = legal[random.int(legal.length)]!;
  return sink({ ...state, rng: random.state() }, phase, cell);
}

/** 目標船所在格的泳者中，剛好選滿一船、不重複 */
function boardersProblem(state: GameState, boat: number, picked: readonly number[]): boolean {
  const cell = state.boats.find((b) => b.id === boat)!.cell;
  const waiting = new Set(swimmersAt(state, cell));
  return (
    picked.length !== BOAT_CAPACITY ||
    new Set(picked).size !== picked.length ||
    !picked.every((id) => waiting.has(id))
  );
}

export function chooseBoarders(
  state: GameState,
  phase: BoardPhase,
  { explorers }: ChooseBoarders,
): ActionResult {
  if (boardersProblem(state, phase.boat, explorers)) return { ok: false, reason: 'bad-boarders' };
  const effects = createEffects(state, phase.spent);
  board(effects, explorers, phase.boat);
  return {
    ok: true,
    state: { ...effects.state(), phase: afterSink(phase) },
    events: effects.events,
  };
}

export function sinkActions(state: GameState, { player }: TurnPhase): Action[] {
  if (state.settings.sinking === 'nature') return [{ type: 'sinkRandom', player }];
  return sinkable(state).map((cell): Action => ({ type: 'sinkTile', player, cell }));
}

const combinations = (items: readonly number[], size: number): number[][] =>
  size === 0
    ? [[]]
    : items.flatMap((item, i) =>
        combinations(items.slice(i + 1), size - 1).map((rest) => [item, ...rest]),
      );

export function boarderActions(state: GameState, { player, boat }: BoardPhase): Action[] {
  const cell = state.boats.find((b) => b.id === boat)!.cell;
  return combinations(swimmersAt(state, cell), BOAT_CAPACITY).map((explorers): Action => ({
    type: 'chooseBoarders',
    player,
    explorers,
  }));
}
