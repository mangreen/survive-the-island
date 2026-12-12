/**
 * 客人斷線後自動重連：狀態變成 `offline` 就隔一陣子再連一次，連上了用同一張憑證接回座位。
 * 怎麼連（中繼、之後的直連）由呼叫端的 `connect` 決定，這裡只管時間表，所以可以用假計時器完整測試。
 * 間隔 1、2、3、5 秒之後固定 5 秒，一直試到房主那邊的寬限用完、房間不在了，或呼叫 `stop`。
 */
import type { OnlineGuest } from './guestPort';
import type { Timers } from './session';

type Link = Parameters<OnlineGuest['rebind']>[0];

export type ReconnectResult =
  /** 連上了，把這條連線接回去 */
  | { readonly kind: 'link'; readonly link: Link }
  /** 這次沒連上（網路還沒回來、中繼在喚醒中…），稍後再試 */
  | { readonly kind: 'retry' }
  /** 房間已經不在了：不用再試，這一局回不去 */
  | { readonly kind: 'gone' }
  /** 別的流程接手了（例如這位客人升級成新房主）：停止重連，連線由接手的人負責收掉 */
  | { readonly kind: 'handled' };

export interface ReconnectDeps {
  readonly connect: () => Promise<ReconnectResult>;
  readonly timers: Timers;
  /** 每次重試前等多久（毫秒）；用完最後一個就一直用最後一個 */
  readonly delays?: readonly number[];
}

export const RECONNECT_DELAYS: readonly number[] = [1000, 2000, 3000, 5000];

export function keepConnected(guest: OnlineGuest, deps: ReconnectDeps): { stop(): void } {
  const delays = deps.delays?.length ? deps.delays : RECONNECT_DELAYS;
  let attempt = 0;
  let timer: unknown = null;
  let running = false;
  let stopped = false;

  const check = () => {
    if (stopped) return;
    const { status } = guest.getState();
    if (status === 'playing') attempt = 0;
    if (status === 'offline' && !running && timer === null) {
      const wait = delays[Math.min(attempt, delays.length - 1)]!;
      attempt++;
      timer = deps.timers.set(() => void run(), wait);
    }
  };

  async function run() {
    timer = null;
    if (stopped || guest.getState().status !== 'offline') return;
    running = true;
    let result: ReconnectResult;
    try {
      result = await deps.connect();
    } catch {
      result = { kind: 'retry' };
    }
    running = false;
    if (stopped) {
      if (result.kind === 'link') result.link.close();
      return;
    }
    if (result.kind === 'link') guest.rebind(result.link);
    else if (result.kind === 'handled') {
      stopped = true;
      unsubscribe();
      return;
    } else if (result.kind === 'gone') {
      stopped = true;
      unsubscribe();
      guest.close();
      return;
    }
    check();
  }

  const unsubscribe = guest.subscribe(check);
  check();
  return {
    stop() {
      stopped = true;
      unsubscribe();
      if (timer !== null) deps.timers.clear(timer);
      timer = null;
    },
  };
}
