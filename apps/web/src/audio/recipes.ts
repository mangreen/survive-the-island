/**
 * 音效配方：全部用 Web Audio 現場合成（振盪器＋雜訊），不放任何音檔、不載外部資源。
 * 這裡只有資料（純資料，容易測）；怎麼播在 player.ts。聲音走「紙張、水」的柔和路線：
 * 短、不刺耳、低通過濾。
 */

export type CueName =
  | 'tick'
  | 'rattle'
  | 'thud'
  | 'step'
  | 'swim'
  | 'boat'
  | 'splash'
  | 'sink'
  | 'whirl'
  | 'rumble'
  | 'boom'
  | 'crackle'
  | 'dolphin'
  | 'snap'
  | 'whaleCall'
  | 'hiss'
  | 'squelch'
  | 'jet'
  | 'ping'
  | 'chime'
  | 'guard'
  | 'fanfare'
  | 'lose';

/** 振盪器：頻率從 from 滑到 to */
export interface Tone {
  readonly kind: 'tone';
  readonly wave: 'sine' | 'triangle' | 'sawtooth' | 'square';
  readonly from: number;
  readonly to: number;
  /** 從這個配方開始後多少毫秒才響 */
  readonly at: number;
  readonly dur: number;
  readonly gain: number;
}

/** 雜訊過濾：濾波頻率從 from 滑到 to（水聲、風聲、爆裂聲） */
export interface Noise {
  readonly kind: 'noise';
  readonly filter: 'lowpass' | 'highpass' | 'bandpass';
  readonly from: number;
  readonly to: number;
  readonly q: number;
  readonly at: number;
  readonly dur: number;
  readonly gain: number;
}

export type Voice = Tone | Noise;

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

/** 一串很快的紙牌／骰子碰撞聲 */
const clicks = (count: number, gap: number, gain: number): Voice[] =>
  Array.from({ length: count }, (_, i) =>
    noise(
      'bandpass',
      2200 - i * 60,
      900,
      4,
      i * gap + (i % 2) * 7,
      45,
      gain * (1 - (i / count) * 0.5),
    ),
  );

/** 全部配方的總長度上限（毫秒），測試把關 */
export const MAX_CUE_MS = 3600;

export const RECIPES: Readonly<Record<CueName, readonly Voice[]>> = {
  tick: [noise('bandpass', 1800, 1200, 5, 0, 40, 0.25)],
  rattle: clicks(9, 120, 0.4),
  thud: [tone('sine', 140, 60, 0, 220, 0.6), noise('lowpass', 500, 150, 1, 0, 160, 0.3)],
  step: [noise('bandpass', 1500, 700, 3, 0, 90, 0.35), tone('sine', 220, 150, 0, 80, 0.15)],
  swim: [
    noise('bandpass', 700, 1500, 1.5, 0, 380, 0.22),
    noise('highpass', 2500, 2500, 0.7, 120, 200, 0.06),
  ],
  boat: [tone('triangle', 130, 110, 0, 260, 0.2), noise('bandpass', 400, 300, 2, 40, 220, 0.14)],
  splash: [noise('bandpass', 2400, 600, 0.9, 0, 420, 0.4), tone('sine', 520, 180, 20, 260, 0.1)],
  sink: [noise('lowpass', 1200, 200, 0.8, 0, 700, 0.35), tone('sine', 300, 90, 0, 700, 0.18)],
  whirl: [
    noise('bandpass', 300, 1400, 2.5, 0, 1200, 0.3),
    noise('bandpass', 1400, 250, 2.5, 1200, 1200, 0.3),
    tone('sine', 220, 70, 0, 2400, 0.14),
  ],
  rumble: [noise('lowpass', 160, 90, 1.2, 0, 2200, 0.6), tone('sine', 55, 40, 0, 2200, 0.35)],
  boom: [tone('sine', 110, 35, 0, 700, 0.8), noise('lowpass', 900, 120, 0.8, 0, 600, 0.5)],
  crackle: Array.from({ length: 10 }, (_, i) =>
    noise('highpass', 1800 + (i % 3) * 900, 1500, 1, i * 150 + (i % 4) * 30, 50, 0.22),
  ),
  dolphin: [
    tone('sine', 900, 2200, 0, 160, 0.22),
    tone('sine', 2200, 1200, 170, 200, 0.2),
    tone('sine', 1100, 2600, 420, 140, 0.16),
  ],
  snap: [noise('highpass', 1800, 900, 0.8, 0, 110, 0.55), tone('square', 180, 90, 0, 120, 0.18)],
  whaleCall: [tone('sine', 90, 140, 0, 700, 0.5), tone('sine', 140, 70, 700, 1100, 0.45)],
  hiss: [noise('highpass', 3500, 5500, 0.8, 0, 900, 0.28)],
  // 烏賊抓住東西：濕濕黏黏的「啵啾」，低頻的吸盤聲加一點泡泡
  squelch: [
    noise('bandpass', 500, 160, 4, 0, 260, 0.4),
    tone('sine', 240, 90, 0, 200, 0.26),
    tone('sine', 420, 180, 110, 150, 0.14),
  ],
  // 烏賊噴射一格：水被猛地擠出去的「咻」，先衝後散
  jet: [
    noise('bandpass', 400, 1600, 1.2, 0, 140, 0.3),
    noise('lowpass', 1400, 250, 0.8, 120, 340, 0.2),
  ],
  ping: [tone('triangle', 1320, 1320, 0, 380, 0.3), tone('triangle', 1980, 1980, 60, 300, 0.14)],
  chime: [
    tone('triangle', 523, 523, 0, 420, 0.3),
    tone('triangle', 659, 659, 150, 420, 0.3),
    tone('triangle', 784, 784, 300, 520, 0.3),
    tone('triangle', 1046, 1046, 460, 900, 0.28),
  ],
  // 海豚保護：柔和的兩個上行音加一點閃亮，像一層看不見的泡泡罩上來
  guard: [
    tone('triangle', 784, 784, 0, 320, 0.22),
    tone('triangle', 1175, 1175, 130, 460, 0.22),
    tone('sine', 2349, 2637, 130, 300, 0.07),
  ],
  // 獲勝：往上的琶音，最後疊成一個和弦
  fanfare: [
    tone('triangle', 392, 392, 0, 320, 0.26),
    tone('triangle', 523, 523, 170, 320, 0.26),
    tone('triangle', 659, 659, 340, 320, 0.26),
    tone('triangle', 784, 784, 510, 360, 0.26),
    tone('triangle', 523, 523, 720, 1100, 0.2),
    tone('triangle', 659, 659, 720, 1100, 0.2),
    tone('triangle', 784, 784, 720, 1100, 0.2),
    tone('sine', 1046, 1046, 720, 1100, 0.12),
  ],
  // 沒贏：兩個往下的低音，不刺耳
  lose: [tone('triangle', 330, 294, 0, 520, 0.26), tone('triangle', 247, 196, 360, 900, 0.26)],
};
