import { describe, expect, it } from 'vitest';
import { AUTO_RULES, createAutoQuality } from './autoQuality';

const slow = { fps: 18, frames: 9 };
const fine = { fps: 58, frames: 29 };

/** 從 start 起每 500 毫秒回報一次，直到降級或次數用完；回傳 [降到哪一級, 第幾次、時間] */
function feed(
  auto: ReturnType<typeof createAutoQuality>,
  stats: { fps: number; frames: number },
  from: number,
  times: number,
) {
  let now = from;
  for (let i = 1; i <= times; i++) {
    now += 500;
    const result = auto.report(stats, 'high', now);
    if (result) return { result, at: now, count: i };
  }
  return { result: null, at: now, count: times };
}

describe('自動降級', () => {
  it('暖機期間再慢也不降', () => {
    const auto = createAutoQuality(AUTO_RULES, 0);
    expect(feed(auto, slow, 0, 7).result).toBeNull(); // 3.5 秒 < 暖機 4 秒
  });

  it('暖機後連續太慢（6 次約 3 秒）才降一級', () => {
    const auto = createAutoQuality(AUTO_RULES, 0);
    const { result, count } = feed(auto, slow, 4000, 20);
    expect(result).toBe('medium');
    expect(count).toBe(AUTO_RULES.slowReports);
  });

  it('中間只要有一次正常就重新數，短暫的卡頓不會降級', () => {
    const auto = createAutoQuality(AUTO_RULES, 0);
    let now = 4000;
    for (let round = 0; round < 10; round++) {
      for (let i = 0; i < AUTO_RULES.slowReports - 1; i++) {
        now += 500;
        expect(auto.report(slow, 'high', now)).toBeNull();
      }
      now += 500;
      expect(auto.report(fine, 'high', now)).toBeNull();
    }
  });

  it('降級後再暖機一次；繼續慢就再降，降到最低就停', () => {
    const auto = createAutoQuality(AUTO_RULES, 0);
    const first = feed(auto, slow, 4000, 20);
    expect(first.result).toBe('medium');
    // 剛降完的暖機期間不算
    expect(feed(auto, slow, first.at, 7).result).toBeNull();
    const second = (() => {
      let now = first.at + 4000;
      for (let i = 0; i < 20; i++) {
        now += 500;
        const r = auto.report(slow, 'medium', now);
        if (r) return r;
      }
      return null;
    })();
    expect(second).toBe('low');
    let now = first.at + 20000;
    for (let i = 0; i < 30; i++) {
      now += 500;
      expect(auto.report(slow, 'low', now)).toBeNull();
    }
  });

  it('分頁在背景或剛回來時不算', () => {
    const auto = createAutoQuality(AUTO_RULES, 0);
    auto.visibility(false, 5000);
    expect(feed(auto, slow, 5000, 20).result).toBeNull();
    auto.visibility(true, 15000);
    // 回來後 2 秒內不算（四次回報），之後才開始數
    expect(feed(auto, slow, 15000, 5).result).toBeNull();
    expect(feed(auto, slow, 17000, 10).result).toBe('medium');
  });

  it('restart（換畫質、新的一局）重新暖機；沒有影格的回報不算', () => {
    const auto = createAutoQuality(AUTO_RULES, 0);
    auto.restart(10000);
    expect(feed(auto, slow, 10000, 7).result).toBeNull();
    const idle = createAutoQuality(AUTO_RULES, 0);
    expect(feed(idle, { fps: 0, frames: 0 }, 4000, 30).result).toBeNull();
  });
});
