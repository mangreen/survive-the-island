/**
 * 每一步的限時倒數：房主有設限時、輪到的是真人時，所有人看到同一個倒數（誰、還剩幾秒）。
 * 時間到由電腦替他走這一步，會短暫顯示「某某時間到，電腦替他走了這一步」。
 * 剩 10 秒以內變紅色並加粗（文字也會說，不只靠顏色）。
 *
 * 放在操作面板最上面的狀態列（GameScreen 的 `clock`），不浮在場景上，所以不會蓋住場景的提示；
 * 兩個元素直接放進狀態列的格子裡（`.turn-clock` 在「剩下的地形」那一列的右邊，`.turn-notice` 另佔一列）。
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { OnlineGuest } from '../game/guestPort';
import { t } from '../i18n';

interface Props {
  readonly guest: OnlineGuest;
  /** 名單（座位順序）；沒有名字的座位叫「玩家 n」 */
  readonly roster: readonly (string | null)[];
}

/** 剩下幾秒（無條件進位，不小於 0）；時鐘比收到的時間早時當作剛收到 */
export const clockSeconds = (ms: number, since: number, now: number): number =>
  Math.max(0, Math.ceil((ms - (Math.max(now, since) - since)) / 1000));

export const URGENT_SECONDS = 10;
/** 「時間到」的說明顯示多久（毫秒） */
const NOTICE_MS = 5000;

export function TurnClock({ guest, roster }: Props) {
  const state = useSyncExternalStore(guest.subscribe, guest.getState);
  const [now, setNow] = useState(() => Date.now());
  const running = state.clock !== null;
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [running]);

  // 「時間到」的說明：出現後幾秒自己消失（記下「已收掉的是第幾步」，同一件事不會重複跳出來）
  const timeout = state.lastTimeout;
  const [dismissed, setDismissed] = useState<number | null>(null);
  const timeoutStep = timeout?.step ?? null;
  useEffect(() => {
    if (timeoutStep === null) return;
    const id = setTimeout(() => setDismissed(timeoutStep), NOTICE_MS);
    return () => clearTimeout(id);
  }, [timeoutStep]);

  const nameOf = (seat: number) => roster[seat] ?? t.game.otherPlayer(seat + 1);
  const clock = state.clock;
  const seconds = clock ? clockSeconds(clock.ms, clock.since, now) : 0;
  const urgent = clock !== null && seconds <= URGENT_SECONDS;
  return (
    <>
      {clock && (
        <div className="turn-clock" aria-live="off">
          <span className={urgent ? 'urgent' : undefined} role="timer">
            {clock.actor === state.seat
              ? t.online.game.clockYou(seconds)
              : t.online.game.clockOther(nameOf(clock.actor), seconds)}
          </span>
        </div>
      )}
      {timeout && dismissed !== timeout.step && (
        <div className="turn-notice" role="status">
          {t.online.game.timedOut(nameOf(timeout.seat))}
        </div>
      )}
    </>
  );
}
