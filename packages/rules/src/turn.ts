/** 回合流程。 */
import type { GameState, Phase, PlayerId } from './types';

const MOVES_PER_TURN = 3;

/** TURN-3、TURN-5：自己在棋盤上沒有人時跳過移動 */
export function moveStart(state: GameState, player: PlayerId): Phase {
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

/**
 * TURN-1、TURN-2：手上有牌就停下來問要不要打。用張數判斷（張數是公開的），
 * 從停不停看不出手上是哪一種。
 */
export function turnStart(state: GameState, player: PlayerId): Phase {
  if (state.hands[player]!.length === 0) return moveStart(state, player);
  return { kind: 'turn', player, step: 'play', movesLeft: 0, spent: [] };
}
