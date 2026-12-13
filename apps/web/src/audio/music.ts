/**
 * 背景音樂：西非風格的打擊樂 ostinato（12/8 的小節、十二個脈衝），全部現場合成，沒有音檔。
 * 這裡只有「哪個脈衝敲什麼」的資料與規則（純函式，容易測）；排程與播放在 player.ts。
 *
 * 緊張感靠四件事慢慢疊上去：
 * - 層數：低音鼓與鈴先出來，之後依序加手鼓、康加鼓、沙鈴、木塊、陶鼓、木琴（五聲音階的短句）、
 *   說話鼓、拍手，最後連沙鈴都打半拍；
 * - 速度：隨強度越來越快（104 → 152 拍／分），越後面加得越多；
 * - 變化：十六小節一輪、四小節一段，每一段的樂句、低音鼓與木琴的短句不一樣；
 * - 收尾：每四小節的最後一小節換成漸強的鼓點，每十六小節還有一個更長的過門。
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
/** 四個段落合成一輪（十六小節），每段的短句不同 */
export const CYCLE_BARS = PHRASE_BARS * 4;

export type Drum =
  | 'dun'
  | 'dunMid'
  | 'dunHigh'
  | 'djembe'
  | 'tone'
  | 'slap'
  | 'congaLow'
  | 'congaHigh'
  | 'congaMute'
  | 'udu'
  | 'bellHigh'
  | 'bellLow'
  | 'clave'
  | 'clap'
  | 'shaker'
  | 'rattle'
  | 'talkUp'
  | 'talkDown'
  | 'tom'
  | 'balLow'
  | 'balMid'
  | 'balHigh'
  | 'balTop';

/** 木琴的短音：基音加一個很短的泛音（木條的感覺） */
const bar = (freq: number): readonly Voice[] => [
  tone('triangle', freq, freq * 0.995, 0, 230, 0.2),
  tone('sine', freq * 2.76, freq * 2.7, 0, 70, 0.06),
];

/** 每種鼓的聲音；gain 先抓小一點，總音量由背景音樂的獨立音量決定 */
export const DRUMS: Readonly<Record<Drum, readonly Voice[]>> = {
  // 低音鼓（djun-djun）三種音高：往下滑的低頻加一點皮革聲
  dun: [tone('sine', 98, 46, 0, 300, 0.95), noise('lowpass', 380, 120, 0.7, 0, 70, 0.4)],
  dunMid: [tone('sine', 130, 62, 0, 270, 0.8), noise('lowpass', 420, 150, 0.7, 0, 60, 0.3)],
  dunHigh: [tone('sine', 175, 88, 0, 230, 0.7), noise('lowpass', 480, 180, 0.7, 0, 55, 0.28)],
  // 金貝鼓低音
  djembe: [tone('sine', 112, 66, 0, 240, 0.75), noise('lowpass', 520, 200, 0.8, 0, 50, 0.3)],
  // 手鼓中音
  tone: [tone('sine', 230, 165, 0, 170, 0.55), noise('bandpass', 950, 700, 1, 0, 70, 0.2)],
  // 手鼓高音（拍擊）
  slap: [noise('bandpass', 2500, 1800, 1.3, 0, 75, 0.42), tone('triangle', 420, 300, 0, 50, 0.12)],
  // 康加鼓：低音、高音、悶音
  congaLow: [tone('sine', 200, 150, 0, 210, 0.5), noise('bandpass', 900, 600, 1, 0, 40, 0.12)],
  congaHigh: [tone('sine', 330, 255, 0, 170, 0.45), noise('bandpass', 1400, 900, 1, 0, 35, 0.1)],
  congaMute: [noise('bandpass', 1600, 1200, 1.2, 0, 45, 0.3), tone('sine', 280, 240, 0, 50, 0.15)],
  // 陶鼓（udu）：有點「咚咚」的空腔共鳴
  udu: [tone('sine', 250, 170, 0, 240, 0.5), tone('sine', 500, 340, 0, 90, 0.1)],
  // 雙音鈴（agogo）：兩個略不和諧的泛音
  bellHigh: [tone('triangle', 1250, 1235, 0, 150, 0.2), tone('sine', 3450, 3400, 0, 80, 0.07)],
  bellLow: [tone('triangle', 930, 920, 0, 170, 0.22), tone('sine', 2560, 2520, 0, 90, 0.07)],
  // 木塊（clave）與拍手
  clave: [tone('sine', 2100, 1950, 0, 35, 0.25), noise('bandpass', 3400, 3000, 2, 0, 18, 0.18)],
  clap: [
    noise('bandpass', 1400, 1100, 0.9, 0, 60, 0.3),
    noise('highpass', 3000, 3600, 0.6, 0, 25, 0.12),
  ],
  // 沙鈴（shekere）與開放的籽鈴（較長、較亮）
  shaker: [noise('highpass', 6000, 6800, 0.6, 0, 45, 0.17)],
  rattle: [noise('highpass', 4500, 5200, 0.5, 0, 110, 0.13)],
  // 說話鼓：音高往上、往下彎
  talkUp: [tone('sine', 170, 285, 0, 230, 0.5)],
  talkDown: [tone('sine', 300, 150, 0, 260, 0.5)],
  // 收尾的通鼓
  tom: [tone('sine', 150, 80, 0, 160, 0.6), noise('bandpass', 700, 400, 1, 0, 50, 0.15)],
  // 木琴（balafon）：D 五聲音階的四個音（D4、F4、A4、C5）
  balLow: bar(294),
  balMid: bar(349),
  balHigh: bar(440),
  balTop: bar(523),
};

