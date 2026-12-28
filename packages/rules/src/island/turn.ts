import type { PlayerId } from '../types';
import { hasAdventurersLeft } from './queries';
import type { IslandState, TurnPhase } from './types';

/** 一回合的移動數（ISL-T2） */
export const MOVES_PER_TURN = 3;

/** 回合開始：還有冒險者能救才能移動（ISL-T3），否則只能用能力板塊 */
export function startTurn(state: IslandState, player: PlayerId): TurnPhase {
  const movesLeft = hasAdventurersLeft(state, player) ? MOVES_PER_TURN : 0;
  return { kind: 'turn', player, step: 'action', movesLeft, swum: [] };
}
