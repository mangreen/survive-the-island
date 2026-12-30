/** 開發用：只看 Island 場景（棋盤、板塊、救援島），不玩遊戲。網址加 `?island=scene`。 */
import { useCallback, useRef, useState } from 'react';
import { createIslandGame, islandView, type IslandView } from '@sti/rules/island';
import { t } from '../i18n';
import type { Quality, RenderStats } from '../scene/boardScene';
import { ALL_CELLS, hexKey } from './board';
import { IslandStage } from './IslandStage';
import type { IslandScene } from './scene';

const text = t.island;
const QUALITIES: readonly Quality[] = ['high', 'medium', 'low'];
const QUALITY_TEXT = t.prototype.qualities;

/** 用真正的開局資料（隨種子洗牌）排出板塊，確認「規則 → 畫面」這條路是通的 */
export function openingTiles(seed: number) {
  return islandView(createIslandGame({ playerCount: 4 }, [seed, 4, 2, 6]), 0).tiles;
}

/**
 * 開發用的樣本局面：開局板塊加上各種棋子，一眼看完所有畫法
 * （同格多人、泳者、木筏載人、三種生物、火山、獲救的人）。
 */
export function sampleView(seed: number): IslandView {
  const opening = islandView(createIslandGame({ playerCount: 4 }, [seed, 4, 2, 6]), 0);
  const tiles = opening.tiles.map((tile) => tile.cell);
  const water = ALL_CELLS.map(hexKey).filter((cell) => !tiles.includes(cell));
  const at = (cells: readonly string[], index: number): string => cells[index % cells.length]!;
  const spot = (index: number) => at(water, index * 7 + 3);
  type Adventurer = IslandView['adventurers'][number];
  const adventurers: Adventurer[] = [];
  const add = (owner: number, where: Adventurer['at']) =>
    adventurers.push({ id: adventurers.length + 1, owner, number: 1, color: owner, at: where });
  [0, 0, 0, 1, 1, 2, 3].forEach((owner, i) =>
    add(owner, { kind: 'tile', cell: at(tiles, i < 3 ? 0 : i * 3) }),
  );
  [0, 1, 2].forEach((owner, i) => add(owner, { kind: 'sea', cell: spot(i < 2 ? 0 : 1) }));
  [1, 2].forEach((owner) => add(owner, { kind: 'raft', raft: 1 }));
  [0, 1, 2, 3, 0, 1].forEach((owner, i) => add(owner, { kind: 'rescued', island: i < 4 ? 0 : 1 }));
  return {
    ...opening,
    volcanoes: [at(water, 20), at(water, 41), at(water, 62)],
    rafts: [{ id: 1, cell: spot(2) }],
    creatures: [
      { id: 1, kind: 'serpent', cell: spot(3) },
      { id: 2, kind: 'shark', cell: spot(4) },
      { id: 3, kind: 'kaiju', cell: spot(5) },
      { id: 4, kind: 'kaiju', cell: spot(0) },
    ],
    adventurers,
  };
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
      next?.showView(sampleView(seed));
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
            scene.current?.showView(sampleView(next));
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
