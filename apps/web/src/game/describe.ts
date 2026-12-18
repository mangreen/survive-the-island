/** 把畫面資料換成給人看的文字。 */
import type { PlayerId, PlayerView } from '@sti/rules';
import { t } from '../i18n';

export type NameOf = (player: PlayerId) => string;

/** 寫進句子用：名字以數字結尾時（電腦 2）和後面的中文之間空一格 */
export const spaced =
  (name: NameOf): NameOf =>
  (player) => {
    const label = name(player);
    return /\d$/.test(label) ? `${label} ` : label;
  };

export function statusText(view: PlayerView, name: NameOf): string {
  const text = t.game.status;
  const { phase } = view;
  if (phase.kind === 'over') return text.over[phase.cause];
  if (phase.kind === 'placeExplorers') return text.placeExplorers(name(phase.player));
  if (phase.kind === 'placeBoats') return text.placeBoats(name(phase.player));
  switch (phase.step) {
    case 'move':
      return text.move(name(phase.player), phase.movesLeft);
    case 'creature':
      return text.creature(name(phase.player), t.game.creatures[phase.die]);
    case 'defend':
      return text.defend(name(phase.ask[0]!), t.game.creatures[phase.die]);
    case 'mini':
      return text.mini(name(phase.queue[0]!.player));
    case 'protect':
      return text.protect(name(phase.player));
    default:
      return text[phase.step](name(phase.player));
  }
}

/** 現在要做決定的人 */
export function playerToAct(view: PlayerView): PlayerId | null {
  const { phase } = view;
  if (phase.kind === 'over') return null;
  if (phase.kind === 'turn' && phase.step === 'defend') return phase.ask[0]!;
  if (phase.kind === 'turn' && phase.step === 'mini') return phase.queue[0]!.player;
  return phase.player;
}
