/**
 * 連線遊戲中的離線提示：自己斷線（重連中）、別人斷線（等他回來／房主決定中／電腦暫時代打）。
 * 房主在寬限到了之後要選「電腦暫時代打」或「繼續等」（預設是代打）。
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { AwaySeat } from '@sti/peerhost';
import type { OnlineGuest } from '../game/guestPort';
import { t } from '../i18n';
import type { OnlineGame } from './OnlineScreens';
import type { LinkCause } from './route';

interface Props {
  readonly guest: OnlineGuest;
  readonly host: OnlineGame['host'];
  /** 名單（座位順序）；沒有名字的座位叫「玩家 n」 */
  readonly roster: readonly (string | null)[];
  /** 客人：斷線的原因（房主不在、連不上中繼、還不知道） */
  readonly cause?: LinkCause;
  /** 房主：自己到中繼的連線斷了（客人看起來斷線是因為房主自己斷線） */
  readonly relayDown?: boolean;
}

export const secondsLeft = (entry: AwaySeat, since: number, now: number): number =>
  Math.max(0, Math.ceil(((entry.graceMs ?? 0) - (Math.max(now, since) - since)) / 1000));

/** 客人斷線時要說誰斷線：知道房主不在就說房主，連不上中繼才說是自己的網路 */
export function offlineText(
  text: { reconnecting: string; reconnectingNetwork: string; reconnectingHostAway: string },
  cause: LinkCause,
): string {
  if (cause === 'host-away') return text.reconnectingHostAway;
  if (cause === 'network') return text.reconnectingNetwork;
  return text.reconnecting;
}

export function PresenceNotice({
  guest,
  host,
  roster,
  cause = 'unknown',
  relayDown = false,
}: Props) {
  const text = t.online.game;
  const state = useSyncExternalStore(guest.subscribe, guest.getState);
  // 房主按了「繼續等」的座位：提示收起來，只剩一行說明和「改由電腦代打」
  const [waiting, setWaiting] = useState<ReadonlySet<number>>(new Set());
  const [now, setNow] = useState(() => Date.now());
  const counting = state.away.some((entry) => entry.state === 'away');
  useEffect(() => {
    if (!counting) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [counting]);

  const nameOf = (seat: number) => roster[seat] ?? t.game.otherPlayer(seat + 1);
  const lines: React.ReactNode[] = [];
  if (relayDown) {
    // 房主自己到中繼的連線斷了：客人會一起「斷線」，那是結果，不是原因，所以只說房主自己的狀況
    lines.push(
      <p key="me" role="status">
        {text.reconnectingNetwork}
      </p>,
    );
  } else if (state.status === 'offline') {
    lines.push(
      <p key="me" role="status">
        {offlineText(text, cause)}
      </p>,
    );
  }
  for (const entry of relayDown ? [] : state.away) {
    if (entry.seat === state.seat) continue; // 自己的狀況上面已經說了
    const name = nameOf(entry.seat);
    if (entry.state === 'away') {
      lines.push(
        <p key={entry.seat} role="status">
          {text.away(name, secondsLeft(entry, state.awaySince, now))}
        </p>,
      );
    } else if (entry.state === 'auto') {
      lines.push(
        <p key={entry.seat} role="status">
          {text.auto(name)}
        </p>,
      );
    } else if (!host) {
      lines.push(
        <p key={entry.seat} role="status">
          {text.expiredGuest(name)}
        </p>,
      );
    } else if (waiting.has(entry.seat)) {
      lines.push(
        <p key={entry.seat} role="status">
          {text.waiting(name)}{' '}
          <button type="button" onClick={() => host.takeOver(entry.seat)}>
            {text.takeOverNow}
          </button>
        </p>,
      );
    } else {
      lines.push(
        <p key={entry.seat} role="alert">
          {text.expiredHost(name)}{' '}
          <button type="button" className="primary" onClick={() => host.takeOver(entry.seat)}>
            {text.takeOver}
          </button>{' '}
          <button
            type="button"
            onClick={() => {
              host.keepWaiting(entry.seat);
              setWaiting(new Set([...waiting, entry.seat]));
            }}
          >
            {text.keepWaiting}
          </button>
        </p>,
      );
    }
  }
  if (lines.length === 0) return null;
  return <div className="presence">{lines}</div>;
}
