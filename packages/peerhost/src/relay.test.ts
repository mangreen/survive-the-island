import { afterEach, describe, expect, it, vi } from 'vitest';
import { openRelayRoom, type SocketLike } from './relay';

/** 假的連線：記下送出的事件，能模擬中繼斷線 */
function fakeSocket() {
  const emitted: string[] = [];
  const handlers = new Map<string, ((...args: never[]) => void)[]>();
  let disconnects = 0;
  const socket: SocketLike = {
    emit(event: string, ...args: unknown[]) {
      emitted.push(event);
      const ack = args.find((arg) => typeof arg === 'function') as
        ((reply: unknown) => void) | undefined;
      if (event === 'host:create') ack?.({ ok: true, code: 'ABCDE' });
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
