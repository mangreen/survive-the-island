import { describe, expect, it } from 'vitest';
import type { OnlineGuest } from './guestPort';
import { keepConnected, type ReconnectResult } from './reconnect';

type Link = Parameters<OnlineGuest['rebind']>[0];

function fake() {
  let status = 'playing';
  const listeners = new Set<() => void>();
  const jobs: { at: number; run: () => void; id: number }[] = [];
  let now = 0;
  let nextId = 1;
  const rebinds: Link[] = [];
  let closed = 0;
  const guest = {
    getState: () => ({ status }),
    subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
    rebind: (link: Link) => {
      rebinds.push(link);
      set('connecting');
    },
    close: () => {
      closed++;
      set('closed');
    },
  } as unknown as OnlineGuest;
  const set = (s: string) => {
    status = s;
    for (const l of [...listeners]) l();
  };
  const timers = {
    set: (run: () => void, ms: number) => {
      const id = nextId++;
      jobs.push({ at: now + ms, run, id });
      return id;
    },
    clear: (id: unknown) => {
      const i = jobs.findIndex((j) => j.id === id);
      if (i >= 0) jobs.splice(i, 1);
    },
  };
  const advance = async (ms: number) => {
    const end = now + ms;
    for (;;) {
      jobs.sort((a, b) => a.at - b.at);
      const next = jobs[0];
      if (!next || next.at > end) break;
      jobs.shift();
      now = next.at;
      next.run();
      for (let i = 0; i < 20; i++) await Promise.resolve();
    }
    now = end;
  };
  return { guest, set, timers, advance, rebinds, closed: () => closed, pending: () => jobs.length };
}

const link = (id: string) => ({ id, close: () => {} }) as unknown as Link;

describe('自動重連', () => {
  it('線上時什麼都不做；離線後依 1、2、3、5 秒重試，連上就接回', async () => {
    const f = fake();
    const waits: number[] = [];
    let now = 0;
    const results: ReconnectResult[] = [
      { kind: 'retry' },
      { kind: 'retry' },
      { kind: 'link', link: link('x') },
    ];
    keepConnected(f.guest, {
      timers: f.timers,
      connect: async () => {
        waits.push(now);
        return results.shift()!;
      },
    });
    await f.advance(10_000);
    expect(waits).toEqual([]);
    f.set('offline');
    // 第一次 1 秒後、第二次再 2 秒後、第三次再 3 秒後
    for (const [t, expected] of [
      [1000, 1],
      [2000, 2],
      [3000, 3],
    ] as const) {
      now += t;
      await f.advance(t);
      expect(waits.length).toBe(expected);
    }
    expect(f.rebinds.length).toBe(1);
  });

  it('接回後再斷線：間隔重新從 1 秒開始（因為中間回到 playing）', async () => {
    const f = fake();
    let calls = 0;
    keepConnected(f.guest, {
      timers: f.timers,
      connect: async () => (calls++, { kind: 'link', link: link('x') }),
    });
    f.set('offline');
    await f.advance(1000);
    expect(calls).toBe(1);
    f.set('playing');
    f.set('offline');
    await f.advance(999);
    expect(calls).toBe(1);
    await f.advance(1);
    expect(calls).toBe(2);
  });

  it('一直連不上：間隔最多 5 秒，一直試', async () => {
    const f = fake();
    let calls = 0;
    keepConnected(f.guest, {
      timers: f.timers,
      connect: async () => (calls++, { kind: 'retry' }),
    });
    f.set('offline');
    await f.advance(1000 + 2000 + 3000 + 5000); // 4 次
    expect(calls).toBe(4);
    await f.advance(5000);
    expect(calls).toBe(5);
    await f.advance(5000);
    expect(calls).toBe(6);
  });

  it('房間不在了（gone）：不再試，客人關閉', async () => {
    const f = fake();
    let calls = 0;
    keepConnected(f.guest, {
      timers: f.timers,
      connect: async () => (calls++, { kind: 'gone' }),
    });
    f.set('offline');
    await f.advance(1000);
    expect(f.closed()).toBe(1);
    await f.advance(60_000);
    expect(calls).toBe(1);
  });

  it('別的流程接手了（handled）：不再試，也不關閉客人（連線由接手的人收）', async () => {
    const f = fake();
    let calls = 0;
    keepConnected(f.guest, {
      timers: f.timers,
      connect: async () => (calls++, { kind: 'handled' }),
    });
    f.set('offline');
    await f.advance(1000);
    expect(f.closed()).toBe(0);
    f.set('playing');
    f.set('offline');
    await f.advance(60_000);
    expect(calls).toBe(1);
  });

  it('connect 丟出錯誤當作這次沒連上', async () => {
    const f = fake();
    let calls = 0;
    keepConnected(f.guest, {
      timers: f.timers,
      connect: async () => {
        calls++;
        throw new Error('boom');
      },
    });
    f.set('offline');
    await f.advance(1000);
    await f.advance(2000);
    expect(calls).toBe(2);
  });

  it('stop 之後不再試；來不及用的連線會關掉', async () => {
    const f = fake();
    let closedLink = 0;
    let release: (r: ReconnectResult) => void = () => {};
    const job = keepConnected(f.guest, {
      timers: f.timers,
      connect: () => new Promise<ReconnectResult>((resolve) => (release = resolve)),
    });
    f.set('offline');
    await f.advance(1000); // 連線進行中
    job.stop();
    release({ kind: 'link', link: { close: () => closedLink++ } as unknown as Link });
    await f.advance(10);
    expect(f.rebinds.length).toBe(0);
    expect(closedLink).toBe(1);
    expect(f.pending()).toBe(0);
  });

  it('denied（憑證不對）時不會排重試', async () => {
    const f = fake();
    let calls = 0;
    keepConnected(f.guest, {
      timers: f.timers,
      connect: async () => (calls++, { kind: 'retry' }),
    });
    f.set('denied');
    await f.advance(30_000);
    expect(calls).toBe(0);
  });
});
