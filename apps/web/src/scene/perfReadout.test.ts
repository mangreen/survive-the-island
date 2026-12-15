import { describe, expect, it } from 'vitest';
import { loadPerf, perf, savePerf } from './perfReadout';

const memory = () => {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
};

describe('效能顯示設定', () => {
  it('預設關，存了就記得；壞掉的內容當作關', () => {
    const storage = memory();
    expect(loadPerf(storage)).toBe(false);
    savePerf(true, storage);
    expect(loadPerf(storage)).toBe(true);
    storage.setItem('sti.perf', '{壞掉');
    expect(loadPerf(storage)).toBe(false);
  });

  it('關著時不收統計；打開才收，關掉就清掉', () => {
    const stats = { fps: 60, lowFps: 50, frames: 30, drawCalls: 100, triangles: 90000 };
    perf.set(false);
    perf.report(stats);
    expect(perf.latest()).toBeNull();
    perf.set(true);
    perf.report(stats);
    expect(perf.latest()).toEqual(stats);
    perf.set(false);
    expect(perf.latest()).toBeNull();
  });
});
