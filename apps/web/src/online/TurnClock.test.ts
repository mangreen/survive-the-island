import { describe, expect, it } from 'vitest';
import { clockSeconds } from './TurnClock';

describe('clockSeconds', () => {
  it('無條件進位：還剩 29.1 秒顯示 30', () => {
    expect(clockSeconds(30_000, 1000, 1900)).toBe(30);
    expect(clockSeconds(30_000, 1000, 2000)).toBe(29);
  });

  it('時間到了顯示 0，不會變負數', () => {
    expect(clockSeconds(30_000, 0, 30_000)).toBe(0);
    expect(clockSeconds(30_000, 0, 99_000)).toBe(0);
  });

  it('現在比收到的時間早（時鐘有誤差）時當作剛收到', () => {
    expect(clockSeconds(30_000, 5000, 4000)).toBe(30);
  });
});
