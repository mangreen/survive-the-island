/**
 * 還沒選棋子時（全是綠框），可選的人物、船、生物頭上顯示和按鈕同一個編號，
 * 顏色是各自的代表色（人物＝玩家色、船棕、海蛇紅、鯊魚綠、鯨魚藍）。
 * 選起來（出現黃框）之後就收掉，避免棋盤上數字太多。
 */
import { useEffect, useState } from 'react';
import type { BoardScene } from '../scene/boardScene';

/** 往鏡頭方向挪開一點（單位是格子半徑），拿來估格子在畫面上的大小 */
const PROBE = 0.5;
const SIZE = { perRadius: 1.2, min: 14, max: 22 } as const;

export interface Numbered {
  readonly key: string;
  readonly cell: string;
  readonly number: number;
  readonly color: string;
  /** 人物的編號框線是白色，船和生物是深色 */
  readonly person: boolean;
}

interface Badge extends Numbered {
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly onScreen: boolean;
}

/** 同一格有好幾個可選的，編號牌左右排開 */
function place(scene: BoardScene, list: readonly Numbered[]): Badge[] {
  const byCell = new Map<string, Numbered[]>();
  for (const item of list) byCell.set(item.cell, [...(byCell.get(item.cell) ?? []), item]);
  return [...byCell].flatMap(([cell, group]) => {
    const center = scene.screenPoint(cell);
    const probe = scene.screenPoint(cell, PROBE);
    const radius = Math.hypot(probe.x - center.x, probe.y - center.y) / PROBE;
    const size = Math.round(Math.min(Math.max(radius * SIZE.perRadius, SIZE.min), SIZE.max));
    return group.map((item, i) => {
      const x = center.x + (i - (group.length - 1) / 2) * (size + 2);
      // 站在格子中央的棋子有高度，編號牌放在它的頭上
      const y = center.y - radius * 1.1;
      return {
        ...item,
        x,
        y,
        size,
        onScreen: x >= 0 && y >= 0 && x <= center.width && y <= center.height,
      };
    });
  });
}

export function SubjectNumbers({
  scene,
  subjects,
}: {
  readonly scene: BoardScene;
  readonly subjects: readonly Numbered[];
}) {
  const key = JSON.stringify(subjects);
  const [badges, setBadges] = useState<readonly Badge[]>([]);
  useEffect(() => {
    const list = JSON.parse(key) as Numbered[];
    const follow = () => setBadges(place(scene, list));
    follow();
    return scene.onViewChange(follow);
  }, [scene, key]);

  return (
    <div className="subject-numbers" aria-hidden="true">
      {badges
        .filter((b) => b.onScreen)
        .map((b) => (
          <span
            key={b.key}
            className={b.person ? 'person' : undefined}
            style={{
              left: b.x,
              top: b.y,
              minWidth: b.size,
              color: b.color,
              lineHeight: `${b.size}px`,
              fontSize: Math.round(b.size * 0.9),
            }}
          >
            {b.number}
          </span>
        ))}
    </div>
  );
}
