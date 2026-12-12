/**
 * 房主換人之後的說明（一次性）：新房主看到「你接手了」，其他客人看到「局面退回了幾步」。
 * 按「知道了」收起；新的撤回通知會再出現。
 */
import { useState, useSyncExternalStore } from 'react';
import type { OnlineGuest } from '../game/guestPort';
import { t } from '../i18n';

interface Props {
  readonly guest: OnlineGuest;
  /** 這個房主是接手來的 */
  readonly promoted: boolean;
  /** 這位客人是被換下來的舊房主 */
  readonly wasHost?: boolean;
}

export function SuccessionNotice({ guest, promoted, wasHost = false }: Props) {
  const text = t.online.game;
  const { rollback } = useSyncExternalStore(guest.subscribe, guest.getState);
  const [seenPromoted, setSeenPromoted] = useState(false);
  const [seenDemoted, setSeenDemoted] = useState(false);
  const [seenRollback, setSeenRollback] = useState<unknown>(null);
  const message =
    promoted && !seenPromoted
      ? text.promoted
      : wasHost && !seenDemoted
        ? text.demoted
        : rollback && rollback !== seenRollback
          ? text.rollback(Math.max(1, rollback.from - rollback.to))
          : null;
  if (!message) return null;
  const dismiss = () =>
    promoted && !seenPromoted
      ? setSeenPromoted(true)
      : wasHost && !seenDemoted
        ? setSeenDemoted(true)
        : setSeenRollback(rollback);
  return (
    <div className="presence" role="status">
      <p>
        {message}{' '}
        <button type="button" onClick={dismiss}>
          {text.dismiss}
        </button>
      </p>
    </div>
  );
}
