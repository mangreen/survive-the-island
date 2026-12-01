import { createRoom, type GameRecord, type Seat } from '@sti/room';
import type { GameSettings } from '@sti/rules';
import { keepSave, replay, type Replayed } from './save';
import { createLocalSession, type Session } from './session';

/** 開局或接續一局；之後盤面每變一次就自動存檔 */
export function openSolo({ room, history }: Replayed): Session {
  return createLocalSession(room, 0, undefined, { history, onStep: () => keepSave(room) });
}

/** 開一局新的。一開局就存，上一局的存檔才不會在新局走第一步前被當成「上一局」 */
export function startSolo(settings: GameSettings): Session {
  const game = newRoom(settings);
  keepSave(game.room);
  return openSolo(game);
}

/** 真人坐第一個座位，其他是電腦。種子用瀏覽器的安全亂數，每局不同 */
function newRoom(settings: GameSettings): Replayed {
  // 只有 `vite build --mode uicheck` 的版本能從固定局面開始；正式版會整段刪掉
  if (import.meta.env.MODE === 'uicheck') {
    // tools/ui-check 放進頁面的固定局面
    const { uiCheckPosition: saved } = window as { uiCheckPosition?: GameRecord };
    if (saved) return replay(saved);
  }
  const [a, b, c, d, botSeed] = crypto.getRandomValues(new Uint32Array(5));
  const seats = Array.from({ length: settings.playerCount }, (_, i): Seat =>
    i === 0 ? 'human' : 'bot',
  );
  const room = createRoom({ settings, seed: [a!, b!, c!, d!], botSeed: botSeed!, seats });
  return { room, history: [] };
}
