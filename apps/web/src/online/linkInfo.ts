/** 連線狀況的說明文字與品質等級：玩家欄那條細列用 */
import type { Route } from '@sti/peerhost';
import { t } from '../i18n';

export type Quality = 'good' | 'fair' | 'poor' | 'unknown';

/** 客人看到的是自己這條連線；房主看到的是每位客人現在走直連還是中繼 */
export type LinkInfo =
  | { readonly kind: 'guest'; readonly route: Route; readonly rtt: number | null }
  | { readonly kind: 'host'; readonly direct: number; readonly relay: number };

/** 來回時間的分級（暫訂）：< 120 毫秒順暢、< 300 稍慢、其餘很慢 */
export function qualityOf(rtt: number | null): Quality {
  if (rtt === null) return 'unknown';
  return rtt < 120 ? 'good' : rtt < 300 ? 'fair' : 'poor';
}

export function describeLink(info: LinkInfo): { text: string; quality: Quality } {
  const text = t.online.game.link;
  if (info.kind === 'host') {
    return {
      text: info.direct + info.relay === 0 ? text.hostNone : text.host(info.direct, info.relay),
      quality: 'unknown',
    };
  }
  const route = text.route[info.route];
  return {
    text: info.rtt === null ? route : `${route}・${Math.round(info.rtt)} ms`,
    quality: qualityOf(info.rtt),
  };
}