/** 一個脈衝上的一下敲擊 */
export interface Hit {
  /** 0 到 12（不含）；加 0.5 是半個脈衝（只在最高強度用來打沙鈴與過門） */
  readonly pulse: number;
  readonly drum: Drum;
  /** 0–1.2：重音大一點 */
  readonly accent: number;
}

/** 鈴的標準節奏（2-2-1-2-2-2-1）：十二個脈衝裡的七下，西非最常見的骨架 */
const BELL = [0, 2, 4, 5, 7, 9, 11] as const;
const BELL_HIGH = new Set([0, 4, 7, 11]);

/** 木琴的短句：每段（四小節）一種，[脈衝, 音] */
const BALAFON: readonly (readonly (readonly [number, Drum])[])[] = [
  [
    [0, 'balMid'],
    [2, 'balHigh'],
    [3, 'balMid'],
    [5, 'balLow'],
    [8, 'balMid'],
    [10, 'balHigh'],
  ],
  [
    [0, 'balHigh'],
    [3, 'balTop'],
    [4, 'balHigh'],
    [6, 'balMid'],
    [9, 'balLow'],
    [11, 'balMid'],
  ],
  [
    [0, 'balMid'],
    [1, 'balLow'],
    [3, 'balMid'],
    [6, 'balHigh'],
    [7, 'balTop'],
    [9, 'balHigh'],
  ],
  [
    [0, 'balTop'],
    [2, 'balHigh'],
    [5, 'balMid'],
    [6, 'balHigh'],
    [8, 'balLow'],
    [10, 'balMid'],
  ],
];

