/**
 * 單機房間在 Web Worker 裡跑的協定與兩端的實作（不碰 `Worker` 本身，所以可以用記憶體連線測試）：
 * - `createRoomHost`：Worker 這一端，持有房間，依訊息回應；
 * - `openWorkerRoom`：主執行緒這一端，包成 `RoomPort`。
 * 好處是規則運算和電腦思考不會卡住 3D 畫面的動畫；它也是之後「房主跑在 Worker 裡」的同一條路。
 * 存檔：Worker 沒有 localStorage，所以每次回覆都附上編好的存檔文字，由主執行緒寫入。
 */
import { createRoom, type GameRecord, type Room, type Seat } from '@sti/room';
import type { Action, PlayerId } from '@sti/rules';
import { localPort, type RoomPort, type RoomState, type StepResult } from './roomPort';
import { encodeSave } from './save';

export type ToRoom =
  | { readonly n: number; readonly op: 'init'; readonly record: GameRecord }
  | { readonly n: number; readonly op: 'state'; readonly seat: PlayerId }
  | {
      readonly n: number;
      readonly op: 'submit';
      readonly seat: PlayerId;
      readonly steps: readonly Action[];
    }
  | { readonly n: number; readonly op: 'stepBot'; readonly seat: PlayerId }
  /** 開發者回溯用：要目前整局的紀錄（開局設定＋動作） */
  | { readonly n: number; readonly op: 'record' };

export type FromRoom =
  | {
      readonly n: number;
      readonly ok: true;
      readonly value: unknown;
      /** 編好的存檔（null = 刪掉存檔）；沒有這個欄位代表這次回覆沒有改變盤面 */
      readonly save?: string | null;
    }
  | { readonly n: number; readonly ok: false; readonly error: string };

type WithoutN<T> = T extends unknown ? Omit<T, 'n'> : never;

export interface InitReply {
  readonly seats: readonly Seat[];
  readonly state: RoomState;
}

/** Worker 這一端：`send` 是回覆給主執行緒，回傳的函式處理收到的訊息 */
export function createRoomHost(send: (reply: FromRoom) => void): (message: ToRoom) => void {
  let room: Room | null = null;
  let port: RoomPort | null = null;
  const stateOf = (seat: PlayerId) => port!.state(seat);

  return (message) => {
    void (async () => {
      try {
        switch (message.op) {
          case 'init': {
            room = createRoom(message.record.setup, message.record.actions, undefined, {
              dev: true,
            });
            port = localPort(room);
            const viewer = Math.max(0, room.seats.indexOf('human'));
            const reply: InitReply = { seats: room.seats, state: await stateOf(viewer) };
            return send({ n: message.n, ok: true, value: reply, save: encodeSave(room) });
          }
          case 'state':
            return send({ n: message.n, ok: true, value: await stateOf(message.seat) });
          case 'submit': {
            const result = await port!.submit(message.seat, message.steps);
            return send({
              n: message.n,
              ok: true,
              value: result,
              ...(result ? { save: encodeSave(room!) } : {}),
            });
          }
          case 'record':
            return send({ n: message.n, ok: true, value: room!.record() });
          case 'stepBot': {
            const result = await port!.stepBot(message.seat);
            return send({
              n: message.n,
              ok: true,
              value: result,
              ...(result ? { save: encodeSave(room!) } : {}),
            });
          }
        }
      } catch (error) {
        send({
          n: message.n,
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    })();
  };
}

/** 主執行緒看到的 Worker（`Worker` 符合；測試用記憶體連線） */
export interface WorkerLike {
  postMessage(message: ToRoom): void;
  addEventListener(type: 'message', listener: (event: { data: FromRoom }) => void): void;
  addEventListener(type: 'error' | 'messageerror', listener: (event: unknown) => void): void;
  terminate(): void;
}

export interface WorkerRoom {
  readonly port: RoomPort;
  readonly state: RoomState;
  /** 最近一次回覆附的存檔；`undefined` = 還沒有、null = 這局打完了不用存 */
  readonly latestSave: () => string | null | undefined;
  /** 目前整局的紀錄（打完了也拿得到；開發者回溯用） */
  readonly record: () => Promise<GameRecord>;
  readonly close: () => void;
}

/**
 * 在 Worker 裡開房間（新局或接續）並等它回應。Worker 啟動失敗或太久沒回應就拒絕，
 * 呼叫端可以退回主執行緒的房間。
 */
export function openWorkerRoom(
  worker: WorkerLike,
  record: GameRecord,
  timeoutMs = 8000,
): Promise<WorkerRoom> {
  const waiting = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  let n = 0;
  let save: string | null | undefined;
  let closed = false;

  const failAll = (why: string) => {
    for (const { reject } of waiting.values()) reject(new Error(why));
    waiting.clear();
  };
  worker.addEventListener('message', ({ data }) => {
    const call = waiting.get(data.n);
    if (!call) return;
    waiting.delete(data.n);
    if (data.ok) {
      if ('save' in data) save = data.save;
      call.resolve(data.value);
    } else call.reject(new Error(data.error));
  });
  worker.addEventListener('error', () => failAll('房間的 Worker 發生錯誤'));
  worker.addEventListener('messageerror', () => failAll('房間的 Worker 訊息無法解讀'));

  const call = <T>(message: WithoutN<ToRoom>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      if (closed) return reject(new Error('房間已經關閉'));
      const id = ++n;
      waiting.set(id, { resolve: resolve as (value: unknown) => void, reject });
      worker.postMessage({ ...message, n: id } as ToRoom);
    });

  const close = () => {
    closed = true;
    failAll('房間已經關閉');
    worker.terminate();
  };

  return new Promise<WorkerRoom>((resolve, reject) => {
    const timer = setTimeout(() => {
      close();
      reject(new Error('房間的 Worker 沒有回應'));
    }, timeoutMs);
    call<InitReply>({ op: 'init', record }).then(
      (init) => {
        clearTimeout(timer);
        const port: RoomPort = {
          seats: init.seats,
          state: (seat) => call<RoomState>({ op: 'state', seat }),
          submit: (seat, steps) => call<StepResult | null>({ op: 'submit', seat, steps }),
          stepBot: (seat) => call<StepResult | null>({ op: 'stepBot', seat }),
        };
        resolve({
          port,
          state: init.state,
          latestSave: () => save,
          record: () => call<GameRecord>({ op: 'record' }),
          close,
        });
      },
      (error: unknown) => {
        clearTimeout(timer);
        close();
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}
