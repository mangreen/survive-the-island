/** 開局：鋪地形、放人物、放船。 */
import {
  CELLS,
  ISLAND_CELLS,
  SERPENT_STARTS,
  TERRAINS,
  TERRAIN_COUNTS,
  hexKey,
  isCell,
  neighbors,
  type CellKey,
  type Terrain,
} from './board';
import { createRandom, type Seed } from './random';
import { RULES_PROBLEM_TEXT, rulesProblem, ruleOptions } from './rules';
import { TILE_KINDS, allocateBacks, type TileKind } from './tiles';
import { turnStart } from './turn';
import type {
  Action,
  ActionResult,
  ColorId,
  Explorer,
  GameSettings,
  GameState,
  PlayerId,
  RejectReason,
  Tile,
} from './types';

const FULL_VALUES = [1, 1, 1, 2, 2, 3, 3, 4, 5, 6] as const;

/** 5、6 人時每色要拿掉的分值 */
const REMOVED_VALUES: Readonly<Record<number, readonly number[]>> = { 5: [1, 3], 6: [1, 2, 3] };

/** 依人數列出每位玩家要放的船數 */
const BOATS_PER_PLAYER: Readonly<Record<number, readonly number[]>> = {
  2: [2, 2],
  3: [2, 2, 2],
  4: [2, 2, 2, 2],
  5: [1, 1, 2, 2, 2],
  6: [1, 1, 1, 1, 2, 2],
};

function baseValues(settings: GameSettings): number[] {
  const { playerCount } = settings;
  const values: number[] = [...FULL_VALUES];
  // 挑戰 #5：10 個人物全上場，不拿掉
  if (ruleOptions(settings).packed) return values;
  for (const removed of REMOVED_VALUES[playerCount] ?? []) {
    values.splice(values.indexOf(removed), 1);
  }
  return values;
}

/** SET-9：每人 20 個人物＝分值組成放兩份、船也放兩份（仍是一人一色） */
const crewMultiple = ({ explorersPerPlayer }: GameSettings): number =>
  explorersPerPlayer === 20 ? 2 : 1;

function startingValues(settings: GameSettings): number[] {
  const values = baseValues(settings);
  return Array.from({ length: crewMultiple(settings) }, () => values).flat();
}

/** 玩家的顏色（一人一色；回傳陣列是為了和舊的呼叫端相容） */
export function colorsOf(settings: GameSettings, player: PlayerId): ColorId[] {
  return [settings.colorOrder?.[player] ?? player];
}

function checkSettings(settings: GameSettings): void {
  const { colorOrder, placement } = settings;
  const problem = rulesProblem(settings.playerCount, settings.rules);
  if (problem) throw new Error(RULES_PROBLEM_TEXT[problem]);
  if (placement !== undefined && placement !== 'linear' && placement !== 'snake') {
    throw new Error(`不支援的置放順序：${String(placement)}`);
  }
  if (colorOrder === undefined) return;
  const valid =
    colorOrder.length === settings.playerCount &&
    [...colorOrder].sort((a, b) => a - b).every((c, i) => c === i);
  if (!valid) throw new Error('顏色排列要剛好包含每個顏色一次');
}

/**
 * 放完第 placed 個人物之後輪到誰（Z 字）：每輪每人放一個，單數輪倒著走。
 * 每位玩家要放的人數相同，所以只看已放的總數就能算出來。
 */
function snakePlayer(placed: number, playerCount: number): PlayerId {
  const round = Math.floor(placed / playerCount);
  const position = placed % playerCount;
  return round % 2 === 0 ? position : playerCount - 1 - position;
}

