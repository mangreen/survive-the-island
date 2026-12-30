/**
 * 「放樣」：沿一條脊線把身體做成一疊紙片（像等高線模型）。
 * 脊線上每個站點有位置、上下半徑 r、左右半厚 d；離中心面越遠的紙片輪廓越窄，整疊就是渾圓的身體。
 * 頭、頸、身體、尾巴是同一條脊線，粗細沿線平滑變化，所以接合處不會斷開。
 * 四肢也是各自一條脊線，上端埋進身體裡，看起來像從身上長出來。
 */
import * as THREE from 'three';
import { card, place, type Point } from '../paper/cut';
import { PALETTE } from '../paper/palette';

export interface Station {
  readonly x: number;
  readonly y: number;
  /** 上下方向的半徑 */
  readonly r: number;
  /** 左右（z）方向的半厚度 */
  readonly d: number;
}

export interface Sample {
  /** 站點編號（小數，例如 4.5 是第 4 與第 5 站中間） */
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly tx: number;
  readonly ty: number;
  /** 脊線的法線（朝上那一側） */
  readonly nx: number;
  readonly ny: number;
  readonly r: number;
  readonly d: number;
}

/** 穿過所有站點的平滑曲線；位置與粗細用同一種參數，所以站點編號在兩邊對得上 */
export class Spine {
  readonly last: number;
  private readonly path: THREE.CatmullRomCurve3;
  private readonly size: THREE.CatmullRomCurve3;

  constructor(readonly stations: readonly Station[]) {
    this.last = stations.length - 1;
    this.path = new THREE.CatmullRomCurve3(
      stations.map((s) => new THREE.Vector3(s.x, s.y, 0)),
      false,
      'catmullrom',
      0.5,
    );
    this.size = new THREE.CatmullRomCurve3(
      stations.map((s) => new THREE.Vector3(s.r, s.d, 0)),
      false,
      'catmullrom',
      0.5,
    );
  }

  at(index: number): Sample {
    const u = Math.min(1, Math.max(0, index / this.last));
    const p = this.path.getPoint(u);
    const q = this.size.getPoint(u);
    const t = this.path.getTangent(u);
    return {
      index: u * this.last,
      x: p.x,
      y: p.y,
      tx: t.x,
      ty: t.y,
      nx: -t.y,
      ny: t.x,
      r: Math.max(0, q.x),
      d: Math.max(0, q.y),
    };
  }

  samples(count = 64): Sample[] {
    return Array.from({ length: count + 1 }, (_, i) => this.at((i / count) * this.last));
  }
}

/** 在離中心面 z 的地方，輪廓縮成原來的幾倍（橢圓截面） */
export const squash = (s: Sample, z: number): number =>
  s.d <= 1e-6 ? 0 : Math.sqrt(Math.max(0, 1 - (z / s.d) ** 2));

/** 這個高度 z 上，脊線有哪幾段碰得到紙（脖子很細時可能斷成兩段） */
export function runsAt(samples: readonly Sample[], z: number): [number, number][] {
  const runs: [number, number][] = [];
  let start = -1;
  for (let i = 0; i <= samples.length; i++) {
    const inside = i < samples.length && samples[i]!.d > Math.abs(z) + 1e-4;
    if (inside && start < 0) start = i;
    if (!inside && start >= 0) {
      if (i - 1 - start >= 2) runs.push([start, i - 1]);
      start = -1;
    }
  }
  return runs;
}

export function mixColor(a: string, b: string, t: number): string {
  return `#${new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()}`;
}
/** 切邊比紙色深一點點（比 edgeOf 淡，疊層才不會一圈黑邊） */
export const softEdge = (color: string, amount = 0.32): string =>
  mixColor(color, PALETTE.ink, amount);

function clean(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const point of points) {
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(point[0] - prev[0], point[1] - prev[1]) > 1e-3) out.push(point);
  }
  const [first, last] = [out[0], out[out.length - 1]];
  if (first && last && out.length > 1 && Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-3)
    out.pop();
  return out;
}

/** 一段脊線在高度 z 的輪廓：上緣由後往前，再由前往後走下緣 */
export function outline(
  samples: readonly Sample[],
  [a, b]: readonly [number, number],
  z: number,
  share = 1,
): Point[] {
  const up: Point[] = [];
  const down: Point[] = [];
  for (let i = a; i <= b; i++) {
    const s = samples[i]!;
    const k = squash(s, z) * share;
    up.push([s.x + s.nx * s.r * k, s.y + s.ny * s.r * k]);
    down.push([s.x - s.nx * s.r * k, s.y - s.ny * s.r * k]);
  }
  return clean([...up, ...down.reverse()]);
}

