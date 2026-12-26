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
  type CellKey,
  type GameState,
  type PlayerId,
  type PlayerView,
  type RejectReason,
  type Route,
  type Seed,
  type TileKind,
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
  /** 輪到電腦時走一步；沒輪到電腦（或代打中的座位）回傳 null */
  stepBot(): RoomResult | null;
  /**
   * 不管輪到的是真人還是電腦，都由電腦替目前輪到的人走這一步（限時到了用）；結束了回傳 null。
   * 只影響這一步，座位種類不變；動作像一般動作一樣記進日誌。
   */
  autoStep(): RoomResult | null;
  /**
   * 讓電腦暫時代打一個真人座位（他離線時）；`on = false` 還給真人。
   * 只決定之後誰來走：動作日誌照常記錄，重放時不需要知道誰代打過，所以不影響存檔格式。
   * 電腦座位不能設定（本來就是電腦）；回傳是否有改變。
   */
  setAutoplay(seat: PlayerId, on: boolean): boolean;
  autoplay(seat: PlayerId): boolean;
  record(): GameRecord;
  /**
   * 開發者模式專用：每塊板塊的隱藏背面（HID：板塊背面是隱藏資訊，所以只有 `dev` 房間給，其他一律 null）。
   * 只有單人離線的房間會開 dev；連線房間永遠是 null
   */
  peekBacks(): Readonly<Record<CellKey, TileKind>> | null;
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
  /** dev：開發者模式，收「指定骰面」的擲骰（只有單人離線開；連線房間一律不收） */
  options: { readonly dev?: boolean } = {},
): Room {
  const { settings, seed, botSeed, seats } = copy(setup);
  if (seats.length !== settings.playerCount) throw new Error('座位數和玩家人數不符');
  let state: GameState = createGame(settings, seed);
  const log: Action[] = [];
  /** 暫時由電腦代打的真人座位 */
  const auto = new Set<PlayerId>();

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
    peekBacks: () =>
      options.dev
        ? Object.fromEntries(Object.entries(state.tiles).map(([cell, tile]) => [cell, tile.back]))
        : null,
    submit(seat, action) {
      // 代打中的座位不收真人的動作：他回來之前由電腦走，避免兩邊同時操作
      if (seats[seat] !== 'human' || action.player !== seat || auto.has(seat)) {
        return { ok: false, reason: 'not-your-seat' };
      }
      if (action.type === 'rollDie' && action.force && !options.dev) {
        return { ok: false, reason: 'dev-only' };
      }
      return apply(action);
    },
    stepBot() {
      const player = actor();
      if (player === null || (seats[player] !== 'bot' && !auto.has(player))) return null;
      const random = createRandom([botSeed >>> 0, log.length, player, 0x626f74]);
      return apply(chooseAction(viewFor(state, player), legalActions(state), random));
    },
    autoStep() {
      const player = actor();
      if (player === null) return null;
      const random = createRandom([botSeed >>> 0, log.length, player, 0x626f74]);
      return apply(chooseAction(viewFor(state, player), legalActions(state), random));
    },
    setAutoplay(seat, on) {
      if (seats[seat] !== 'human') return false;
      if (on === auto.has(seat)) return false;
      if (on) auto.add(seat);
      else auto.delete(seat);
      return true;
    },
    autoplay: (seat) => auto.has(seat),
    record: () => copy({ setup: { settings, seed, botSeed, seats }, actions: log }),
  };
}
