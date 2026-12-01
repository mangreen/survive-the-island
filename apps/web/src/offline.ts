/** 斷網可玩：正式版才註冊 service worker（見 pwa/sw.js）。有新版本時讓玩家決定什麼時候換。 */

export interface OfflineState {
  /** 遊戲檔案已經全部存進瀏覽器 */
  readonly ready: boolean;
  /** 有新版本在等著接手時才有；呼叫後換版並重新整理 */
  readonly update: (() => void) | null;
}

let state: OfflineState = { ready: false, update: null };
const listeners = new Set<() => void>();
const set = (next: Partial<OfflineState>) => {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
};

export const offlineStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  get: () => state,
};

export function registerOffline(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const container = navigator.serviceWorker;
  let asked = false;
  // 只有玩家按了更新才重新整理；第一次安裝接手時不打斷
  container.addEventListener('controllerchange', () => {
    if (asked) window.location.reload();
  });
  const offer = (worker: ServiceWorker) =>
    set({
      update: () => {
        asked = true;
        worker.postMessage('skip-waiting');
      },
    });
  container
    .register('./sw.js')
    .then((registration) => {
      if (registration.waiting && container.controller) offer(registration.waiting);
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        worker?.addEventListener('statechange', () => {
          // 已經有舊版在管這個頁面，裝好的才算「新版本」
          if (worker.state === 'installed' && container.controller) offer(worker);
        });
      });
      // 有可以接手的版本，代表檔案都存好了
      return container.ready;
    })
    .then(() => set({ ready: true }))
    // 瀏覽器不給裝（例如不是 https）就照常連網玩
    .catch(() => {});
}
