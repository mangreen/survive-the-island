/**
 * 房間：唯一保管完整遊戲狀態的地方。畫面和電腦只拿得到自己座位的 viewFor。
 * 不碰時間和 DOM，之後可以整個搬進 Web Worker；電腦下一步的節奏由呼叫端決定。
 */
import {
  applyAction,
  createGame,
  createRandom,
  legalActions,
  moveRoutes,
  viewFor,
  type Action,
  type GameEvent,
  type GameSettings,
  type GameState,
  type PlayerId,
  type PlayerView,
  type RejectReason,
  type Route,
  type Seed,
} from '@sti/rules';
import { chooseAction } from './bot';

export type Seat = 'human' | 'bot';

export interface RoomSetup {
  readonly settings: GameSettings;
  /** 遊戲的亂數種子，由呼叫端用安全亂數產生 */
  readonly seed: Seed;
  /** 電腦挑平手選項用，和遊戲種子分開，電腦碰不到遊戲的亂數 */
  readonly botSeed: number;
  /** 依座位編號 */
  readonly seats: readonly Seat[];
}

/** 開局設定加上動作日誌就能重建整局 */
export interface GameRecord {
  readonly setup: RoomSetup;
  readonly actions: readonly Action[];
}

export type RoomResult =
  | { readonly ok: true; readonly action: Action; readonly events: readonly GameEvent[] }
  | { readonly ok: false; readonly reason: RejectReason | 'not-your-seat' };

export interface Room {
  readonly seats: readonly Seat[];
  /** 現在要誰行動；終局是 null */
  actor(): PlayerId | null;
  view(seat: PlayerId): PlayerView;
  /** 這個座位現在能做的事；沒輪到就是空的 */
  actions(seat: PlayerId): Action[];
  /** 移動步驟裡走得到的目的地和步數；沒輪到就是空的 */
  routes(seat: PlayerId): Route[];
  /** 真人座位送出動作 */
  submit(seat: PlayerId, action: Action): RoomResult;
  /** 輪到電腦時走一步；沒輪到電腦回傳 null */
  stepBot(): RoomResult | null;
  record(): GameRecord;
}

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/**
 * history 是之前的動作日誌，用來接回一局；裡面有任何一步套不上就丟出錯誤。
 * replayed 每重播一步呼叫一次，讓呼叫端補回遊戲紀錄；拿到的一樣只有各座位的視角。
 */
export function createRoom(
  setup: RoomSetup,
  history: readonly Action[] = [],
  replayed?: (events: readonly GameEvent[], view: (seat: PlayerId) => PlayerView) => void,
): Room {
  const { settings, seed, botSeed, seats } = copy(setup);
  if (seats.length !== settings.playerCount) throw new Error('座位數和玩家人數不符');
  let state: GameState = createGame(settings, seed);
  const log: Action[] = [];

  const apply = (action: Action): RoomResult => {
    const result = applyAction(state, action);
    if (!result.ok) return result;
    state = result.state;
    log.push(copy(action));
    return { ok: true, action: copy(action), events: result.events };
  };

  for (const [step, action] of history.entries()) {
    const result = apply(action);
    if (!result.ok) throw new Error(`紀錄第 ${step + 1} 步套不上：${result.reason}`);
    replayed?.(result.events, (seat) => viewFor(state, seat));
  }

  // 同一時間只有一個人能行動，合法動作的 player 都是他
  const actor = (): PlayerId | null => legalActions(state)[0]?.player ?? null;
  const actions = (seat: PlayerId): Action[] => (actor() === seat ? legalActions(state) : []);

  return {
    seats,
    actor,
    view: (seat) => viewFor(state, seat),
    actions,
    routes: (seat) => (actor() === seat ? copy(moveRoutes(state)) : []),
    submit(seat, action) {
      if (seats[seat] !== 'human' || action.player !== seat) {
        return { ok: false, reason: 'not-your-seat' };
      }
      return apply(action);
    },
    stepBot() {
      const player = actor();
      if (player === null || seats[player] !== 'bot') return null;
      const random = createRandom([botSeed >>> 0, log.length, player, 0x626f74]);
      return apply(chooseAction(viewFor(state, player), legalActions(state), random));
    },
    record: () => copy({ setup: { settings, seed, botSeed, seats }, actions: log }),
  };
}
