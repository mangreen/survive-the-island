/** 把畫面資料換成給人看的文字。 */
import { ruleOptions, type Creature, type PlayerId, type PlayerView } from '@sti/rules';
import { t } from '../i18n';

/** 骰面的生物名：鯨魚面也能動烏賊，所以場上有烏賊時要說清楚（防禦烏賊就直接說烏賊） */
export function dieName(view: PlayerView, die: Creature, squidAttack?: boolean): string {
  if (die !== 'whale') return t.game.creatures[die];
  const whaleDie = t.game.whaleDie;
  if (squidAttack !== undefined) return squidAttack ? whaleDie.squid : t.game.creatures.whale;
  const squids = (view.squids?.length ?? 0) > 0;
  if (!squids) return t.game.creatures.whale;
  return view.whales.length > 0 ? whaleDie.both : whaleDie.squid;
}

export type SquidMode = 'off' | 'add' | 'replace';

/** 這局的烏賊模式 */
export const squidModeOf = (settings: PlayerView['settings']): SquidMode =>
  ruleOptions(settings).squid;

/** 鯨魚面（紅骰和潛水骰都有）依烏賊模式叫什麼：加入時兩種都會動，取代時只剩烏賊 */
export function whaleFaceName(mode: SquidMode): string {
  const whaleDie = t.game.whaleDie;
  return mode === 'off' ? t.game.creatures.whale : mode === 'add' ? whaleDie.both : whaleDie.squid;
}

/** 手牌的名稱與說明：鯨魚防禦、鯨魚潛行在烏賊加入或取代鯨魚時有不同說法 */
export function cardText(
  card: keyof typeof t.game.cards,
  mode: SquidMode,
): { readonly label: string; readonly effect: string } {
  if (mode !== 'off' && (card === 'whaleDefense' || card === 'whaleDive')) {
    return t.game.squidCards[mode][card];
  }
  return t.game.cards[card];
}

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
      return text.creature(name(phase.player), dieName(view, phase.die));
    case 'defend':
      return text.defend(name(phase.ask[0]!), dieName(view, phase.die, phase.squid === true));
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
