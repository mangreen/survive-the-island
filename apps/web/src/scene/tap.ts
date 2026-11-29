/** 分辨「點一下」和拖曳、雙指縮放。 */

/** 手指按下到放開移動超過這個距離（CSS px）就當成拖曳 */
export const TAP_SLOP = 10;

export interface PointerLike {
  readonly pointerId: number;
  readonly clientX: number;
  readonly clientY: number;
  readonly button: number;
}

export function createTapTracker(onTap: (x: number, y: number) => void) {
  const down = new Map<number, PointerLike>();
  let candidate: number | null = null;

  return {
    down(event: PointerLike) {
      down.set(event.pointerId, event);
      // 第二根手指放上來就是縮放，不算點
      candidate = down.size === 1 && event.button === 0 ? event.pointerId : null;
    },
    move(event: PointerLike) {
      const start = down.get(event.pointerId);
      if (!start || candidate !== event.pointerId) return;
      const moved = Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY);
      if (moved > TAP_SLOP) candidate = null;
    },
    up(event: PointerLike) {
      if (!down.delete(event.pointerId) || candidate !== event.pointerId) return;
      candidate = null;
      onTap(event.clientX, event.clientY);
    },
    cancel(event: PointerLike) {
      down.delete(event.pointerId);
      if (candidate === event.pointerId) candidate = null;
    },
  };
}
