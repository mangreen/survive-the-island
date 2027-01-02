/** 開發用：怪獸（12 格水深＋可調水紋圈、外觀開關）與火山的造型比較。網址加 `?designs`。 */
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { t } from '../i18n';
import { SKIN_PATTERNS, type SkinPattern } from '../paper/skins';
import { SEA_LEVELS } from '../scene/seaStyles';
import { VOLCANO_DESIGNS, volcanoDesign } from './designs';
import {
  createGalleryScene,
  type GalleryItem,
  type GalleryMaterials,
  type GalleryRow,
  type GalleryScene,
} from './galleryScene';
import { SCALE_RANGE, TONES, PLAIN_LOOK, type KaijuLook } from './kaijuLook';
import { levelWaterline } from './kaijuPaper';
import {
  KAIJU_SEA,
  fitAt,
  kaijuBody,
  bodyGeometries,
  measureFit,
  ringGeometry,
  seaTable,
  type KaijuBody,
  type SeaFit,
} from './kaijuSea';

const text = t.island.designs;
const tuner = text.tuner;

/** 遊戲裡怪獸的大小（和 layout 的 KAIJU.size 一致） */
const KAIJU_SCALE = 0.85;
const PER_ROW = SEA_LEVELS / 2;
const LEVELS = Array.from({ length: SEA_LEVELS }, (_, i) => i);

const RANGE = {
  rx: [0.3, 1.8],
  rz: [0.15, 1.2],
  kx: [-0.8, 0.8],
  kz: [-0.8, 0.8],
} as const;
type Field = keyof typeof RANGE;
/** 8 個方向，每個 45° */
const HEADINGS = 8;
const yawOf = (heading: number) => (heading * 2 * Math.PI) / HEADINGS;
const FIELDS = Object.keys(RANGE) as Field[];

const round = (value: number) => Math.round(value * 100) / 100;
const clamp = (field: Field, value: number) =>
  Math.min(RANGE[field][1], Math.max(RANGE[field][0], value));

interface Live {
  fits: SeaFit[];
  selected: number;
  look: KaijuLook;
  /** 朝向 0～7：每一格 45°（0 朝右，逆時針） */
  heading: number;
}

