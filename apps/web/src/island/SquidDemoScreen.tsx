/**
 * 開發用：烏賊選目的地時，怎麼標出「到了就得停下」的格子。網址加 `?designs=squid`。
 * 局面是真的（規則引擎產生的局面＋合法走法），只有標示方式是在比較的設計。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { viewFor, type CellKey } from '@sti/rules';
import { t } from '../i18n';
import { TargetNumbers } from '../game/TargetNumbers';
import { Stage } from '../scene/Stage';
import type { BoardScene } from '../scene/boardScene';
import { NO_MARKS } from '../scene/marks';
import { viewLayout } from '../scene/viewLayout';
import { planSquid, squidState, type StopReason } from './squidDemo';

const text = t.island.squid;

/**
 * 標示方式：A 只標會停的格子；B 再把「走不到」的格子也標出來；
 * C 不加小標，直接把編號牌依原因換色，走不到的格子塗灰（使用者 01-02 22:50）
 */
type Variant = 'stops' | 'blocked' | 'colour';

/** C 的配色：鯨魚的代表色是藍，所以也試一套「鯨魚藍、船橘」 */
type Palette = 'boatBlue' | 'whaleBlue';

/** 擺法：和使用者截圖同一種情況（烏賊貼著島，旁邊有載人船與有人的陸地） */
const STATE = squidState({
  explorers: [
    [0, '-3,3'],
    [1, '-1,3'],
    [2, '1,3'],
    [3, '3,3'],
    [0, '-4,2'],
    [1, '-2,2'],
    [2, '0,2'],
    [3, '2,2'],
    [0, '4,2'],
  ],
  squid: '-2,4',
  boats: ['-3,5'],
  boatCrew: [[1, 0]],
  whales: ['1,5'],
});

interface Badge {
  readonly cell: CellKey;
  readonly x: number;
  readonly y: number;
}

/** 格子中央上方：停止標記放這裡，不蓋到左側的編號牌 */
function useBadges(scene: BoardScene | null, cells: readonly CellKey[]): readonly Badge[] {
  const key = cells.join('|');
  const [badges, setBadges] = useState<readonly Badge[]>([]);
  useEffect(() => {
    if (!scene) return;
    const list = key === '' ? [] : key.split('|');
    const follow = () =>
      setBadges(
        list.map((cell) => {
          const center = scene.screenPoint(cell);
          const probe = scene.screenPoint(cell, 0.5);
          const radius = Math.hypot(probe.x - center.x, probe.y - center.y) / 0.5;
          return { cell, x: center.x + radius * 0.55, y: center.y - radius * 0.35 };
        }),
      );
    follow();
    return scene.onViewChange(follow);
  }, [scene, key]);
  return badges;
}