/** 小節 `bar`（從 0 開始）在強度 `intensity`（0–1）下的所有敲擊，按脈衝排序。不用亂數，每次結果相同。 */
export function barHits(barIndex: number, intensity: number): Hit[] {
  const level = Math.min(1, Math.max(0, intensity));
  const index = Math.max(0, Math.floor(barIndex));
  const inPhrase = index % PHRASE_BARS;
  const section = Math.floor(index / PHRASE_BARS) % 4;
  const fillBar = inPhrase === PHRASE_BARS - 1;
  const cycleEnd = index % CYCLE_BARS === CYCLE_BARS - 1;
  const hits: Hit[] = [];
  // 同一個脈衝同一種鼓只打一次（多個層疊起來時不重複）
  const add = (pulse: number, drum: Drum, accent = 1) => {
    if (!hits.some((hit) => hit.pulse === pulse && hit.drum === drum)) {
      hits.push({ pulse, drum, accent });
    }
  };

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
  // 強度 0.3 起：康加鼓
  if (level >= 0.3) {
    add(1, 'congaLow', 0.7);
    add(4, 'congaHigh', 0.65);
    add(7, 'congaLow', 0.65);
    add(11, 'congaMute', 0.55);
  }
  // 強度 0.35 起：沙鈴，每個脈衝都有，每拍第一下是重音
  if (level >= 0.35) for (let p = 0; p < PULSES; p++) add(p, 'shaker', p % 3 === 0 ? 1 : 0.55);
  // 強度 0.45 起：木塊敲在拍子的空隙；陶鼓從第二段開始呼應
  if (level >= 0.45) {
    add(2, 'clave', 0.7);
    add(8, 'clave', 0.6);
    if (section >= 1) {
      add(5, 'udu', 0.65);
      add(11, 'udu', 0.55);
    }
  }
  // 強度 0.5 起：低音鼓多一下搶拍，說話鼓呼應；偶數段再加中音低音鼓
  if (level >= 0.5) {
    add(9, 'dun', 0.7);
    if (section % 2 === 1) add(3, 'dunMid', 0.75);
    if (inPhrase % 2 === 1) {
      add(10, 'talkUp', 0.8);
      add(11, 'talkDown', 0.7);
    }
  }
  // 強度 0.6 起：木琴的短句進來；木塊補成每拍的反拍
  if (level >= 0.6) {
    for (const [pulse, drum] of BALAFON[section]!) add(pulse, drum, 0.8);
    add(5, 'clave', 0.55);
    add(11, 'clave', 0.55);
  }
  // 強度 0.7 起：金貝鼓低音、拍手；後半輪換高音低音鼓
  if (level >= 0.7) {
    add(2, 'djembe', 0.7);
    add(3, 'clap', 0.6);
    add(9, 'clap', 0.55);
    if (section >= 2) add(9, 'dunHigh', 0.7);
  }
  // 強度 0.75 起：手鼓補滿，每小節都有說話鼓
  if (level >= 0.75) {
    add(1, 'tone', 0.5);
    add(5, 'slap', 0.55);
    add(10, 'talkUp', 0.8);
    add(11, 'talkDown', 0.7);
  }
  // 強度 0.9 起：沙鈴連半拍都打，每拍多一下籽鈴
  if (level >= 0.9) {
    for (let p = 0; p < PULSES; p++) add(p + 0.5, 'shaker', 0.35);
    for (const p of [1, 4, 7, 10]) add(p, 'rattle', 0.7);
  }

  // 每四小節的最後一小節：最後一拍換成漸強的通鼓；每十六小節再來一個更長的過門
  if ((fillBar || cycleEnd) && level >= 0.2) {
    const from = cycleEnd && level >= 0.4 ? 6 : 9;
    const kept = hits.filter((hit) => hit.pulse < from);
    const roll: readonly (readonly [number, number])[] =
      from === 6
        ? [
            [6, 0.5],
            [7, 0.6],
            [8, 0.7],
            [9, 0.8],
            [10, 0.9],
            [10.5, 1],
            [11, 1.1],
            [11.5, 1.15],
          ]
        : level >= 0.6
          ? [
              [9, 0.7],
              [10, 0.85],
              [10.5, 0.9],
              [11, 1.1],
              [11.5, 1.15],
            ]
          : [
              [9, 0.7],
              [10, 0.9],
              [11, 1.15],
            ];
    for (const [pulse, accent] of roll) kept.push({ pulse, drum: 'tom', accent });
    return kept.sort((a, b) => a.pulse - b.pulse);
  }
  return hits.sort((a, b) => a.pulse - b.pulse);
}

/** 一個脈衝多長（秒）：強度越高越快，約 104 到 152 拍／分（每拍三個脈衝），越後面加得越多 */
export function pulseSeconds(intensity: number): number {
  const level = Math.min(1, Math.max(0, intensity));
  const bpm = 104 + 24 * level + 24 * level ** 3;
  return 60 / (bpm * 3);
}

/**
 * 強度隨時間自己爬升：開頭安靜、約兩分四十秒爬到 0.85，之後再慢慢多爬一點（約七分鐘到 0.92）；
 * `push` 是遊戲狀態額外加的（0–1），例如陸地被淹得越多越緊張，最多再加 0.3。
 */
export function intensityAt(elapsedSeconds: number, push = 0): number {
  const t = Math.max(0, elapsedSeconds);
  const climb = t <= 160 ? (0.85 * t) / 160 : Math.min(0.92, 0.85 + (0.07 * (t - 160)) / 240);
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
