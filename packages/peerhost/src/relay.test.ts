import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateClaimSecret, hashClaimSecret } from './backup';
import {
  claimRelayRoom,
  escrowBackupKey,
  keepRelayRoom,
  openRelayRoom,
  type SocketLike,
} from './relay';

/** 假的連線：記下送出的事件，能模擬中繼斷線 */
function fakeSocket(resumeAnswer: unknown = { ok: true, code: 'ABCDE' }) {
  const emitted: string[] = [];
  const sent: { event: string; data: unknown }[] = [];
  const handlers = new Map<string, ((...args: never[]) => void)[]>();
  let disconnects = 0;
  const socket: SocketLike = {
    emit(event: string, ...args: unknown[]) {
      emitted.push(event);
      const ack = args.find((arg) => typeof arg === 'function') as
        ((reply: unknown) => void) | undefined;
      if (event === 'host:create') ack?.({ ok: true, code: 'ABCDE' });
      if (event === 'host:resume') ack?.(resumeAnswer);
      if (event === 'host:claim' || event === 'host:escrow') {
        sent.push({ event, data: args[0] });
        ack?.(resumeAnswer);
      }
    },
    on(event, handler) {
      handlers.set(event, [...(handlers.get(event) ?? []), handler]);
    },
    disconnect() {
      disconnects++;
    },
  };
  return {
    socket,
    emitted,
    sent,
    disconnects: () => disconnects,
    serverDisconnects: () => handlers.get('disconnect')?.forEach((run) => run()),
    serverSays: (event: string, data: unknown) =>
      handlers.get(event)?.forEach((run) => (run as (d: unknown) => void)(data)),
  };
}

afterEach(() => vi.useRealTimers());

describe('房主離開（明確關房）', () => {
  it('先送「關房」，不馬上自己斷線（讓中繼收到後斷開，關房訊息才不會被吃掉）', async () => {
    const fake = fakeSocket();
    const opened = await openRelayRoom(fake.socket, { game: 'g' }, () => undefined);
    if (!opened.ok) throw new Error('開房失敗');
    opened.room.close();
    expect(fake.emitted.at(-1)).toBe('host:close');
    expect(fake.disconnects()).toBe(0);
  });

  it('中繼收到後斷線：不再自己斷線；中繼沒反應：2 秒後自己斷線', async () => {
    vi.useFakeTimers();
    const answered = fakeSocket();
    const a = await openRelayRoom(answered.socket, { game: 'g' }, () => undefined);
    if (!a.ok) throw new Error('開房失敗');
    a.room.close();
    answered.serverDisconnects();
    vi.advanceTimersByTime(5000);
    expect(answered.disconnects()).toBe(0);

    const silent = fakeSocket();
    const b = await openRelayRoom(silent.socket, { game: 'g' }, () => undefined);
    if (!b.ok) throw new Error('開房失敗');
    b.room.close();
    vi.advanceTimersByTime(1999);
    expect(silent.disconnects()).toBe(0);
    vi.advanceTimersByTime(2);
    expect(silent.disconnects()).toBe(1);
  });
});

