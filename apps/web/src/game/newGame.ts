import { createRoom, type Seat } from '@sti/room';
import type { GameSettings } from '@sti/rules';
import { createLocalSession, type Session } from './session';

/** 真人坐第一個座位，其他是電腦。種子用瀏覽器的安全亂數，每局不同 */
export function startSolo(settings: GameSettings): Session {
  const [a, b, c, d, botSeed] = crypto.getRandomValues(new Uint32Array(5));
  const seats = Array.from({ length: settings.playerCount }, (_, i): Seat =>
    i === 0 ? 'human' : 'bot',
  );
  const room = createRoom({ settings, seed: [a!, b!, c!, d!], botSeed: botSeed!, seats });
  return createLocalSession(room, 0);
}
