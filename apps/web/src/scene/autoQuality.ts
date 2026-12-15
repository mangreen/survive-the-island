/**
 * 自動降級：看每半秒一次的影格統計，連續太慢就降一級。
 * 純邏輯（沒有計時器、沒有 DOM），時間由呼叫端給，容易測。
 *
 * 避開誤判：
 * - 剛開始或剛換畫質的前幾秒不算（著色器編譯、紋理上傳會卡一下）；
 * - 分頁剛從背景回來的一小段不算（第一格的間隔是整段背景時間）；
 * - 只算「連續」太慢：中間只要有一次正常就重新數，短暫的大演出不會觸發；
 * - 只降不升，免得在門檻附近來回切換；要回高畫質由玩家手動選。
 */
import type { RenderStats, Quality } from './boardScene';
import { lowerQuality } from './qualitySettings';

export interface AutoQualityRules {
  /** 低於這個平均 FPS 算太慢（目標是 30，留一點量測誤差） */
  readonly slowFps: number;
  /** 連續幾次統計（每次約半秒）都太慢才降 */
  readonly slowReports: number;
  /** 開始或換畫質後先不算多久（毫秒） */
  readonly warmupMs: number;
  /** 分頁回到前景後先不算多久（毫秒） */
  readonly resumeMs: number;
}

export const AUTO_RULES: AutoQualityRules = {
  slowFps: 26,
  slowReports: 6,
  warmupMs: 4000,
  resumeMs: 2000,
};

export interface AutoQuality {
  /** 回傳要降到哪一級；不用降就是 null */
  report(stats: Pick<RenderStats, 'fps' | 'frames'>, current: Quality, now: number): Quality | null;
  /** 換了畫質（或開始新的一局）：重新暖機、重新數 */
  restart(now: number): void;
  /** 分頁看得見或看不見了 */
  visibility(visible: boolean, now: number): void;
}

export function createAutoQuality(rules: AutoQualityRules = AUTO_RULES, start = 0): AutoQuality {
  let quietUntil = start + rules.warmupMs;
  let slow = 0;
  let hidden = false;
  return {
    report(stats, current, now) {
      if (hidden || now < quietUntil || stats.frames === 0) {
        slow = 0;
        return null;
      }
      slow = stats.fps < rules.slowFps ? slow + 1 : 0;
      if (slow < rules.slowReports) return null;
      const next = lowerQuality(current);
      slow = 0;
      quietUntil = now + rules.warmupMs;
      return next;
    },
    restart(now) {
      quietUntil = now + rules.warmupMs;
      slow = 0;
    },
    visibility(visible, now) {
      hidden = !visible;
      slow = 0;
      if (visible) quietUntil = Math.max(quietUntil, now + rules.resumeMs);
    },
  };
}
