import { describe, expect, it } from 'vitest';
import { secondsLeft } from './PresenceNotice';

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
