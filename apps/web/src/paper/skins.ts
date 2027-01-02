/**
 * 怪獸皮膚的紋理：全部由程式原創產生（不使用任何外部圖片或照片），可以無縫平鋪。
 * 一張「高度圖」（0 是凹縫、1 是鱗片頂），同時當顏色明暗與凹凸貼圖用。
 * - lizard：一排一排交錯的橢圓小鱗片，鱗與鱗之間有細細的暗縫
 * - pebble：顆粒狀的皮革，圓圓的暗色凹坑被一圈淺色的脊線隔開
 * - mosaic：細細的多邊形小格（像碎裂的釉面），格與格之間一條深色細縫，每格明暗略有不同
 */
import * as THREE from 'three';

export const SKIN_PATTERNS = ['lizard', 'pebble', 'mosaic'] as const;
export type SkinPattern = (typeof SKIN_PATTERNS)[number];

export const SKIN_SIZE = 256;

/** 一張貼圖涵蓋多大（遊戲單位）：越小鱗片越細 */
export const SKIN_TILE: Readonly<Record<SkinPattern, number>> = {
  lizard: 0.44,
  pebble: 0.5,
  mosaic: 0.3,
};

/** 暗縫處的顏色明暗：高度 0 時留多少（1 = 不變暗） */
const FLOOR: Readonly<Record<SkinPattern, number>> = { lizard: 0.42, pebble: 0.3, mosaic: 0.4 };

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** 整數格子的雜湊亂數 0..1（同一格永遠同一個值，所以可以平鋪） */
function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const wrap = (value: number, size: number) => ((value % size) + size) % size;

/** 交錯排列的橢圓鱗片 */
function lizard(x: number, y: number, size: number): number {
  const cols = 8;
  const rows = 10;
  const w = size / cols;
  const h = size / rows;
  const row0 = Math.floor(y / h);
  let best = Infinity;
  let tone = 0;
  let along = 0;
  for (let dr = -1; dr <= 1; dr++) {
    const r = row0 + dr;
    const shift = wrap(r, 2) === 0 ? 0 : 0.5;
    const col0 = Math.floor(x / w - shift);
    for (let dc = -1; dc <= 1; dc++) {
      const c = col0 + dc;
      const cx = (c + 0.5 + shift) * w;
      const cy = (r + 0.5) * h;
      // 橢圓距離：鱗片左右寬、上下扁
      const [dx, dy] = [x - cx, y - cy];
      const d = Math.hypot(dx / (w * 0.56), dy / (h * 0.68));
      if (d < best) {
        best = d;
        tone = hash(wrap(c, cols), wrap(r, rows), 1);
        along = dy / (h * 0.68);
      }
    }
  }
  const top = 1 - smoothstep(0.7, 1.0, best);
  // 每片鱗的明暗略有不同；鱗片上半較亮（光從上面來），像一片一片疊起來
  const shade = 0.88 + tone * 0.12 - along * 0.07;
  return top * Math.min(1, shade);
}

/** 顆粒狀皮革：抖動格點的最近距離，暗色圓坑被淺色脊線隔開 */
function pebble(x: number, y: number, size: number): number {
  const cells = 14;
  const cell = size / cells;
  const [gx, gy] = [Math.floor(x / cell), Math.floor(y / cell)];
  let nearest = Infinity;
  let radius = 0.3;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const [cx, cy] = [gx + dx, gy + dy];
      const [wx, wy] = [wrap(cx, cells), wrap(cy, cells)];
      const px = (cx + 0.18 + hash(wx, wy, 2) * 0.64) * cell;
      const py = (cy + 0.18 + hash(wx, wy, 3) * 0.64) * cell;
      const d = Math.hypot(x - px, y - py) / cell;
      if (d < nearest) {
        nearest = d;
        radius = 0.25 + hash(wx, wy, 4) * 0.2;
      }
    }
  }
  // 坑內暗、坑緣陡陡地升到脊線
  return smoothstep(radius * 0.75, radius * 1.1, nearest) * 0.82 + 0.18;
}

/** 碎格：抖動格點的 F1、F2，格緣（F2 − F1 很小）是暗縫，每格的明暗不同，格中央微微隆起 */
function mosaic(x: number, y: number, size: number): number {
  const cells = 16;
  const cell = size / cells;
  const [gx, gy] = [Math.floor(x / cell), Math.floor(y / cell)];
  let [first, second] = [Infinity, Infinity];
  let tone = 0.5;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const [cx, cy] = [gx + dx, gy + dy];
      const [wx, wy] = [wrap(cx, cells), wrap(cy, cells)];
      const px = (cx + 0.1 + hash(wx, wy, 5) * 0.8) * cell;
      const py = (cy + 0.1 + hash(wx, wy, 6) * 0.8) * cell;
      const d = Math.hypot(x - px, y - py) / cell;
      if (d < first) {
        second = first;
        first = d;
        tone = hash(wx, wy, 7);
      } else if (d < second) second = d;
    }
  }
  const inside = smoothstep(0.02, 0.14, second - first);
  return inside * (0.7 + tone * 0.22 + (1 - Math.min(1, first)) * 0.08);
}

/** 高度圖（0..1），size × size，上下左右接得起來 */
export function skinHeights(kind: SkinPattern, size = SKIN_SIZE): Float32Array {
  const heights = new Float32Array(size * size);
  const field = { lizard, pebble, mosaic }[kind];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) heights[y * size + x] = field(x + 0.5, y + 0.5, size);
  return heights;
}

export interface SkinTextures {
  /** 顏色明暗（灰階，乘在頂點顏色上） */
  readonly color: THREE.DataTexture;
  /** 凹凸（越亮越凸） */
  readonly bump: THREE.DataTexture;
}

const tile = (data: Uint8Array, colorSpace: THREE.ColorSpace): THREE.DataTexture => {
  const texture = new THREE.DataTexture(data, SKIN_SIZE, SKIN_SIZE, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = colorSpace;
  texture.needsUpdate = true;
  return texture;
};

export function createSkinTextures(kind: SkinPattern): SkinTextures {
  const heights = skinHeights(kind);
  const color = new Uint8Array(heights.length * 4);
  const bump = new Uint8Array(heights.length * 4);
  const floor = FLOOR[kind];
  heights.forEach((height, i) => {
    const shade = Math.round((floor + (1 - floor) * height) * 255);
    const relief = Math.round(height * 255);
    color.set([shade, shade, shade, 255], i * 4);
    bump.set([relief, relief, relief, 255], i * 4);
  });
  return { color: tile(color, THREE.SRGBColorSpace), bump: tile(bump, THREE.NoColorSpace) };
}

/** 把貼圖換成另一種皮膚（貼圖座標是遊戲單位，所以用 repeat 決定鱗片大小） */
export function applySkin(
  material: THREE.MeshLambertMaterial,
  kind: SkinPattern,
  textures: SkinTextures,
) {
  material.map = textures.color;
  material.bumpMap = textures.bump;
  const repeat = 1 / SKIN_TILE[kind];
  textures.color.repeat.set(repeat, repeat);
  textures.bump.repeat.set(repeat, repeat);
  material.needsUpdate = true;
}
