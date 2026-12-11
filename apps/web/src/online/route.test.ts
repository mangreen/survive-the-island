import { describe, expect, it } from 'vitest';
import { createRouteStore, createValueStore } from './route';
import { browserRtc, directEnabled } from './rtc';

describe('連線路徑', () => {
  it('從中繼開始；改變時通知，沒變不通知；取消訂閱後不再通知', () => {
    const store = createRouteStore();
    let calls = 0;
    const stop = store.subscribe(() => calls++);
    expect(store.get()).toBe('relay');
    store.set('relay');
    expect(calls).toBe(0);
    store.set('direct');
    expect(store.get()).toBe('direct');
    expect(calls).toBe(1);
    stop();
    store.set('relay');
    expect(calls).toBe(1);
  });
});

describe('直連開關', () => {
  it('網址帶 direct=0 就關閉；其他情況開啟', () => {
    expect(directEnabled('')).toBe(true);
    expect(directEnabled('?room=ABCDE')).toBe(true);
    expect(directEnabled('?room=ABCDE&direct=0')).toBe(false);
    expect(directEnabled('?direct=1')).toBe(true);
  });

  it('沒有 WebRTC 的環境（或被關掉）不提供升級，維持中繼', () => {
    expect('RTCPeerConnection' in globalThis).toBe(false);
    expect(browserRtc('')).toBeUndefined();
    expect(browserRtc('?direct=0')).toBeUndefined();
  });
});

describe('可訂閱的值', () => {
  it('改變才通知，取消訂閱後不再通知', () => {
    const store = createValueStore<'a' | 'b'>('a');
    let calls = 0;
    const stop = store.subscribe(() => calls++);
    store.set('a');
    expect(calls).toBe(0);
    store.set('b');
    expect([store.get(), calls]).toEqual(['b', 1]);
    stop();
    store.set('a');
    expect(calls).toBe(1);
  });
});
