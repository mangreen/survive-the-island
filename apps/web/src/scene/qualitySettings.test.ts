import { describe, expect, it } from 'vitest';
import {
  cleanQuality,
  DEFAULT_QUALITY,
  effectiveQuality,
  loadQuality,
  lowerQuality,
  saveQuality,
} from './qualitySettings';

const memory = () => {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
  };
};

describe('畫質設定', () => {
  it('預設是自動、從高畫質開始', () => {
    expect(loadQuality(memory())).toEqual(DEFAULT_QUALITY);
    expect(DEFAULT_QUALITY).toEqual({ choice: 'auto', cap: 'high' });
  });

  it('存了再讀得回來；壞掉的內容回到預設', () => {
    const storage = memory();
    saveQuality({ choice: 'auto', cap: 'low' }, storage);
    expect(loadQuality(storage)).toEqual({ choice: 'auto', cap: 'low' });
    expect(cleanQuality(null)).toEqual(DEFAULT_QUALITY);
    expect(cleanQuality({ choice: 'ultra', cap: 7 })).toEqual(DEFAULT_QUALITY);
    expect(cleanQuality({ choice: 'medium' })).toEqual({ choice: 'medium', cap: 'high' });
    expect(loadQuality({ getItem: () => '{壞掉' })).toEqual(DEFAULT_QUALITY);
    expect(() => saveQuality(DEFAULT_QUALITY, undefined)).not.toThrow();
  });

  it('自動用上限；手動選的不受上限影響', () => {
    expect(effectiveQuality({ choice: 'auto', cap: 'medium' })).toBe('medium');
    expect(effectiveQuality({ choice: 'high', cap: 'low' })).toBe('high');
    expect(effectiveQuality({ choice: 'low', cap: 'high' })).toBe('low');
  });

  it('降一級：高 → 中 → 低 → 沒有了', () => {
    expect(lowerQuality('high')).toBe('medium');
    expect(lowerQuality('medium')).toBe('low');
    expect(lowerQuality('low')).toBeNull();
  });
});
