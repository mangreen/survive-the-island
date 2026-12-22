/**
 * 海面的幾種紙雕畫法（候選版，供使用者挑選）。全部由程式在底紙貼圖上用世界座標繪製，
 * 不靠「紙紋細節」，所以畫質中、低（關掉紙紋）時一樣看得出一層層剪下來的水。
 */
import { between, createRng, type Rng } from '../paper/random';

export const SEA_STYLES = ['classic', 'rings', 'layers', 'ribbons', 'chart'] as const;
export type SeaStyle = (typeof SEA_STYLES)[number];

export const SEA_STYLE_NAMES: Readonly<Record<SeaStyle, string>> = {
  classic: '目前（青綠，細碎波紋）',
  rings: 'A 同心紙雕（中間深、外圈淺）',
  layers: 'B 層疊波浪（一條條橫向波浪紙）',
  ribbons: 'C 半透明絲帶（疊起來的波浪絲帶）',
  chart: 'D 原版地圖風（深藍海圖加旋紋）',
};

/** 格線的顏色與濃度：深色的海用亮線，淺色的海用較深的線 */
export const SEA_GRID: Readonly<Record<SeaStyle, { color: string; alpha: number }>> = {
  classic: { color: '#d7e6da', alpha: 0.55 },
  rings: { color: '#e3f3fb', alpha: 0.5 },
  layers: { color: '#eaf6fb', alpha: 0.55 },
  ribbons: { color: '#f1f8fc', alpha: 0.6 },
  chart: { color: '#9cc3ea', alpha: 0.5 },
};

export function seaStyleFrom(search: string): SeaStyle {
  const wanted = new URLSearchParams(search).get('sea');
  return (SEA_STYLES as readonly string[]).includes(wanted ?? '')
    ? (wanted as SeaStyle)
    : 'classic';
}

type Ctx = CanvasRenderingContext2D;

/** 沿著一條彎曲的線描出波浪的邊（x 由左到右），回傳 z 值 */
function waveLine(x: number, base: number, waves: readonly [number, number, number][]): number {
  let z = base;
  for (const [amplitude, length, phase] of waves)
    z += amplitude * Math.sin((x / length) * Math.PI * 2 + phase);
  return z;
}

function randomWaves(rng: Rng, amplitude: number, length: number): [number, number, number][] {
  return [
    [amplitude, between(rng, length * 0.8, length * 1.3), between(rng, 0, 6.28)],
    [amplitude * 0.45, between(rng, length * 0.3, length * 0.5), between(rng, 0, 6.28)],
  ];
}

/** 歪歪的圓：半徑隨角度起伏，像手剪出來的 */
function blob(ctx: Ctx, rng: Rng, cx: number, cz: number, radius: number, wobble: number): void {
  const terms = Array.from({ length: 5 }, (_, k) => ({
    k: k + 2,
    a: between(rng, 0.4, 1) * wobble * radius * (1 / (k + 1.2)),
    p: between(rng, 0, 6.28),
  }));
  ctx.beginPath();
  const steps = 160;
  for (let i = 0; i <= steps; i++) {
    const angle = (i / steps) * Math.PI * 2;
    let r = radius;
    for (const { k, a, p } of terms) r += a * Math.sin(k * angle + p);
    const x = cx + Math.cos(angle) * r;
    const z = cz + Math.sin(angle) * r * 0.86;
    if (i === 0) ctx.moveTo(x, z);
    else ctx.lineTo(x, z);
  }
  ctx.closePath();
}

function cutShadow(ctx: Ctx, blur: number, offset: number, alpha = 0.4): void {
  ctx.shadowColor = `rgba(6,28,56,${alpha})`;
  ctx.shadowBlur = blur;
  ctx.shadowOffsetY = offset;
}

const noShadow = (ctx: Ctx): void => {
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
};

/** A：同心的紙雕層，外面淺、棋盤所在的中間最深（參考附圖的紙雕洞口） */
function rings(ctx: Ctx, half: number): void {
  const rng = createRng(7);
  ctx.fillStyle = '#c6e6f4';
  ctx.fillRect(-half, -half, half * 2, half * 2);
  const colors = ['#a4d4ee', '#7dbbe3', '#5aa0d2', '#4285bd', '#316ea5', '#285c90', '#214f80'];
  const radii = [44, 37, 31, 26, 21.5, 17.5, 14.2];
  radii.forEach((radius, i) => {
    cutShadow(ctx, 6 + i, 2.2, 0.35 + i * 0.03);
    ctx.fillStyle = colors[i]!;
    blob(ctx, rng, between(rng, -1.2, 1.2), between(rng, -1, 1), radius, 0.085);
    ctx.fill();
  });
  noShadow(ctx);
}

