import { describe, expect, it } from 'vitest';
import { MAX_CUE_MS, RECIPES } from './recipes';

describe('音效配方', () => {
  it('每個配方都有聲部，數值合理、不會太長或太大聲', () => {
    for (const [name, voices] of Object.entries(RECIPES)) {
      expect(voices.length, name).toBeGreaterThan(0);
      for (const voice of voices) {
        expect(voice.at, name).toBeGreaterThanOrEqual(0);
        expect(voice.dur, name).toBeGreaterThan(0);
        expect(voice.at + voice.dur, name).toBeLessThanOrEqual(MAX_CUE_MS);
        expect(voice.gain, name).toBeGreaterThan(0);
        expect(voice.gain, name).toBeLessThanOrEqual(0.8);
        expect(voice.from, name).toBeGreaterThan(0);
        expect(voice.to, name).toBeGreaterThan(0);
        expect(Number.isFinite(voice.from + voice.to), name).toBe(true);
      }
    }
  });
});
