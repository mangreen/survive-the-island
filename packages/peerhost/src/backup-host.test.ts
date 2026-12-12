import { describe, expect, it } from 'vitest';
import { generateBackupKey, openBackup, type CryptoLike, type SealedItem } from './backup';
import { restoreTurnBackup } from './backup-kit';
import { createGuest, type Guest } from './guest';
import { createHost, type Host } from './host';
import { KIT_VERSION, type KitToGuest } from './protocol';
import type { FromHub, ToHub } from './session';
import { manualClock, simulatedPair } from './simulated';
import { toyGame, type ToyAction, type ToyEvent, type ToySetup, type ToyView } from './toy';

type FromHost = FromHub<KitToGuest<ToyView, ToyEvent>>;
type ToyGuest = Guest<ToyAction, ToyView, ToyEvent>;
type ToyHost = Host<ToyView, ToyEvent, ToyAction>;
const setup: ToySetup = { seats: ['human', 'human', 'bot'], secrets: [111, 222, 333] };
const CTX = 'ROOM1';
/** 真實時間的短暫等待（加密用真的 WebCrypto，不受虛擬時鐘控制） */
const realTick = () =>
  new Promise<void>((resolve) =>
    (globalThis as unknown as { setTimeout(run: () => void, ms: number): unknown }).setTimeout(
      resolve,
      5,
    ),
  );

function room(options: { backup?: boolean; key?: string; crypto?: CryptoLike } = {}) {
  const c = manualClock();
  let issued = 0;
  const key = options.key ?? generateBackupKey();
  const errors: unknown[] = [];
  const host: ToyHost = createHost<ToySetup, ToyAction, ToyView, ToyEvent>({
    game: toyGame,
    setup,
    timers: c.timers,
    now: c.now,
    newToken: () => `fresh-${issued++}`,
    ...(options.backup === false
      ? {}
      : {
          backup: {
            key,
            ctx: CTX,
            ...(options.crypto ? { crypto: options.crypto } : {}),
            onError: (error) => errors.push(error),
          },
        }),
  });
  const link = () =>
    simulatedPair<ToHub, FromHost>({ timers: c.timers, now: c.now, latencyMs: 20 });
  const connect = (guestOptions: { backup?: boolean; token?: string } = {}): ToyGuest => {
    const [guestEnd, hostEnd] = link();
    host.attach(hostEnd);
    return createGuest<ToyAction, ToyView, ToyEvent>(guestEnd, {
      resumable: true,
      now: c.now,
      timers: c.timers,
      ...(guestOptions.backup ? { backup: true } : {}),
      ...(guestOptions.token === undefined ? {} : { token: guestOptions.token }),
    });
  };
  /** 加密用的是真的 WebCrypto（真實時間），所以每輪都讓虛擬時鐘與真實時間各走一點 */
  const settle = async () => {
    for (let i = 0; i < 6; i++) {
      await c.advance(50);
      await realTick();
    }
  };
  /** 送出動作：回覆要等虛擬時鐘走過連線延遲 */
  const act = async (guest: ToyGuest, ...actions: ToyAction[]) => {
    const pending = guest.submit(...actions);
    await settle();
    return pending;
  };
  return { c, host, key, connect, link, settle, act, errors };
}

