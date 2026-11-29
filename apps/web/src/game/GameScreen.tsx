import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { PlayerId, PlayerView, Terrain } from '@sti/rules';
import { t } from '../i18n';
import { PLAYER_COLORS } from '../paper/palette';
import { Stage } from '../scene/Stage';
import type { BoardScene } from '../scene/boardScene';
import { viewLayout } from '../scene/viewLayout';
import { playerToAct, statusText, type NameOf } from './describe';
import type { Session } from './session';

const ignoreStats = () => {};

function PlayerList({ view, name }: { view: PlayerView; name: NameOf }) {
  const text = t.game;
  const acting = playerToAct(view);
  const colorsPerPlayer = view.settings.twoColors ? 2 : 1;
  return (
    <ul className="players" aria-label={text.players}>
      {view.handCounts.map((cards, player: PlayerId) => {
        const colors = Array.from(
          { length: colorsPerPlayer },
          (_, i) => player * colorsPerPlayer + i,
        );
        const mine = view.explorers.filter((e) => e.owner === player);
        const waiting = colors.reduce((sum, color) => sum + (view.unplacedCounts[color] ?? 0), 0);
        return (
          <li key={player} aria-current={acting === player ? 'true' : undefined}>
            <strong>
              {colors.map((color) => (
                <span key={color} className="swatch" style={{ background: PLAYER_COLORS[color] }} />
              ))}
              {name(player)}
            </strong>
            <span>
              {text.rescued(mine.filter((e) => e.at.kind === 'safe').length)}・{text.hand(cards)}
              {waiting > 0 && `・${text.waiting(waiting)}`}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function GameScreen({ session, onLeave }: { session: Session; onLeave: () => void }) {
  const text = t.game;
  const { view, paused, fast } = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const [scene, setScene] = useState<BoardScene | null>(null);
  const [failed, setFailed] = useState(false);
  const onError = useCallback(() => setFailed(true), []);
  const name: NameOf = (player) => text.computer(player + 1);

  // 只有盤面改變才重排棋子；暫停之類的操作不重建
  const layout = JSON.stringify(viewLayout(view));
  const shown = useRef<{ scene: BoardScene; layout: string } | null>(null);
  useEffect(() => {
    if (!scene || (shown.current?.scene === scene && shown.current.layout === layout)) return;
    scene.showLayout(viewLayout(view));
    shown.current = { scene, layout };
  }, [scene, layout, view]);

  const left = (terrain: Terrain) => view.tiles.filter((tile) => tile.terrain === terrain).length;
  const over = view.phase.kind === 'over' ? view.phase.result : null;

  return (
    <main className="game">
      <header className="top-bar">
        <h1 role="status">{statusText(view, name)}</h1>
        <p>{text.tilesLeft(left('beach'), left('forest'), left('mountain'))}</p>
      </header>

      <section className="stage">
        <Stage onScene={setScene} onStats={ignoreStats} onError={onError} />
        {failed && <p className="stage-error">{t.prototype.webglError}</p>}
        {over && (
          <div className="result">
            <h2>{text.winners(over.winners.map(name).join('、'))}</h2>
            <ol>
              {over.standings.map((s) => (
                <li key={s.player}>{text.standing(name(s.player), s.score, s.rescued)}</li>
              ))}
            </ol>
          </div>
        )}
      </section>

      <PlayerList view={view} name={name} />

      <nav className="controls">
        <button type="button" aria-pressed={paused} onClick={() => session.setPaused(!paused)}>
          {paused ? text.resume : text.pause}
        </button>
        <button type="button" aria-pressed={fast} onClick={() => session.setFast(!fast)}>
          {text.fast}
        </button>
        <button type="button" onClick={() => scene?.resetView()}>
          {text.resetView}
        </button>
        <button type="button" onClick={onLeave}>
          {text.leave}
        </button>
      </nav>
    </main>
  );
}
