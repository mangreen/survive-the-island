/**
 * `?designs=squid` 用的示範局面：烏賊擲到潛水骰（鯨魚面＋3 格）時，選目的地的畫面怎麼標示。
 * 這裡只做「哪些格子、為什麼」的計算，畫面在 SquidDemoScreen。
 * 可走的格子直接問規則引擎（legalActions），標示的原因再由公開的盤面資料推出來。
 */
import { CELLS, hexKey, legalActions, neighbors, type CellKey, type GameState } from '@sti/rules';
import { scenario } from '@sti/rules/testing';

/** 為什麼烏賊到了這格就得停下（規則書 The Giant Squid） */
export type StopReason = 'boat' | 'whale' | 'land';

export interface SquidPlan {
  readonly state: GameState;
  readonly squid: CellKey;
  /** 可以去的格子，依序編號 1、2、3…（和遊戲裡的目標編號一樣） */
  readonly targets: readonly CellKey[];
  /** 可以去、但到了就得停下的格子（每格一個原因；載人船、鯨魚優先於相鄰陸地） */
  readonly stops: ReadonlyMap<CellKey, StopReason>;
  /** 三格內看起來走得到、其實走不到的格子：要先經過哪一個停止格 */
  readonly blocked: ReadonlyMap<CellKey, CellKey>;
}

const SQUID_STEPS = 3;

/** 這格為什麼會讓烏賊停下；不會停回傳 null */
export function stopReason(state: GameState, cell: CellKey): StopReason | null {
  const crewed = state.boats.some(
    (boat) =>
      boat.cell === cell &&
      state.explorers.some((e) => e.at.kind === 'boat' && e.at.boat === boat.id),
  );
  if (crewed) return 'boat';
  if (state.whales.some((whale) => whale.cell === cell)) return 'whale';
  const land = neighbors(cell).some(
    (next) =>
      state.tiles[next] !== undefined &&
      state.explorers.some((e) => e.at.kind === 'tile' && e.at.cell === next),
  );
  return land ? 'land' : null;
}

/** 海格之間的步數（只走海；不管停不停） */
function distances(state: GameState, from: CellKey, limit: number): Map<CellKey, number> {
  const seen = new Map<CellKey, number>([[from, 0]]);
  let frontier = [from];
  for (let step = 1; step <= limit; step++) {
    const next: CellKey[] = [];
    for (const cell of frontier)
      for (const around of neighbors(cell)) {
        if (seen.has(around) || state.tiles[around] !== undefined) continue;
        seen.set(around, step);
        next.push(around);
      }
    frontier = next;
  }
  return seen;
}

export function planSquid(state: GameState): SquidPlan {
  const squid = state.squids![0]!.cell;
  const ends: CellKey[] = [];
  for (const action of legalActions(state)) {
    if (action.type !== 'diveMove' || action.piece.kind !== 'squid') continue;
    const end = action.path.at(-1);
    if (end !== undefined && !ends.includes(end)) ends.push(end);
  }
  const stops = new Map<CellKey, StopReason>();
  for (const cell of ends) {
    const reason = stopReason(state, cell);
    if (reason) stops.set(cell, reason);
  }
  // 走不到：三格內、不是可去的格子，而且每一條最短路線都要先經過某個停止格
  const fromSquid = distances(state, squid, SQUID_STEPS);
  const blocked = new Map<CellKey, CellKey>();
  for (const [cell, distance] of fromSquid) {
    if (cell === squid || ends.includes(cell)) continue;
    const from = distances(state, cell, SQUID_STEPS);
    for (const stop of stops.keys()) {
      if ((fromSquid.get(stop) ?? 99) + (from.get(stop) ?? 99) === distance) {
        blocked.set(cell, stop);
        break;
      }
    }
  }
  return { state, squid, targets: ends, stops, blocked };
}

/** 擲到潛水骰鯨魚面＋3 格：烏賊所在格、人物、載人船與鯨魚都在 `setup` 裡 */
export function squidState(setup: {
  readonly explorers: readonly (readonly [number, CellKey])[];
  readonly squid: CellKey;
  readonly boats?: readonly CellKey[];
  readonly boatCrew?: readonly (readonly [number, number])[];
  readonly whales?: readonly CellKey[];
}): GameState {
  const base = scenario({
    explorers: [
      ...setup.explorers.map(([owner, cell]) => [owner, { kind: 'tile' as const, cell }] as const),
      ...(setup.boatCrew ?? []).map(
        ([owner, boat]) => [owner, { kind: 'boat' as const, boat }] as const,
      ),
    ],
    boats: setup.boats ?? [],
    whales: setup.whales ?? [],
    squids: [setup.squid],
    rules: { squid: 'add' },
  });
  return {
    ...base,
    phase: {
      kind: 'turn',
      player: 0,
      step: 'dive',
      face: 'whale',
      reach: 3,
      movesLeft: 1,
      spent: [],
    },
  };
}

export const seaCells = (): CellKey[] => CELLS.map(hexKey);