/** 這條脊線要疊幾層：-K…K，每層厚 step */
export function levelsOf(samples: readonly Sample[], step: number): number[] {
  const maxD = Math.max(...samples.map((s) => s.d));
  const K = Math.max(0, Math.floor(maxD / step - 1e-6));
  return Array.from({ length: 2 * K + 1 }, (_, i) => i - K);
}

export interface LoftOptions {
  /** 每層紙的厚度 */
  readonly step: number;
  /** 整疊的中心面在 z 的位置 */
  readonly zc?: number;
  /** [中心層顏色, 最外層顏色]，中間漸變 */
  readonly colors: readonly [string, string];
  readonly count?: number;
}

/** 身體：一疊由中心往兩側漸窄的紙片 */
export function slicesOf(spine: Spine, options: LoftOptions): THREE.BufferGeometry[] {
  const samples = spine.samples(options.count ?? 64);
  const levels = levelsOf(samples, options.step);
  const K = Math.max(...levels);
  return levels.flatMap((k) => {
    const z = k * options.step;
    const color = mixColor(options.colors[0], options.colors[1], Math.abs(k) / Math.max(1, K));
    return runsAt(samples, z).flatMap((run) => {
      const points = outline(samples, run, z);
      return points.length < 4
        ? []
        : [place(card(points, color, options.step, softEdge(color)), 0, 0, (options.zc ?? 0) + z)];
    });
  });
}

export interface BellyOptions {
  readonly step: number;
  readonly zc?: number;
  /** 腹面從哪一站到哪一站 */
  readonly from: number;
  readonly to: number;
  /** 腹面佔半徑的比例（從下緣往上算） */
  readonly width: number;
  /** 一節腹板的長度；顏色依序輪流 */
  readonly band: number;
  readonly colors: readonly string[];
  readonly count?: number;
}

/** 腹面：沿著身體下緣貼一排一節一節的淺色腹板，頭尾兩端收尖 */
export function bellyOf(spine: Spine, options: BellyOptions): THREE.BufferGeometry[] {
  const samples = spine.samples(options.count ?? 64);
  const levels = levelsOf(samples, options.step);
  const fade = (index: number): number => {
    const edge = Math.min(index - options.from, options.to - index);
    return options.width * Math.min(1, Math.max(0, edge) / 0.9);
  };
  const length = (a: Sample, b: Sample) => Math.hypot(b.x - a.x, b.y - a.y);
  return levels.flatMap((k) => {
    const z = k * options.step;
    return runsAt(samples, z).flatMap(([a, b]) => {
      const lo = samples.findIndex((s, i) => i >= a && i <= b && s.index >= options.from);
      let hi = -1;
      for (let i = b; i >= a; i--) {
        if (samples[i]!.index <= options.to) {
          hi = i;
          break;
        }
      }
      if (lo < 0 || hi - lo < 2) return [];
      const cards: THREE.BufferGeometry[] = [];
      let start = lo;
      let travelled = 0;
      let band = 0;
      for (let i = lo + 1; i <= hi; i++) {
        travelled += length(samples[i - 1]!, samples[i]!);
        if (travelled < options.band && i < hi) continue;
        const mid = Math.round((start + i) / 2);
        const edge: Point[] = [];
        const inner: Point[] = [];
        for (const j of [start, mid, i]) {
          const s = samples[j]!;
          const kk = squash(s, z);
          const w = fade(s.index);
          edge.push([s.x - s.nx * s.r * kk, s.y - s.ny * s.r * kk]);
          inner.push([s.x - s.nx * s.r * kk * (1 - w), s.y - s.ny * s.r * kk * (1 - w)]);
        }
        const color = options.colors[band % options.colors.length]!;
        const points = clean([...edge, ...inner.reverse()]);
        if (points.length >= 3)
          cards.push(
            place(
              card(points, color, options.step + 0.008, softEdge(color, 0.25)),
              0,
              0,
              (options.zc ?? 0) + z,
            ),
          );
        start = i;
        travelled = 0;
        band += 1;
      }
      return cards;
    });
  });
}

/** 在某站、某個上下位置（-1 下緣…1 上緣），最外面一層紙面的 z（再往外一點點，貼紙才不會被吃掉） */
export function surfaceZ(s: Sample, v: number, step: number, lift = 0.004): number {
  const reach = s.d * Math.sqrt(Math.max(0, 1 - v * v));
  return Math.floor(reach / step + 1e-6) * step + step / 2 + lift;
}
