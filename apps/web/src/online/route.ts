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
