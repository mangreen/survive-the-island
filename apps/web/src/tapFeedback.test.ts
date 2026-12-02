import { describe, expect, it } from 'vitest';
import { pressedButton } from './tapFeedback';

const element = (button: Fake | null): Fake => ({
  closest: () => button,
  classList: { add: () => undefined, remove: () => undefined },
});

interface Fake {
  closest: () => Fake | null;
  disabled?: boolean;
  classList: { add: () => void; remove: () => void };
}

describe('點擊回饋', () => {
  it('點到按鈕裡的文字或圖示，也算點到按鈕', () => {
    const button = { ...element(null), disabled: false };
    const inner = { ...element(button) };
    expect(pressedButton(inner)).toBe(button);
  });

  it('停用的按鈕和不在按鈕上的點擊都不回饋', () => {
    expect(pressedButton(element({ ...element(null), disabled: true }))).toBeNull();
    expect(pressedButton(element(null))).toBeNull();
    expect(pressedButton(null)).toBeNull();
  });
});
