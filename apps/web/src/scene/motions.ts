/** 提示動作和海豚的動作曲線。純計算，時間由呼叫端給。 */

export interface Sway {
  /** 左右傾（繞 z 軸）、前後傾（繞 x 軸），弧度 */
  readonly roll: number;
  readonly pitch: number;
  readonly lift: number;
}

export type SwayKind = 'boat' | 'tile' | 'hop' | 'float' | 'still';

/** 整個棋子一起動的部分 */
export function sway(kind: SwayKind, seconds: number): Sway {
  switch (kind) {
    case 'boat':
      return { roll: Math.sin(seconds * 6) * 0.2, pitch: 0, lift: 0.03 };
    case 'tile':
      return {
        roll: Math.sin(seconds * 11) * 0.07,
        pitch: Math.sin(seconds * 8.5 + 1) * 0.05,
        lift: 0.04,
      };
    case 'hop':
      return { roll: 0, pitch: 0, lift: Math.abs(Math.sin(seconds * 5)) * 0.14 };
    case 'float':
      return { roll: Math.sin(seconds * 5) * 0.16, pitch: 0, lift: 0.06 };
    case 'still':
      return { roll: 0, pitch: 0, lift: 0 };
  }
}

/** 紙偶換片：第幾張 */
export const frameAt = (seconds: number, perSecond: number, count: number): number =>
  Math.floor(seconds * perSecond) % count;

export interface DolphinTimes {
  readonly surface: number;
  readonly step: number;
  readonly dive: number;
}

export interface DolphinPose {
  readonly x: number;
  readonly z: number;
  /** 海豚離海面的高度，負的是還在水下 */
  readonly y: number;
  /** 正的是抬頭 */
  readonly tilt: number;
  /** 朝左時用鏡射 */
  readonly facing: 1 | -1;
  readonly phase: 'surface' | 'swim' | 'dive' | 'done';
}

const DEEP = -1.3;
const CRUISE = 0.12;
const LEAP = 0.55;

const smooth = (t: number) => t * t * (3 - 2 * t);

/** path 是起點加每一步的地面座標（至少兩點）；elapsed 和 times 同單位 */
export function dolphinPose(
  path: readonly { x: number; z: number }[],
  elapsed: number,
  times: DolphinTimes,
): DolphinPose {
  const last = path.length - 1;
  const facingFrom = (i: number): 1 | -1 => {
    // 正上正下的一步沿用前面或後面最近的左右方向
    for (let k = i; k < last; k++) {
      const dx = path[k + 1]!.x - path[k]!.x;
      if (Math.abs(dx) > 0.1) return dx > 0 ? 1 : -1;
    }
    for (let k = i - 1; k >= 0; k--) {
      const dx = path[k + 1]!.x - path[k]!.x;
      if (Math.abs(dx) > 0.1) return dx > 0 ? 1 : -1;
    }
    return 1;
  };
  if (elapsed < times.surface) {
    const t = Math.max(0, elapsed / times.surface);
    return {
      ...path[0]!,
      y: DEEP + (CRUISE - DEEP) * smooth(t),
      tilt: (1 - t) * 0.8,
      facing: facingFrom(0),
      phase: 'surface',
    };
  }
  const swum = (elapsed - times.surface) / times.step;
  if (swum < last) {
    const i = Math.floor(swum);
    const t = swum - i;
    const a = path[i]!;
    const b = path[i + 1]!;
    return {
      x: a.x + (b.x - a.x) * t,
      z: a.z + (b.z - a.z) * t,
      y: CRUISE + Math.sin(t * Math.PI) * LEAP,
      tilt: Math.cos(t * Math.PI) * 0.4,
      facing: facingFrom(i),
      phase: 'swim',
    };
  }
  const t = Math.min(1, (elapsed - times.surface - times.step * last) / times.dive);
  return {
    ...path[last]!,
    y: CRUISE + (DEEP - CRUISE) * smooth(t),
    tilt: -t * 0.8,
    facing: facingFrom(last - 1),
    phase: t < 1 ? 'dive' : 'done',
  };
}
