/**
 * 畫面（Session）和房間之間的非同步介面。
 * 房間在哪裡跑，Session 不必知道：目前是同一個執行緒（`localPort`），之後可以是 Web Worker 或連線的房主。
 * 每個呼叫都回傳 Promise，所以換成跨執行緒或跨網路時，上層不用再改。
 */
import type { Room, Seat } from '@sti/room';
import type { Action, CellKey, GameEvent, PlayerId, PlayerView, Route, TileKind } from '@sti/rules';

/** 某個座位此刻看得到的房間狀態 */
export interface RoomState {
  readonly view: PlayerView;
  /** 輪到這個座位時可做的動作，其他時候是空的 */
  readonly actions: readonly Action[];
  /** 移動步驟裡走得到的目的地；其他時候是空的 */
  readonly routes: readonly Route[];
  readonly actor: PlayerId | null;
  /** 開發者模式（單人離線）才有：每塊板塊的隱藏背面；其他房間沒有這個欄位 */
  readonly devBacks?: Readonly<Record<CellKey, TileKind>>;
}

/** 一次呼叫讓房間前進後的結果 */
export interface StepResult {
  /** 這次呼叫中，每一步發生的事（依序合在一起） */
  readonly events: readonly GameEvent[];
  /** 前進之後，呼叫的座位看到的狀態 */
  readonly state: RoomState;
}

export interface RoomPort {
  readonly seats: readonly Seat[];
  state(seat: PlayerId): Promise<RoomState>;
  /**
   * 依序送出動作；中途被拒絕就停在已經套用的地方。
   * 一步都沒套用時回傳 null（房間沒有任何改變）。
   */
  submit(seat: PlayerId, steps: readonly Action[]): Promise<StepResult | null>;
  /** 輪到電腦時走一步；沒輪到電腦回傳 null。電腦送出無效動作時拒絕。 */
  stepBot(seat: PlayerId): Promise<StepResult | null>;
  /**
   * 房間自己會前進（別的玩家、電腦走了一步）時推送。連線的客人用；同一個執行緒的房間不需要。
   * 自己送出的動作也會從這裡回來，所以 `submit` 在這種 port 上固定回傳 null。
   */
  subscribe?(listener: (result: StepResult) => void): () => void;
  /** 電腦由誰來走：沒有這個欄位或 true = 這個畫面的 Session；false = 房主那邊，這裡不走電腦 */
  readonly drivesBots?: boolean;
}

/** 同一個執行緒裡的房間 */
export function localPort(room: Room): RoomPort {
  const stateOf = (seat: PlayerId): RoomState => {
    const devBacks = room.peekBacks();
    return {
      view: room.view(seat),
      actions: room.actions(seat),
      routes: room.routes(seat),
      actor: room.actor(),
      ...(devBacks ? { devBacks } : {}),
    };
  };
  return {
    seats: room.seats,
    state: async (seat) => stateOf(seat),
    async submit(seat, steps) {
      const events: GameEvent[] = [];
      let moved = false;
      for (const action of steps) {
        const result = room.submit(seat, action);
        if (!result.ok) break;
        moved = true;
        events.push(...result.events);
      }
      return moved ? { events, state: stateOf(seat) } : null;
    },
    async stepBot(seat) {
      const result = room.stepBot();
      if (result === null) return null;
      if (!result.ok) throw new Error(`電腦送出無效動作：${result.reason}`);
      return { events: result.events, state: stateOf(seat) };
    },
  };
}
