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
      // 暫用鯨魚色；M8-7 紙雕樣張定案後再給烏賊自己的顏色
      return TINTS.whale;
    case 'cell':
      return null;
  }
}
