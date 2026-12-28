import type { PlayerId } from '../types';
import { TERRAIN_ORDER } from './tiles';
import { hasAdventurersLeft } from './queries';
import type { IslandState, TurnPhase } from './types';

/** 一回合的移動數（ISL-T2） */
export const MOVES_PER_TURN = 3;

/** 回合開始：還有冒險者能救才能移動（ISL-T3），否則只能用能力板塊、拆 2 片板塊（ISL-W4） */
export function startTurn(state: IslandState, player: PlayerId): TurnPhase {
  const alive = hasAdventurersLeft(state, player);
  return {
    kind: 'turn',
    player,
    step: 'action',
    movesLeft: alive ? MOVES_PER_TURN : 0,
    swum: [],
    sinks: alive ? 1 : 2,
  };
}

/** 回合的共同欄位，用來組出同一回合的另一個步驟 */
export const turnBase = (phase: TurnPhase) =>
  ({
    kind: 'turn',
    player: phase.player,
    movesLeft: phase.movesLeft,
    swum: phase.swum,
    sinks: phase.sinks,
  }) as const;

/** 最薄的板塊所在的地形：先海灘、再森林、最後山（ISL-W1）；沒有板塊了回傳 undefined */
export function thinnestTerrain(state: IslandState) {
  const present = new Set(Object.values(state.tiles).map((tile) => tile.terrain));
  return TERRAIN_ORDER.find((terrain) => present.has(terrain));
}

/** 還要拆 left 片：還有板塊就進入拆板塊，沒有板塊可拆就直接進生物階段 */
export function nextSink(state: IslandState, phase: TurnPhase, left: number): TurnPhase {
  const base = turnBase(phase);
  return left > 0 && thinnestTerrain(state) !== undefined
    ? { ...base, step: 'sink', left }
    : { ...base, step: 'creatures' };
}
