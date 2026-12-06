import type { CSSProperties } from 'react';
import { PLAYER_COLORS } from '../paper/palette';

/** 左邊色帶的顏色（`.edge` 的 `--edge`）：一色就是單色，兩色（兩色模式）上下各一半 */
export function edgeStyle(colors: readonly number[]): CSSProperties {
  const list = colors.map((color) => PLAYER_COLORS[color]!);
  const edge =
    list.length === 1
      ? list[0]!
      : `linear-gradient(to bottom, ${list.map((c, i) => `${c} ${(i / list.length) * 100}% ${((i + 1) / list.length) * 100}%`).join(', ')})`;
  return { '--edge': edge } as CSSProperties;
}
