/** 自然模式怎麼看局勢（ROOM-4）。 */
import type { GameState, PlayerId } from './types';

/** 獲救最多者領先，同數比場上剩下的人數；兩項都同分就一起算領先（Q12） */
export function leaders(state: GameState): PlayerId[] {
  const standing = Array.from({ length: state.settings.playerCount }, (_, player) => {
    const own = state.explorers.filter((e) => e.owner === player);
    const rescued = own.filter((e) => e.at.kind === 'safe').length;
    const remaining = own.filter((e) => e.at.kind !== 'safe' && e.at.kind !== 'lost').length;
    return { player, rescued, remaining };
  });
  const [best] = [...standing].sort((a, b) => b.rescued - a.rescued || b.remaining - a.remaining);
  return standing
    .filter((s) => s.rescued === best!.rescued && s.remaining === best!.remaining)
    .map((s) => s.player);
}
