import type { Point } from '../paper/cut';

/**
 * 把多邊形落在圓裡的頂點往 toward 的方向推到圓外，形成一個圓弧形的灣。
 * toward 必須在圓外。
 */
export function carveBay(
  outline: readonly Point[],
  circle: { x: number; z: number },
  radius: number,
  toward: { x: number; z: number },
): Point[] {
  return outline.map(([x, z]): Point => {
    if (Math.hypot(x - circle.x, z - circle.z) >= radius) return [x, z];
    // 沿「頂點 → toward」找剛好走出圓的位置
    let inside = 0;
    let outside = 1;
    for (let i = 0; i < 20; i++) {
      const t = (inside + outside) / 2;
      const px = x + (toward.x - x) * t;
      const pz = z + (toward.z - z) * t;
      if (Math.hypot(px - circle.x, pz - circle.z) < radius) inside = t;
      else outside = t;
    }
    return [x + (toward.x - x) * outside, z + (toward.z - z) * outside];
  });
}
