/** 提示動作和海豚的動作曲線。純計算，時間由呼叫端給。 */

export interface Sway {
  /** 左右傾（繞 z 軸）、前後傾（繞 x 軸），弧度 */
  readonly roll: number;
  readonly pitch: number;
  readonly lift: number;
}

/** 海上棋子隨海浪起伏的幅度 */
export const SEA_BOB = 0.035;

export type SwayKind = 'boat' | 'tile' | 'hop' | 'float' | 'rock' | 'still';

/** 整個棋子一起動的部分 */
export function sway(kind: SwayKind, seconds: number): Sway {
  switch (kind) {
    case 'boat':
      return { roll: Math.sin(seconds * 6) * 0.2, pitch: 0, lift: 0.03 };
    case 'tile':
      return {
        roll: Math.sin(seconds * 11) * 0.11,
        pitch: Math.sin(seconds * 8.5 + 1) * 0.08,
        lift: 0.09,
      };
    case 'hop':
      return { roll: 0, pitch: 0, lift: Math.abs(Math.sin(seconds * 5)) * 0.14 };
    case 'float':
      return { roll: Math.sin(seconds * 5) * 0.16, pitch: 0, lift: 0.06 };
    case 'rock':
      // 鯨魚、鯊魚被選到：不離水，只在水面上輕輕左右搖、前後點頭
      return {
        roll: Math.sin(seconds * 4.5) * 0.07,
        pitch: Math.sin(seconds * 3.2 + 1) * 0.05,
        lift: 0,
      };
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
  // dive 是 0（帶著海豚游）就不潛下，直接結束
  const t =
    times.dive > 0 ? Math.min(1, (elapsed - times.surface - times.step * last) / times.dive) : 1;
  return {
    ...path[last]!,
    y: CRUISE + (DEEP - CRUISE) * smooth(t),
    tilt: -t * 0.8,
    facing: facingFrom(last - 1),
    phase: t < 1 ? 'dive' : 'done',
  };
}

const ease = (t: number) => smooth(clamp01(t));

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

export const PEEK_RISE_MS = 500;
const PEEK_DEEP = -1.4;

/** 海豚探頭：從水下冒出來，稍微衝過頭再落回，之後輕輕左右晃、上下浮 */
export function peekPose(elapsed: number): { readonly y: number; readonly sway: number } {
  const t = clamp01(elapsed / PEEK_RISE_MS) - 1;
  // 0 到 1，中途超過 1 一點
  const risen = 1 + 2.7 * t ** 3 + 1.7 * t ** 2;
  const settled = Math.max(0, elapsed - PEEK_RISE_MS) / 1000;
  return {
    y: PEEK_DEEP * (1 - risen) + Math.sin(settled * 3) * 0.05,
    sway: Math.sin(settled * 2.6) * 0.16,
  };
}

export interface WhirlpoolTimes {
  readonly open: number;
  readonly swallow: number;
  readonly calm: number;
}

export interface WhirlpoolPose {
  readonly phase: 'open' | 'swallow' | 'calm' | 'done';
  /** 漩渦大小，0 是看不見 */
  readonly size: number;
  /** 沉掉的板塊沒入水中的程度 */
  readonly tileDown: number;
  /** 東西被捲進去的進度 */
  readonly pull: number;
  /** 恢復平靜時往外擴的水紋進度 */
  readonly ripple: number;
  /** 累積轉了幾弧度 */
  readonly spin: number;
}

export function whirlpoolPose(elapsed: number, times: WhirlpoolTimes): WhirlpoolPose {
  const calmAt = times.open + times.swallow;
  const total = calmAt + times.calm;
  const open = ease(elapsed / times.open);
  const calm = clamp01((elapsed - calmAt) / times.calm);
  const at = Math.min(elapsed, total);
  // 張開後等速轉，平靜時慢下來
  const slowing = calm * times.calm;
  const turning = Math.min(at, calmAt) + slowing - (slowing * calm) / 2;
  return {
    phase:
      elapsed < times.open
        ? 'open'
        : elapsed < calmAt
          ? 'swallow'
          : elapsed < total
            ? 'calm'
            : 'done',
    size: open * (1 - ease(calm / 0.7)),
    tileDown: ease(elapsed / times.open),
    pull: clamp01((elapsed - times.open) / times.swallow),
    ripple: calm,
    spin: turning * 0.0055,
  };
}

export interface Point3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** 被捲走的東西：繞著中心越轉越近，最後沒入水中。t 從 0 到 1 */
export function swirl(
  start: Point3,
  center: { x: number; z: number },
  t: number,
): Point3 & { scale: number; turn: number } {
  const dx = start.x - center.x;
  const dz = start.z - center.z;
  const turn = clamp01(t) ** 2 * Math.PI * 3.5;
  const radius = Math.hypot(dx, dz) * (1 - clamp01(t) ** 1.6);
  const angle = Math.atan2(dz, dx) + turn;
  // 先掉到水面，快到底時才沉下去
  const surface = start.y + (0.1 - start.y) * ease(t / 0.3);
  return {
    x: center.x + Math.cos(angle) * radius,
    z: center.z + Math.sin(angle) * radius,
    y: surface - 1.4 * ease((t - 0.7) / 0.3),
    scale: t >= 1 ? 0 : 1 - 0.7 * ease((t - 0.45) / 0.55),
    turn,
  };
}

export interface VolcanoTimes {
  readonly sink: number;
  readonly rise: number;
  readonly erupt: number;
}

export interface VolcanoPose {
  readonly phase: 'sink' | 'rise' | 'erupt' | 'done';
  readonly tileDown: number;
  /** 火山露出水面的比例 */
  readonly risen: number;
  /** 震動幅度（世界單位） */
  readonly shake: number;
  /** 噴發開始後經過多少毫秒；還沒噴是負的 */
  readonly burst: number;
}

export function volcanoPose(elapsed: number, times: VolcanoTimes): VolcanoPose {
  const eruptAt = times.sink + times.rise;
  const rising = clamp01((elapsed - times.sink) / times.rise);
  const burst = elapsed - eruptAt;
  // 隆起時越震越大，噴發瞬間最猛，之後慢慢停
  const shake =
    elapsed < times.sink
      ? 0.02
      : burst < 0
        ? 0.03 + rising * 0.05
        : 0.1 * (1 - clamp01(burst / times.erupt));
  return {
    phase:
      elapsed < times.sink ? 'sink' : burst < 0 ? 'rise' : burst < times.erupt ? 'erupt' : 'done',
    tileDown: ease(elapsed / times.sink),
    risen: ease(rising),
    shake,
    burst,
  };
}

/** 固定的假亂數，噴出的石塊每次軌跡一樣 */
const scatter = (n: number): number => {
  const v = Math.sin(n * 127.1) * 43758.5453;
  return v - Math.floor(v);
};

/** 第 i 塊火山彈在噴發後 elapsed 毫秒的位置（相對火山口）；null 表示還沒噴出或已經落水 */
export function ejecta(i: number, elapsed: number, floor: number): Point3 | null {
  const t = elapsed / 1000 - scatter(i + 1) * 1.1;
  if (t < 0) return null;
  const angle = scatter(i + 11) * Math.PI * 2;
  const out = 1.1 + scatter(i + 23) * 1.9;
  const up = 5.2 + scatter(i + 37) * 3;
  const y = up * t - 5.5 * t * t;
  return y < floor ? null : { x: Math.cos(angle) * out * t, y, z: Math.sin(angle) * out * t };
}

export interface ClashTimes {
  /** 游向目標；沒有移動就是 0 */
  readonly approach: number;
  readonly strike: number;
  readonly after: number;
}

export interface ClashPose {
  readonly phase: 'approach' | 'strike' | 'after' | 'done';
  /** 游到哪了，0 到 1 */
  readonly glide: number;
  /** 攻擊（或被擊退、冒出來）進行到哪，0 到 1 */
  readonly strike: number;
  readonly after: number;
}

/** 三段式的場面：游過去 → 動手 → 收尾。approach 是 0 時直接從動手開始 */
export function clashPose(elapsed: number, times: ClashTimes): ClashPose {
  const strikeAt = times.approach;
  const afterAt = strikeAt + times.strike;
  const glide = times.approach === 0 ? 1 : clamp01(elapsed / times.approach);
  const strike = clamp01((elapsed - strikeAt) / times.strike);
  const after = times.after === 0 ? 1 : clamp01((elapsed - afterAt) / times.after);
  const phase =
    elapsed < strikeAt
      ? 'approach'
      : elapsed < afterAt
        ? 'strike'
        : elapsed < afterAt + times.after
          ? 'after'
          : 'done';
  return { phase, glide, strike, after };
}

/** 拋物線：t 從 0 到 1，中間最高 */
export const arc = (t: number): number => 4 * clamp01(t) * (1 - clamp01(t));

/** 沿著一串點走到 t（0 到 1）；heading 是此刻前進的方向（弧度，繞 Y 軸，面向 +x 時為 0） */
export function along(
  points: readonly { x: number; z: number }[],
  t: number,
): { x: number; z: number; heading: number } {
  const last = points.length - 1;
  if (last <= 0) return { ...points[0]!, heading: 0 };
  const at = clamp01(t) * last;
  const i = Math.min(last - 1, Math.floor(at));
  const a = points[i]!;
  const b = points[i + 1]!;
  const f = at - i;
  return {
    x: a.x + (b.x - a.x) * f,
    z: a.z + (b.z - a.z) * f,
    heading: -Math.atan2(b.z - a.z, b.x - a.x),
  };
}

export interface TravelTimes {
  /** 出發前的準備：生物潛下去 */
  readonly lead: number;
  /** 每一段（一格）的時間 */
  readonly leg: number;
  /** 到了之後的收尾：生物浮上來、人和船停穩 */
  readonly tail: number;
}

export interface TravelPose {
  /** 沿整條路線走了多少，0 到 1（起點到終點，中間的格子平分） */
  readonly progress: number;
  /** 離開原本高度多少：跳起來是正的，潛在水下是負的 */
  readonly lift: number;
  /** 正的是抬頭（繞 z 軸）；船是左右晃的角度 */
  readonly tilt: number;
  readonly phase: 'lead' | 'move' | 'tail' | 'done';
  /** 在這一段的第幾成（人一格一跳用）；0 到 1 */
  readonly legPhase: number;
}

const DIVE_DEPTH = 1.3;
const HOP_HEIGHT = 0.38;
const SWIM_BOB = 0.035;
/** 爬上安全島那一跳的高度、上岸後歡呼的跳高 */
const CLIMB_HEIGHT = 0.5;
const CHEER_HEIGHT = 0.22;

/**
 * 一個棋子走一趟的姿勢（純計算）。elapsed 和 times 同單位。
 * 生物：先潛下去、水下游過去、再浮上來；船：平順地航行、晃動、到了慢慢停穩；
 * 人：一格一跳（在水裡游的只是輕輕起伏）。
 */
export function travelPose(
  role: 'explorer' | 'boat' | 'creature' | 'cruiser' | 'rescue',
  legs: number,
  elapsed: number,
  times: TravelTimes,
  swimming = false,
): TravelPose {
  const move = times.leg * legs;
  const total = times.lead + move + times.tail;
  if (elapsed >= total) {
    return { progress: 1, lift: 0, tilt: 0, phase: 'done', legPhase: 1 };
  }
  if (elapsed < times.lead) {
    const u = ease(clamp01(elapsed / times.lead));
    return {
      progress: 0,
      // 先慢後快：下沉的前半段身體還在水面上，看得出是潛下去（直接線性下沉會馬上沒入水裡）
      lift: role === 'creature' ? -DIVE_DEPTH * u * u : 0,
      tilt: role === 'creature' ? -0.5 * Math.sin(u * Math.PI * 0.5) : 0,
      phase: 'lead',
      legPhase: 0,
    };
  }
  if (elapsed < times.lead + move) {
    const t = (elapsed - times.lead) / move;
    const at = t * legs;
    const leg = Math.min(legs - 1, Math.floor(at));
    const legPhase = at - leg;
    if (role === 'creature') {
      return {
        progress: ease(t),
        lift: -DIVE_DEPTH + Math.sin(t * Math.PI * 4) * 0.05,
        tilt: 0,
        phase: 'move',
        legPhase,
      };
    }
    if (role === 'cruiser') {
      // 在海面上游：不潛水，平順地加速、減速，輕輕上下起伏
      return {
        progress: ease(t),
        lift: Math.sin(t * Math.PI * 5) * 0.015,
        tilt: 0,
        phase: 'move',
        legPhase,
      };
    }
    if (role === 'boat') {
      const swell = Math.sin(t * Math.PI);
      return {
        progress: ease(t),
        lift: Math.sin(t * Math.PI * 6) * 0.02,
        tilt: Math.sin(t * Math.PI * 7) * 0.13 * swell,
        phase: 'move',
        legPhase,
      };
    }
    if (role === 'rescue') {
      // 游向安全島：前面幾段輕輕起伏，最後一段爬上岸（跳得高一點）
      return {
        progress: (leg + ease(legPhase)) / legs,
        lift: Math.sin(legPhase * Math.PI) * (leg === legs - 1 ? CLIMB_HEIGHT : SWIM_BOB),
        tilt: 0,
        phase: 'move',
        legPhase,
      };
    }
    return {
      // 人一格一格地走：每一段各自從 0 走到 1
      progress: (leg + ease(legPhase)) / legs,
      lift: Math.sin(legPhase * Math.PI) * (swimming ? SWIM_BOB : HOP_HEIGHT),
      tilt: 0,
      phase: 'move',
      legPhase,
    };
  }
  const u = clamp01((elapsed - times.lead - move) / times.tail);
  if (role === 'creature') {
    return {
      progress: 1,
      // 先快後慢：一浮出水面就露出身體，再慢慢升到定位
      lift: -DIVE_DEPTH * (1 - u) * (1 - u),
      tilt: 0.4 * (1 - ease(u)),
      phase: 'tail',
      legPhase: 1,
    };
  }
  if (role === 'rescue') {
    // 上岸後原地歡呼：連跳幾下，越跳越小
    return {
      progress: 1,
      lift: Math.abs(Math.sin(u * Math.PI * 3)) * CHEER_HEIGHT * (1 - u * 0.5),
      tilt: 0,
      phase: 'tail',
      legPhase: 1,
    };
  }
  const settle = (1 - u) * Math.sin(u * Math.PI * 4);
  return {
    progress: 1,
    lift: role === 'explorer' ? 0 : settle * 0.02,
    tilt: role === 'boat' ? settle * 0.1 : 0,
    phase: 'tail',
    legPhase: 1,
  };
}

export { ease as easeInOut };
