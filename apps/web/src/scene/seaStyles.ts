/**
 * 海面候選（網址加 ?sea=名稱 預覽）。都是紙雕的同心層：以四個安全島為中心往外擴，
 * 靠近島的地方淺、離島越遠越深（棋盤在最深的中間），配色刻意壓低飽和度，
 * 好讓人物、鯨魚、船這些鮮豔的棋子浮出來，不和棋子的藍混在一起。
 * 使用者選定之後只留一種，其餘刪掉。
 */
import { between, createRng } from '../paper/random';

export const SEA_STYLES = ['classic', 'mist', 'teal', 'jade', 'dusk'] as const;
export type SeaStyle = (typeof SEA_STYLES)[number];

export const SEA_STYLE_NAMES: Readonly<Record<SeaStyle, string>> = {
  classic: '目前（青綠，細碎波紋）',
  mist: 'A1 灰藍霧（低飽和灰藍）',
  teal: 'A2 青灰（偏綠的灰青）',
  jade: 'A3 墨玉（深一點的灰綠）',
  dusk: 'A4 暮色（帶一點紫的灰藍）',
};

interface Scheme {
  /** 離島最遠、最深的底色 */
  readonly base: string;
  /** 由深到淺，一層一層往島靠近 */
  readonly layers: readonly string[];
  readonly grid: { readonly color: string; readonly alpha: number };
  readonly shadow: string;
}

const SCHEMES: Readonly<Record<Exclude<SeaStyle, 'classic'>, Scheme>> = {
  mist: {
    base: '#3d5a6b',
    layers: ['#46667a', '#527488', '#608397', '#7092a5', '#82a2b3', '#96b3c1', '#abc4cf'],
    grid: { color: '#eef4f6', alpha: 0.5 },
    shadow: '24,48,60',
  },
  teal: {
    base: '#34625f',
    layers: ['#3d6e6a', '#487b76', '#558883', '#659690', '#76a49d', '#89b2aa', '#9fc2b8'],
    grid: { color: '#eef5f1', alpha: 0.5 },
    shadow: '18,50,50',
  },
  jade: {
    base: '#2f5249',
    layers: ['#385e54', '#436b60', '#50796d', '#5f887b', '#70978a', '#82a698', '#97b8a9'],
    grid: { color: '#e9f3ee', alpha: 0.48 },
    shadow: '10,40,36',
  },
  dusk: {
    base: '#4a5878',
    layers: ['#546385', '#5f6f90', '#6c7c9b', '#7a8aa6', '#8a98b1', '#9ba7bd', '#adb7c8'],
    grid: { color: '#f0f2f6', alpha: 0.5 },
    shadow: '28,36,60',
  },
};

/** 格線的顏色與濃度 */
export const SEA_GRID = (style: Exclude<SeaStyle, 'classic'>) => SCHEMES[style].grid;

/** 四個安全島的中心（世界座標，跟 isles.ts 的沙灘同位置） */
const ISLE_CENTERS = [
  [-12.5, -10.2],
  [12.5, -10.2],
  [-12.5, 10.2],
  [12.5, 10.2],
] as const;

/** 每一層紙離島中心多遠（由外到內）；最外圈能蓋到棋盤中間，所以中間最深 */
const REACH = [27, 23.2, 19.8, 16.8, 13.8, 10.8, 8.2];

export function seaStyleFrom(search: string): SeaStyle {
  const wanted = new URLSearchParams(search).get('sea');
  return (SEA_STYLES as readonly string[]).includes(wanted ?? '')
    ? (wanted as SeaStyle)
    : 'classic';
}

type Ctx = CanvasRenderingContext2D;

/** 歪歪的圓：半徑隨角度起伏，像手剪出來的 */
function blob(
  ctx: Ctx,
  cx: number,
  cz: number,
  radius: number,
  terms: readonly { k: number; a: number; p: number }[],
): void {
  ctx.beginPath();
  const steps = 160;
  for (let i = 0; i <= steps; i++) {
    const angle = (i / steps) * Math.PI * 2;
    let r = radius;
    for (const { k, a, p } of terms) r += a * radius * Math.sin(k * angle + p);
    const x = cx + Math.cos(angle) * r;
    const z = cz + Math.sin(angle) * r * 0.9;
    if (i === 0) ctx.moveTo(x, z);
    else ctx.lineTo(x, z);
  }
  ctx.closePath();
}

/** 畫出底紙的海面；classic 由呼叫端用原本的畫法 */
export function paintSea(ctx: Ctx, half: number, style: Exclude<SeaStyle, 'classic'>): void {
  const scheme = SCHEMES[style];
  const rng = createRng(7);
  ctx.fillStyle = scheme.base;
  ctx.fillRect(-half, -half, half * 2, half * 2);
  REACH.forEach((radius, level) => {
    // 同一層的四個島各剪一張，邊緣的起伏各不相同，疊在一起像手剪的紙
    ctx.shadowColor = `rgba(${scheme.shadow},${0.3 + level * 0.03})`;
    ctx.shadowBlur = 5 + level * 0.6;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = scheme.layers[level]!;
    for (const [x, z] of ISLE_CENTERS) {
      const terms = Array.from({ length: 5 }, (_, k) => ({
        k: k + 2,
        a: between(rng, 0.3, 1) * 0.07 * (1 / (k + 1.2)),
        p: between(rng, 0, 6.28),
      }));
      blob(ctx, x, z, radius, terms);
      ctx.fill();
    }
  });
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
}
