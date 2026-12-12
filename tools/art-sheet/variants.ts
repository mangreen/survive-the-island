import type * as THREE from 'three';
import { SHARK_REST, serpent, shark, whale } from '../../apps/web/src/paper/seaBodies';
import { tracedFigure, type Frame, type Trace } from './traced';

export interface Variant {
  readonly name: string;
  readonly build: () => THREE.BufferGeometry;
}

const traces = import.meta.glob('./local/*.json', { eager: true, import: 'default' }) as Record<
  string,
  Trace
>;
const traceOf = (name: string): Trace => {
  const t = traces[`./local/${name}.json`];
  if (!t) throw new Error(`找不到描圖 ${name}（先跑 trace.py）`);
  return t;
};

const SHARK: Frame = { cx: 450, waterY: 600, s: 320, size: 0.62, ring: [0.85, 0.42], gain: 1.45 };
const WHALE: Frame = { cx: 490, waterY: 600, s: 320, size: 0.75, ring: [0.9, 0.45], gain: 1.5 };
const SERPENT: Frame = { cx: 590, waterY: 600, s: 385, size: 0.66, ring: [0.82, 0.42], gain: 1.5 };

/** 每種生物的版本；第一個是目前遊戲裡的樣子 */
export const VARIANTS: Record<string, readonly Variant[]> = {
  shark: [
    { name: '現況', build: () => shark() },
    { name: 'A1 胸鰭長在胸側', build: () => shark(0, SHARK_REST, { chest: true, raise: 0.9 }) },
    { name: 'A2 胸側鰭・露更多', build: () => shark(0, SHARK_REST, { chest: true, raise: 1.15 }) },
    { name: 'B1 描圖・簡', build: () => tracedFigure(traceOf('shark_coarse'), SHARK) },
    { name: 'B2 描圖・細', build: () => tracedFigure(traceOf('shark_fine'), SHARK) },
  ],
  whale: [
    { name: '現況', build: () => whale() },
    { name: 'A1 胸鰭長在身側', build: () => whale(1, undefined, { flank: true, raise: 0.8 }) },
    { name: 'A2 身側鰭・露更多', build: () => whale(1, undefined, { flank: true, raise: 1.0 }) },
    { name: 'B1 描圖・簡', build: () => tracedFigure(traceOf('whale_coarse'), WHALE) },
    { name: 'B2 描圖・細', build: () => tracedFigure(traceOf('whale_fine'), WHALE) },
  ],
  serpent: [
    { name: '現況', build: () => serpent() },
    { name: 'A1 加細節', build: () => serpent({ detail: true }) },
    { name: 'A2 加細節・吐信', build: () => serpent({ detail: true, tongue: 1 }) },
    { name: 'B1 描圖・簡', build: () => tracedFigure(traceOf('serpent_coarse'), SERPENT) },
    { name: 'B2 描圖・細', build: () => tracedFigure(traceOf('serpent_fine'), SERPENT) },
  ],
};
