/** 房主：每位客人的連線現在走直連還是中繼（只算在線的），給畫面顯示用 */
import type { Route } from '@sti/peerhost';

export interface PeerRoutes {
  /** `route` 為 null 表示這條連線結束了 */
  set(peer: number, route: Route | null): void;
  /** 目前各有幾條（字串快照：`useSyncExternalStore` 需要穩定的值） */
  snapshot(): string;
  counts(): { direct: number; relay: number };
  subscribe(listener: () => void): () => void;
}

export function createPeerRoutes(): PeerRoutes {
  const routes = new Map<number, Route>();
  const listeners = new Set<() => void>();
  const counts = () => {
    let direct = 0;
    for (const route of routes.values()) if (route === 'direct') direct++;
    return { direct, relay: routes.size - direct };
  };
  return {
    set(peer, route) {
      const before = routes.get(peer) ?? null;
      if (before === route) return;
      if (route === null) routes.delete(peer);
      else routes.set(peer, route);
      for (const listener of listeners) listener();
    },
    snapshot: () => {
      const { direct, relay } = counts();
      return `${direct}/${relay}`;
    },
    counts,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