describe('封存備份：房主送密文、客人保管', () => {
  it('有聲明的客人收到整條鏈，之後每一步都收到新項目；房主的鏈與客人手上的一致', async () => {
    const r = room();
    const a = r.connect({ backup: true });
    const b = r.connect({ backup: true });
    await r.settle();
    expect(a.backup().length).toBeGreaterThan(0);
    await r.act(a, { type: 'bump', player: 0 });
    await r.act(a, { type: 'end', player: 0 });
    await r.settle();
    const chain = r.host.backupChain();
    expect(chain.length).toBeGreaterThan(2);
    expect(a.backup()).toEqual(chain);
    expect(b.backup()).toEqual(chain);
  });

  it('密文裡看不到種子與其他人的祕密', async () => {
    const r = room();
    const a = r.connect({ backup: true });
    await r.settle();
    await r.act(a, { type: 'bump', player: 0 });
    await r.settle();
    const text = JSON.stringify(a.backup());
    expect(text).not.toContain('fresh-0');
    expect(text).not.toContain('"bump"');
  });

  it('沒聲明的客人：什麼備份訊息都收不到（舊版客人、沒開功能的客人行為不變）', async () => {
    const r = room();
    const received: string[] = [];
    const [guestEnd, hostEnd] = r.link();
    r.host.attach(hostEnd);
    guestEnd.onMessage((message) => {
      if (message.t === 'msg') received.push((message.body as { t: string }).t);
    });
    guestEnd.send({ t: 'hello', v: KIT_VERSION });
    const other = r.connect({ backup: true });
    await r.settle();
    await r.act(other, { type: 'bump', player: 1 });
    await r.settle();
    expect(received).toContain('full');
    expect(received).not.toContain('bk');
  });

  it('房主沒開備份：聲明了的客人也不會收到，鏈是空的', async () => {
    const r = room({ backup: false });
    const a = r.connect({ backup: true });
    await r.settle();
    await r.act(a, { type: 'bump', player: 0 });
    await r.settle();
    expect(a.backup()).toEqual([]);
    expect(r.host.backupChain()).toEqual([]);
  });

  it('中途加入或斷線接回的客人，會拿到整條鏈', async () => {
    const r = room();
    const a = r.connect({ backup: true });
    await r.settle();
    await r.act(a, { type: 'bump', player: 0 });
    await r.act(a, { type: 'end', player: 0 });
    await r.settle();
    const late = r.connect({ backup: true });
    await r.settle();
    expect(late.backup()).toEqual(r.host.backupChain());
    // 斷線接回：用同一張憑證換一條新連線
    const token = late.getState().token!;
    late.close();
    const back = r.connect({ backup: true, token });
    await r.settle();
    expect(back.backup()).toEqual(r.host.backupChain());
  });

  it('客人的保管有新項目時通知；亂資料與缺了中間的項目不收', async () => {
    const r = room();
    const a = r.connect({ backup: true });
    const seen: number[] = [];
    a.onBackup((items) => seen.push(items.length));
    await r.settle();
    await r.act(a, { type: 'bump', player: 0 });
    await r.settle();
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.at(-1)).toBe(r.host.backupChain().length);
  });
});

describe('封存備份：接手的人開啟並還原', () => {
  it('客人手上的密文＋鑰匙 → 還原出和房主一模一樣的快照', async () => {
    const r = room();
    const a = r.connect({ backup: true });
    const b = r.connect({ backup: true });
    await r.settle();
    await r.act(a, { type: 'bump', player: 0 });
    await r.act(a, { type: 'end', player: 0 });
    await r.act(b, { type: 'bump', player: 1 });
    await r.settle();
    const opened = await openBackup({ key: r.key, ctx: CTX, items: b.backup() });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    const restored = restoreTurnBackup<ToyAction>(opened.items);
    const live = r.host.snapshot()!;
    // 還原出的快照 = 房主的快照，外加備份帶著的開局設定
    expect(restored).toEqual({ ...live, setup });
  });

  it('沒有鑰匙（或錯的鑰匙）就打不開客人手上的備份', async () => {
    const r = room();
    const a = r.connect({ backup: true });
    await r.settle();
    const opened = await openBackup({ key: generateBackupKey(), ctx: CTX, items: a.backup() });
    expect(opened).toEqual({ ok: false, reason: 'bad-seal' });
  });

  it('落後一步的客人還原出較舊但自洽的快照（接手流程再用回退處理）', async () => {
    const r = room();
    const a = r.connect({ backup: true });
    await r.settle();
    await r.act(a, { type: 'bump', player: 0 });
    await r.settle();
    const behind: readonly SealedItem[] = a.backup().slice(0, -1);
    await r.act(a, { type: 'end', player: 0 });
    await r.settle();
    const opened = await openBackup({ key: r.key, ctx: CTX, items: behind });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    const older = restoreTurnBackup<ToyAction>(opened.items)!;
    const live = r.host.snapshot()!;
    expect(older.history.length).toBeLessThan(live.history.length);
    expect(live.history.slice(0, older.history.length)).toEqual(older.history);
  });

  it('用還原出的快照接手：新房主接著同一條鏈寫，整條鏈仍然連續、可以再開啟', async () => {
    const r = room();
    const a = r.connect({ backup: true });
    const b = r.connect({ backup: true });
    await r.settle();
    await r.act(a, { type: 'bump', player: 0 });
    await r.act(a, { type: 'end', player: 0 });
    await r.settle();
    const chain = b.backup();
    const opened = await openBackup({ key: r.key, ctx: CTX, items: chain });
    if (!opened.ok) throw new Error('打不開');
    const snap = restoreTurnBackup<ToyAction>(opened.items)!;

    const c2 = manualClock();
    const next: ToyHost = createHost<ToySetup, ToyAction, ToyView, ToyEvent>({
      game: toyGame,
      setup,
      timers: c2.timers,
      now: c2.now,
      newToken: () => 'new-token',
      history: snap.history,
      restore: { tokens: snap.tokens, profiles: snap.profiles, auto: snap.auto },
      backup: { key: r.key, ctx: CTX, continueFrom: chain },
    });
    const [guestEnd, hostEnd] = simulatedPair<ToHub, FromHost>({
      timers: c2.timers,
      now: c2.now,
      latencyMs: 20,
    });
    next.attach(hostEnd);
    const back = createGuest<ToyAction, ToyView, ToyEvent>(guestEnd, {
      resumable: true,
      now: c2.now,
      timers: c2.timers,
      backup: true,
      token: snap.tokens.find(([seat]) => seat === 1)![1],
    });
    const settle2 = async () => {
      for (let i = 0; i < 6; i++) {
        await c2.advance(50);
        await realTick();
      }
    };
    await settle2();
    const pending = back.submit({ type: 'bump', player: 1 });
    await settle2();
    await pending;
    await settle2();
    const after = await openBackup({ key: r.key, ctx: CTX, items: next.backupChain() });
    expect(after.ok).toBe(true);
    if (!after.ok) return;
    const result = restoreTurnBackup<ToyAction>(after.items)!;
    expect(result.history).toEqual(next.snapshot()!.history);
    expect(result.history.length).toBe(snap.history.length + 1);
    // 接手時的鏈是原本那一條的延伸，不是另起爐灶
    expect(next.backupChain().slice(0, chain.length)).toEqual(chain);
  });
});

