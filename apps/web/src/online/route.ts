/** 這條連線現在走中繼還是直連：給畫面顯示用的小型可訂閱狀態 */
import type { Route } from '@sti/peerhost';

export interface RouteStore {
  get(): Route;
  set(route: Route): void;
  subscribe(listener: () => void): () => void;
}

export function createRouteStore(): RouteStore {
  let route: Route = 'relay';
  const listeners = new Set<() => void>();
  return {
    get: () => route,
    set(next) {
      if (next === route) return;
      route = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/** 可訂閱的單一值：畫面用 useSyncExternalStore 讀 */
export interface ValueStore<T> {
  get(): T;
  set(value: T): void;
  subscribe(listener: () => void): () => void;
}

export function createValueStore<T>(initial: T): ValueStore<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next) {
      if (next === value) return;
      value = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/**
 * 客人斷線時知道多少原因：還沒判斷出來（unknown）、連得上中繼但房主不在（host-away）、
 * 連不上中繼（network，多半是自己的網路）。重連每試一次就更新。
 */
export type LinkCause = 'unknown' | 'host-away' | 'network';
