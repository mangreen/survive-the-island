/**
 * 海面候選（網址加 ?sea=名稱 預覽，例如 ?sea=slate-8）。
 * 做法參考海底等高線圖：以四個安全島的淺水區為中心，一圈一圈往外變深，
 * 每一層是一張剪好的紙疊上去，淺的在上、深的在下，圈邊有一點陰影。
 * 貼圖本身沒有任何紋理（不再撒波浪紙片）；高畫質時照舊疊海面紙紋，中、低畫質沒有。
 * 使用者選定之後只留一種，其餘刪掉。
 */
import { distance } from '../paper/colorDistance';

export const SEA_PALETTES = ['current', 'lagoon', 'slate'] as const;
export type SeaPalette = (typeof SEA_PALETTES)[number];
/** 圈數：少、中、多 */
export const SEA_LEVELS = [5, 8, 12] as const;
export type SeaLevels = (typeof SEA_LEVELS)[number];

/**
 * 紙層的樣子：
 * - stack：一層一層疊上去，圈邊有亮邊和影子（名稱不加字尾）
 * - flat：平面化，只有顏色分圈，看起來像同一層（字尾 -flat）
 * - seam：同一層拼接，只留一條極細的接縫線、沒有影子（字尾 -seam）
 */
export const SEA_FINISHES = ['stack', 'flat', 'seam'] as const;
export type SeaFinish = (typeof SEA_FINISHES)[number];

type Base = `${SeaPalette}-${SeaLevels}`;
export type SeaStyle = 'classic' | Base | `${Base}-flat` | `${Base}-seam`;

export const SEA_STYLES: readonly SeaStyle[] = [
  'classic',
  ...SEA_FINISHES.flatMap((finish) =>
    SEA_PALETTES.flatMap((palette) =>
      SEA_LEVELS.map((levels): SeaStyle =>
        finish === 'stack' ? `${palette}-${levels}` : `${palette}-${levels}-${finish}`,
      ),
    ),
  ),
];

export const SEA_PALETTE_NAMES: Readonly<Record<SeaPalette, string>> = {
  current: '目前的青綠',
  lagoon: '藍綠折衷',
  slate: '沉穩灰藍',
};

export interface Scheme {
  /** 最淺（緊貼島的淺水區外圍）、中間、最深（海中央）；每一圈在這三色之間內插 */
  readonly shallow: string;
  readonly middle: string;
  readonly deep: string;
  /** 上一層紙落在下一層的影子（RGB） */
  readonly shadow: string;
}

export const SEA_SCHEMES: Readonly<Record<SeaPalette, Scheme>> = {
  current: { shallow: '#69a0a7', middle: '#478290', deep: '#2f6273', shadow: '12,40,50' },
  lagoon: { shallow: '#6aa2ae', middle: '#43819a', deep: '#2c6172', shadow: '12,40,58' },
  slate: { shallow: '#6f9aae', middle: '#456f87', deep: '#2b4f5e', shadow: '10,30,48' },
};

