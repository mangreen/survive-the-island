import { describe, expect, it } from 'vitest';
import { manualClock, simulatedPair } from './simulated';
import { simulatedRtc, type SimulatedRtcOptions } from './simulated-rtc';
import { upgradeLink, type UpgradedLink } from './upgrade';

type Msg = { readonly n: number; readonly from: 'guest' | 'host' };

function setup(
  options: {
    readonly hostRtc?: boolean;
    readonly guestRtc?: boolean;
    readonly rtc?: Partial<SimulatedRtcOptions>;
    readonly relayLatency?: number;
    readonly relayJitter?: number;
    readonly timeoutMs?: number;
  } = {},
) {
  const clock = manualClock();
  const [a, b, relay] = simulatedPair<Msg, Msg>({
    timers: clock.timers,
    now: clock.now,
    latencyMs: options.relayLatency ?? 40,
    jitterMs: options.relayJitter ?? 0,
  });
  const rtc = simulatedRtc({ timers: clock.timers, now: clock.now, ...options.rtc });
  const common = {
    timers: clock.timers,
    ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
  };
  const guest: UpgradedLink<Msg, Msg> = upgradeLink(a, {
    ...common,
    role: 'offer',
    rtc: options.guestRtc === false ? undefined : rtc.offerer,
  });
  const host: UpgradedLink<Msg, Msg> = upgradeLink(b, {
    ...common,
    role: 'answer',
    rtc: options.hostRtc === false ? undefined : rtc.answerer,
  });
  const atHost: Msg[] = [];
  const atGuest: Msg[] = [];
  host.onMessage((m) => atHost.push(m));
  guest.onMessage((m) => atGuest.push(m));
  const closed = { guest: 0, host: 0 };
  guest.onClose(() => closed.guest++);
  host.onClose(() => closed.host++);
  return { clock, guest, host, atHost, atGuest, closed, rtc, relay };
}

