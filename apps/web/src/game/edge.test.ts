import { describe, expect, it } from 'vitest';
import { PLAYER_COLORS } from '../paper/palette';
import { edgeStyle } from './edge';

describe('edgeStyle', () => {
  it('一色：直接用那個顏色', () => {
    expect(edgeStyle([2])).toEqual({ '--edge': PLAYER_COLORS[2] });
  });

  it('兩色（兩色模式）：上下各一半', () => {
    const edge = String((edgeStyle([0, 1]) as Record<string, string>)['--edge']);
    expect(edge).toBe(
      `linear-gradient(to bottom, ${PLAYER_COLORS[0]} 0% 50%, ${PLAYER_COLORS[1]} 50% 100%)`,
    );
  });
});
