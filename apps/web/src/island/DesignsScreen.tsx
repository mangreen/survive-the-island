/** 開發用：怪獸與火山的造型方案比較。網址加 `?designs`。 */
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { t } from '../i18n';
import { SEA_LEVELS } from '../scene/seaStyles';
import { KAIJU_DESIGNS, kaijuDesign } from './kaiju';
import { VOLCANO_DESIGNS, volcanoDesign } from './designs';
import { createGalleryScene, type GalleryRow, type GalleryScene } from './galleryScene';

const text = t.island.designs;

/** 遊戲裡怪獸的大小（和 layout 的 KAIJU.size 一致） */
const KAIJU_SCALE = 0.85;

/** 怪獸站在不同深淺的海格：等高線圈數（0 登陸格 … 11 海中央） */
const DEPTH_RINGS = [0, 3, 6, 9, SEA_LEVELS - 1] as const;

const rows: readonly GalleryRow[] = [
  {
    label: text.kaiju,
    items: KAIJU_DESIGNS.map((design) => ({
      label: text.kaijuNames[design],
      afloat: true,
      scale: KAIJU_SCALE,
      build: ({ paper, water }) => new THREE.Mesh(kaijuDesign(design), [paper, water]),
    })),
  },
  {
    label: text.kaijuDepth,
    items: DEPTH_RINGS.map((ring, index) => ({
      label: text.depthNames[index]!,
      afloat: true,
      scale: KAIJU_SCALE,
      build: ({ paper, water }) =>
        new THREE.Mesh(kaijuDesign('paper', ring / (SEA_LEVELS - 1)), [paper, water]),
    })),
  },
  {
    label: text.volcano,
    items: VOLCANO_DESIGNS.map((design) => ({
      label: text.volcanoNames[design],
      build: ({ paper }) => new THREE.Mesh(volcanoDesign(design), paper),
    })),
  },
];

export function DesignsScreen(props: { onBack: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<GalleryScene | null>(null);
  const [choice, setChoice] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const container = host.current;
    if (!container) return;
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-label', text.stageLabel);
    container.appendChild(canvas);
    try {
      scene.current = createGalleryScene(canvas, rows);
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

  const pick = (next: number | null) => {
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
          <button type="button" aria-pressed={choice === null} onClick={() => pick(null)}>
            {text.all}
          </button>
          {rows.map((row, index) => (
            <button
              key={row.label}
              type="button"
              aria-pressed={choice === index}
              onClick={() => pick(index)}
            >
              {row.label}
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
