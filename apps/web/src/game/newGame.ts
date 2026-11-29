import { createRoom, type Seat } from '@sti/room';
import type { GameSettings } from '@sti/rules';
import { createLocalSession, type Session } from './session';

/** 開一局全電腦的對局。種子用瀏覽器的安全亂數，每局不同 */
export function startWatching(settings: GameSettings): Session {
  const [a, b, c, d, botSeed] = crypto.getRandomValues(new Uint32Array(5));
  const seats = Array.from({ length: settings.playerCount }, (): Seat => 'bot');
  const room = createRoom({ settings, seed: [a!, b!, c!, d!], botSeed: botSeed!, seats });
  return createLocalSession(room, 0);
}
