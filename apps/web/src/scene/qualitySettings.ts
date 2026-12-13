/**
 * 畫質設定：存在這台裝置的瀏覽器裡，不上傳。
 * 「自動」從高畫質開始，影格太低就一級一級降（見 autoQuality.ts）；降到哪一級記在 `cap`，
 * 下次開啟直接從那一級開始，免得每次都先卡一下。手動選定的畫質不會被自動調整。
 */
import type { Quality } from './boardScene';

export type QualityChoice = 'auto' | Quality;

export interface QualitySettings {
  readonly choice: QualityChoice;
  /** 自動模式目前的上限；手動選畫質時沒有作用 */
  readonly cap: Quality;
}

export const DEFAULT_QUALITY: QualitySettings = { choice: 'auto', cap: 'high' };

/** 由高到低 */
export const QUALITY_ORDER: readonly Quality[] = ['high', 'medium', 'low'];
export const CHOICES: readonly QualityChoice[] = ['auto', 'high', 'medium', 'low'];

const KEY = 'sti.quality';

const isQuality = (value: unknown): value is Quality =>
  value === 'high' || value === 'medium' || value === 'low';

export function cleanQuality(raw: unknown): QualitySettings {
  if (typeof raw !== 'object' || raw === null) return DEFAULT_QUALITY;
  const { choice, cap } = raw as { choice?: unknown; cap?: unknown };
  return {
    choice: choice === 'auto' || isQuality(choice) ? choice : DEFAULT_QUALITY.choice,
    cap: isQuality(cap) ? cap : DEFAULT_QUALITY.cap,
  };
}

/** 實際要用的畫質 */
export const effectiveQuality = (settings: QualitySettings): Quality =>
  settings.choice === 'auto' ? settings.cap : settings.choice;

/** 比目前低一級；已經最低就是 null */
export function lowerQuality(quality: Quality): Quality | null {
  return QUALITY_ORDER[QUALITY_ORDER.indexOf(quality) + 1] ?? null;
}

const browserStorage = (): Storage | undefined => {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
};

export function loadQuality(
  storage: Pick<Storage, 'getItem'> | undefined = browserStorage(),
): QualitySettings {
  try {
    const text = storage?.getItem(KEY);
    return text ? cleanQuality(JSON.parse(text)) : DEFAULT_QUALITY;
  } catch {
    return DEFAULT_QUALITY;
  }
}

export function saveQuality(
  settings: QualitySettings,
  storage: Pick<Storage, 'setItem'> | undefined = browserStorage(),
): void {
  try {
    storage?.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* 存不了就算了 */
  }
}
