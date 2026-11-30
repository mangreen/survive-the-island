/** 浮在棋盤上的按鈕：點到的格子旁的小選單，和固定在下緣的決定按鈕。 */
import { useEffect, useState, type ReactNode } from 'react';
import { t } from '../i18n';
import type { BoardScene, ScreenPoint } from '../scene/boardScene';

const MENU_HALF_WIDTH = 140;
/** 選單和那一格之間的距離，要讓玩家看得到、也能再點一次那一格 */
const MENU_GAP = 32;
const MENU_EDGE = 6;

/** 選單放在哪裡：格子在下半部就開在上面，反之開在下面；不超出棋盤區左右 */
export function menuStyle({ x, y, width, height }: ScreenPoint) {
  const half = Math.min(MENU_HALF_WIDTH, width / 2 - 4);
  const left = Math.min(Math.max(x, half + 4), width - half - 4);
  const inside = Math.min(Math.max(y, 0), height);
  const above = inside > height / 2;
  const vertical = above ? { bottom: height - inside + MENU_GAP } : { top: inside + MENU_GAP };
  // 最多長到棋盤區的邊緣
  const maxHeight = (above ? inside : height - inside) - MENU_GAP - MENU_EDGE;
  return { left, width: half * 2, maxHeight, ...vertical };
}

interface MenuProps {
  readonly scene: BoardScene;
  readonly place: string;
  readonly title: string;
  readonly children: ReactNode;
}

/** 跟著某一格走的選單；鏡頭移動時位置跟著更新 */
export function CellMenu({ scene, place, title, children }: MenuProps) {
  const [point, setPoint] = useState<ScreenPoint | null>(null);
  useEffect(() => {
    const follow = () => setPoint(scene.screenPoint(place));
    follow();
    return scene.onViewChange(follow);
  }, [scene, place]);

  if (!point) return null;
  return (
    <div className="popup" role="dialog" aria-label={title} style={menuStyle(point)}>
      <p>{title}</p>
      {children}
    </div>
  );
}

export function Dock({ message, children }: { message: string | null; children: ReactNode }) {
  return (
    <div className="dock" role="group" aria-label={t.game.decisions}>
      {message && <p role="status">{message}</p>}
      {children}
    </div>
  );
}
