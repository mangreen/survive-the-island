/** Island 2024 開局與布置（ISL-S）。 */
import { createRandom, type Seed } from '../random';
import type { ColorId, PlayerId } from '../types';
import {
  RAFT_SETUP_CELLS,
  SERPENT_STARTS,
  TILE_CELLS,
  hexKey,
  isOnBoard,
  type CellKey,
} from './board';
import { playerSetup, valuesFor } from './config';
import { startTurn } from './turn';
import { TILE_SET } from './tiles';
import type {
  IslandAction,
  IslandActionResult,
  IslandCreaturePiece,
  IslandEvent,
  IslandPhase,
  IslandRejectReason,
  IslandSettings,
  IslandState,
  IslandTile,
} from './types';

/** 座位 player 的顏色 */
export const colorOf = (settings: IslandSettings, player: PlayerId): ColorId =>
  settings.colorOrder?.[player] ?? player;

function checkSettings(settings: IslandSettings): void {
  const { playerCount, colorOrder } = settings;
  playerSetup(playerCount); // 人數不對會丟 RangeError
  if (colorOrder) {
    const sorted = [...colorOrder].sort((a, b) => a - b);
    if (sorted.length !== playerCount || sorted.some((color, i) => color !== i)) {
      throw new Error('colorOrder 必須是 0…（人數 - 1）的排列');
    }
  }
}

export function createIslandGame(settings: IslandSettings, seed: Seed): IslandState {
  checkSettings(settings);
  const { playerCount } = settings;
  const setup = playerSetup(playerCount);
  const random = createRandom(seed);

  // ISL-S2：40 片（地形＋背面）洗牌後放進 40 個島嶼格
  const faces = random.shuffle(TILE_SET);
  const tiles: Record<CellKey, IslandTile> = {};
  TILE_CELLS.forEach((hex, i) => {
    const { terrain, kind } = faces[i]!;
    tiles[hexKey(hex)] = { terrain, back: kind };
  });

  // ISL-S1：5 隻海蛇
  const creatures: IslandCreaturePiece[] = SERPENT_STARTS.map((hex, id) => ({
    id,
    kind: 'serpent',
    cell: hexKey(hex),
  }));

  const players = Array.from({ length: playerCount }, (_, i) => i);
  return {
    kind: 'island',
    settings: { ...settings },
    rng: random.state(),
    phase: { kind: 'placeAdventurers', player: 0 },
    turnCount: 0,
    tiles,
    volcanoes: [],
    adventurers: [],
    supply: players.map(() => [...valuesFor(playerCount)]),
    raftsToPlace: players.map(() => setup.rafts),
    rafts: [],
    raftSupply: setup.raftSupply,
    creatures,
    nextIds: { adventurer: 0, raft: 0, creature: creatures.length },
    hands: players.map(() => []),
    turnsTaken: players.map(() => 0),
    pendingEffect: null,
  };
}

/** 板塊格上有幾個冒險者 */
function occupancy(state: IslandState): Map<CellKey, number> {
  const count = new Map<CellKey, number>();
  for (const { at } of state.adventurers) {
    if (at.kind === 'tile') count.set(at.cell, (count.get(at.cell) ?? 0) + 1);
  }
  return count;
}

/** ISL-S3、ISL-S4：先放沒人的板塊；都有人了才放到只有 1 個冒險者的板塊 */
export function openTiles(state: IslandState): CellKey[] {
  const count = occupancy(state);
  const cells = Object.keys(state.tiles);
  const fewest = Math.min(...cells.map((cell) => count.get(cell) ?? 0));
  return cells.filter((cell) => (count.get(cell) ?? 0) === fewest).sort();
}

/** ISL-S5：開局放筏的水格，不能已有筏或生物 */
export function openRaftCells(state: IslandState): CellKey[] {
  const taken = new Set([
    ...state.rafts.map((raft) => raft.cell),
    ...state.creatures.map((c) => c.cell),
  ]);
  return RAFT_SETUP_CELLS.map(hexKey)
    .filter((cell) => !taken.has(cell))
    .sort();
}

/** 從 after 的下一位開始，找第一位 left 不為 0 的玩家；都沒有回傳 undefined */
function nextWith(left: readonly number[], after: PlayerId): PlayerId | undefined {
  for (let step = 1; step <= left.length; step += 1) {
    const player = (after + step) % left.length;
    if (left[player]! > 0) return player;
  }
  return undefined;
}

