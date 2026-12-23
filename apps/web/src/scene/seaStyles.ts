/**
 * 海面候選（網址加 ?sea=名稱 預覽）。底下維持現在的青綠波浪紙片；
 * 只在四個安全島的淺水區外圍多剪幾圈很窄的紙，一圈比一圈大、往外由淺變深，
 * 最外圈幾乎和底色一樣，所以不會碰到板塊放置區。配色壓低飽和度，
 * 好讓人物、鯨魚、船這些鮮豔的棋子浮出來。
 * 使用者選定之後只留一種，其餘刪掉。
 */
import { between, createRng } from '../paper/random';

export const SEA_STYLES = ['classic', 'teal', 'blue', 'lagoon', 'slate'] as const;
export type SeaStyle = (typeof SEA_STYLES)[number];

export const SEA_STYLE_NAMES: Readonly<Record<SeaStyle, string>> = {
  classic: '目前（青綠，沒有圈）',
  teal: 'B1 青綠（沿用現在的海色）',
  blue: 'B2 原版藍（原本同心紙雕的藍）',
  lagoon: 'B3 藍綠折衷',
  slate: 'B4 沉穩灰藍',
};

interface Scheme {
  /** 離島最遠的底色 */
  readonly base: string;
  /** 底下波浪紙片的顏色 */
  readonly inks: readonly string[];
  /** 由內（淺）到外（深）的每一圈紙 */
  readonly rings: readonly string[];
  readonly shadow: string;
}

export const SEA_SCHEMES: Readonly<Record<Exclude<SeaStyle, 'classic'>, Scheme>> = {
  teal: {
    base: '#376e7f',
    inks: ['#478290', '#376e7f', '#478290', '#79aeb1'],
    rings: ['#9ccdc6', '#82bcbb', '#6aaaae', '#559aa2', '#468c98'],
    shadow: '14,46,56',
  },
  blue: {
    base: '#2f6590',
    inks: ['#3a76a3', '#2f6590', '#3a76a3', '#5b95bf'],
    rings: ['#8fc4e6', '#6fadd8', '#5598c8', '#4283b6', '#3573a6'],
    shadow: '14,40,70',
  },
  lagoon: {
    base: '#33708a',
    inks: ['#43819a', '#33708a', '#43819a', '#74aebd'],
    rings: ['#93c9d3', '#74b2c2', '#5c9fb3', '#4a8da5', '#3c7e98'],
    shadow: '14,44,62',
  },
  slate: {
    base: '#2f5f78',
    inks: ['#3d7089', '#2f5f78', '#3d7089', '#6e9bb0'],
    rings: ['#86aebf', '#6f9bb0', '#5b8aa1', '#4a7b93', '#3d6e86'],
    shadow: '12,36,54',
  },
};

/** 安全島淺水區的中心與半徑（跟 isles.ts 的淺灘同位置、同大小） */
const SHALLOWS = { x: 12.5, z: 10.2, rx: 5.2, rz: 4.6 } as const;
/** 每一圈比上一圈只大一點點；最外圈離板塊放置區還有一段距離 */
const RING_STEP = 0.42;

type Ctx = CanvasRenderingContext2D;

/** 歪歪的橢圓：半徑隨角度起伏，像手剪出來的 */
function blob(
  ctx: Ctx,
  cx: number,
  cz: number,
  rx: number,
  rz: number,
  terms: readonly { k: number; a: number; p: number }[],
): void {
  ctx.beginPath();
  const steps = 120;
  for (let i = 0; i <= steps; i++) {
    const angle = (i / steps) * Math.PI * 2;
    let wobble = 1;
    for (const { k, a, p } of terms) wobble += a * Math.sin(k * angle + p);
    const x = cx + Math.cos(angle) * rx * wobble;
    const z = cz + Math.sin(angle) * rz * wobble;
    if (i === 0) ctx.moveTo(x, z);
    else ctx.lineTo(x, z);
  }
  ctx.closePath();
}

/** 在四個安全島外圍畫一圈圈紙，由外往內疊（外圈深、內圈淺） */
export function paintRings(ctx: Ctx, scheme: Scheme): void {
  const rng = createRng(7);
  const count = scheme.rings.length;
  for (let level = count - 1; level >= 0; level--) {
    const grow = (level + 1) * RING_STEP;
    ctx.shadowColor = `rgba(${scheme.shadow},0.32)`;
    ctx.shadowBlur = 3;
    ctx.shadowOffsetY = 1.5;
    ctx.fillStyle = scheme.rings[level]!;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const terms = Array.from({ length: 4 }, (_, k) => ({
          k: k + 2,
          a: between(rng, 0.3, 1) * 0.035,
          p: between(rng, 0, 6.28),
        }));
        blob(ctx, sx * SHALLOWS.x, sz * SHALLOWS.z, SHALLOWS.rx + grow, SHALLOWS.rz + grow, terms);
        ctx.fill();
      }
    }
  }
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
}

export function seaStyleFrom(search: string): SeaStyle {
  const wanted = new URLSearchParams(search).get('sea');
  return (SEA_STYLES as readonly string[]).includes(wanted ?? '')
    ? (wanted as SeaStyle)
    : 'classic';
}
