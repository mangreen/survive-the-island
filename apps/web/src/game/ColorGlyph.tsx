import { PLAYER_COLORS } from '../paper/palette';
import { PLAYER_SHAPES } from '../paper/playerShapes';
import { useMarks } from '../scene/shapeMarks';

/**
 * 玩家色旁邊的形狀圖示：和棋盤上人物頭頂的形狀是同一組，色弱時不靠顏色也認得出是誰。
 * 裝飾用（旁邊一定有文字），所以對讀屏軟體隱藏。
 */
export function ColorGlyph({ color }: { readonly color: number }) {
  const on = useMarks();
  const shape = PLAYER_SHAPES[color];
  if (!on || !shape) return null;
  const points = shape(1)
    // SVG 的 y 軸向下，形狀的 y 軸向上
    .map(([x, y]) => `${x.toFixed(3)},${(-y).toFixed(3)}`)
    .join(' ');
  return (
    <svg className="glyph" viewBox="-1.5 -1.5 3 3" aria-hidden="true" focusable="false">
      <polygon points={points} fill={PLAYER_COLORS[color]} stroke="#3a2a20" strokeWidth="0.18" />
    </svg>
  );
}
