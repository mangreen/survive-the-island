import { describe, expect, it, vi } from 'vitest';
import { CELLS, HEX_RADIUS, hexKey, toWorld } from '../board/atlantis';
import { cellAtPoint } from './layout';
import { TAP_SLOP, createTapTracker } from './tap';

const at = (pointerId: number, clientX = 0, clientY = 0, button = 0) => ({
  pointerId,
  clientX,
  clientY,
  button,
});

describe('點擊判定', () => {
  function track() {
    const tap = vi.fn();
    return { tap, pointer: createTapTracker(tap) };
  }

  it('按下又放開、幾乎沒動算點一下', () => {
    const { tap, pointer } = track();
    pointer.down(at(1, 5, 5));
    pointer.move(at(1, 5 + TAP_SLOP - 1, 5));
    pointer.up(at(1, 8, 5));
    expect(tap).toHaveBeenCalledWith(8, 5);
  });

  it('拖曳過就不算，即使拖回原點', () => {
    const { tap, pointer } = track();
    pointer.down(at(1));
    pointer.move(at(1, TAP_SLOP + 5, 0));
    pointer.move(at(1));
    pointer.up(at(1));
    expect(tap).not.toHaveBeenCalled();
  });

  it('雙指縮放、右鍵、被系統取消都不算', () => {
    const { tap, pointer } = track();
    pointer.down(at(1));
    pointer.down(at(2, 50, 50));
    pointer.up(at(2, 50, 50));
    pointer.up(at(1));
    pointer.down(at(3, 0, 0, 2));
    pointer.up(at(3, 0, 0, 2));
    pointer.down(at(4));
    pointer.cancel(at(4));
    pointer.up(at(4));
    expect(tap).not.toHaveBeenCalled();
    // 之後的單指點擊照常
    pointer.down(at(5));
    pointer.up(at(5));
    expect(tap).toHaveBeenCalledTimes(1);
  });
});

describe('cellAtPoint', () => {
  it('格子中心和靠近中心的點都回到那一格', () => {
    for (const hex of CELLS) {
      const { x, z } = toWorld(hex);
      for (const [dx, dz] of [
        [0, 0],
        [0.8, 0],
        [-0.8, 0],
        [0, 0.8],
        [0, -0.8],
      ] as const) {
        expect(cellAtPoint(x + dx, z + dz)).toBe(hexKey(hex));
      }
    }
  });

  it('棋盤外回傳 null', () => {
    expect(cellAtPoint(100, 100)).toBeNull();
    const top = toWorld(CELLS[0]!);
    expect(cellAtPoint(top.x, top.z - HEX_RADIUS * 2)).toBeNull();
  });
});
