/**
 * 背景音樂：西非風格的打擊樂 ostinato（12/8 的小節、十二個脈衝），全部現場合成，沒有音檔。
 * 這裡只有「哪個脈衝敲什麼」的資料與規則（純函式，容易測）；排程與播放在 player.ts。
 *
 * 緊張感靠三件事慢慢疊上去：
 * - 層數：低音鼓與鈴先出來，之後加沙鈴、手鼓、說話鼓；
 * - 速度：隨強度微幅加快；
 * - 每四小節的最後一小節換成漸強的鼓點收尾，再回頭。
 * 強度（0 到 1）由時間自己爬升，也可以由遊戲狀態推動（`setIntensity`）。
 */
import type { Noise, Tone, Voice } from './recipes';

const tone = (
  wave: Tone['wave'],
  from: number,
  to: number,
  at: number,
  dur: number,
  gain: number,
): Tone => ({ kind: 'tone', wave, from, to, at, dur, gain });

const noise = (
  filter: Noise['filter'],
  from: number,
  to: number,
  q: number,
  at: number,
  dur: number,
  gain: number,
): Noise => ({ kind: 'noise', filter, from, to, q, at, dur, gain });

/** 每小節的脈衝數（12/8：四拍、每拍三個脈衝） */
export const PULSES = 12;
/** 小節數到幾之後回到開頭的段落（四小節一輪） */
export const PHRASE_BARS = 4;

export type Drum =
  'dun' | 'tone' | 'slap' | 'bellHigh' | 'bellLow' | 'shaker' | 'talkUp' | 'talkDown' | 'tom';

/** 每種鼓的聲音；gain 先抓小一點，總音量由背景音樂的獨立音量決定 */
export const DRUMS: Readonly<Record<Drum, readonly Voice[]>> = {
  // 低音鼓（djun-djun）：往下滑的低頻加一點皮革聲
  dun: [tone('sine', 98, 46, 0, 300, 0.95), noise('lowpass', 380, 120, 0.7, 0, 70, 0.4)],
  // 手鼓中音
  tone: [tone('sine', 230, 165, 0, 170, 0.55), noise('bandpass', 950, 700, 1, 0, 70, 0.2)],
  // 手鼓高音（拍擊）
  slap: [noise('bandpass', 2500, 1800, 1.3, 0, 75, 0.42), tone('triangle', 420, 300, 0, 50, 0.12)],
  // 雙音鈴（agogo）：兩個略不和諧的泛音
  bellHigh: [tone('triangle', 1250, 1235, 0, 150, 0.2), tone('sine', 3450, 3400, 0, 80, 0.07)],
  bellLow: [tone('triangle', 930, 920, 0, 170, 0.22), tone('sine', 2560, 2520, 0, 90, 0.07)],
  // 沙鈴（shekere）
  shaker: [noise('highpass', 6000, 6800, 0.6, 0, 45, 0.17)],
  // 說話鼓：音高往上、往下彎
  talkUp: [tone('sine', 170, 285, 0, 230, 0.5)],
  talkDown: [tone('sine', 300, 150, 0, 260, 0.5)],
  // 收尾的通鼓
  tom: [tone('sine', 150, 80, 0, 160, 0.6), noise('bandpass', 700, 400, 1, 0, 50, 0.15)],
};

/** 一個脈衝上的一下敲擊 */
export interface Hit {
  readonly pulse: number;
  readonly drum: Drum;
  /** 0–1.2：重音大一點 */
  readonly accent: number;
}

/** 鈴的標準節奏（2-2-1-2-2-2-1）：十二個脈衝裡的七下，西非最常見的骨架 */
const BELL = [0, 2, 4, 5, 7, 9, 11] as const;
const BELL_HIGH = new Set([0, 4, 7, 11]);

/** 小節 `bar`（從 0 開始）在強度 `intensity`（0–1）下的所有敲擊，按脈衝排序。不用亂數，每次結果相同。 */
export function barHits(bar: number, intensity: number): Hit[] {
  const level = Math.min(1, Math.max(0, intensity));
  const inPhrase = ((bar % PHRASE_BARS) + PHRASE_BARS) % PHRASE_BARS;
  const fillBar = inPhrase === PHRASE_BARS - 1;
  const hits: Hit[] = [];
  const add = (pulse: number, drum: Drum, accent = 1) => hits.push({ pulse, drum, accent });

  // 一直都在：低音鼓與鈴
  add(0, 'dun', 1.1);
  add(6, 'dun', 0.9);
  for (const p of BELL) add(p, BELL_HIGH.has(p) ? 'bellHigh' : 'bellLow', p === 0 ? 1 : 0.8);

  // 強度 0.2 起：手鼓（中音與拍擊）
  if (level >= 0.2) {
    add(3, 'slap', 0.9);
    add(8, 'tone', 0.9);
    add(10, 'slap', 0.7);
  }
  // 強度 0.35 起：沙鈴，每個脈衝都有，每拍第一下是重音
  if (level >= 0.35) for (let p = 0; p < PULSES; p++) add(p, 'shaker', p % 3 === 0 ? 1 : 0.55);
  // 強度 0.5 起：低音鼓多一下搶拍，說話鼓呼應
  if (level >= 0.5) {
    add(9, 'dun', 0.7);
    if (inPhrase % 2 === 1) {
      add(10, 'talkUp', 0.8);
      add(11, 'talkDown', 0.7);
    }
  }
  // 強度 0.75 起：手鼓補滿，每小節都有說話鼓
  if (level >= 0.75) {
    add(1, 'tone', 0.5);
    add(5, 'slap', 0.55);
    add(10, 'talkUp', 0.8);
    add(11, 'talkDown', 0.7);
  }
  // 每四小節的最後一小節：最後一拍（脈衝 9–11）換成漸強的通鼓
  if (fillBar && level >= 0.2) {
    const kept = hits.filter((hit) => hit.pulse < 9);
    kept.push(
      { pulse: 9, drum: 'tom', accent: 0.7 },
      { pulse: 10, drum: 'tom', accent: 0.9 },
      { pulse: 11, drum: 'tom', accent: 1.15 },
    );
    return kept.sort((a, b) => a.pulse - b.pulse);
  }
  return hits.sort((a, b) => a.pulse - b.pulse);
}

/** 一個脈衝多長（秒）：強度越高越快，約 104 到 124 拍／分（每拍三個脈衝） */
export function pulseSeconds(intensity: number): number {
  const level = Math.min(1, Math.max(0, intensity));
  const bpm = 104 + 20 * level;
  return 60 / (bpm * 3);
}

/**
 * 強度隨時間自己爬升：開頭安靜、約兩分鐘後到頂，再停在高處；
 * `push` 是遊戲狀態額外加的（0–1），例如陸地被淹得越多越緊張。
 */
export function intensityAt(elapsedSeconds: number, push = 0): number {
  const climb = Math.min(0.85, Math.max(0, elapsedSeconds) / 140);
  return Math.min(1, climb + Math.min(1, Math.max(0, push)) * 0.3);
}

/** 讓每一下有一點點不一樣（人在打的感覺）：用小節與脈衝算出固定的偏差，不用亂數 */
export function humanize(
  bar: number,
  pulse: number,
): { readonly late: number; readonly gain: number } {
  const n = Math.sin(bar * 12.9898 + pulse * 78.233) * 43758.5453;
  const r = n - Math.floor(n); // 0–1，固定
  return { late: (r - 0.5) * 0.012, gain: 0.9 + r * 0.2 };
}
