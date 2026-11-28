/** 回合流程。 */
import type { GameState, Phase, PlayerId } from './types';

const MOVES_PER_TURN = 3;

/** TURN-3、TURN-5：自己在棋盤上沒有人時跳過移動 */
export function turnStart(state: GameState, player: PlayerId): Phase {
  const canMove = state.explorers.some(
    ({ owner, at }) => owner === player && at.kind !== 'safe' && at.kind !== 'lost',
  );
  return {
    kind: 'turn',
    player,
    step: canMove ? 'move' : 'sink',
    movesLeft: canMove ? MOVES_PER_TURN : 0,
    spent: [],
  };
}