describe('背景升級成直連', () => {
  it('協商完成後兩端都改走直連，之後的訊息走資料通道（比中繼快）', async () => {
    const t = setup();
    expect(t.guest.route()).toBe('relay');
    await t.clock.advance(1000);
    expect(t.guest.route()).toBe('direct');
    expect(t.host.route()).toBe('direct');
    const start = t.clock.now();
    t.guest.send({ n: 1, from: 'guest' });
    await t.clock.advance(6);
    expect(t.atHost).toEqual([{ n: 1, from: 'guest' }]);
    expect(t.clock.now() - start).toBeLessThan(40); // 中繼單程要 40 毫秒
    expect(t.relay.inFlight()).toBe(0);
  });

  it('切換前後的訊息：不丟、不重、不亂序（兩個方向、中繼有抖動、通道比中繼快）', async () => {
    const t = setup({ relayLatency: 60, relayJitter: 40, rtc: { channel: { latencyMs: 3 } } });
    const total = 400;
    // 每 3 毫秒兩端各送一則，橫跨整個協商與切換
    for (let n = 0; n < total; n++) {
      t.guest.send({ n, from: 'guest' });
      t.host.send({ n, from: 'host' });
      await t.clock.advance(3);
    }
    await t.clock.advance(2000);
    expect(t.guest.route()).toBe('direct');
    expect(t.host.route()).toBe('direct');
    const expected = Array.from({ length: total }, (_, n) => n);
    expect(t.atHost.map((m) => m.n)).toEqual(expected);
    expect(t.atGuest.map((m) => m.n)).toEqual(expected);
    expect(t.closed).toEqual({ guest: 0, host: 0 });
  });

  it('一端的通道比另一端晚很久才打開：先打開的那端要等對方也打開才切換，不會有訊息掉在沒打開的通道', async () => {
    const t = setup({ rtc: { lateOpenMs: 80 } });
    const total = 300;
    for (let n = 0; n < total; n++) {
      t.guest.send({ n, from: 'guest' });
      t.host.send({ n, from: 'host' });
      await t.clock.advance(1);
    }
    await t.clock.advance(2000);
    const expected = Array.from({ length: total }, (_, n) => n);
    expect(t.atHost.map((m) => m.n)).toEqual(expected);
    expect(t.atGuest.map((m) => m.n)).toEqual(expected);
    expect(t.guest.route()).toBe('direct');
    expect(t.host.route()).toBe('direct');
  });

  it('兩個方向各自切換：一端先切、另一端的訊息仍照順序送達', async () => {
    const t = setup({ rtc: { channel: { latencyMs: 1 } }, relayLatency: 200 });
    // 通道打開後兩端幾乎同時切換；用很慢的中繼讓「標記」比資料通道的訊息晚到
    await t.clock.advance(120);
    for (let n = 0; n < 50; n++) {
      t.host.send({ n, from: 'host' });
      await t.clock.advance(1);
    }
    await t.clock.advance(1000);
    expect(t.atGuest.map((m) => m.n)).toEqual(Array.from({ length: 50 }, (_, n) => n));
  });

  it('對方沒有升級能力：維持中繼，訊息照常，不當成斷線', async () => {
    const t = setup({ hostRtc: false, timeoutMs: 2000 });
    t.guest.send({ n: 1, from: 'guest' });
    await t.clock.advance(5000);
    expect(t.guest.route()).toBe('relay');
    expect(t.host.route()).toBe('relay');
    t.guest.send({ n: 2, from: 'guest' });
    t.host.send({ n: 1, from: 'host' });
    await t.clock.advance(200);
    expect(t.atHost.map((m) => m.n)).toEqual([1, 2]);
    expect(t.atGuest.map((m) => m.n)).toEqual([1]);
    expect(t.closed).toEqual({ guest: 0, host: 0 });
  });

  it('兩端都沒有升級能力：和沒包裝一樣，保留欄位的訊息也不會漏給上層', async () => {
    const t = setup({ hostRtc: false, guestRtc: false });
    t.guest.send({ n: 1, from: 'guest' });
    await t.clock.advance(100);
    expect(t.atHost).toEqual([{ n: 1, from: 'guest' }]);
  });

  it('打不通（例如對稱 NAT）：留在中繼，訊息不中斷', async () => {
    const t = setup({ rtc: { unreachable: true, failAfterMs: 3000 }, timeoutMs: 20_000 });
    for (let n = 0; n < 20; n++) {
      t.guest.send({ n, from: 'guest' });
      await t.clock.advance(500);
    }
    expect(t.guest.route()).toBe('relay');
    expect(t.host.route()).toBe('relay');
    expect(t.atHost.map((m) => m.n)).toEqual(Array.from({ length: 20 }, (_, n) => n));
    expect(t.closed).toEqual({ guest: 0, host: 0 });
  });

  it('協商太久：逾時放棄，之後通道就算打通也不切換', async () => {
    const t = setup({ rtc: { connectMs: 30_000 }, timeoutMs: 5000 });
    await t.clock.advance(40_000);
    expect(t.guest.route()).toBe('relay');
    expect(t.host.route()).toBe('relay');
    t.host.send({ n: 1, from: 'host' });
    await t.clock.advance(200);
    expect(t.atGuest).toHaveLength(1);
  });

  it('切換之後資料通道斷線：整條連線當作中斷（原本的連線一起關），不悄悄補', async () => {
    const t = setup();
    await t.clock.advance(1000);
    expect(t.guest.route()).toBe('direct');
    t.rtc.dropChannel();
    await t.clock.advance(100);
    expect(t.closed).toEqual({ guest: 1, host: 1 });
    t.guest.send({ n: 9, from: 'guest' });
    await t.clock.advance(500);
    expect(t.atHost).toHaveLength(0);
  });

  it('切換之後整條 WebRTC 連線失敗：同樣當作中斷', async () => {
    const t = setup();
    await t.clock.advance(1000);
    t.rtc.failPeers();
    await t.clock.advance(100);
    expect(t.closed).toEqual({ guest: 1, host: 1 });
  });

  it('原本的連線關閉：兩端都收到 onClose，只通知一次', async () => {
    const t = setup();
    await t.clock.advance(1000);
    t.guest.close();
    await t.clock.advance(100);
    expect(t.closed).toEqual({ guest: 1, host: 1 });
    t.guest.close();
    await t.clock.advance(100);
    expect(t.closed).toEqual({ guest: 1, host: 1 });
  });

  it('路徑改變會通知；buffered 跟著現在走的路徑', async () => {
    const t = setup();
    const seen: string[] = [];
    t.guest.onRoute((route) => seen.push(route));
    await t.clock.advance(1000);
    expect(seen).toEqual(['direct']);
    t.guest.send({ n: 1, from: 'guest' });
    expect(t.guest.buffered?.()).toBeGreaterThan(0);
    await t.clock.advance(100);
    expect(t.guest.buffered?.()).toBe(0);
  });
});
