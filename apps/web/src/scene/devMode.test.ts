import { describe, expect, it } from 'vitest';
import { loadDev, saveDev } from './devMode';

const store = (initial?: string) => {
  const data = new Map<string, string>(initial === undefined ? [] : [['sti.dev', initial]]);
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
};

describe('開發者模式開關', () => {
  it('預設關；壞資料也當作關', () => {
    expect(loadDev(store())).toBe(false);
    expect(loadDev(store('不是 JSON'))).toBe(false);
    expect(loadDev(store('{"on":"yes"}'))).toBe(false);
  });

  it('存了就讀得回來', () => {
    const s = store();
    saveDev(true, s);
    expect(loadDev(s)).toBe(true);
    saveDev(false, s);
    expect(loadDev(s)).toBe(false);
  });
});