describe('房主意外斷線後自動接回（keepRelayRoom）', () => {
  async function setup(answers: unknown[] = [{ ok: true, code: 'ABCDE' }]) {
    const first = fakeSocket();
    const peers: number[] = [];
    const onPeer = (_link: unknown, peer: number) => void peers.push(peer);
    const opened = await openRelayRoom(first.socket, { game: 'g', hostKey: 'K' }, onPeer);
    if (!opened.ok) throw new Error('開房失敗');
    const next = answers.map((answer) => fakeSocket(answer));
    let calls = 0;
    const reconnect = vi.fn(async () => next[calls++]?.socket ?? null);
    const room = keepRelayRoom(first.socket, opened.room, {
      code: 'ABCDE',
      hostKey: 'K',
      onPeer,
      reconnect,
    });
    return { first, next, peers, reconnect, room };
  }

  it('斷線後 1 秒重連，用房號與金鑰接回，新連線上的客人照樣送進來', async () => {
    vi.useFakeTimers();
    const { first, next, peers, reconnect } = await setup();
    first.serverDisconnects();
    expect(reconnect).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(reconnect).toHaveBeenCalledTimes(1);
    expect(next[0]!.emitted).toEqual(['host:resume']);
    next[0]!.serverSays('peer-open', { peer: 7 });
    expect(peers).toEqual([7]);
  });

  it('連不上就照 1、2、3、5 秒再試；接回之後再斷又會再接', async () => {
    vi.useFakeTimers();
    const first = fakeSocket();
    const opened = await openRelayRoom(first.socket, { game: 'g', hostKey: 'K' }, () => undefined);
    if (!opened.ok) throw new Error('開房失敗');
    const second = fakeSocket();
    const third = fakeSocket();
    const queue: (SocketLike | null)[] = [null, null, second.socket, third.socket];
    const reconnect = vi.fn(async () => queue.shift() ?? null);
    keepRelayRoom(first.socket, opened.room, {
      code: 'ABCDE',
      hostKey: 'K',
      onPeer: () => undefined,
      reconnect,
    });
    first.serverDisconnects();
    await vi.advanceTimersByTimeAsync(1000); // 第 1 次：連不上
    await vi.advanceTimersByTimeAsync(2000); // 第 2 次：連不上
    expect(reconnect).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(3000); // 第 3 次：接上 second
    expect(second.emitted).toEqual(['host:resume']);
    second.serverDisconnects(); // 接回之後又斷
    await vi.advanceTimersByTimeAsync(1000); // 間隔從頭算
    expect(third.emitted).toEqual(['host:resume']);
  });

  it('房間已經不在（no-room）就放棄，不再重試', async () => {
    vi.useFakeTimers();
    const { first, next, reconnect } = await setup([{ ok: false, reason: 'no-room' }]);
    first.serverDisconnects();
    await vi.advanceTimersByTimeAsync(1000);
    expect(next[0]!.disconnects()).toBe(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(reconnect).toHaveBeenCalledTimes(1);
  });

  it('通報連線狀態：斷線時 false，接回後 true', async () => {
    vi.useFakeTimers();
    const first = fakeSocket();
    const opened = await openRelayRoom(first.socket, { game: 'g', hostKey: 'K' }, () => undefined);
    if (!opened.ok) throw new Error('開房失敗');
    const second = fakeSocket();
    const states: boolean[] = [];
    keepRelayRoom(first.socket, opened.room, {
      code: 'ABCDE',
      hostKey: 'K',
      onPeer: () => undefined,
      reconnect: async () => second.socket,
      onConnection: (up) => states.push(up),
    });
    first.serverDisconnects();
    expect(states).toEqual([false]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(states).toEqual([false, true]);
  });

  it('明確關房：不再重連，並對目前的連線送出關房', async () => {
    vi.useFakeTimers();
    const { first, next, reconnect, room } = await setup();
    first.serverDisconnects();
    await vi.advanceTimersByTimeAsync(1000);
    room.close();
    expect(next[0]!.emitted.at(-1)).toBe('host:close');
    next[0]!.serverDisconnects();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(reconnect).toHaveBeenCalledTimes(1);
  });

  it('斷線等待中就關房：不重連', async () => {
    vi.useFakeTimers();
    const { first, reconnect, room } = await setup();
    first.serverDisconnects();
    room.close();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(reconnect).not.toHaveBeenCalled();
  });
});

describe('房主換人：託管鑰匙與接手（escrowBackupKey / claimRelayRoom）', () => {
  it('接手憑證與雜湊：憑證每次不同，雜湊是 64 字元小寫十六進位，同樣的憑證得到同樣的雜湊', async () => {
    const a = generateClaimSecret();
    expect(a).not.toBe(generateClaimSecret());
    expect(a.length).toBeGreaterThanOrEqual(32);
    const hash = await hashClaimSecret(a);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await hashClaimSecret(a)).toBe(hash);
    expect(await hashClaimSecret('b')).not.toBe(hash);
    // 標準答案（SHA-256("abc")）：確認算法沒有被改掉，中繼用同一個算法比對
    expect(await hashClaimSecret('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('託管：送出鑰匙與憑證雜湊；中繼沒開功能會得到 unsupported', async () => {
    const ok = fakeSocket({ ok: true });
    expect(await escrowBackupKey(ok.socket, { key: 'K'.repeat(20), claimHash: 'h' })).toEqual({
      ok: true,
    });
    expect(ok.sent).toEqual([
      { event: 'host:escrow', data: { key: 'K'.repeat(20), claimHash: 'h' } },
    ]);
    const no = fakeSocket({ ok: false, reason: 'unsupported' });
    expect(await escrowBackupKey(no.socket, { key: 'K'.repeat(20), claimHash: 'h' })).toEqual({
      ok: false,
      reason: 'unsupported',
    });
  });

  it('託管時連線斷了：回 closed，不會一直等', async () => {
    const fake = fakeSocket();
    fake.socket.emit = () => {
      fake.serverDisconnects();
    };
    expect(await escrowBackupKey(fake.socket, { key: 'K', claimHash: 'h' })).toEqual({
      ok: false,
      reason: 'closed',
    });
  });

  it('接手成功：拿到房間與備份鑰匙，之後客人連進來照樣送給新房主', async () => {
    const fake = fakeSocket({ ok: true, code: 'ABCDE', escrowKey: 'KEY==' });
    const peers: number[] = [];
    const result = await claimRelayRoom(
      fake.socket,
      { code: 'ABCDE', claimSecret: 'S', hostKey: 'NEW' },
      (_link, peer) => void peers.push(peer),
    );
    expect(result.ok && result.escrowKey).toBe('KEY==');
    expect(result.ok && result.room.code).toBe('ABCDE');
    expect(fake.sent[0]).toEqual({
      event: 'host:claim',
      data: { code: 'ABCDE', claimSecret: 'S', hostKey: 'NEW' },
    });
    fake.serverSays('peer-open', { peer: 3 });
    expect(peers).toEqual([3]);
  });

  it('接手被拒：太早會帶回還要等多久；被別人搶先是 taken', async () => {
    const early = await claimRelayRoom(
      fakeSocket({ ok: false, reason: 'too-early', retryAfterMs: 12_000 }).socket,
      { code: 'A', claimSecret: 'S', hostKey: 'N' },
      () => undefined,
    );
    expect(early).toEqual({ ok: false, reason: 'too-early', retryAfterMs: 12_000 });
    const late = await claimRelayRoom(
      fakeSocket({ ok: false, reason: 'taken' }).socket,
      { code: 'A', claimSecret: 'S', hostKey: 'N' },
      () => undefined,
    );
    expect(late).toEqual({ ok: false, reason: 'taken' });
  });

  it('中繼回成功卻沒給鑰匙（舊版中繼、不正常）：當作失敗並關掉房間，不會拿著沒鑰匙的房間', async () => {
    const fake = fakeSocket({ ok: true, code: 'ABCDE' });
    const result = await claimRelayRoom(
      fake.socket,
      { code: 'ABCDE', claimSecret: 'S', hostKey: 'N' },
      () => undefined,
    );
    expect(result).toEqual({ ok: false, reason: 'closed' });
    expect(fake.emitted).toContain('host:close');
  });

  it('舊房主接回時發現已被取代（replaced）：停止重試並通知 onReplaced，不再去接', async () => {
    vi.useFakeTimers();
    const first = fakeSocket();
    const opened = await openRelayRoom(first.socket, { game: 'g', hostKey: 'K' }, () => undefined);
    if (!opened.ok) throw new Error('開房失敗');
    const second = fakeSocket({ ok: false, reason: 'replaced' });
    const queue: (SocketLike | null)[] = [second.socket];
    const reconnect = vi.fn(async () => queue.shift() ?? null);
    const onReplaced = vi.fn();
    keepRelayRoom(first.socket, opened.room, {
      code: 'ABCDE',
      hostKey: 'K',
      onPeer: () => undefined,
      reconnect,
      onReplaced,
    });
    first.serverDisconnects();
    await vi.advanceTimersByTimeAsync(1000);
    expect(onReplaced).toHaveBeenCalledTimes(1);
    expect(second.disconnects()).toBe(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(reconnect).toHaveBeenCalledTimes(1);
  });

  it('沒給 onReplaced 的舊用法照舊：被取代只是靜靜停止重試', async () => {
    vi.useFakeTimers();
    const first = fakeSocket();
    const opened = await openRelayRoom(first.socket, { game: 'g', hostKey: 'K' }, () => undefined);
    if (!opened.ok) throw new Error('開房失敗');
    const reconnect = vi.fn(async () => fakeSocket({ ok: false, reason: 'replaced' }).socket);
    keepRelayRoom(first.socket, opened.room, {
      code: 'ABCDE',
      hostKey: 'K',
      onPeer: () => undefined,
      reconnect,
    });
    first.serverDisconnects();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(reconnect).toHaveBeenCalledTimes(1);
  });
});
