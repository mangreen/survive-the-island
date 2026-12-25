/** 海面配色和棋子的色差報告（OKLab 距離×100，跟 paper/palette.test 同一把尺；0 同色，黑白之間 100） */
import { distance } from '../paper/colorDistance';
import { PALETTE, PLAYER_COLORS } from '../paper/palette';
import { SEA_PALETTES, levelColors, type SeaPalette } from './seaStyles';

/** 會浮在海面上、不能和海混在一起的東西 */
export const SEA_NEIGHBOURS: Readonly<Record<string, string>> = {
  橘色玩家: PLAYER_COLORS[0],
  藍色玩家: PLAYER_COLORS[1],
  黃色玩家: PLAYER_COLORS[2],
  薄荷綠玩家: PLAYER_COLORS[3],
  紫色玩家: PLAYER_COLORS[4],
  粉紅玩家: PLAYER_COLORS[5],
  鯨魚身體: PALETTE.whale,
  鯨魚亮藍紋: PALETTE.whaleStripe,
  鯨魚鰭: PALETTE.whaleFlipper,
  海豚: PALETTE.dolphin,
  鯊魚: PALETTE.shark,
  鯊魚背: PALETTE.sharkBack,
  海蛇: PALETTE.serpent,
  烏賊: '#f2644f',
  船身木頭: PALETTE.wood,
  棧橋深木: PALETTE.woodDark,
};

/** 島的淺水區與棋子腳下水紋圈的底色：海面不能和它一樣，不然淺水區和水紋圈會消失 */
export const SEA_SURFACES: Readonly<Record<string, string>> = {
  '島的淺水區／水紋圈': PALETTE.seaLight,
  '淺水區／水紋圈的白邊': PALETTE.seaFoam,
};

export interface SeaReport {
  readonly palette: SeaPalette;
  readonly levels: number;
  readonly colors: readonly string[];
  /** 每個棋子和這套海面「最接近的那一圈」的色差 */
  readonly pieces: Readonly<Record<string, number>>;
  readonly surfaces: Readonly<Record<string, number>>;
  /** 相鄰兩圈的色差：太小圈邊看不出來，太大就不沉穩 */
  readonly step: { readonly min: number; readonly max: number };
}

const nearest = (colors: readonly string[], target: string) =>
  Math.min(...colors.map((c) => distance(c, target)));

export function seaReport(palette: SeaPalette, levels: number): SeaReport {
  const colors = levelColors(palette, levels);
  const steps = colors.slice(1).map((c, i) => distance(colors[i]!, c));
  const measure = (set: Readonly<Record<string, string>>) =>
    Object.fromEntries(Object.entries(set).map(([name, hex]) => [name, nearest(colors, hex)]));
  return {
    palette,
    levels,
    colors,
    pieces: measure(SEA_NEIGHBOURS),
    surfaces: measure(SEA_SURFACES),
    step: { min: Math.min(...steps), max: Math.max(...steps) },
  };
}

export const allReports = (levels: readonly number[]): SeaReport[] =>
  SEA_PALETTES.flatMap((palette) => levels.map((n) => seaReport(palette, n)));
