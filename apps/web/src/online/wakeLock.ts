/**
 * 線上對戰進行中讓螢幕保持開啟：手機自動鎖屏會讓連線中斷（房主的話整個房間會斷）。
 * 瀏覽器不支援、或被拒絕（省電模式、沒有使用者操作）時什麼都不做，遊戲照常；
 * 分頁切到背景時瀏覽器會自動放掉，回到前景再重新要一次。
 */
interface WakeLockSentinelLike {
  release(): Promise<void>;
  addEventListener(type: 'release', listener: () => void): void;
}
interface WakeLockApi {
  request(type: 'screen'): Promise<WakeLockSentinelLike>;
}
interface Env {
  readonly wakeLock?: WakeLockApi;
  /** 分頁現在看得到嗎 */
  visible(): boolean;
  /** 分頁回到前景時通知；回傳取消訂閱 */
  onVisible(run: () => void): () => void;
}

export function browserEnv(): Env {
  return {
    ...((navigator as { wakeLock?: WakeLockApi }).wakeLock
      ? { wakeLock: (navigator as unknown as { wakeLock: WakeLockApi }).wakeLock }
      : {}),
    visible: () => document.visibilityState === 'visible',
    onVisible(run) {
      const listener = () => {
        if (document.visibilityState === 'visible') run();
      };
      document.addEventListener('visibilitychange', listener);
      return () => document.removeEventListener('visibilitychange', listener);
    },
  };
}

/** 開始保持螢幕開啟；回傳的函式用來停止（離開房間時呼叫） */
export function keepScreenAwake(env: Env = browserEnv()): () => void {
  if (!env.wakeLock) return () => undefined;
  const api = env.wakeLock;
  let stopped = false;
  let held: WakeLockSentinelLike | null = null;
  let requesting = false;

  const acquire = async () => {
    if (stopped || held !== null || requesting || !env.visible()) return;
    requesting = true;
    try {
      const lock = await api.request('screen');
      if (stopped) return void (await lock.release().catch(() => undefined));
      held = lock;
      lock.addEventListener('release', () => {
        if (held === lock) held = null;
      });
    } catch {
      // 被拒絕（省電模式等）：不影響遊戲
    } finally {
      requesting = false;
    }
  };
  void acquire();
  const stopWatching = env.onVisible(() => void acquire());
  return () => {
    stopped = true;
    stopWatching();
    const lock = held;
    held = null;
    void lock?.release().catch(() => undefined);
  };
}
