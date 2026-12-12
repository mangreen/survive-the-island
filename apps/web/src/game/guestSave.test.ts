import { describe, expect, it } from 'vitest';
import {
  clearGuestSave,
  decodeGuestSave,
  GUEST_SAVE_KEY,
  GUEST_SAVE_MAX_AGE_MS,
  loadGuestSave,
  writeGuestSave,
} from './guestSave';
import type { Store } from './save';

const core = { code: 'ABCDE', name: '小華', token: 'seat-token-1' };

function memoryStore(): Store & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

describe('房客存檔', () => {
  it('寫入後讀得回來；清掉就沒有', () => {
    const store = memoryStore();
    writeGuestSave(core, 'wss://relay.example', store, 1000);
    expect(loadGuestSave(store, 2000)).toEqual({
      version: 1,
      ...core,
      relay: 'wss://relay.example',
      savedAt: 1000,
    });
    clearGuestSave(store);
    expect(loadGuestSave(store)).toBeNull();
  });

  it('指定房號時只清那間房間的存檔', () => {
    const store = memoryStore();
    writeGuestSave(core, 'r', store, 0);
    clearGuestSave(store, 'ZZZZ2');
    expect(loadGuestSave(store, 1)).not.toBeNull();
    clearGuestSave(store, 'ABCDE');
    expect(loadGuestSave(store, 1)).toBeNull();
  });

  it('放太久、格式不對、版本不同、不是 JSON：都當作沒有', () => {
    const store = memoryStore();
    writeGuestSave(core, 'r', store, 0);
    expect(loadGuestSave(store, GUEST_SAVE_MAX_AGE_MS + 1)).toBeNull();
    const good = JSON.parse(store.data.get(GUEST_SAVE_KEY)!) as Record<string, unknown>;
    const bad = [
      { ...good, version: 2 },
      { ...good, token: '' },
      { ...good, token: 5 },
      { ...good, code: 'abc' },
      { ...good, relay: null },
      { ...good, name: 'x'.repeat(40) },
    ];
    for (const entry of bad)
      expect(decodeGuestSave(JSON.stringify(entry), 1), JSON.stringify(entry)).toBeNull();
    expect(decodeGuestSave('{not json', 1)).toBeNull();
    expect(decodeGuestSave(null)).toBeNull();
  });

  it('儲存空間不能用：不丟錯誤，只是沒存', () => {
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
    expect(() => writeGuestSave(core, 'r', broken)).not.toThrow();
    expect(loadGuestSave(broken)).toBeNull();
    expect(() => clearGuestSave(broken)).not.toThrow();
    expect(loadGuestSave(null)).toBeNull();
  });

  it('房主換人用的備份（密文）和接手憑證跟著存，讀得回來', () => {
    const store = memoryStore();
    const item = { seq: 0, kind: 'a', prev: '', iv: 'aXY=', data: 'Y2lwaGVy' } as const;
    writeGuestSave({ ...core, backup: { items: [item], claimSecret: 's3cret' } }, 'r', store, 0);
    expect(loadGuestSave(store, 1)?.backup).toEqual({ items: [item], claimSecret: 's3cret' });
  });

  it('備份欄位壞了或太大：只丟掉備份，座位憑證照樣讀得回來', () => {
    const store = memoryStore();
    for (const backup of [
      { items: [], claimSecret: 'x' },
      { items: [{ seq: 0 }], claimSecret: '' },
      { items: 'nope', claimSecret: 'x' },
      7,
    ]) {
      writeGuestSave({ ...core, backup } as never, 'r', store, 0);
      const loaded = loadGuestSave(store, 1);
      expect(loaded?.token).toBe(core.token);
      expect(loaded?.backup).toBeUndefined();
    }
  });
});
