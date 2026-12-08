/**
 * README「教學」那一段的程式，原封不動放在這裡跑：教學的範例壞掉，測試就會失敗。
 * （改這裡的遊戲，記得同步改 README。）
 */
import { describe, expect, it } from 'vitest';
// --- 教學開始 ---
import {
  createGuest,
  createHost,
  loopbackPair,
  type FromHub,
  type GameInstance,
  type HostedGame,
  type KitToGuest,
  type ToHub,
} from './index';

interface Setup {
  goal: number;
}
interface Action {
  type: 'add';
  n: number;
}
interface View {
  total: number;
  goal: number;
  you: number;
  turn: number | null;
  winner: number | null;
}
interface Event {
  type: 'added';
  seat: number;
  n: number;
}

// 兩人輪流把 1～3 加到共同的總數，先到目標的人贏
const game: HostedGame<Setup, Action, View, Event> = {
  create(setup, history) {
    if (history?.length) throw new Error('這個範例遊戲不支援重播');
    let total = 0;
    let turn: number | null = 0;
    let winner: number | null = null;
    const instance: GameInstance<Action, View, Event> = {
      seats: ['human', 'human'],
      actor: () => turn,
      // 每個座位只拿得到「自己看得到」的畫面；有隱藏資訊就在這裡濾掉
      view: (seat) => ({ total, goal: setup.goal, you: seat, turn, winner }),
      submit(seat, action) {
        if (turn !== seat) return { ok: false, reason: 'not-your-turn' };
        if (![1, 2, 3].includes(action.n)) return { ok: false, reason: 'bad-number' };
        total += action.n;
        if (total >= setup.goal) {
          winner = seat;
          turn = null;
        } else turn = 1 - seat;
        return { ok: true, events: [{ type: 'added', seat, n: action.n }] };
      },
      stepBot: () => null, // 這個遊戲沒有電腦座位
    };
    return instance;
  },
  // 從網路收到的東西一律不信任：長得不像動作就回傳 null
  parseAction(raw) {
    const a = raw as { type?: unknown; n?: unknown } | null;
    return a?.type === 'add' && typeof a.n === 'number' ? { type: 'add', n: a.n } : null;
  },
};

function play() {
  // 房主：持有完整的遊戲。計時器與亂數由呼叫端提供（這個遊戲沒有電腦，用不到計時器）
  const host = createHost({
    game,
    setup: { goal: 10 },
    timers: { set: () => 0, clear: () => {} },
    newToken: () => Math.random().toString(36).slice(2),
  });
  // 每位玩家（包括房主自己）都是「客人」：接上一條 Link。
  // 這裡用記憶體迴路；實際使用時換成中繼或 WebRTC 的 Link
  const join = () => {
    const [guestEnd, hostEnd] = loopbackPair<ToHub, FromHub<KitToGuest<View, Event>>>();
    host.attach(hostEnd);
    return createGuest<Action, View, Event>(guestEnd);
  };
  return { host, a: join(), b: join() };
}
// --- 教學結束 ---

const settle = async () => {
  for (let i = 0; i < 50; i++) await Promise.resolve();
};

describe('README 教學範例', () => {
  it('兩位玩家輪流加數字，先到 10 的贏；不是自己的回合會被拒絕', async () => {
    const { a, b } = play();
    await settle();
    expect(a.getState().view).toMatchObject({ you: 0, total: 0, turn: 0 });
    expect(b.getState().view).toMatchObject({ you: 1 });

    expect(await b.submit({ type: 'add', n: 1 })).toEqual({ ok: false, reason: 'not-your-turn' });
    expect(await a.submit({ type: 'add', n: 3 })).toMatchObject({ ok: true });
    await settle();
    expect(b.getState().view?.total).toBe(3); // 對方的畫面也更新了
    expect(b.getState().events).toEqual([{ type: 'added', seat: 0, n: 3 }]);

    await b.submit({ type: 'add', n: 3 });
    await a.submit({ type: 'add', n: 3 });
    await b.submit({ type: 'add', n: 1 }); // 10，b 贏
    await settle();
    expect(a.getState().view).toMatchObject({ total: 10, winner: 1, turn: null });
  });
});
