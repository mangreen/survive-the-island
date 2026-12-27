import type { PlayerView } from '@sti/rules';
import { PLAYER_COLORS } from '../paper/palette';
import type { Subject } from './choices';

/**
 * 船和三種生物的代表色（人物是玩家色）。要和六個玩家色、棋盤上的框線色
 * （可選綠 #4dff3a、目標紅 #ff3b1f）都拉開，`tint.test.ts` 用 OKLab 色差把關。
 */
export const TINTS = {
  boat: '#5e3a1c',
  serpent: '#b3121f',
  shark: '#0f7a35',
  whale: '#1b2fb0',
  /**
   * 烏賊本身是珊瑚紅，但珊瑚紅離玩家的橘色（差 7.5）和粉紅太近、過不了「差 17」的門檻；
   * 在這條門檻下，離珊瑚紅最近的可用色是這個灰粉（差約 13）。只用在按鈕色帶與編號牌，
   * 場上的烏賊紙偶仍是珊瑚紅。
   */
  squid: '#a87878',
  dolphin: '#050a18',
} as const;

/**
 * 棋子的代表色：人物是玩家顏色、船棕色、海蛇紅、鯊魚綠、鯨魚藍。
 * 按鈕左邊的色帶和棋盤上的編號牌用同一個顏色；沒有代表色的（選格子）回傳 null。
 */
export function subjectTint(view: PlayerView, subject: Subject): string | null {
  switch (subject.kind) {
    case 'value':
      return PLAYER_COLORS[subject.color]!;
    case 'explorer':
      return PLAYER_COLORS[view.explorers.find((e) => e.id === subject.id)!.color]!;
    case 'boat':
      return TINTS.boat;
    case 'creature':
      return TINTS[subject.creature];
    case 'dolphin':
      return TINTS.dolphin;
    case 'squid':
      return TINTS.squid;
    case 'cell':
      return null;
  }
}
