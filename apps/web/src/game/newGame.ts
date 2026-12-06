import { createRoom, type GameRecord, type Seat } from '@sti/room';
import type { GameSettings } from '@sti/rules';
import { keepSave, replay, viewerOf, type Replayed } from './save';
import { createLocalSession, type Session } from './session';

/** 開局或接續一局；之後盤面每變一次就自動存檔 */
export function openSolo({ room, history }: Replayed): Session {
  const viewer = viewerOf(room.record().setup.seats);
  return createLocalSession(room, viewer, undefined, { history, onStep: () => keepSave(room) });
}

/** 開一局新的。一開局就存，上一局的存檔才不會在新局走第一步前被當成「上一局」 */
export function startSolo(settings: GameSettings, shuffle: boolean): Session {
  const game = newRoom(settings, shuffle);
  keepSave(game.room);
  return openSolo(game);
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
 */
export function assignSeats(
  settings: GameSettings,
  shuffle: boolean,
  entropy: Uint32Array,
): { settings: GameSettings; seats: Seat[] } {
  // 重玩或接續來的設定可能已經帶著上一局的顏色排列，先拿掉
  const { colorOrder, ...base } = settings;
  void colorOrder;
  const human = shuffle ? entropy[0]! % settings.playerCount : 0;
  const seats = Array.from({ length: settings.playerCount }, (_, i): Seat =>
    i === human ? 'human' : 'bot',
  );
  if (!shuffle) return { settings: base, seats };
  const colors = settings.playerCount * (settings.twoColors ? 2 : 1);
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
  const room = createRoom({
    settings: placed.settings,
    seed: [a!, b!, c!, d!],
    botSeed: botSeed!,
    seats: placed.seats,
  });
  return { room, history: [] };
}
