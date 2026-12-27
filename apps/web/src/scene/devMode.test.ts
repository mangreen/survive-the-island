import { describe, expect, it } from 'vitest';
import { devAllowed, loadDev, saveDev } from './devMode';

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

  it('網址要有 ?dev=1 才看得到（多一道保險）', () => {
    expect(devAllowed('')).toBe(false);
    expect(devAllowed('?sea=1')).toBe(false);
    expect(devAllowed('?dev=0')).toBe(false);
    expect(devAllowed('?dev=1')).toBe(true);
    expect(devAllowed('?x=1&dev=1')).toBe(true);
  });
});
