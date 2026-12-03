/** 把紙偶身體彎起來：躍出水面時拱起、海蛇纏繞時盤成一圈。身體先照直的畫好，再整個彎 */
import type * as THREE from 'three';
import type { Point } from './cut';

export interface Bend {
  /** 在身體所在的垂直面彎：正的是拱起（頭尾往下），數字是曲率（半徑的倒數） */
  readonly arch?: number;
  /** 在水平面彎：正的是往身體的 +z 側彎，盤起來用 */
  readonly curl?: number;
  /** 以身體上這個 x 為中心彎，不動它 */
  readonly pivot?: number;
  /** 整隻繞中心抬頭（弧度），正的是頭朝上 */
  readonly pitch?: number;
  /** 整隻抬高 */
  readonly lift?: number;
}

/** 外框的邊太長，彎的時候只有端點會動、中間還是直的，所以先切短 */
export function densify(points: readonly Point[], step = 0.12): Point[] {
  return points.flatMap((a, i): Point[] => {
    const b = points[(i + 1) % points.length]!;
    const count = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    return Array.from({ length: count }, (_, k): Point => [
      a[0] + ((b[0] - a[0]) * k) / count,
      a[1] + ((b[1] - a[1]) * k) / count,
    ]);
  });
}

const FLAT = 1e-4;

/** 一個點彎過去之後在哪 */
export function bendPoint(
  [x, y, z]: readonly [number, number, number],
  { arch = 0, curl = 0, pivot = 0, pitch = 0, lift = 0 }: Bend,
): [number, number, number] {
  let dx = x - pivot;
  let [py, pz] = [y, z];
  // 垂直面：沿著一道圓弧走，y 是離弧線的高度
  if (Math.abs(arch) > FLAT) {
    const angle = dx * arch;
    const [s, c] = [Math.sin(angle), Math.cos(angle)];
    dx = s / arch - py * s;
    py = (c - 1) / arch + y * c;
  }
  // 水平面：圓心在 +z 側
  if (Math.abs(curl) > FLAT) {
    const angle = dx * curl;
    const [s, c] = [Math.sin(angle), Math.cos(angle)];
    const along = s / curl - pz * s;
    pz = (1 - c) / curl + pz * c;
    dx = along;
  }
  if (pitch !== 0) {
    const [s, c] = [Math.sin(pitch), Math.cos(pitch)];
    [dx, py] = [dx * c - py * s, dx * s + py * c];
  }
  return [pivot + dx, py + lift, pz];
}

/** 就地彎整個幾何；面的法線重算，維持紙片一面一面的樣子 */
export function bendGeometry<T extends THREE.BufferGeometry>(geometry: T, bend: Bend): T {
  const position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    const [x, y, z] = bendPoint([position.getX(i), position.getY(i), position.getZ(i)], bend);
    position.setXYZ(i, x, y, z);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/** 兩組彎法疊加（曲率、角度、高度相加，中心用後面的） */
export const addBend = (a: Bend, b: Bend): Bend => ({
  arch: (a.arch ?? 0) + (b.arch ?? 0),
  curl: (a.curl ?? 0) + (b.curl ?? 0),
  pitch: (a.pitch ?? 0) + (b.pitch ?? 0),
  lift: (a.lift ?? 0) + (b.lift ?? 0),
  pivot: b.pivot ?? a.pivot ?? 0,
});