export function DesignsScreen(props: { onBack: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<GalleryScene | null>(null);
  const [view, setView] = useState<'all' | 'kaiju' | 'volcano' | 'one'>('all');
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(() => window.innerWidth >= 900);
  const [copied, setCopied] = useState(false);
  const [linked, setLinked] = useState(false);
  const [live, setLive] = useState<Live>(() => ({
    fits: KAIJU_SEA.map((fit) => ({ ...fit })),
    selected: 0,
    look: PLAIN_LOOK,
    heading: 0,
  }));
  /** 畫廊的物件從這裡讀最新的參數（React state 更新是非同步的） */
  const state = useRef<Live>(live);
  const bodies = useRef(new Map<string, KaijuBody>());

  useEffect(() => {
    const container = host.current;
    if (!container) return;
    const cache = bodies.current;
    /** 同一圈的身體只做一次（外觀選項只換材質，不用重建） */
    const bodyOf = (level: number, heading: number): KaijuBody => {
      const key = `${level}:${heading}`;
      let body = cache.get(key);
      if (!body) {
        body = kaijuBody(level, yawOf(heading));
        cache.set(key, body);
      }
      return body;
    };

    /** 朝右用使用者調的圈；其他方向用量測的（調整面板只影響朝右） */
    const ringFit = (level: number, heading: number, body: KaijuBody): SeaFit =>
      fitAt(level, yawOf(heading), body, state.current.fits);

    const fill = (group: THREE.Group, level: number, materials: GalleryMaterials) => {
      for (const child of [...group.children]) {
        if (child.userData.ring) (child as THREE.Mesh).geometry.dispose();
        group.remove(child);
      }
      const { heading } = state.current;
      const body = bodyOf(level, heading);
      group.add(
        new THREE.Mesh(body.paper, materials.paper),
        new THREE.Mesh(body.body, materials.body),
        new THREE.Mesh(body.belly, materials.belly),
      );
      const ring = new THREE.Mesh(ringGeometry(ringFit(level, heading, body)), materials.water);
      ring.userData.ring = true;
      group.add(ring);
    };

    const kaijuItem = (level: number): GalleryItem => ({
      label: `${text.ringName(level)}${text.ringHint[level] ? `：${text.ringHint[level]}` : ''}`,
      caption: () => tuner.caption(levelWaterline(level), state.current.fits[level]!),
      active: () => state.current.selected === level,
      afloat: true,
      scale: KAIJU_SCALE,
      build: (materials) => {
        const group = new THREE.Group();
        fill(group, level, materials);
        return group;
      },
      update: (object, materials) => fill(object as THREE.Group, level, materials),
    });

    const rows: readonly GalleryRow[] = [
      {
        label: text.kaijuRowShallow,
        items: LEVELS.slice(0, PER_ROW).map(kaijuItem),
      },
      {
        label: text.kaijuRowDeep,
        items: LEVELS.slice(PER_ROW).map(kaijuItem),
      },
      {
        label: text.volcano,
        items: VOLCANO_DESIGNS.map((design) => ({
          label: text.volcanoNames[design],
          build: ({ paper }) => new THREE.Mesh(volcanoDesign(design), paper),
        })),
      },
    ];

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
      for (const body of cache.values())
        for (const geometry of bodyGeometries(body)) geometry.dispose();
      cache.clear();
      canvas.remove();
    };
  }, []);

  /** 改參數：先更新畫廊讀的最新值，再刷新畫面 */
  const commit = (next: Live) => {
    state.current = next;
    setLive(next);
    setCopied(false);
    scene.current?.refresh();
  };

  const pickView = (next: 'all' | 'kaiju' | 'volcano') => {
    setView(next);
    scene.current?.show(next === 'all' ? null : next === 'kaiju' ? [0, 1] : [2]);
  };

  const pickLevel = (level: number) => {
    commit({ ...state.current, selected: level });
    setView('one');
    scene.current?.focus(Math.floor(level / PER_ROW), level % PER_ROW);
  };

  const setField = (field: Field, value: number) => {
    const { fits, selected } = state.current;
    const delta = value - fits[selected]![field];
    const next = fits.map((fit, level) => {
      if (level === selected) return { ...fit, [field]: clamp(field, value) };
      return linked ? { ...fit, [field]: clamp(field, fit[field] + delta) } : fit;
    });
    commit({ ...state.current, fits: next });
  };

  const turn = (direction: number) => commit({ ...state.current, heading: direction });

  const setLook = (look: KaijuLook) => {
    scene.current?.setLook(look);
    commit({ ...state.current, look });
  };

  const measure = (levels: readonly number[]) => {
    const next = state.current.fits.map((fit, level) => {
      if (!levels.includes(level)) return fit;
      const measured = measureFit(bodyGeometries(kaijuBody(level)));
      return {
        rx: round(measured.rx),
        rz: round(measured.rz),
        kx: round(measured.kx),
        kz: round(measured.kz),
      };
    });
    commit({ ...state.current, fits: next });
  };

  const restore = (levels: readonly number[]) => {
    const next = state.current.fits.map((fit, level) =>
      levels.includes(level) ? { ...KAIJU_SEA[level]! } : fit,
    );
    commit({ ...state.current, fits: next });
  };

  const lookOption = <K extends keyof KaijuLook>(key: K, value: KaijuLook[K], label: string) => (
    <button
      key={String(value)}
      type="button"
      aria-pressed={live.look[key] === value}
      onClick={() => setLook({ ...state.current.look, [key]: value })}
    >
      {label}
    </button>
  );

  const table = `${seaTable(live.fits)}\n// 外觀：亮邊 ${tuner.rimOptions[live.look.rim]}、皮膚 ${tuner.skinOptions[live.look.pattern ?? 'none']}、膚色 ${tuner.toneOptions[live.look.tone]}`;
  const copy = () => {
    navigator.clipboard
      ?.writeText(table)
      .then(() => setCopied(true))
      .catch(() => setCopied(false));
  };
  const selectedFit = live.fits[live.selected]!;

  return (
    <main className="prototype">
      <header className="top-bar">
        <h1>{t.appTitle}</h1>
        <p>{text.subtitle}</p>
      </header>
      <section className={open ? 'stage tuner-open' : 'stage'}>
        <div className="stage-canvas" ref={host} />
        {failed && <p className="stage-error">{t.island.webglError}</p>}
        <details className="tuner" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
          <summary>{tuner.title}</summary>
          <fieldset>
            <legend>{tuner.look}</legend>
            <div className="tuner-row">
              <span>{tuner.rim}</span>
              {tuner.rimOptions.map((label, rim) => lookOption('rim', rim as 0 | 1 | 2, label))}
            </div>
            <div className="tuner-row">
              <span>{tuner.skin}</span>
              {lookOption('pattern', null, tuner.skinOptions.none)}
              {SKIN_PATTERNS.map((pattern: SkinPattern) =>
                lookOption('pattern', pattern, tuner.skinOptions[pattern]),
              )}
            </div>
            <label className="tuner-slider">
              <span>
                {tuner.scale}
                <output>{live.look.scale.toFixed(1)}</output>
              </span>
              <input
                type="range"
                min={SCALE_RANGE[0]}
                max={SCALE_RANGE[1]}
                step={0.1}
                value={live.look.scale}
                onChange={(e) => setLook({ ...state.current.look, scale: Number(e.target.value) })}
              />
            </label>
            <div className="tuner-row">
              <span>{tuner.tone}</span>
              {TONES.map((tone) => lookOption('tone', tone, tuner.toneOptions[tone]))}
            </div>
          </fieldset>
          <fieldset>
            <legend>{tuner.heading}</legend>
            <div className="tuner-row">
              {tuner.headings.map((label, direction) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={live.heading === direction}
                  onClick={() => turn(direction)}
                >
                  {label}
                </button>
              ))}
              <button type="button" onClick={() => turn((live.heading + 1) % HEADINGS)}>
                {tuner.turnNext}
              </button>
            </div>
          </fieldset>
          <fieldset>
            <legend>{tuner.cells}</legend>
            <div className="tuner-row tuner-cells">
              {LEVELS.map((level) => (
                <button
                  key={level}
                  type="button"
                  aria-pressed={live.selected === level && view === 'one'}
                  aria-label={text.ringName(level)}
                  onClick={() => pickLevel(level)}
                >
                  {level}
                </button>
              ))}
            </div>
            {FIELDS.map((field) => (
              <label key={field} className="tuner-slider">
                <span>
                  {tuner.sliders[field]}
                  <output>{selectedFit[field].toFixed(2)}</output>
                </span>
                <input
                  type="range"
                  min={RANGE[field][0]}
                  max={RANGE[field][1]}
                  step={0.01}
                  value={selectedFit[field]}
                  onChange={(e) => setField(field, Number(e.target.value))}
                />
              </label>
            ))}
            <label className="tuner-check">
              <input
                type="checkbox"
                checked={linked}
                onChange={(e) => setLinked(e.target.checked)}
              />
              {tuner.linked}
            </label>
            <div className="tuner-row">
              <button type="button" onClick={() => restore([live.selected])}>
                {tuner.restore}
              </button>
              <button type="button" onClick={() => restore(LEVELS)}>
                {tuner.restoreAll}
              </button>
              <button type="button" onClick={() => measure([live.selected])}>
                {tuner.measure}
              </button>
              <button type="button" onClick={() => measure(LEVELS)}>
                {tuner.measureAll}
              </button>
            </div>
          </fieldset>
          <fieldset>
            <legend>{tuner.table}</legend>
            <textarea readOnly value={table} rows={8} aria-label={tuner.table} />
            <button type="button" onClick={copy}>
              {copied ? tuner.copied : tuner.copy}
            </button>
          </fieldset>
        </details>
      </section>
      <nav className="controls">
        <div className="segmented" role="group" aria-label={text.all}>
          <button type="button" aria-pressed={view === 'all'} onClick={() => pickView('all')}>
            {text.all}
          </button>
          <button type="button" aria-pressed={view === 'kaiju'} onClick={() => pickView('kaiju')}>
            {text.kaijuAll}
          </button>
          <button
            type="button"
            aria-pressed={view === 'volcano'}
            onClick={() => pickView('volcano')}
          >
            {text.volcano}
          </button>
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