export function createGame(settings: GameSettings, seed: Seed): GameState {
  const perColor = BOATS_PER_PLAYER[settings.playerCount];
  if (!perColor) throw new Error(`不支援的人數：${settings.playerCount}`);
  const { explorersPerPlayer } = settings;
  if (explorersPerPlayer !== 10 && explorersPerPlayer !== 20) {
    throw new Error(`不支援的人物數：${String(explorersPerPlayer)}`);
  }
  if (explorersPerPlayer === 20 && settings.playerCount !== 2) {
    throw new Error('只有 2 人能每人 20 個人物');
  }
  checkSettings(settings);
  // SET-9：每人 20 個人物時，船也加倍（每人 4 艘）
  // 挑戰 #5：每人 2 艘船（6 人剛好 12 艘，沒有備用）
  const boats = ruleOptions(settings).packed ? perColor.map(() => 2) : perColor;
  const boatsToPlace = boats.map((count) => count * crewMultiple(settings));
  const random = createRandom(seed);

  const terrains = random.shuffle(
    TERRAINS.flatMap((terrain) => Array<Terrain>(TERRAIN_COUNTS[terrain]).fill(terrain)),
  );
  const counts = allocateBacks(settings.tileBacks, random);
  const backs = Object.fromEntries(
    TERRAINS.map((terrain) => [
      terrain,
      random.shuffle(
        TILE_KINDS.flatMap((kind) => Array<TileKind>(counts[terrain][kind]).fill(kind)),
      ),
    ]),
  ) as Record<Terrain, TileKind[]>;
  const tiles: Record<CellKey, Tile> = {};
  ISLAND_CELLS.forEach((hex, i) => {
    const terrain = terrains[i]!;
    tiles[hexKey(hex)] = { terrain, back: backs[terrain].pop()! };
  });

  const players = Array.from({ length: settings.playerCount }, (_, i) => i);
  return {
    settings: { ...settings },
    rng: random.state(),
    phase: { kind: 'placeExplorers', player: 0 },
    turnCount: 0,
    tiles,
    explorers: [],
    supply: players
      .flatMap((player) => colorsOf(settings, player))
      .map(() => startingValues(settings)),
    boatsToPlace,
    boats: [],
    serpents: SERPENT_STARTS.map((hex, id) => ({ id, cell: hexKey(hex) })),
    sharks: [],
    whales: [],
    nextIds: { boat: 0, shark: 0, whale: 0 },
    hands: players.map(() => []),
    ...(ruleOptions(settings).dolphins && { dolphins: [], dolphinsPlaced: 0 }),
    ...(ruleOptions(settings).squid !== 'off' && { squids: [], squidsPlaced: 0 }),
  };
}

/** 從 from 的下一位開始，找第一位還有東西要放的玩家 */
function nextWith(
  from: PlayerId,
  playerCount: number,
  has: (player: PlayerId) => boolean,
): PlayerId | undefined {
  for (let step = 1; step <= playerCount; step++) {
    const player = (from + step) % playerCount;
    if (has(player)) return player;
  }
  return undefined;
}

/** 布置階段每個人都在板塊上 */
const tileOf = ({ at }: Explorer): CellKey | undefined =>
  at.kind === 'tile' ? at.cell : undefined;

const hasEmptyTile = (state: GameState): boolean =>
  Object.keys(state.tiles).length > new Set(state.explorers.map(tileOf)).size;

/** 能不能把 player 的人物放到這格；可以就回傳 null */
function explorerCellProblem(
  state: GameState,
  player: PlayerId,
  color: ColorId,
  cell: CellKey,
): RejectReason | null {
  if (!Object.hasOwn(state.tiles, cell)) return 'no-tile';
  const occupants = state.explorers.filter((e) => tileOf(e) === cell);
  if (ruleOptions(state.settings).crowded) return crowdedProblem(state, cell, color, occupants);
  if (hasEmptyTile(state)) return occupants.length > 0 ? 'tile-occupied' : null;
  // 板塊放滿之後才能疊：6 人局的最後兩人，或挑戰 #5（每格最多 2 個）
  if (occupants.length >= 2) return 'tile-occupied';
  return occupants.some((e) => e.owner === player) ? 'own-color-on-tile' : null;
}

/**
 * 挑戰 #1 擁擠：緊鄰海格的海岸板塊最多 1 個人物，內陸板塊最多 2 個；
 * 同一個顏色不能放兩個在同一格；不用先放滿才能疊（ADR-0011 C4、C5）。
 */
function crowdedProblem(
  state: GameState,
  cell: CellKey,
  color: ColorId,
  occupants: readonly Explorer[],
): RejectReason | null {
  const coast = neighbors(cell).some((other) => !Object.hasOwn(state.tiles, other));
  if (occupants.length >= (coast ? 1 : 2)) return 'tile-occupied';
  return occupants.some((e) => e.color === color) ? 'own-color-on-tile' : null;
}

