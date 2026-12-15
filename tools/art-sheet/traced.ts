/**
 * 把 trace.py 描出來的色塊多邊形（local/*.json，不進 repo）疊成紙偶：面積大的在下，一層比一層厚一點。
 * 座標：json 是裁切圖像素（y 向下）→ 以 (cx, waterY) 為原點、s 像素 = 1 單位。
 */
import type * as THREE from 'three';
import { card, merge, withWater, type Point } from '../../apps/web/src/paper/cut';
import { densify } from '../../apps/web/src/paper/bend';
import { ripple } from '../../apps/web/src/paper/pieces';

export interface Trace {
  readonly size: [number, number];
  readonly layers: readonly { readonly color: string; readonly pts: readonly [number, number][] }[];
}

export interface Frame {
  /** 水面所在的像素列與身體中心的像素欄 */
  readonly cx: number;
  readonly waterY: number;
  readonly s: number;
  /** 整隻縮放（和遊戲裡 SIZE 一樣的意思） */
  readonly size: number;
  /** 水紋圈大小 */
  readonly ring: readonly [number, number];
  /** 把哪些顏色的層拿掉（例如鯨魚的噴水要另外做） */
  /** 顏色放亮倍數（光照會讓描來的色偏暗） */
  readonly gain?: number;
  readonly skip?: (color: string, pts: readonly [number, number][]) => boolean;
}

const lighten = (hex: string, gain: number): string => {
  const c = [1, 3, 5].map((i) =>
    Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * gain)),
  );
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
};

export function tracedFigure(trace: Trace, f: Frame, dry = false): THREE.BufferGeometry {
  const parts = trace.layers
    .filter((l) => !f.skip?.(l.color, l.pts))
    .map((l, i) => {
      const pts = l.pts.map(([x, y]): Point => [(x - f.cx) / f.s, (f.waterY - y) / f.s]);
      const color = lighten(l.color, f.gain ?? 1);
      return card(densify(pts, 0.12), color, 0.06 + i * 0.0022, color);
    });
  const g = merge(parts);
  g.scale(f.size, f.size, f.size);
  g.rotateX(-0.42);
  g.translate(0, 0, 0.1);
  return withWater(g, dry ? null : ripple(f.ring[0], f.ring[1]));
}
