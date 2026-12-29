/**
 * 海面（使用者 12-25 選定：沉穩灰藍、12 圈、平面）。
 * 做法參考海底等高線圖：以四個安全島的淺水區為中心，一圈一圈往外變深，
 * 圈與圈之間只有顏色的差別，看起來像同一層紙；貼圖本身沒有任何紋理
 * （高畫質時照舊疊海面紙紋，中、低畫質沒有）。
 */
import { distance } from '../paper/colorDistance';

/** 圈數：由淺到深 */
export const SEA_LEVELS = 12;

/** 最淺（緊貼島的淺水區外圍）、中間、最深（海中央）；每一圈在這三色之間內插 */
export const SEA_COLORS = { shallow: '#6f9aae', middle: '#456f87', deep: '#2b4f5e' } as const;

const hexToRgb = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];
const toHex = (rgb: readonly number[]): string =>
  `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/** 由淺到深每一圈的顏色 */
export function levelColors(levels: number = SEA_LEVELS): string[] {
  const { shallow, middle, deep } = SEA_COLORS;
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

/** 島的淺水區：各座島的中心，加上橢圓的半徑 */
export interface Shallows {
  readonly centers: readonly { readonly x: number; readonly z: number }[];
  readonly rx: number;
  readonly rz: number;
}

/** 安全島淺水區的中心與半徑（跟 isles.ts 的淺灘同位置、同大小） */
const SHALLOWS = { x: 12.5, z: 10.2, rx: 5.2, rz: 4.6 } as const;
export const ATLANTIS_SHALLOWS: Shallows = {
  centers: [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ].map(([sx, sz]) => ({ x: sx! * SHALLOWS.x, z: sz! * SHALLOWS.z })),
  rx: SHALLOWS.rx,
  rz: SHALLOWS.rz,
};
/** 海中央離最近的淺水區大約這麼遠（橢圓單位），那裡是最深的一圈 */
const DEEPEST = 2.8;
/** 外圈比內圈寬：靠島的幾圈窄、往海中央越來越寬（像等高線圖） */
const SPREAD = 0.85;

/**
 * 這個位置有多深：0 在淺水區邊緣以內，1 是離四座島都最遠的海中央。
 * 位置先被緩緩的波浪推歪一點，圈邊才不會是死板的橢圓，而是像手剪出來的紙。
 */
export function depthAt(x: number, z: number, shallows: Shallows = ATLANTIS_SHALLOWS): number {
  const wx = x + 0.38 * Math.sin(0.45 * z + 0.8) + 0.22 * Math.sin(0.9 * x - 0.6 * z + 2.1);
  const wz = z + 0.32 * Math.sin(0.5 * x + 1.7) + 0.2 * Math.sin(0.8 * z + 0.9 * x + 0.4);
  // 到最近一座島的橢圓距離；用平滑的最小值，兩座島之間的圈邊才圓潤
  let sum = 0;
  const k = 2.6;
  for (const isle of shallows.centers) {
    const e = Math.hypot((wx - isle.x) / shallows.rx, (wz - isle.z) / shallows.rz);
    sum += Math.exp(-k * e);
  }
  const nearest = -Math.log(sum) / k;
  return Math.min(1, Math.max(0, (nearest - 1) / (DEEPEST - 1)));
}

/** 深度對應到第幾圈（0 最淺） */
export const levelOf = (depth: number, levels: number = SEA_LEVELS): number =>
  Math.min(levels - 1, Math.floor(depth ** SPREAD * levels));

/** 逐像素畫等高線：先算每個像素在第幾圈，再依圈著色（平面，沒有影子和接縫） */
export function paintContours(
  ctx: CanvasRenderingContext2D,
  size: { readonly pixels: number; readonly world: number },
  shallows: Shallows = ATLANTIS_SHALLOWS,
): void {
  const { pixels, world } = size;
  const colors = levelColors().map(hexToRgb);
  const image = ctx.createImageData(pixels, pixels);
  for (let py = 0; py < pixels; py++) {
    const z = ((py + 0.5) / pixels - 0.5) * world;
    for (let px = 0; px < pixels; px++) {
      const x = ((px + 0.5) / pixels - 0.5) * world;
      const [r, g, b] = colors[levelOf(depthAt(x, z, shallows), SEA_LEVELS)]!;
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

/** 這片海的每一圈和某個顏色的最近色差（OKLab，跟 palette.test 同一把尺） */
export const nearestLevel = (color: string): number =>
  Math.min(...levelColors().map((c) => distance(c, color)));
