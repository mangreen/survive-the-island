import { afterEach, describe, expect, it, vi } from 'vitest';
import { keepRelayRoom, openRelayRoom, type SocketLike } from './relay';

/** 假的連線：記下送出的事件，能模擬中繼斷線 */
function fakeSocket(resumeAnswer: unknown = { ok: true, code: 'ABCDE' }) {
  const emitted: string[] = [];
  const handlers = new Map<string, ((...args: never[]) => void)[]>();
  let disconnects = 0;
  const socket: SocketLike = {
    emit(event: string, ...args: unknown[]) {
      emitted.push(event);
      const ack = args.find((arg) => typeof arg === 'function') as
        ((reply: unknown) => void) | undefined;
      if (event === 'host:create') ack?.({ ok: true, code: 'ABCDE' });
      if (event === 'host:resume') ack?.(resumeAnswer);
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