const reject = (reason: IslandRejectReason): IslandActionResult => ({ ok: false, reason });

export function placeAdventurer(
  state: IslandState,
  action: Extract<IslandAction, { type: 'placeAdventurer' }>,
): IslandActionResult {
  const { phase: current } = state;
  if (current.kind !== 'placeAdventurers') return reject('wrong-phase');
  if (action.player !== current.player) return reject('not-your-turn');
  if (!(action.cell in state.tiles))
    return reject(isOnBoard(action.cell) ? 'no-tile' : 'unknown-cell');
  const mine = state.supply[action.player]!;
  if (!mine.includes(action.value)) return reject('value-unavailable');
  if (!openTiles(state).includes(action.cell)) return reject('tile-not-open');

  const remaining = [...mine];
  remaining.splice(remaining.indexOf(action.value), 1);
  const supply = state.supply.map((values, p) => (p === action.player ? remaining : values));
  const id = state.nextIds.adventurer;
  const color = colorOf(state.settings, action.player);
  const adventurers = [
    ...state.adventurers,
    {
      id,
      owner: action.player,
      color,
      value: action.value,
      at: { kind: 'tile', cell: action.cell } as const,
    },
  ];
  const left = supply.map((values) => values.length);
  const next = nextWith(left, action.player);
  const phase: IslandPhase =
    next === undefined
      ? { kind: 'placeRafts', player: firstWithRafts(state.raftsToPlace) }
      : { kind: 'placeAdventurers', player: next };
  const events: IslandEvent[] = [
    {
      type: 'adventurerPlaced',
      cause: 'setup',
      player: action.player,
      color,
      adventurerId: id,
      cell: action.cell,
    },
  ];
  return {
    ok: true,
    state: {
      ...state,
      supply,
      adventurers,
      phase,
      nextIds: { ...state.nextIds, adventurer: id + 1 },
    },
    events,
  };
}

/** 放筏從起始玩家開始 */
const firstWithRafts = (left: readonly number[]): PlayerId => left.findIndex((n) => n > 0);

export function placeRaft(
  state: IslandState,
  action: Extract<IslandAction, { type: 'placeRaft' }>,
): IslandActionResult {
  const { phase } = state;
  if (phase.kind !== 'placeRafts') return reject('wrong-phase');
  if (action.player !== phase.player) return reject('not-your-turn');
  if (!RAFT_SETUP_CELLS.some((hex) => hexKey(hex) === action.cell)) return reject('not-raft-cell');
  if (!openRaftCells(state).includes(action.cell)) return reject('space-blocked');

  const id = state.nextIds.raft;
  const rafts = [...state.rafts, { id, cell: action.cell }];
  const raftsToPlace = state.raftsToPlace.map((n, p) => (p === action.player ? n - 1 : n));
  const next = nextWith(raftsToPlace, action.player);
  const events: IslandEvent[] = [
    { type: 'raftPlaced', cause: 'setup', player: action.player, raftId: id, cell: action.cell },
  ];
  const base = { ...state, rafts, raftsToPlace, nextIds: { ...state.nextIds, raft: id + 1 } };
  if (next !== undefined) {
    return { ok: true, state: { ...base, phase: { kind: 'placeRafts', player: next } }, events };
  }
  // 布置結束：從起始玩家開始第 1 回合
  events.push({ type: 'turnStarted', player: 0, turn: 1 });
  const turn: IslandPhase = startTurn(base, 0);
  const turnsTaken = base.turnsTaken.map((n, p) => (p === 0 ? n + 1 : n));
  return { ok: true, state: { ...base, phase: turn, turnCount: 1, turnsTaken }, events };
}

/** 布置階段的合法動作（棋盤上其餘階段在後續 PR 補上） */
export function setupActions(state: IslandState): IslandAction[] {
  const { phase } = state;
  if (phase.kind === 'placeAdventurers') {
    const values = [...new Set(state.supply[phase.player]!)].sort((a, b) => a - b);
    return openTiles(state).flatMap((cell) =>
      values.map((value): IslandAction => ({
        type: 'placeAdventurer',
        player: phase.player,
        value,
        cell,
      })),
    );
  }
  if (phase.kind === 'placeRafts') {
    return openRaftCells(state).map((cell): IslandAction => ({
      type: 'placeRaft',
      player: phase.player,
      cell,
    }));
  }
  return [];
}
