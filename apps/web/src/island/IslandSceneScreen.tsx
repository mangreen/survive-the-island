/** 開發用：只看 Island 場景（棋盤、板塊、救援島），不玩遊戲。網址加 `?island=scene`。 */
import { useCallback, useRef, useState } from 'react';
import { createIslandGame, islandView } from '@sti/rules/island';
import { t } from '../i18n';
import type { Quality, RenderStats } from '../scene/boardScene';
import { IslandStage } from './IslandStage';
import type { IslandScene } from './scene';

const text = t.island;
const QUALITIES: readonly Quality[] = ['high', 'medium', 'low'];
const QUALITY_TEXT = t.prototype.qualities;

/** 用真正的開局資料（隨種子洗牌）排出板塊，確認「規則 → 畫面」這條路是通的 */
export function openingTiles(seed: number) {
  return islandView(createIslandGame({ playerCount: 4 }, [seed, 4, 2, 6]), 0).tiles;
}

export function IslandSceneScreen(props: { onBack: () => void }) {
  const scene = useRef<IslandScene | null>(null);
  const [failed, setFailed] = useState(false);
  const [quality, setQuality] = useState<Quality>('high');
  const [seed, setSeed] = useState(2026);
  const [stats, setStats] = useState<RenderStats | null>(null);

  const onScene = useCallback(
    (next: IslandScene | null) => {
      scene.current = next;
      next?.showTiles(openingTiles(seed));
    },
    [seed],
  );
  const onError = useCallback(() => setFailed(true), []);

  return (
    <main className="prototype">
      <header className="top-bar">
        <h1>{t.appTitle}</h1>
        <p>{text.sceneSubtitle}</p>
      </header>
      <section className="stage">
        <IslandStage
          onScene={onScene}
          onStats={setStats}
          onError={onError}
          label={text.stageLabel}
        />
        {failed && <p className="stage-error">{text.webglError}</p>}
        {stats && (
          <dl className="live-stats">
            <div>
              <dt>FPS</dt>
              <dd>{Math.round(stats.fps)}</dd>
            </div>
            <div>
              <dt>draw calls</dt>
              <dd>{stats.drawCalls}</dd>
            </div>
          </dl>
        )}
      </section>
      <nav className="controls">
        <div className="segmented" role="group" aria-label={text.quality}>
          <span>{text.quality}</span>
          {QUALITIES.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={quality === value}
              onClick={() => {
                setQuality(value);
                scene.current?.setQuality(value);
              }}
            >
              {QUALITY_TEXT[value]}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => scene.current?.resetView()}>
          {text.resetView}
        </button>
        <button
          type="button"
          onClick={() => {
            const next = seed + 1;
            setSeed(next);
            scene.current?.showTiles(openingTiles(next));
          }}
        >
          {text.reseed}
        </button>
        <button type="button" onClick={props.onBack}>
          {text.back}
        </button>
      </nav>
    </main>
  );
}
