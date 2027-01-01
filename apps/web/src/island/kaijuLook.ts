/** 怪獸外觀選項：全部只換材質（不重建幾何），使用者在 ?designs 開關比較。 */
import type { SkinPattern } from '../paper/skins';

/** 紙厚反光的強度：0 關、1 淡、2 亮（顏色用紙原本的顏色算，方向跟著棋盤的光） */
export const RIM_LEVELS = [0, 0.55, 1] as const;

/** 膚色：深（現在的紙色）→ 中 → 淺 → 白（像白化的蜥蜴）；身體與腹帶一起換 */
export const TONES = ['dark', 'mid', 'light', 'white'] as const;
export type Tone = (typeof TONES)[number];

export interface KaijuLook {
  readonly rim: 0 | 1 | 2;
  /** 皮膚紋理；null 是素色紙 */
  readonly pattern: SkinPattern | null;
  /** 紋理粗細（1 是預設，越大格子越粗） */
  readonly scale: number;
  readonly tone: Tone;
}
export const PLAIN_LOOK: KaijuLook = { rim: 0, pattern: null, scale: 1, tone: 'dark' };
export const SCALE_RANGE = [0.5, 4] as const;

/**
 * 換膚色：保留每片紙原本的明暗（所以四肢前後、腹帶斜紋、紋理的深淺還在），
 * 只把色相換成 body／belly 的顏色。contrast 小一點，斜紋與紋理在淺色底上才不會太黑。
 */
export interface ToneColors {
  readonly body: string;
  readonly belly: string;
  readonly contrast: number;
}
export const TONE_COLORS: Readonly<Record<Tone, ToneColors | null>> = {
  dark: null,
  mid: { body: '#8d62b3', belly: '#d2a9ec', contrast: 0.85 },
  light: { body: '#b995d6', belly: '#ead5f5', contrast: 0.7 },
  white: { body: '#f8f0f5', belly: '#fde6ec', contrast: 0.5 },
};
