import { createRoom, type GameRecord, type Seat } from '@sti/room';
import type { GameSettings } from '@sti/rules';
import { keepSave, replay, viewerOf, writeSave, type Replayed } from './save';
import { openWorkerRoom, type WorkerLike } from './roomWorker';
import { createLocalSession, createSession, type Session } from './session';

/** 一局單機：畫面用的 Session，加上離開時要呼叫的 `dispose`（收掉 Worker） */
export interface SoloGame {
  readonly session: Session;
  readonly dispose: () => void;
  /** 目前整局的紀錄（開發者回溯用） */
  readonly record: () => Promise<GameRecord>;
}

/** 開 Web Worker 的方法；瀏覽器不支援或測試環境沒有就是 null，直接用主執行緒的房間 */
export type WorkerFactory = () => WorkerLike;

export const browserWorker = (): WorkerFactory | null =>
  typeof Worker === 'undefined'
    ? null
    : () =>
        new Worker(new URL('./room.worker.ts', import.meta.url), {
          type: 'module',
        }) as unknown as WorkerLike;

/**
 * 開局或接續一局；之後盤面每變一次就自動存檔。
 * 房間優先放在 Web Worker（規則運算和電腦思考不卡動畫）；Worker 開不起來就退回主執行緒，玩家不會察覺。
 * 接續時 `history` 是主執行緒重播出來的遊戲紀錄，Worker 只要接回盤面。
 */
export async function openSolo(
  { room, history }: Replayed,
  makeWorker: WorkerFactory | null = browserWorker(),
): Promise<SoloGame> {
  const record = room.record();
  const viewer = viewerOf(record.setup.seats);
  if (makeWorker) {
    try {
      const remote = await openWorkerRoom(makeWorker(), record);
      // 開局時 Worker 已經編好第一份存檔：馬上存，上一局的存檔才不會被當成「上一局」
      writeSave(remote.latestSave() ?? null);
      const session = createSession(remote.port, viewer, remote.state, undefined, {
        history,
        onStep: () => writeSave(remote.latestSave() ?? null),
      });
      return { session, dispose: remote.close, record: remote.record };
    } catch (error) {
      console.warn('房間的 Web Worker 開不起來，改用主執行緒：', error);
    }
  }
  keepSave(room);
  const session = createLocalSession(room, viewer, undefined, {
    history,
    onStep: () => keepSave(room),
  });
  return { session, dispose: () => {}, record: async () => room.record() };
}

/** 開一局新的 */
export function startSolo(
  settings: GameSettings,
  shuffle: boolean,
  makeWorker: WorkerFactory | null = browserWorker(),
): Promise<SoloGame> {
  return openSolo(newRoom(settings, shuffle), makeWorker);
}

/** 0…n-1 的隨機排列（Fisher–Yates） */
function shuffled(n: number, entropy: Uint32Array): number[] {
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = entropy[i]! % (i + 1);
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}

/**
 * 排座位和顏色。`shuffle` 時，真人隨機坐一個座位（座位順序就是回合順序），
 * 顏色另外抽一次排列，所以順序和顏色互不相關；不然真人坐第一位、顏色依座位。
 * 抽到的結果直接寫進設定與座位，存檔與重播不用再抽。`entropy` 至少要有「顏色數」個亂數。
 * 連線房間有好幾位真人（`humans`）：隨機時從所有座位抽出 `humans` 個給真人（`entropy` 再多要有「座位數」個）；
 * 不隨機時真人坐前面幾位。單人（預設）的行為和結果不變。
 */
export function assignSeats(
  settings: GameSettings,
  shuffle: boolean,
  entropy: Uint32Array,
  humans = 1,
): { settings: GameSettings; seats: Seat[] } {
  // 重玩或接續來的設定可能已經帶著上一局的顏色排列，先拿掉
  const { colorOrder, ...base } = settings;
  void colorOrder;
  const colors = settings.playerCount * (settings.twoColors ? 2 : 1);
  let seats: Seat[];
  if (humans === 1) {
    const human = shuffle ? entropy[0]! % settings.playerCount : 0;
    seats = Array.from({ length: settings.playerCount }, (_, i): Seat =>
      i === human ? 'human' : 'bot',
    );
  } else {
    if (humans < 1 || humans > settings.playerCount)
      throw new RangeError('真人數要在 1 到玩家數之間');
    // 另外用 colors 之後的亂數抽座位，不和顏色的亂數共用
    const order = shuffle
      ? shuffled(settings.playerCount, entropy.subarray(colors))
      : Array.from({ length: settings.playerCount }, (_, i) => i);
    const taken = new Set(order.slice(0, humans));
    seats = Array.from({ length: settings.playerCount }, (_, i): Seat =>
      taken.has(i) ? 'human' : 'bot',
    );
  }
  if (!shuffle) return { settings: base, seats };
  return { settings: { ...base, colorOrder: shuffled(colors, entropy) }, seats };
}

/** 種子用瀏覽器的安全亂數，每局不同 */
function newRoom(settings: GameSettings, shuffle: boolean): Replayed {
  // 只有 `vite build --mode uicheck` 的版本能從固定局面開始；正式版會整段刪掉
  if (import.meta.env.MODE === 'uicheck') {
    // tools/ui-check 放進頁面的固定局面
    const { uiCheckPosition: saved } = window as { uiCheckPosition?: GameRecord };
    if (saved) return replay(saved);
    // 驗證工具要固定的座位：真人第一位、顏色依座位
    shuffle = false;
  }
  const [a, b, c, d, botSeed] = crypto.getRandomValues(new Uint32Array(5));
  const placed = assignSeats(settings, shuffle, crypto.getRandomValues(new Uint32Array(12)));
  const room = createRoom(
    {
      settings: placed.settings,
      seed: [a!, b!, c!, d!],
      botSeed: botSeed!,
      seats: placed.seats,
    },
    [],
    undefined,
    { dev: true },
  );
  return { room, history: [] };
}
