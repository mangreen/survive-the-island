import type { CSSProperties } from 'react';
import { PLAYER_COLORS } from '../paper/palette';

/** 左邊色帶（`.edge` 的 `--edge`）：一色就是單色，多色上下平分 */
export function edgeOf(colors: readonly string[]): CSSProperties {
  const edge =
    colors.length === 1
      ? colors[0]!
      : `linear-gradient(to bottom, ${colors.map((c, i) => `${c} ${(i / colors.length) * 100}% ${((i + 1) / colors.length) * 100}%`).join(', ')})`;
  return { '--edge': edge } as CSSProperties;
}

/** 玩家顏色編號 → 色帶（一人一色；多個顏色時上下各一半） */
export function edgeStyle(colors: readonly number[]): CSSProperties {
  return edgeOf(colors.map((color) => PLAYER_COLORS[color]!));
}
