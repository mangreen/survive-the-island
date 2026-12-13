import { describe, expect, it } from 'vitest';
import { barHits, DRUMS, humanize, intensityAt, PHRASE_BARS, PULSES, pulseSeconds } from './music';
import { MAX_CUE_MS } from './recipes';

const drums = (bar: number, level: number) => barHits(bar, level).map((hit) => hit.drum);

describe('背景音樂：打擊樂規則', () => {
  it('每一下都落在小節內，而且按脈衝排好', () => {
    for (const level of [0, 0.3, 0.6, 1]) {
      for (let bar = 0; bar < PHRASE_BARS * 2; bar++) {
        const hits = barHits(bar, level);
        expect(hits.length).toBeGreaterThan(0);
        for (const hit of hits) {
          expect(hit.pulse).toBeGreaterThanOrEqual(0);
          expect(hit.pulse).toBeLessThan(PULSES);
          expect(hit.accent).toBeGreaterThan(0);
          expect(hit.accent).toBeLessThanOrEqual(1.2);
        }
        const pulses = hits.map((hit) => hit.pulse);
        expect(pulses).toEqual([...pulses].sort((a, b) => a - b));
      }
    }
  });

  it('結果固定：不用亂數，同樣的輸入永遠同樣的結果', () => {
    expect(barHits(5, 0.6)).toEqual(barHits(5, 0.6));
    expect(humanize(3, 4)).toEqual(humanize(3, 4));
  });

  it('強度越高層數越多：低音鼓與鈴 → 手鼓 → 沙鈴 → 說話鼓', () => {
    const quiet = drums(0, 0);
    expect(quiet).toContain('dun');
    expect(quiet).toContain('bellHigh');
    expect(quiet).not.toContain('shaker');
    expect(quiet).not.toContain('slap');
    expect(drums(0, 0.25)).toContain('slap');
    expect(drums(0, 0.4)).toContain('shaker');
    expect(drums(1, 0.8)).toContain('talkUp');
    const counts = [0, 0.25, 0.4, 0.6, 0.8].map((level) => barHits(0, level).length);
    expect(counts).toEqual([...counts].sort((a, b) => a - b));
    expect(new Set(counts).size).toBe(counts.length);
  });

  it('鈴用標準的七下骨架（2-2-1-2-2-2-1）', () => {
    const bells = barHits(0, 0)
      .filter((hit) => hit.drum === 'bellHigh' || hit.drum === 'bellLow')
      .map((hit) => hit.pulse);
    expect(bells).toEqual([0, 2, 4, 5, 7, 9, 11]);
  });

  it('每四小節的最後一小節用通鼓收尾，其他小節沒有', () => {
    expect(drums(PHRASE_BARS - 1, 0.5)).toContain('tom');
    expect(drums(0, 0.5)).not.toContain('tom');
    expect(drums(PHRASE_BARS, 0.5)).not.toContain('tom');
    // 通鼓在最後一拍，漸強
    const toms = barHits(PHRASE_BARS - 1, 0.5).filter((hit) => hit.drum === 'tom');
    expect(toms.map((hit) => hit.pulse)).toEqual([9, 10, 11]);
    expect(toms[2]!.accent).toBeGreaterThan(toms[0]!.accent);
  });

  it('速度隨強度加快，範圍在 104 到 124 拍／分', () => {
    const bpm = (level: number) => 60 / (pulseSeconds(level) * 3);
    expect(Math.round(bpm(0))).toBe(104);
    expect(Math.round(bpm(1))).toBe(124);
    expect(pulseSeconds(0.5)).toBeLessThan(pulseSeconds(0));
    expect(pulseSeconds(-4)).toBe(pulseSeconds(0));
    expect(pulseSeconds(9)).toBe(pulseSeconds(1));
  });

  it('強度隨時間爬升到頂就停；遊戲推動只額外加一點，總共不超過 1', () => {
    expect(intensityAt(0)).toBe(0);
    expect(intensityAt(70)).toBeGreaterThan(intensityAt(10));
    expect(intensityAt(140)).toBeCloseTo(0.85);
    expect(intensityAt(9999)).toBeCloseTo(0.85);
    expect(intensityAt(9999, 1)).toBe(1);
    expect(intensityAt(-5)).toBe(0);
    expect(intensityAt(0, 1)).toBeCloseTo(0.3);
  });

  it('每一下的人味偏差很小：不會把節奏打散', () => {
    for (let bar = 0; bar < 16; bar++) {
      for (let pulse = 0; pulse < PULSES; pulse++) {
        const { late, gain } = humanize(bar, pulse);
        expect(Math.abs(late)).toBeLessThan(0.0065);
        expect(gain).toBeGreaterThanOrEqual(0.9);
        expect(gain).toBeLessThanOrEqual(1.1);
      }
    }
  });

  it('每種鼓的聲音都有限長、頻率合理、音量不爆', () => {
    for (const voices of Object.values(DRUMS)) {
      expect(voices.length).toBeGreaterThan(0);
      for (const voice of voices) {
        expect(voice.at + voice.dur).toBeLessThanOrEqual(MAX_CUE_MS);
        expect(voice.dur).toBeGreaterThan(0);
        expect(voice.gain).toBeGreaterThan(0);
        expect(voice.gain).toBeLessThanOrEqual(1);
        expect(voice.from).toBeGreaterThan(0);
        expect(voice.to).toBeGreaterThan(0);
      }
    }
  });
});
