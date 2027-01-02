/**
 * 可選目標的編號：和側欄「目標 n／N」同一個號碼，小螢幕看到編號就能在側欄直接跳過去。
 * 綠底（和可選框線同色）放在格子左側，步數牌（白底）在格子中央偏下，兩個不會混在一起。
 */
import { useEffect, useState } from 'react';
import type { BoardScene } from '../scene/boardScene';
import type { Target } from './choices';

/** 往鏡頭方向挪開一點（單位是格子半徑），拿來估格子在畫面上的大小 */
const PROBE = 0.5;
/** 編號牌大小跟著格子走，限制在讀得到的範圍（CSS px） */
const SIZE = { perRadius: 1, min: 12, max: 18 } as const;

interface Badge {
  readonly place: Target;
  readonly number: number;
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly onScreen: boolean;
}

function badgeAt(scene: BoardScene, place: Target, number: number): Badge {
  const center = scene.screenPoint(place);
  const probe = scene.screenPoint(place, PROBE);
  const radius = Math.hypot(probe.x - center.x, probe.y - center.y) / PROBE;
  const size = Math.round(Math.min(Math.max(radius * SIZE.perRadius, SIZE.min), SIZE.max));
  // 平頂六角格：左邊的尖角附近最空，不會壓到中央的棋子，也離上下鄰格的步數牌最遠。
  // 鏡頭斜看，格子橫向比縱向大一點（約 1.15 倍）
  const x = center.x - radius * 1.15 * 0.62;
  const y = center.y - radius * 0.1;
  const onScreen = x >= 0 && y >= 0 && x <= center.width && y <= center.height;
  return { place, number, x, y, size, onScreen };
}

interface Props {
  readonly scene: BoardScene;
  readonly targets: readonly Target[];
  /** 已經選起來的目標，編號牌反白 */
  readonly current: Target | null;
  /** 編號牌的底色類別（例如「到了就得停下」的原因）；沒給的維持綠色 */
  readonly tone?: (place: Target) => string | undefined;
}

export function TargetNumbers({ scene, targets, current, tone }: Props) {
  const key = JSON.stringify(targets);
  const [badges, setBadges] = useState<readonly Badge[]>([]);
  useEffect(() => {
    const places = JSON.parse(key) as Target[];
    const follow = () => setBadges(places.map((place, i) => badgeAt(scene, place, i + 1)));
    follow();
    return scene.onViewChange(follow);
  }, [scene, key]);

  return (
    // 讀螢幕的人用側欄的目標切換，這裡不重複
    <div className="target-numbers" aria-hidden="true">
      {badges
        .filter((b) => b.onScreen)
        .map((b) => (
          <span
            key={b.place}
            className={
              [b.place === current ? 'current' : '', tone?.(b.place) ?? '']
                .filter(Boolean)
                .join(' ') || undefined
            }
            style={{
              left: b.x,
              top: b.y,
              minWidth: b.size,
              lineHeight: `${b.size - 3}px`,
              fontSize: Math.max(9, Math.round(b.size * 0.65)),
            }}
          >
            {b.number}
          </span>
        ))}
    </div>
  );
}
