/** 「效能顯示」：在畫面左上角顯示 FPS、最慢 1%、draw calls、三角形。存在這台裝置，預設關。 */
import { useSyncExternalStore } from 'react';
import type { RenderStats } from './boardScene';

const KEY = 'sti.perf';

export function loadPerf(
  storage: Pick<Storage, 'getItem'> | undefined = browserStorage(),
): boolean {
  try {
    const text = storage?.getItem(KEY);
    const raw: unknown = text ? JSON.parse(text) : null;
    const show = (raw as { show?: unknown } | null)?.show;
    return typeof show === 'boolean' ? show : false;
  } catch {
    return false;
  }
}

export function savePerf(
  on: boolean,
  storage: Pick<Storage, 'setItem'> | undefined = browserStorage(),
): void {
  try {
    storage?.setItem(KEY, JSON.stringify({ show: on }));
  } catch {
    /* 存不了就算了 */
  }
}

function browserStorage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

let shown = loadPerf();
let latest: RenderStats | null = null;
const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};

export const perf = {
  enabled: () => shown,
  latest: () => latest,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  /** 場景每半秒回報一次；關著的時候什麼都不做，不多耗效能 */
  report(stats: RenderStats) {
    if (!shown) return;
    latest = stats;
    notify();
  },
  set(on: boolean) {
    shown = on;
    if (!on) latest = null;
    savePerf(on);
    notify();
  },
};

export const usePerfOn = (): boolean => useSyncExternalStore(perf.subscribe, perf.enabled);
export const usePerfStats = (): RenderStats | null =>
  useSyncExternalStore(perf.subscribe, perf.latest);
