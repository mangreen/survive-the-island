import { describe, expect, it } from 'vitest';
import { offlineText, secondsLeft } from './PresenceNotice';

describe('離線倒數', () => {
  const entry = { seat: 1, state: 'away', graceMs: 60_000 } as const;
  it('從收到的那一刻往下數，無條件進位，不會小於 0', () => {
    expect(secondsLeft(entry, 1000, 1000)).toBe(60);
    expect(secondsLeft(entry, 1000, 1001)).toBe(60);
    expect(secondsLeft(entry, 1000, 31_000)).toBe(30);
    expect(secondsLeft(entry, 1000, 60_999)).toBe(1);
    expect(secondsLeft(entry, 1000, 61_000)).toBe(0);
    expect(secondsLeft(entry, 1000, 999_999)).toBe(0);
  });
  it('時鐘比收到時間還早（元件剛建立、時間還沒更新）時當作剛收到', () => {
    expect(secondsLeft(entry, 5000, 1000)).toBe(60);
  });
});

describe('自己斷線時的說法', () => {
  const text = {
    reconnecting: '連線中斷了',
    reconnectingNetwork: '你的網路斷了',
    reconnectingHostAway: '房主暫時離開了',
  };
  it('知道房主不在就說房主；連不上中繼才說是自己的網路；還不知道就用中性說法', () => {
    expect(offlineText(text, 'host-away')).toBe('房主暫時離開了');
    expect(offlineText(text, 'network')).toBe('你的網路斷了');
    expect(offlineText(text, 'unknown')).toBe('連線中斷了');
  });
});
