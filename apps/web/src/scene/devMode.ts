/**
 * 開發者模式：單人離線擲骰時直接選骰面，測試用。只存在這台裝置，預設關。
 * 連線房間不收指定骰面（房間那邊會擋），所以這個開關只在單人離線的「設定」分頁出現。
 */
import { useSyncExternalStore } from 'react';

const KEY = 'sti.dev';

export function loadDev(storage: Pick<Storage, 'getItem'> | undefined = browserStorage()): boolean {
  try {
    const text = storage?.getItem(KEY);
    const raw: unknown = text ? JSON.parse(text) : null;
    const on = (raw as { on?: unknown } | null)?.on;
    return typeof on === 'boolean' ? on : false;
  } catch {
    return false;
  }
}

export function saveDev(
  on: boolean,
  storage: Pick<Storage, 'setItem'> | undefined = browserStorage(),
): void {
  try {
    storage?.setItem(KEY, JSON.stringify({ on }));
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

/** 多一道保險：網址要有 ?dev=1，設定裡才看得到開發者模式，也才會生效 */
export function devAllowed(search: string | undefined = globalThis.location?.search): boolean {
  try {
    return new URLSearchParams(search ?? '').get('dev') === '1';
  } catch {
    return false;
  }
}

let enabled = loadDev();
const listeners = new Set<() => void>();

export const dev = {
  enabled: () => enabled && devAllowed(),
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  set(on: boolean) {
    enabled = on;
    saveDev(on);
    for (const listener of listeners) listener();
  },
};

export const useDevMode = (): boolean => useSyncExternalStore(dev.subscribe, dev.enabled);
