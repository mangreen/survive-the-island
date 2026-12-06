import type { PlayerView } from '@sti/rules';
import { PALETTE, PLAYER_COLORS } from '../paper/palette';
import type { Subject } from './choices';

/** 船的代表色：棕色（比船身亮一些，疊在深色描邊的數字上才讀得出來） */
const BOAT = '#a2622f';

/**
 * 棋子的代表色：人物是玩家顏色、船棕色、海蛇紅、鯊魚綠、鯨魚藍。
 * 按鈕左邊的色帶和棋盤上的編號牌用同一個顏色；沒有代表色的（選格子）回傳 null。
 * 生物用各自「重點色」那個比較鮮豔的版本，在沙地和海面上都看得清楚。
 */
export function subjectTint(view: PlayerView, subject: Subject): string | null {
  switch (subject.kind) {
    case 'value':
      return PLAYER_COLORS[subject.color]!;
    case 'explorer':
      return PLAYER_COLORS[view.explorers.find((e) => e.id === subject.id)!.color]!;
    case 'boat':
      return BOAT;
    case 'creature':
      return {
        serpent: PALETTE.serpentStripe,
        shark: PALETTE.sharkSheen,
        whale: PALETTE.whaleStripe,
      }[subject.creature];
    case 'cell':
      return null;
  }
}
