import { describe, expect, it } from 'vitest';
import { loadMarks, saveMarks } from './shapeMarks';

const memory = () => {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
  };
};

describe('頭頂形狀設定', () => {
  it('沒存過預設開；存了讀得回來；壞掉的內容回到預設', () => {
    const storage = memory();
    expect(loadMarks(storage)).toBe(true);
    saveMarks(false, storage);
    expect(loadMarks(storage)).toBe(false);
    saveMarks(true, storage);
    expect(loadMarks(storage)).toBe(true);
    expect(loadMarks({ getItem: () => '{壞掉' })).toBe(true);
    expect(loadMarks({ getItem: () => '{"shapes":"no"}' })).toBe(true);
    expect(loadMarks({ getItem: () => null })).toBe(true);
  });

  it('瀏覽器不給存或讀時不當機', () => {
    expect(() =>
      saveMarks(false, {
        setItem: () => {
          throw new Error('quota');
        },
      }),
    ).not.toThrow();
    expect(
      loadMarks({
        getItem: () => {
          throw new Error('denied');
        },
      }),
    ).toBe(true);
    expect(loadMarks(undefined)).toBe(true);
  });
});