export function placeExplorer(
  state: GameState,
  action: Extract<Action, { type: 'placeExplorer' }>,
): ActionResult {
  const { player, color, cell, value } = action;
  if (!colorsOf(state.settings, player).includes(color)) {
    return { ok: false, reason: 'not-your-color' };
  }
  const problem = explorerCellProblem(state, player, color, cell);
  if (problem) return { ok: false, reason: problem };
  const remaining = [...state.supply[color]!];
  const index = remaining.indexOf(value);
  if (index < 0) return { ok: false, reason: 'value-unavailable' };
  remaining.splice(index, 1);

  const id = state.explorers.length;
  const supply = state.supply.map((values, i) => (i === color ? remaining : values));
  const hasLeft = (p: PlayerId) => colorsOf(state.settings, p).some((c) => supply[c]!.length > 0);
  const snake =
    state.settings.placement === 'snake'
      ? snakePlayer(state.explorers.length + 1, state.settings.playerCount)
      : undefined;
  // Z 字：算出來的人沒東西可放就代表全放完了（人數都一樣），不用另外找人
  const next =
    snake === undefined
      ? nextWith(player, state.settings.playerCount, hasLeft)
      : hasLeft(snake)
        ? snake
        : undefined;
  return {
    ok: true,
    state: {
      ...state,
      supply,
      explorers: [
        ...state.explorers,
        { id, owner: player, color, value, at: { kind: 'tile', cell } },
      ],
      phase:
        next === undefined
          ? { kind: 'placeBoats', player: 0 }
          : { kind: 'placeExplorers', player: next },
    },
    events: [{ type: 'explorerPlaced', cause: 'setup', player, color, explorerId: id, cell }],
  };
}

function boatCellProblem(state: GameState, cell: CellKey): RejectReason | null {
  if (!isCell(cell)) return 'unknown-cell';
  if (Object.hasOwn(state.tiles, cell)) return 'not-sea';
  if ([...state.boats, ...state.serpents].some((piece) => piece.cell === cell)) {
    return 'space-blocked';
  }
  return neighbors(cell).some((other) => Object.hasOwn(state.tiles, other)) ? null : 'not-coast';
}

export function placeBoat(
  state: GameState,
  action: Extract<Action, { type: 'placeBoat' }>,
): ActionResult {
  const { player, cell } = action;
  const problem = boatCellProblem(state, cell);
  if (problem) return { ok: false, reason: problem };

  const id = state.nextIds.boat;
  const boatsToPlace = state.boatsToPlace.map((count, i) => (i === player ? count - 1 : count));
  const next = nextWith(player, state.settings.playerCount, (p) => boatsToPlace[p]! > 0);
  const placed = {
    ...state,
    boatsToPlace,
    boats: [...state.boats, { id, cell }],
    nextIds: { ...state.nextIds, boat: id + 1 },
  };
  return {
    ok: true,
    state: {
      ...placed,
      ...(next === undefined
        ? { phase: turnStart(placed, 0), turnCount: 1 }
        : { phase: { kind: 'placeBoats', player: next } }),
    },
    events: [{ type: 'boatPlaced', cause: 'setup', player, boatId: id, cell }],
  };
}

/** 布置階段目前所有合法的動作 */
export function setupActions(state: GameState): Action[] {
  const { phase } = state;
  if (phase.kind === 'placeExplorers') {
    const { player } = phase;
    const choices = colorsOf(state.settings, player).flatMap((color) =>
      [...new Set(state.supply[color])].map((value) => ({ color, value })),
    );
    return Object.keys(state.tiles).flatMap((cell) =>
      choices
        .filter(({ color }) => explorerCellProblem(state, player, color, cell) === null)
        .map((choice): Action => ({ type: 'placeExplorer', player, cell, ...choice })),
    );
  }
  if (phase.kind === 'placeBoats') {
    return CELLS.map(hexKey)
      .filter((cell) => boatCellProblem(state, cell) === null)
      .map((cell): Action => ({ type: 'placeBoat', player: phase.player, cell }));
  }
  return [];
}