/** B：一條條橫向的波浪紙，由遠到近疊起來，每條在上緣留下陰影 */
function layers(ctx: Ctx, half: number): void {
  const rng = createRng(11);
  ctx.fillStyle = '#86bde3';
  ctx.fillRect(-half, -half, half * 2, half * 2);
  const colors = [
    '#9ccbe8',
    '#79b3dc',
    '#5c9bc9',
    '#437fb2',
    '#33699b',
    '#6aa6d0',
    '#4a8bbb',
    '#2f6595',
  ];
  let i = 0;
  for (let base = -half - 2; base < half + 4; base += 2.6) {
    const waves = randomWaves(rng, between(rng, 0.7, 1.3), between(rng, 14, 22));
    cutShadow(ctx, 6, -2, 0.55);
    ctx.fillStyle = colors[i++ % colors.length]!;
    ctx.beginPath();
    ctx.moveTo(-half, half + 4);
    for (let x = -half; x <= half; x += 0.5) ctx.lineTo(x, waveLine(x, base, waves));
    ctx.lineTo(half, half + 4);
    ctx.closePath();
    ctx.fill();
  }
  noShadow(ctx);
}

/** C：半透明的波浪絲帶互相疊起來（參考附圖的青藍絲帶） */
function ribbons(ctx: Ctx, half: number): void {
  const rng = createRng(19);
  ctx.fillStyle = '#2d5ea6';
  ctx.fillRect(-half, -half, half * 2, half * 2);
  const inks = ['#4f8fd0', '#2a62ad', '#5fb3cf', '#1f4d8f', '#4aa6b8', '#6d95d8'];
  for (let i = 0; i < 46; i++) {
    const base = between(rng, -half, half);
    const thick = between(rng, 2, 5.5);
    const top = randomWaves(rng, between(rng, 1.2, 2.6), between(rng, 16, 30));
    const bottom = randomWaves(rng, between(rng, 1.2, 2.6), between(rng, 16, 30));
    ctx.globalAlpha = between(rng, 0.35, 0.6);
    ctx.fillStyle = inks[i % inks.length]!;
    ctx.beginPath();
    for (let x = -half; x <= half; x += 0.6) ctx.lineTo(x, waveLine(x, base, top));
    for (let x = half; x >= -half; x -= 0.6) ctx.lineTo(x, waveLine(x, base + thick, bottom));
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** D：像原版海圖的深藍海面，有雲狀的明暗，加上一圈圈剪出來的旋紋 */
function chart(ctx: Ctx, half: number): void {
  const rng = createRng(29);
  ctx.fillStyle = '#17407a';
  ctx.fillRect(-half, -half, half * 2, half * 2);
  for (let i = 0; i < 70; i++) {
    const x = between(rng, -half, half);
    const z = between(rng, -half, half);
    const radius = between(rng, 4, 11);
    const dark = rng() < 0.5;
    const gradient = ctx.createRadialGradient(x, z, 0, x, z, radius);
    gradient.addColorStop(0, dark ? 'rgba(8,26,64,0.5)' : 'rgba(58,126,196,0.4)');
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(x - radius, z - radius, radius * 2, radius * 2);
  }
  // 一圈圈的旋紋紙條
  ctx.lineCap = 'round';
  for (let i = 0; i < 90; i++) {
    const x = between(rng, -half, half);
    const z = between(rng, -half, half);
    const radius = between(rng, 1.6, 5);
    const start = between(rng, 0, 6.28);
    cutShadow(ctx, 3, 1.1, 0.35);
    ctx.strokeStyle = rng() < 0.6 ? 'rgba(86,150,214,0.55)' : 'rgba(44,98,170,0.6)';
    ctx.lineWidth = between(rng, 0.18, 0.5);
    ctx.beginPath();
    ctx.arc(x, z, radius, start, start + between(rng, 1.2, 3.4));
    ctx.stroke();
  }
  noShadow(ctx);
}

/** 畫出底紙的海面；classic 由呼叫端用原本的畫法 */
export function paintSea(ctx: Ctx, half: number, style: Exclude<SeaStyle, 'classic'>): void {
  if (style === 'rings') rings(ctx, half);
  else if (style === 'layers') layers(ctx, half);
  else if (style === 'ribbons') ribbons(ctx, half);
  else chart(ctx, half);
}
