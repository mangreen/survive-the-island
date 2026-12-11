import { describe, expect, it } from 'vitest';
import { describeLink, qualityOf } from './linkInfo';
import { createPeerRoutes } from './peerRoutes';
import { keepScreenAwake } from './wakeLock';

describe('連線品質說明', () => {
  it('來回時間分級：< 120 順暢、< 300 稍慢、其餘很慢、量不到未知', () => {
    expect(qualityOf(null)).toBe('unknown');
    expect(qualityOf(0)).toBe('good');
    expect(qualityOf(119)).toBe('good');
    expect(qualityOf(120)).toBe('fair');
    expect(qualityOf(299)).toBe('fair');
    expect(qualityOf(300)).toBe('poor');
  });

  it('客人：路徑加來回時間；還沒量到就只有路徑', () => {
    expect(describeLink({ kind: 'guest', route: 'direct', rtt: 31.6 })).toEqual({
      text: '連線：直連・32 ms',
      quality: 'good',
    });
    expect(describeLink({ kind: 'guest', route: 'relay', rtt: 180 })).toEqual({
      text: '連線：經中繼・180 ms',
      quality: 'fair',
    });
    expect(describeLink({ kind: 'guest', route: 'relay', rtt: null })).toEqual({
      text: '連線：經中繼',
      quality: 'unknown',
    });
  });

  it('房主：各客人走直連或中繼的條數；沒人在線有專屬說明', () => {
    expect(describeLink({ kind: 'host', direct: 1, relay: 2 }).text).toBe(
      '客人連線：直連 1・經中繼 2',
    );
    expect(describeLink({ kind: 'host', direct: 0, relay: 0 }).text).toBe(
      '客人連線：目前沒有人在線',
    );
  });
});

describe('房主看到的各客人路徑', () => {
  it('只算在線的；路徑改變與結束都會通知，沒變不通知', () => {
    const routes = createPeerRoutes();
    let calls = 0;
    routes.subscribe(() => calls++);
    routes.set(1, 'relay');
    routes.set(2, 'relay');
    routes.set(2, 'direct');
    routes.set(2, 'direct');
    expect(routes.counts()).toEqual({ direct: 1, relay: 1 });
    expect(routes.snapshot()).toBe('1/1');
    expect(calls).toBe(3);
    routes.set(1, null);
    routes.set(1, null);
    expect(routes.counts()).toEqual({ direct: 1, relay: 0 });
    expect(calls).toBe(4);
  });
});

/** 假的螢幕喚醒：記錄要了幾次、放了幾次 */
function fakeEnv(options: { reject?: boolean; visible?: boolean } = {}) {
  const log = { requests: 0, releases: 0 };
  let visible = options.visible ?? true;
  const visibleHandlers: (() => void)[] = [];
  const env = {
    wakeLock: {
      async request() {
        log.requests++;
        if (options.reject) throw new Error('NotAllowedError');
        const released: (() => void)[] = [];
        return {
          async release() {
            log.releases++;
            for (const run of released) run();
          },
          addEventListener(_type: 'release', run: () => void) {
            released.push(run);
          },
        };
      },
    },
    visible: () => visible,
    onVisible(run: () => void) {
      visibleHandlers.push(run);
      return () => void visibleHandlers.splice(visibleHandlers.indexOf(run), 1);
    },
  };
  return {
    env,
    log,
    show() {
      visible = true;
      for (const run of [...visibleHandlers]) run();
    },
    hide: () => void (visible = false),
    watchers: () => visibleHandlers.length,
  };
}
const settle = () => new Promise<void>((done) => setTimeout(done, 0));

describe('螢幕保持開啟', () => {
  it('要一次、停止時放掉並取消監聽；沒有支援就什麼都不做', async () => {
    const fake = fakeEnv();
    const stop = keepScreenAwake(fake.env);
    await settle();
    expect(fake.log).toEqual({ requests: 1, releases: 0 });
    stop();
    await settle();
    expect(fake.log).toEqual({ requests: 1, releases: 1 });
    expect(fake.watchers()).toBe(0);
    expect(() =>
      keepScreenAwake({ visible: () => true, onVisible: () => () => undefined })(),
    ).not.toThrow();
  });

  it('被拒絕不丟錯；分頁切走再回來會重新要', async () => {
    const rejected = fakeEnv({ reject: true });
    keepScreenAwake(rejected.env)();
    await settle();
    expect(rejected.log.requests).toBe(1);

    const hidden = fakeEnv({ visible: false });
    const stop = keepScreenAwake(hidden.env);
    await settle();
    expect(hidden.log.requests).toBe(0); // 背景分頁不要
    hidden.show();
    await settle();
    expect(hidden.log.requests).toBe(1);
    hidden.show(); // 已經拿著就不重複要
    await settle();
    expect(hidden.log.requests).toBe(1);
    stop();
  });

  it('還在等瀏覽器回覆時就停止：拿到之後馬上放掉', async () => {
    const fake = fakeEnv();
    const stop = keepScreenAwake(fake.env);
    stop();
    await settle();
    expect(fake.log).toEqual({ requests: 1, releases: 1 });
  });
});