export function SquidDemoScreen(props: { onBack: () => void }) {
  const plan = useMemo(() => planSquid(STATE), []);
  const [scene, setScene] = useState<BoardScene | null>(null);
  const [failed, setFailed] = useState(false);
  const [variant, setVariant] = useState<Variant>('stops');
  const [palette, setPalette] = useState<Palette>('boatBlue');
  const [asked, setAsked] = useState<CellKey | null>(null);
  const onScene = useCallback((next: BoardScene | null) => setScene(next), []);
  const onError = useCallback(() => setFailed(true), []);
  const onStats = useCallback(() => undefined, []);

  useEffect(() => {
    if (!scene) return;
    scene.showLayout(viewLayout(viewFor(STATE, 0)));
    scene.showMarks({
      ...NO_MARKS,
      targets: plan.targets,
      selected: plan.squid,
      blocked: variant === 'colour' ? [...plan.blocked.keys()] : [],
    });
  }, [scene, plan, variant]);

  const tone = useCallback(
    (cell: CellKey) =>
      variant === 'colour' ? `tone-${plan.stops.get(cell) ?? 'free'}` : undefined,
    [plan, variant],
  );

  const stopCells = useMemo(
    () => (variant === 'colour' ? [] : [...plan.stops.keys()]),
    [plan, variant],
  );
  const blockedCells = useMemo(
    () => (variant === 'blocked' ? [...plan.blocked.keys()] : []),
    [plan, variant],
  );
  const stopBadges = useBadges(scene, stopCells);
  const blockedBadges = useBadges(scene, blockedCells);

  const numberOf = (cell: CellKey) => plan.targets.indexOf(cell) + 1;
  const explain = (cell: CellKey): string => {
    const via = plan.blocked.get(cell);
    if (via === undefined) return text.pickBlocked;
    return text.blockedBecause(numberOf(via), text.reason[plan.stops.get(via)!]);
  };

  return (
    <main className={`prototype squid-demo palette-${palette}`}>
      <header className="top-bar">
        <h1>{t.appTitle}</h1>
        <p>{text.subtitle}</p>
      </header>
      <section className="stage">
        <Stage onScene={onScene} onStats={onStats} onError={onError} />
        {failed && <p className="stage-error">{t.island.webglError}</p>}
        {scene && <TargetNumbers scene={scene} targets={plan.targets} current={null} tone={tone} />}
        <div className="stop-badges">
          {stopBadges.map((badge) => (
            <span
              key={badge.cell}
              className={`stop stop-${plan.stops.get(badge.cell)}`}
              style={{ left: badge.x, top: badge.y }}
            >
              {text.stopMark}
            </span>
          ))}
          {blockedBadges.map((badge) => (
            <button
              key={badge.cell}
              type="button"
              className="blocked"
              style={{ left: badge.x, top: badge.y }}
              aria-label={explain(badge.cell)}
              onClick={() => setAsked(badge.cell)}
            >
              <span>✕</span>
            </button>
          ))}
        </div>
        <div className="squid-note" role="status">
          <p className="squid-title">{text.prompt}</p>
          <p>{text.rule}</p>
          <ul>
            {(['land', 'boat', 'whale'] as const).map((reason: StopReason) => (
              <li key={reason}>
                {variant === 'colour' ? (
                  <span className={`tone-chip tone-${reason}`}>{text.chipSample}</span>
                ) : (
                  <span className={`stop stop-${reason}`}>{text.stopMark}</span>
                )}
                {text.legend[reason]}
              </li>
            ))}
            {variant === 'colour' && (
              <li>
                <span className="grey-sample" />
                {text.legend.grey}
              </li>
            )}
            {variant === 'blocked' && (
              <li>
                <span className="blocked-sample">✕</span>
                {text.legend.blocked}
              </li>
            )}
          </ul>
          {variant === 'blocked' && (
            <p className="squid-why">{asked === null ? text.pickBlocked : explain(asked)}</p>
          )}
        </div>
      </section>
      <nav className="controls">
        <div className="segmented" role="group" aria-label={text.variantLabel}>
          <button
            type="button"
            aria-pressed={variant === 'stops'}
            onClick={() => setVariant('stops')}
          >
            {text.variants.stops}
          </button>
          <button
            type="button"
            aria-pressed={variant === 'blocked'}
            onClick={() => setVariant('blocked')}
          >
            {text.variants.blocked}
          </button>
          <button
            type="button"
            aria-pressed={variant === 'colour'}
            onClick={() => setVariant('colour')}
          >
            {text.variants.colour}
          </button>
        </div>
        {variant === 'colour' && (
          <div className="segmented" role="group" aria-label={text.paletteLabel}>
            {(['boatBlue', 'whaleBlue'] as const).map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={palette === id}
                onClick={() => setPalette(id)}
              >
                {text.palettes[id]}
              </button>
            ))}
          </div>
        )}
        <button type="button" onClick={() => scene?.resetView()}>
          {t.island.resetView}
        </button>
        <button type="button" onClick={props.onBack}>
          {t.island.back}
        </button>
      </nav>
    </main>
  );
}
