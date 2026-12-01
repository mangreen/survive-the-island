/** 目的地上的步數牌：走到這一格要花幾步。只是提示，點擊照樣穿到棋盤上。 */
import { useEffect, useState } from 'react';
import type { BoardScene } from '../scene/boardScene';
import type { Target } from './choices';

/** 往鏡頭方向挪開一點（單位是格子半徑），不蓋住站在格子中央的棋子 */
const TOWARD_VIEWER = 0.5;
/** 牌子大小跟著格子在畫面上的大小走（縮放、小螢幕都一樣），限制在讀得到的範圍（CSS px） */
const SIZE = { perRadius: 1.1, min: 12, max: 20 } as const;

interface Badge {
  readonly place: Target;
  readonly steps: number;
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly onScreen: boolean;
}

function badgeAt(scene: BoardScene, place: Target, steps: number): Badge {
  const center = scene.screenPoint(place);
  const { x, y, width, height } = scene.screenPoint(place, TOWARD_VIEWER);
  const radius = Math.hypot(x - center.x, y - center.y) / TOWARD_VIEWER;
  const size = Math.round(Math.min(Math.max(radius * SIZE.perRadius, SIZE.min), SIZE.max));
  const onScreen = x >= 0 && y >= 0 && x <= width && y <= height;
  return { place, steps, x, y, size, onScreen };
}

interface Props {
  readonly scene: BoardScene;
  readonly costs: ReadonlyMap<Target, number>;
}

export function StepBadges({ scene, costs }: Props) {
  const key = JSON.stringify([...costs]);
  const [badges, setBadges] = useState<readonly Badge[]>([]);
  useEffect(() => {
    const entries = JSON.parse(key) as [Target, number][];
    const follow = () => setBadges(entries.map(([place, steps]) => badgeAt(scene, place, steps)));
    follow();
    return scene.onViewChange(follow);
  }, [scene, key]);

  return (
    // 讀螢幕的人從側欄和確認按鈕聽到步數，這裡不重複
    <div className="step-badges" aria-hidden="true">
      {badges
        .filter((b) => b.onScreen)
        .map((b) => (
          <span
            key={b.place}
            style={{
              left: b.x,
              top: b.y,
              minWidth: b.size,
              lineHeight: `${b.size - 3}px`,
              fontSize: Math.max(9, Math.round(b.size * 0.65)),
            }}
          >
            {b.steps}
          </span>
        ))}
    </div>
  );
}
