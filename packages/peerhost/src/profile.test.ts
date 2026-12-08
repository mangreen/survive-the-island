import { describe, expect, it } from 'vitest';
import { createGuest } from './guest';
import { createHost } from './host';
import { loopbackPair } from './link';
import type { KitToGuest } from './protocol';
import type { FromHub, ToHub } from './session';
import { toyGame, type ToyAction, type ToyEvent, type ToySetup, type ToyView } from './toy';

const settle = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};

/** 暱稱：只收字串，去掉頭尾空白，重名就加 2、3… */
const nameOf = (meta: unknown, taken: readonly unknown[]) => {
  const raw = (meta as { name?: unknown } | null)?.name;
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  const base = raw.trim().slice(0, 12);
  let name = base;
  for (let n = 2; taken.includes(name); n++) name = `${base}${n}`;
  return name;
};

function room(withProfile = true) {
  let tokens = 0;
  const host = createHost<ToySetup, ToyAction, ToyView, ToyEvent>({
    game: toyGame,
    setup: { seats: ['human', 'human', 'human'], secrets: [1, 2, 3] },
    timers: { set: () => 0, clear: () => {} },
    newToken: () => `t${tokens++}`,
    ...(withProfile ? { profile: nameOf } : {}),
  });
  const join = (meta?: unknown, token?: string) => {
    const [g, h] = loopbackPair<ToHub, FromHub<KitToGuest<ToyView, ToyEvent>>>();
    host.attach(h);
    return createGuest<ToyAction, ToyView, ToyEvent, string>(g, {
      ...(meta === undefined ? {} : { meta }),
      ...(token === undefined ? {} : { token }),
    });
  };
  return { host, join };
}

describe('自我介紹（暱稱）', () => {
  it('房主檢查後放進名單，每位客人都收到同一份（座位順序，沒人介紹是 null）', async () => {
    const { join } = room();
    const a = join({ name: '  小明 ' });
    await settle();
    expect(a.getState().roster).toEqual(['小明', null, null]);
    const b = join({ name: '小華' });
    const c = join();
    await settle();
    for (const g of [a, b, c]) expect(g.getState().roster).toEqual(['小明', '小華', null]);
  });

  it('重名會自動改名；不合格式的介紹當作沒有', async () => {
    const { join } = room();
    const a = join({ name: '阿花' });
    const b = join({ name: '阿花' });
    const c = join({ name: 42 });
    await settle();
    expect(a.getState().roster).toEqual(['阿花', '阿花2', null]);
    expect(c.getState().roster).toEqual(['阿花', '阿花2', null]);
    expect(b.getState().seat).toBe(1);
  });

  it('帶憑證接回原座位，不會被新的介紹蓋掉', async () => {
    const { join } = room();
    const a = join({ name: '小明' });
    await settle();
    const token = a.getState().token!;
    a.close();
    await settle();
    const again = join({ name: '冒名' }, token);
    await settle();
    expect(again.getState().seat).toBe(0);
    expect(again.getState().roster[0]).toBe('小明');
  });

  it('房主沒給 profile 就不收、也不送名單', async () => {
    const { join } = room(false);
    const a = join({ name: '小明' });
    await settle();
    expect(a.getState().roster).toEqual([]);
  });
});
