/** 測試共用：快速開局、隨機走完布置。 */
import { applyAction, createGame, legalActions } from './game';
import { CELLS, SAFE_ISLES, hexKey, neighbors, type CellKey } from './board';
import { colorsOf } from './setup';
import { turnStart } from './turn';
import { createRandom, type Random, type Seed } from './random';
import type { Action, ExplorerAt, GameSettings, GameState, Piece, PlayerId } from './types';

export const PLAYER_COUNTS = [2, 3, 4, 5, 6] as const;

export const settings = (playerCount: number): GameSettings => ({
  playerCount,
  tileBacks: 'bounded',
  creatures: 'player',
  sinking: 'player',
  explorersPerPlayer: 10,
});

export const newGame = (playerCount: number, seed: Seed = [1, 2, 3, 4]): GameState =>
  createGame(settings(playerCount), seed);

export function act(state: GameState, action: Action): GameState {
  const result = applyAction(state, action);
  if (!result.ok) throw new Error(`測試動作被拒絕：${result.reason}`);
  return result.state;
}

export interface Scenario {
  /** 依序給編號 0、1、2…：[擁有者, 位置] */
  readonly explorers: readonly (readonly [PlayerId, ExplorerAt])[];
  readonly boats?: readonly string[];
  readonly serpents?: readonly string[];
  readonly sharks?: readonly string[];
  readonly whales?: readonly string[];
  /** 巨型烏賊（會一併開啟擴充，預設「加入」模式） */
  readonly squids?: readonly string[];
  /** 規則設定（例如烏賊模式）；沒給就是基本規則 */
  readonly rules?: GameSettings['rules'];
  /** 依玩家編號給手牌 */
  readonly hands?: GameState['hands'];
  /** 有給的話取代整座島 */
  readonly tiles?: GameState['tiles'];
}

const pieces = (cells: readonly string[] = []): Piece[] => cells.map((cell, id) => ({ id, cell }));

/** 直接擺出一個盤面，輪到玩家 0 移動。沒指定的生物就是沒有。 */
export function scenario(setup: Scenario): GameState {
  const base = newGame(4);
  const rules = setup.rules ?? (setup.squids ? { squid: 'add' as const } : undefined);
  const state: GameState = {
    ...base,
    ...(rules && { settings: { ...base.settings, rules } }),
    explorers: setup.explorers.map(([owner, at], id) => ({
      id,
      owner,
      color: owner,
      at,
      value: 1,
    })),
    supply: base.supply.map(() => []),
    boatsToPlace: base.boatsToPlace.map(() => 0),
    boats: pieces(setup.boats),
    serpents: pieces(setup.serpents),
    sharks: pieces(setup.sharks),
    whales: pieces(setup.whales),
    ...(setup.squids && { squids: pieces(setup.squids), squidsPlaced: setup.squids.length }),
    nextIds: {
      boat: setup.boats?.length ?? 0,
      shark: setup.sharks?.length ?? 0,
      whale: setup.whales?.length ?? 0,
    },
    tiles: setup.tiles ?? base.tiles,
    hands: base.hands.map((hand, i) => setup.hands?.[i] ?? hand),
  };
  return { ...state, turnCount: 1, phase: turnStart(state, 0) };
}

/** 隨機挑合法動作，走完指定的布置階段（all 是兩個都走完） */
export function playSetup(
  start: GameState,
  stage: 'explorers' | 'boats' | 'all',
  choiceSeed = 0,
): { state: GameState; actions: Action[] } {
  const stages = { explorers: ['placeExplorers'], boats: ['placeBoats'] };
  const active: string[] = stage === 'all' ? [...stages.explorers, ...stages.boats] : stages[stage];
  const random = createRandom([choiceSeed, 8, 8, 8]);
  const actions: Action[] = [];
  let state = start;
  while (active.includes(state.phase.kind)) {
    const options = legalActions(state);
    const action = options[random.int(options.length)];
    if (!action) throw new Error('布置階段沒有合法動作');
    state = act(state, action);
    actions.push(action);
  }
  return { state, actions };
}

