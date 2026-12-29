/** 開發用：人物編號牌畫法比較。網址加 `?tags`。 */
import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { TAG_VARIANTS } from './numberTags';
import { createTagsScene, type TagsChoice, type TagsScene } from './tagsScene';

const text = t.island.tags;

export function TagsScreen(props: { onBack: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<TagsScene | null>(null);
  const [choice, setChoice] = useState<TagsChoice>('all');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const container = host.current;
    if (!container) return;
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-label', text.stageLabel);
    container.appendChild(canvas);
    try {
      scene.current = createTagsScene(canvas, { rows: text.rows, columns: text.columns });
    } catch (error) {
      console.error(error);
      queueMicrotask(() => setFailed(true));
    }
    return () => {
      scene.current?.dispose();
      scene.current = null;
      canvas.remove();
    };
  }, []);

  const pick = (next: TagsChoice) => {
    setChoice(next);
    scene.current?.show(next);
  };

  return (
    <main className="prototype">
      <header className="top-bar">
        <h1>{t.appTitle}</h1>
        <p>{text.subtitle}</p>
      </header>
      <section className="stage">
        <div className="stage-canvas" ref={host} />
        {failed && <p className="stage-error">{t.island.webglError}</p>}
      </section>
      <nav className="controls">
        <div className="segmented" role="group" aria-label={text.all}>
          <button type="button" aria-pressed={choice === 'all'} onClick={() => pick('all')}>
            {text.all}
          </button>
          {TAG_VARIANTS.map((variant) => (
            <button
              key={variant}
              type="button"
              aria-pressed={choice === variant}
              onClick={() => pick(variant)}
            >
              {text.rows[variant].slice(0, 1)}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => scene.current?.resetView()}>
          {t.island.resetView}
        </button>
        <button type="button" onClick={props.onBack}>
          {t.island.back}
        </button>
      </nav>
    </main>
  );
}