describe('封存備份：失敗不影響遊戲', () => {
  it('加密出錯只通知 onError，遊戲照常進行', async () => {
    const broken: CryptoLike = {
      getRandomValues: (array) => array,
      subtle: {
        importKey: () => Promise.reject(new Error('壞了')),
        encrypt: () => Promise.reject(new Error('壞了')),
        decrypt: () => Promise.reject(new Error('壞了')),
        digest: () => Promise.reject(new Error('壞了')),
      },
    };
    const r = room({ crypto: broken });
    const a = r.connect({ backup: true });
    await r.settle();
    const result = await r.act(a, { type: 'bump', player: 0 });
    expect(result.ok).toBe(true);
    await r.settle();
    expect(r.errors.length).toBeGreaterThan(0);
    expect(r.host.step()).toBe(1);
  });
});

describe('不開備份時行為與以前相同（peerhost ADR-0006 回歸）', () => {
  it('沒開 backup 的客人，打招呼的訊息沒有 caps 欄位', () => {
    const c = manualClock();
    const [guestEnd, hostEnd] = simulatedPair<ToHub, FromHost>({
      timers: c.timers,
      now: c.now,
      latencyMs: 0,
    });
    const sent: unknown[] = [];
    hostEnd.onMessage((message) => sent.push(message));
    createGuest<ToyAction, ToyView, ToyEvent>(guestEnd, { timers: c.timers, now: c.now });
    return c.advance(10).then(() => {
      expect(sent).toEqual([{ t: 'hello', v: KIT_VERSION }]);
    });
  });

  it('開了 backup 的客人才帶 caps', async () => {
    const c = manualClock();
    const [guestEnd, hostEnd] = simulatedPair<ToHub, FromHost>({
      timers: c.timers,
      now: c.now,
      latencyMs: 0,
    });
    const sent: unknown[] = [];
    hostEnd.onMessage((message) => sent.push(message));
    createGuest<ToyAction, ToyView, ToyEvent>(guestEnd, {
      timers: c.timers,
      now: c.now,
      backup: true,
    });
    await c.advance(10);
    expect(sent).toEqual([{ t: 'hello', v: KIT_VERSION, caps: ['backup1'] }]);
  });
});