/** 把 viewer 看不到的內容全部換掉 */
export function scrambleHidden(state: GameState, viewer: PlayerId): GameState {
  const next = JSON.parse(JSON.stringify(state)) as {
    rng: number[];
    tiles: Record<string, { back: string }>;
    supply: number[][];
    explorers: { value: number }[];
    hands: string[][];
  };
  next.rng = [9, 9, 9, 9];
  for (const tile of Object.values(next.tiles)) tile.back = 'volcano';
  for (const explorer of next.explorers) explorer.value = 99;
  const own = colorsOf(state.settings, viewer);
  next.supply = next.supply.map((values, color) =>
    own.includes(color) ? values : values.map(() => 99),
  );
  next.hands = next.hands.map((hand, player) =>
    player === viewer ? hand : hand.map(() => 'volcano'),
  );
  return next as unknown as GameState;
}

/** 每一格到最近上岸格的步數（不管地形） */
const DISTANCE: ReadonlyMap<CellKey, number> = (() => {
  const distance = new Map(SAFE_ISLES.flat().map((hex) => [hexKey(hex), 0]));
  let frontier = [...distance.keys()];
  for (let steps = 1; distance.size < CELLS.length && frontier.length > 0; steps++) {
    frontier = frontier.flatMap((cell) => neighbors(cell)).filter((cell) => !distance.has(cell));
    frontier = [...new Set(frontier)];
    for (const cell of frontier) distance.set(cell, steps);
  }
  return distance;
})();

/** 移動之後離上岸還差幾步；上船沒有目的地格子，另外處理 */
const remaining = (action: Action): number | undefined => {
  if (action.type === 'moveBoat') return DISTANCE.get(action.cell);
  if (action.type !== 'moveExplorer') return undefined;
  if (action.to.kind === 'safe') return -1;
  if (action.to.kind === 'boat') return CELLS.length;
  return DISTANCE.get(action.to.cell);
};

/**
 * 想逃命的隨機玩家。完全隨機亂走幾乎到不了安全島，獲救和計分就測不到；
 * 這個玩家多半往最近的上岸格走，其他時候照樣亂走。
 */
export function escapingAction(state: GameState, random: Random): Action {
  const options = legalActions(state);
  const pick = <T>(pool: readonly T[]): T => pool[random.int(pool.length)]!;
  // 不往海蛇、鯊魚、鯨魚身上走（開局的海蛇就守在上岸格）
  const danger = new Set(
    [...state.serpents, ...state.sharks, ...state.whales].map((piece) => piece.cell),
  );
  const dangerous = (o: Action) =>
    (o.type === 'moveBoat' && danger.has(o.cell)) ||
    (o.type === 'moveExplorer' && o.to.kind === 'sea' && danger.has(o.to.cell));
  // 只算真的更靠近的移動，免得在上岸格附近來回走；空船不開
  const closer = (o: Action) => {
    const after = remaining(o);
    if (after === undefined || dangerous(o)) return false;
    if (o.type === 'moveBoat') {
      const crewed = state.explorers.some((e) => e.at.kind === 'boat' && e.at.boat === o.boat);
      return crewed && after < DISTANCE.get(state.boats.find((b) => b.id === o.boat)!.cell)!;
    }
    if (o.type !== 'moveExplorer') return false;
    const { at } = state.explorers[o.explorer]!;
    const here = at.kind === 'boat' ? state.boats.find((b) => b.id === at.boat)!.cell : undefined;
    const from = at.kind === 'tile' || at.kind === 'sea' ? at.cell : here;
    return o.to.kind === 'boat' ? at.kind !== 'boat' : after < DISTANCE.get(from!)!;
  };
  const moves = options.filter(closer);
  if (moves.length > 0 && random.int(10) < 8) {
    const best = Math.min(...moves.map((o) => remaining(o)!));
    return pick(moves.filter((o) => remaining(o) === best));
  }
  const type = pick([...new Set(options.map((o) => o.type))]);
  return pick(options.filter((o) => o.type === type));
}
