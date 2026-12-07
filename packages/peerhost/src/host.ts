import type { GameInstance, HostedGame } from './game';
import type { Link } from './link';
import type { ToGuest, ToHost } from './protocol';

export interface Timers {
  set(run: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export interface HostOptions<Setup, Action, View, Event> {
  readonly game: HostedGame<Setup, Action, View, Event>;
  readonly setup: Setup;
  /** 接續一局時，之前所有動作 */
  readonly history?: readonly Action[];
  readonly timers: Timers;
  /** 座位憑證用的亂數，由呼叫端用安全亂數產生（peerhost 不自己抽） */
  readonly newToken: () => string;
  /** 這些事件發生後，電腦要等多久才走下一步（毫秒）；預設馬上走 */
  readonly pace?: (events: readonly Event[]) => number;
}

export interface Host<View, Event> {
  /** 收下一條新的連線（客人要先送 `join`） */
  attach(link: Link<ToHost, ToGuest<View, Event>>): void;
  /** 目前走了幾步 */
  step(): number;
  close(): void;
}

type GuestLink<View, Event> = Link<ToHost, ToGuest<View, Event>>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * 房主：持有完整的遊戲，替每位客人送出**只有他看得到的**畫面。
 * 房主自己的玩家也當一位客人（透過記憶體迴路接進來），所以單人離線、房主、客人走同一條路。
 */
export function createHost<Setup, Action, View, Event>(
  options: HostOptions<Setup, Action, View, Event>,
): Host<View, Event> {
  const { game, timers } = options;
  const instance: GameInstance<Action, View, Event> = game.create(options.setup, options.history);
  let step = options.history?.length ?? 0;
  let closed = false;
  let botTimer: unknown = null;

  /** 座位 → 憑證、目前的連線 */
  const tokens = new Map<number, string>();
  const links = new Map<number, GuestLink<View, Event>>();
  const seatOf = new Map<GuestLink<View, Event>, number>();

  const send = (seat: number, message: ToGuest<View, Event>) => links.get(seat)?.send(message);

  function broadcast(events: readonly Event[], ack?: { seat: number; n: number; applied: number }) {
    for (const seat of links.keys()) {
      const base = {
        t: 'step',
        step,
        actor: instance.actor(),
        events,
        view: instance.view(seat),
      } as const;
      send(
        seat,
        ack && ack.seat === seat ? { ...base, ack: { n: ack.n, applied: ack.applied } } : base,
      );
    }
  }

  function scheduleBot(lastEvents: readonly Event[]) {
    if (botTimer !== null) timers.clear(botTimer);
    botTimer = null;
    const actor = instance.actor();
    if (closed || actor === null || instance.seats[actor] !== 'bot') return;
    botTimer = timers.set(
      () => {
        botTimer = null;
        const result = instance.stepBot();
        if (result === null) return;
        // 電腦送出無效動作是遊戲的 bug，不是網路問題：丟出去讓它被看見
        if (!result.ok) throw new Error(`電腦送出無效動作：${result.reason}`);
        step++;
        broadcast(result.events);
        scheduleBot(result.events);
      },
      options.pace?.(lastEvents) ?? 0,
    );
  }

  function join(link: GuestLink<View, Event>, token: unknown) {
    if (seatOf.has(link)) return; // 已經入座，重複的 join 不理
    let seat: number | undefined;
    if (token !== undefined) {
      if (typeof token !== 'string') return void link.send({ t: 'denied', reason: 'bad-message' });
      seat = [...tokens].find(([, t]) => t === token)?.[0];
      if (seat === undefined) return void link.send({ t: 'denied', reason: 'bad-token' });
      links.get(seat)?.close(); // 同一個座位只留最新的連線
    } else {
      seat = instance.seats.findIndex((kind, i) => kind === 'human' && !tokens.has(i));
      if (seat < 0) return void link.send({ t: 'denied', reason: 'full' });
      tokens.set(seat, options.newToken());
    }
    links.set(seat, link);
    seatOf.set(link, seat);
    link.send({ t: 'welcome', seat, token: tokens.get(seat)! });
    link.send({ t: 'full', step, actor: instance.actor(), view: instance.view(seat) });
    // 第一位客人入座後，輪到電腦的局面才開始走
    if (botTimer === null) scheduleBot([]);
  }

  function act(link: GuestLink<View, Event>, n: unknown, raw: unknown) {
    const seat = seatOf.get(link);
    if (seat === undefined || typeof n !== 'number' || !Array.isArray(raw)) return;
    const events: Event[] = [];
    let applied = 0;
    let reason = 'rejected';
    for (const item of raw) {
      const action = game.parseAction(item);
      if (action === null) {
        reason = 'bad-action';
        break;
      }
      let result;
      try {
        result = instance.submit(seat, action);
      } catch {
        // 客人傳來的東西讓遊戲丟出錯誤：當作無效動作，不能讓房主當掉
        reason = 'invalid';
        break;
      }
      if (!result.ok) {
        reason = result.reason;
        break;
      }
      applied++;
      events.push(...result.events);
    }
    if (applied === 0) return void link.send({ t: 'rejected', n, reason });
    step += applied;
    broadcast(events, { seat, n, applied });
    scheduleBot(events);
  }

  return {
    attach(link) {
      link.onMessage((message) => {
        if (closed || !isRecord(message)) return;
        if (message['t'] === 'join') join(link, message['token']);
        else if (message['t'] === 'act') act(link, message['n'], message['actions']);
      });
      link.onClose(() => {
        const seat = seatOf.get(link);
        seatOf.delete(link);
        // 座位和憑證留著，客人可以帶 token 回來
        if (seat !== undefined && links.get(seat) === link) links.delete(seat);
      });
    },
    step: () => step,
    close() {
      closed = true;
      if (botTimer !== null) timers.clear(botTimer);
      for (const link of links.values()) link.close();
    },
  };
}