const hexToRgb = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];
const toHex = (rgb: readonly number[]): string =>
  `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/** 由淺到深每一圈的顏色 */
export function levelColors(palette: SeaPalette, levels: number): string[] {
  const { shallow, middle, deep } = SEA_SCHEMES[palette];
  const stops = [hexToRgb(shallow), hexToRgb(middle), hexToRgb(deep)];
  return Array.from({ length: levels }, (_, k) => {
    const t = levels === 1 ? 0 : k / (levels - 1);
    const at = t * 2;
    const i = Math.min(1, Math.floor(at));
    const f = at - i;
    const [a, b] = [stops[i]!, stops[i + 1]!];
    return toHex(a.map((v, c) => v + (b[c]! - v) * f));
  });
}

/** 安全島淺水區的中心與半徑（跟 isles.ts 的淺灘同位置、同大小） */
const SHALLOWS = { x: 12.5, z: 10.2, rx: 5.2, rz: 4.6 } as const;
const ISLES = [
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
].map(([sx, sz]) => ({ x: sx! * SHALLOWS.x, z: sz! * SHALLOWS.z }));
/** 海中央離最近的淺水區大約這麼遠（橢圓單位），那裡是最深的一圈 */
const DEEPEST = 2.8;
/** 外圈比內圈寬：靠島的幾圈窄、往海中央越來越寬（像等高線圖） */
const SPREAD = 0.85;

/**
 * 這個位置有多深：0 在淺水區邊緣以內，1 是離四座島都最遠的海中央。
 * 位置先被緩緩的波浪推歪一點，圈邊才不會是死板的橢圓，而是像手剪出來的紙。
 */
export function depthAt(x: number, z: number): number {
  const wx = x + 0.38 * Math.sin(0.45 * z + 0.8) + 0.22 * Math.sin(0.9 * x - 0.6 * z + 2.1);
  const wz = z + 0.32 * Math.sin(0.5 * x + 1.7) + 0.2 * Math.sin(0.8 * z + 0.9 * x + 0.4);
  // 到最近一座島的橢圓距離；用平滑的最小值，兩座島之間的圈邊才圓潤
  let sum = 0;
  const k = 2.6;
  for (const isle of ISLES) {
    const e = Math.hypot((wx - isle.x) / SHALLOWS.rx, (wz - isle.z) / SHALLOWS.rz);
    sum += Math.exp(-k * e);
  }
  const nearest = -Math.log(sum) / k;
  return Math.min(1, Math.max(0, (nearest - 1) / (DEEPEST - 1)));
}

/** 深度對應到第幾圈（0 最淺） */
export const levelOf = (depth: number, levels: number): number =>
  Math.min(levels - 1, Math.floor(depth ** SPREAD * levels));

/**
 * 逐像素畫等高線紙雕：先算每個像素在第幾圈，再依圈著色；
 * 上一層紙的左上方亮一條邊、右下方落一層淡淡的影子。
 */
export function paintContours(
  ctx: CanvasRenderingContext2D,
  size: { readonly pixels: number; readonly world: number },
  palette: SeaPalette,
  levels: number,
  finish: SeaFinish = 'stack',
): void {
  const { pixels, world } = size;
  const level = new Uint8Array(pixels * pixels);
  for (let py = 0; py < pixels; py++) {
    const z = ((py + 0.5) / pixels - 0.5) * world;
    for (let px = 0; px < pixels; px++) {
      const x = ((px + 0.5) / pixels - 0.5) * world;
      level[py * pixels + px] = levelOf(depthAt(x, z), levels);
    }
  }
  const colors = levelColors(palette, levels).map(hexToRgb);
  const shadow = SEA_SCHEMES[palette].shadow.split(',').map(Number) as [number, number, number];
  const at = (px: number, py: number) =>
    level[Math.min(pixels - 1, Math.max(0, py)) * pixels + Math.min(pixels - 1, Math.max(0, px))]!;
  // 圈很多、每一圈很窄的時候，影子也要跟著縮短，不然會一圈蓋過好幾圈、出現條紋
  const near = levels >= 10 ? 2 : 3;
  const far = levels >= 10 ? 0 : levels >= 7 ? 5 : 8;
  const image = ctx.createImageData(pixels, pixels);
  for (let py = 0; py < pixels; py++) {
    for (let px = 0; px < pixels; px++) {
      const here = at(px, py);
      let [r, g, b] = colors[here]!;
      if (finish === 'seam') {
        // 同一層拼接：只在兩圈相接處、較深的那一邊留一條細縫，沒有影子
        const deeper = (dx: number, dy: number) => at(px - dx, py - dy) < here;
        if (deeper(1, 0) || deeper(0, 1) || deeper(1, 1)) {
          r += (shadow[0] - r) * 0.4;
          g += (shadow[1] - g) * 0.4;
          b += (shadow[2] - b) * 0.4;
        }
      }
      // 影子（只有疊層）：左上方是比較淺（在上面）的那層紙，就落在這裡
      const dark =
        finish !== 'stack'
          ? 0
          : (at(px - near, py - near) < here ? 0.2 : 0) +
            (far > 0 && at(px - far, py - far) < here ? 0.1 : 0);
      if (dark > 0) {
        r += (shadow[0] - r) * dark;
        g += (shadow[1] - g) * dark;
        b += (shadow[2] - b) * dark;
      } else if (finish === 'stack' && at(px - near, py - near) > here) {
        // 這層紙的左上邊緣被光照亮一條細邊
        r += (255 - r) * 0.1;
        g += (255 - g) * 0.1;
        b += (255 - b) * 0.1;
      }
      const o = (py * pixels + px) * 4;
      image.data[o] = r;
      image.data[o + 1] = g;
      image.data[o + 2] = b;
      image.data[o + 3] = 255;
    }
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.putImageData(image, 0, 0);
  ctx.restore();
}

/** 解析 ?sea=名稱；不認得就用目前的海面 */
export function seaStyleFrom(search: string): SeaStyle {
  const wanted = new URLSearchParams(search).get('sea') ?? '';
  return (SEA_STYLES as readonly string[]).includes(wanted) ? (wanted as SeaStyle) : 'classic';
}

/** 'slate-8' → ['slate', 8, 'stack']；'slate-8-flat' → ['slate', 8, 'flat']；'classic' → null */
export function parseSeaStyle(style: SeaStyle): [SeaPalette, SeaLevels, SeaFinish] | null {
  if (style === 'classic') return null;
  const [palette, levels, finish] = style.split('-') as [SeaPalette, string, SeaFinish?];
  return [palette, Number(levels) as SeaLevels, finish ?? 'stack'];
}

/** 這套配色的每一圈和某個顏色的最近色差（OKLab，跟 palette.test 同一把尺） */
export const nearestLevel = (palette: SeaPalette, levels: number, color: string): number =>
  Math.min(...levelColors(palette, levels).map((c) => distance(c, color)));
