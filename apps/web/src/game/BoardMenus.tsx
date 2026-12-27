/** 浮在棋盤上的按鈕：點到的格子旁的小選單，和固定在下緣的決定按鈕。 */
import { useEffect, useState, type ReactNode } from 'react';
import { t } from '../i18n';
import type { BoardScene, ScreenPoint } from '../scene/boardScene';

const MENU_HALF_WIDTH = 140;
/** 選單和那一格之間的距離，要讓玩家看得到、也能再點一次那一格 */
const MENU_GAP = 32;
const MENU_EDGE = 6;
/** 放得下三顆按鈕所需的高度；上下都擠時改開在左右 */
const MENU_ROOM = 150;
/** 下緣留給決定按鈕的高度 */
const DOCK_ROOM = 60;

/**
 * 選單放在哪裡：格子在下半部就開在上面，反之開在下面。
 * 棋盤區很矮、上下都放不下時改開在格子左右。不超出棋盤區。
 */
export function menuStyle({ x, y, width, height }: ScreenPoint) {
  const inside = Math.min(Math.max(y, 0), height);
  const above = inside > height / 2;
  // 最多長到棋盤區的邊緣
  const room = (above ? inside : height - inside) - MENU_GAP - MENU_EDGE;
  if (room >= MENU_ROOM) {
    const half = Math.min(MENU_HALF_WIDTH, width / 2 - 4);
    const left = Math.min(Math.max(x, half + 4), width - half - 4);
    const vertical = above ? { bottom: height - inside + MENU_GAP } : { top: inside + MENU_GAP };
    return { left, width: half * 2, maxHeight: room, ...vertical };
  }

  const at = Math.min(Math.max(x, 0), width);
  const onLeft = at > width / 2;
  const free = (onLeft ? at : width - at) - MENU_GAP - MENU_EDGE;
  const menuWidth = Math.min(MENU_HALF_WIDTH * 2, free);
  // left 是選單的中線（樣式用 translateX(-50%)）
  const left = onLeft ? at - MENU_GAP - menuWidth / 2 : at + MENU_GAP + menuWidth / 2;
  const clamp = (value: number) => Math.min(Math.max(value, MENU_EDGE), height - MENU_ROOM);
  if (above) {
    const bottom = Math.max(clamp(height - inside - MENU_ROOM / 2), DOCK_ROOM);
    return { left, width: menuWidth, maxHeight: height - bottom - MENU_EDGE, bottom };
  }
  const top = clamp(inside - MENU_ROOM / 2);
  return { left, width: menuWidth, maxHeight: height - top - MENU_EDGE, top };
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

/** 下緣的卡片大約會蓋住的高度（直向手機上說明會換行） */
const CARD_COVER = 150;

interface DockProps {
  readonly scene: BoardScene | null;
  /** 不能被卡片蓋住的格子；它在棋盤下緣時卡片改放上面 */
  readonly keepClear: string | null;
  readonly message: string | null;
  readonly children: ReactNode;
}

/** 固定在棋盤邊緣的決定按鈕；有說明時說明和按鈕放在同一張卡片 */
export function Dock({ scene, keepClear, message, children }: DockProps) {
  const [covering, setCovering] = useState(false);
  useEffect(() => {
    if (!scene || !keepClear) return;
    const follow = () => {
      const { y, height } = scene.screenPoint(keepClear);
      setCovering(y > height - CARD_COVER);
    };
    follow();
    return scene.onViewChange(follow);
  }, [scene, keepClear]);

  return (
    <div
      className={keepClear && covering ? 'dock top' : 'dock'}
      role="group"
      aria-label={t.game.decisions}
    >
      {message ? (
        // 通知卡片版型：說明自己一排，按鈕集中放在下面一塊；放不下的按鈕自動換行並拉滿那一行
        <div className="dock-card">
          <p role="status">{message}</p>
          <div className="dock-actions">{children}</div>
        </div>
      ) : (
        <div className="dock-row">{children}</div>
      )}
    </div>
  );
}
