import { describe, expect, it } from 'vitest';
import { cleanSound, DEFAULT_SOUND, loadSound, saveSound } from './settings';

const memory = () => {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
  };
};

describe('音效設定', () => {
  it('沒存過就用預設：開著、音量 0.7', () => {
    expect(loadSound(memory())).toEqual(DEFAULT_SOUND);
    expect(DEFAULT_SOUND).toEqual({ enabled: true, volume: 0.7, music: true, musicVolume: 0.6 });
  });

  it('存了再讀得回來', () => {
    const storage = memory();
    saveSound({ enabled: false, volume: 0.25, music: false, musicVolume: 0.1 }, storage);
    expect(loadSound(storage)).toEqual({
      enabled: false,
      volume: 0.25,
      music: false,
      musicVolume: 0.1,
    });
  });

  it('壞掉或來路不明的內容回到預設，音量夾在 0 到 1', () => {
    expect(cleanSound(null)).toEqual(DEFAULT_SOUND);
    expect(cleanSound('x')).toEqual(DEFAULT_SOUND);
    expect(cleanSound({ enabled: 'yes', volume: 'loud' })).toEqual(DEFAULT_SOUND);
    expect(cleanSound({ enabled: false, volume: 9 })).toEqual({
      ...DEFAULT_SOUND,
      enabled: false,
      volume: 1,
    });
    expect(cleanSound({ enabled: true, volume: -3 })).toEqual({ ...DEFAULT_SOUND, volume: 0 });
    expect(cleanSound({ music: 'x', musicVolume: 5 })).toEqual({
      ...DEFAULT_SOUND,
      musicVolume: 1,
    });
    expect(cleanSound({ enabled: true, volume: Number.NaN }).volume).toBe(DEFAULT_SOUND.volume);
    const storage = { getItem: () => '{不是 json' };
    expect(loadSound(storage)).toEqual(DEFAULT_SOUND);
  });

  it('舊版只存了音效（沒有音樂欄位）：音樂用預設', () => {
    expect(cleanSound({ enabled: false, volume: 0.4 })).toEqual({
      ...DEFAULT_SOUND,
      enabled: false,
      volume: 0.4,
    });
  });

  it('瀏覽器不給存（丟例外或沒有儲存空間）時不當機', () => {
    expect(() =>
      saveSound(DEFAULT_SOUND, {
        setItem: () => {
          throw new Error('quota');
        },
      }),
    ).not.toThrow();
    expect(() => saveSound(DEFAULT_SOUND, undefined)).not.toThrow();
    expect(
      loadSound({
        getItem: () => {
          throw new Error('denied');
        },
      }),
    ).toEqual(DEFAULT_SOUND);
  });
});
