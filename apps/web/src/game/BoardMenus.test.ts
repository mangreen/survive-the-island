import { describe, expect, it } from 'vitest';
import { menuStyle } from './BoardMenus';

const stage = { width: 390, height: 420 };

describe('棋盤上的選單位置', () => {
  it('左右都不超出棋盤區', () => {
    for (const x of [-30, 0, 5, 195, 385, 600]) {
      const { left, width } = menuStyle({ ...stage, x, y: 100 });
      expect(left - width / 2).toBeGreaterThanOrEqual(0);
      expect(left + width / 2).toBeLessThanOrEqual(stage.width);
    }
  });

  it('格子在下半部時開在上面，在上半部時開在下面，不蓋住那一格', () => {
    const low = menuStyle({ ...stage, x: 100, y: 320 });
    expect(low).toHaveProperty('bottom');
    expect(stage.height - (low as { bottom: number }).bottom).toBeLessThan(320 - 20);
    const high = menuStyle({ ...stage, x: 100, y: 90 });
    expect((high as { top: number }).top).toBeGreaterThan(90 + 20);
  });

  it('選單高度限制在棋盤區內', () => {
    for (const y of [40, 210, 380]) {
      const style = menuStyle({ ...stage, x: 100, y });
      const start = 'top' in style ? style.top! : style.bottom!;
      expect(start + style.maxHeight).toBeLessThanOrEqual(stage.height);
    }
  });

  it('棋盤區很矮時改開在格子左右，高度夠放三顆按鈕', () => {
    const short = { width: 564, height: 337 };
    for (const x of [20, 200, 282, 360, 540]) {
      for (const y of [10, 120, 168, 200, 330]) {
        const style = menuStyle({ ...short, x, y });
        expect(style.maxHeight).toBeGreaterThanOrEqual(150);
        expect(style.left - style.width / 2).toBeGreaterThanOrEqual(0);
        expect(style.left + style.width / 2).toBeLessThanOrEqual(short.width);
        const start = 'top' in style ? style.top! : style.bottom!;
        expect(start + style.maxHeight).toBeLessThanOrEqual(short.height);
      }
    }
    const middle = menuStyle({ ...short, x: 300, y: 168 });
    // 整個在格子左邊，不蓋住它
    expect(middle.left + middle.width / 2).toBeLessThan(300 - 20);
  });

  it('格子被拖到畫面外時，選單仍留在畫面內', () => {
    expect(menuStyle({ ...stage, x: 100, y: 900 })).toEqual(
      menuStyle({ ...stage, x: 100, y: stage.height }),
    );
  });
});
