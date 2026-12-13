/** 全遊戲共用的畫質設定與自動降級：把統計接到自動降級、把結果套到目前的場景。 */
import { useSyncExternalStore } from 'react';
import type { BoardScene, Quality, RenderStats } from './boardScene';
import { createAutoQuality } from './autoQuality';
import {
  effectiveQuality,
  loadQuality,
  saveQuality,
  type QualityChoice,
  type QualitySettings,
} from './qualitySettings';

let settings: QualitySettings = loadQuality();
let scene: BoardScene | null = null;
/** 這一次執行中自動降過級：給畫面顯示原因（不存檔） */
let downgradedFrom: Quality | null = null;
const auto = createAutoQuality(undefined, performance.now());
const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};
const apply = () => scene?.setQuality(effectiveQuality(settings));

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () =>
    auto.visibility(!document.hidden, performance.now()),
  );
}

export interface QualityView {
  readonly settings: QualitySettings;
  readonly effective: Quality;
  /** 這次執行中被自動降級前的畫質；沒降過是 null */
  readonly downgradedFrom: Quality | null;
}
let snapshot: QualityView = build();
function build(): QualityView {
  return { settings, effective: effectiveQuality(settings), downgradedFrom };
}
const refresh = () => {
  snapshot = build();
  notify();
};

export const quality = {
  get: () => snapshot,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  /** 場景準備好了：套上目前的畫質，之後設定一變就跟著變 */
  attach(next: BoardScene | null) {
    scene = next;
    if (next) {
      apply();
      auto.restart(performance.now());
    }
  },
  /** 場景每半秒回報一次；自動模式下太慢就降級 */
  report: (stats: RenderStats) => {
    if (settings.choice !== 'auto') return;
    const now = performance.now();
    const current = effectiveQuality(settings);
    const lower = auto.report(stats, current, now);
    if (lower === null) return;
    downgradedFrom = downgradedFrom ?? current;
    settings = { ...settings, cap: lower };
    saveQuality(settings);
    apply();
    refresh();
  },
  choose(choice: QualityChoice) {
    // 選「自動」就從高畫質重新偵測；選定的畫質不會被自動調整
    settings = { choice, cap: choice === 'auto' ? 'high' : settings.cap };
    downgradedFrom = null;
    saveQuality(settings);
    apply();
    auto.restart(performance.now());
    refresh();
  },
  /** 畫面上的「已自動降級」提示看過了 */
  dismissNote() {
    downgradedFrom = null;
    refresh();
  },
};

export const useQuality = (): QualityView => useSyncExternalStore(quality.subscribe, quality.get);
