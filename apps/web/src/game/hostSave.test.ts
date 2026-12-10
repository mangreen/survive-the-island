import { describe, expect, it } from 'vitest';
import {
  clearHostSave,
  decodeHostSave,
  HOST_SAVE_KEY,
  HOST_SAVE_MAX_AGE_MS,
  loadHostSave,
  writeHostSave,
  type HostSaveCore,
} from './hostSave';
import type { Store } from './save';

const core = {
  code: 'ABCDE',
  hostKey: 'k'.repeat(40),
  setup: { settings: {}, seed: [1, 2, 3, 4], botSeed: 5, seats: ['human', 'human'] },
  seat: 0,
  hostName: '阿明',
  turnLimitMs: 60_000,
  snapshot: {
    step: 0,
    history: [],
    tokens: [
      [0, 'a'],
      [1, 'b'],
    ],
    profiles: ['阿明', '小華'],
    auto: [],
    over: false,
  },
} as unknown as HostSaveCore;

function memoryStore(): Store & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

describe('房主存檔', () => {
  it('寫入後讀得回來；清掉就沒有', () => {
    const store = memoryStore();
    writeHostSave(core, 'wss://relay.example', store, 1000);
    const loaded = loadHostSave(store, 2000);
    expect(loaded).toMatchObject({
      version: 1,
      code: 'ABCDE',
      relay: 'wss://relay.example',
      seat: 0,
      savedAt: 1000,
    });
    expect(loaded?.snapshot.tokens).toEqual([
      [0, 'a'],
      [1, 'b'],
    ]);
    clearHostSave(store);
    expect(loadHostSave(store)).toBeNull();
  });

  it('放太久、格式不對、金鑰太短、版本不同、不是 JSON：都當作沒有', () => {
    const store = memoryStore();
    writeHostSave(core, 'r', store, 0);
    expect(loadHostSave(store, HOST_SAVE_MAX_AGE_MS + 1)).toBeNull();
    const good = JSON.parse(store.data.get(HOST_SAVE_KEY)!) as Record<string, unknown>;
    const bad = [
      { ...good, version: 2 },
      { ...good, hostKey: 'short' },
      { ...good, code: 'abc' },
      { ...good, snapshot: { history: 1 } },
      { ...good, setup: null },
      { ...good, seat: 1.5 },
    ];
    for (const entry of bad)
      expect(decodeHostSave(JSON.stringify(entry), 1), JSON.stringify(entry)).toBeNull();
    expect(decodeHostSave('{not json', 1)).toBeNull();
    expect(decodeHostSave(null)).toBeNull();
  });

  it('儲存空間不能用（被封鎖、滿了）：不丟錯誤，只是沒存', () => {
    const broken: Store = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    expect(() => writeHostSave(core, 'r', broken)).not.toThrow();
    expect(loadHostSave(broken)).toBeNull();
    expect(() => clearHostSave(broken)).not.toThrow();
    expect(loadHostSave(null)).toBeNull();
  });
});
