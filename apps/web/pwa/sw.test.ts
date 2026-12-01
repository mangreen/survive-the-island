import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { serviceWorkerSource } from './plugin';

const template = readFileSync(new URL('./sw.js', import.meta.url), 'utf8');
const files = [
  { name: 'index.html', content: '<html>' },
  { name: 'assets/app.js', content: 'run()' },
];
const ORIGIN = 'https://game.test';

/** 用假的 self 和 caches 執行產生出來的 sw.js */
function worker(source = serviceWorkerSource(template, files)) {
  const stores = new Map<string, Map<string, string>>();
  const listeners = new Map<string, (event: unknown) => void>();
  const caches = {
    open: async (name: string) => {
      const store = stores.get(name) ?? new Map<string, string>();
      stores.set(name, store);
      return {
        addAll: async (requests: { url: string }[]) => {
          for (const { url } of requests) store.set(url, `快取的 ${url}`);
        },
        match: async (wanted: string | { url: string }) =>
          store.get(typeof wanted === 'string' ? wanted : `.${wanted.url.slice(ORIGIN.length)}`),
      };
    },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  };
  const self = {
    location: { origin: ORIGIN },
    clients: { claim: vi.fn() },
    skipWaiting: vi.fn(),
    addEventListener: (type: string, run: (event: unknown) => void) => listeners.set(type, run),
  };
  const fetch = vi.fn(async () => '網路回應');
  class Request {
    constructor(
      readonly url: string,
      readonly options: { cache: string },
    ) {}
  }
  new Function('self', 'caches', 'fetch', 'Request', source)(self, caches, fetch, Request);

  const lifecycle = async (type: string) => {
    let done: Promise<unknown> = Promise.resolve();
    listeners.get(type)!({ waitUntil: (work: Promise<unknown>) => (done = work) });
    await done;
  };
  const get = async (path: string, mode = 'cors', origin = ORIGIN, method = 'GET') => {
    let answer: Promise<unknown> | null = null;
    listeners.get('fetch')!({
      request: { url: `${origin}${path}`, mode, method },
      respondWith: (response: Promise<unknown>) => (answer = response),
    });
    return answer === null ? '不攔截' : await answer;
  };
  return { stores, self, fetch, lifecycle, get, message: listeners.get('message')! };
}

describe('離線快取', () => {
  it('安裝時裝好全部檔案；之後不靠網路就能回應，任何網址的開頁都給首頁', async () => {
    const sw = worker();
    await sw.lifecycle('install');
    expect(await sw.get('/assets/app.js')).toBe('快取的 ./assets/app.js');
    expect(await sw.get('/?from=home', 'navigate')).toBe('快取的 ./index.html');
    expect(sw.fetch).not.toHaveBeenCalled();
  });

  it('沒快取到的照常走網路；別的網域和非 GET 不碰', async () => {
    const sw = worker();
    await sw.lifecycle('install');
    expect(await sw.get('/later.json')).toBe('網路回應');
    expect(await sw.get('/x', 'cors', 'https://relay.test')).toBe('不攔截');
    expect(await sw.get('/assets/app.js', 'cors', ORIGIN, 'POST')).toBe('不攔截');
  });

  it('接手時只清掉自己的舊版本', async () => {
    const sw = worker();
    sw.stores.set('survive-the-island-old', new Map());
    sw.stores.set('other-app', new Map());
    await sw.lifecycle('install');
    await sw.lifecycle('activate');
    expect([...sw.stores.keys()]).toHaveLength(2);
    expect(sw.stores.has('other-app')).toBe(true);
    expect(sw.stores.has('survive-the-island-old')).toBe(false);
  });

  it('頁面要求才讓新版本接手', () => {
    const sw = worker();
    expect(sw.self.skipWaiting).not.toHaveBeenCalled();
    sw.message({ data: 'skip-waiting' });
    expect(sw.self.skipWaiting).toHaveBeenCalledOnce();
  });

  it('內容一變版本就變，檔案順序不影響', () => {
    const version = (list: typeof files) => serviceWorkerSource(template, list).split('\n')[0];
    expect(version([...files].reverse())).toBe(version(files));
    expect(version([files[0]!, { name: 'assets/app.js', content: 'run(2)' }])).not.toBe(
      version(files),
    );
  });
});
