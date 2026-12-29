/**
 * 編號牌比較場景（開發用）：每種畫法一列，每列四個情境（單獨一人、同格三人、選取中、混著別人）。
 * 只共用 `paper/` 的材質與零件，不碰 Island 棋盤與規則。
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { textured } from '../paper/cut';
import {
  WATER_OPACITY,
  createGrainTexture,
  createPaperMaterial,
  createStrengthTexture,
  createSurfaceTexture,
  surfaceDetail,
} from '../paper/material';
import { PALETTE, PLAYER_COLORS } from '../paper/palette';
import { TILE_TOP, TILE_YAW, tile } from '../paper/pieces';
import { createRng } from '../paper/random';
import { createStrengthData } from '../paper/strengthMap';
import { fitCamera } from '../scene/fitCamera';
import { ALL_CELLS } from './board';
import { GROUND_SIZE, createIslandSeaTexture } from './ground';
import { TAG_VARIANTS, numberedExplorer, type TagVariant } from './numberTags';

export type TagsChoice = 'all' | TagVariant;

export interface TagsText {
  readonly rows: Readonly<Record<TagVariant, string>>;
  readonly columns: readonly [string, string, string, string];
}

export interface TagsScene {
  show(choice: TagsChoice): void;
  resetView(): void;
  dispose(): void;
}

const COLUMN_X = [-4.8, -1.6, 1.6, 4.8] as const;
const ROW_GAP = 3.3;
const MINE = PLAYER_COLORS[0];
/** 每個情境裡的人物：號碼、位置、是否選取、是否是別人的（別人的沒有牌） */
interface Piece {
  readonly n: number;
  readonly x: number;
  readonly z: number;
  readonly selected?: boolean;
  readonly color?: string;
}
const TRIO: readonly Piece[] = [
  { n: 1, x: -0.6, z: 0.2 },
  { n: 2, x: 0.6, z: 0.2 },
  { n: 3, x: 0, z: -0.5 },
];
const SCENARIOS: readonly (readonly Piece[])[] = [
  [{ n: 2, x: 0, z: 0 }],
  TRIO,
  TRIO.map((piece) => ({ ...piece, selected: piece.n === 2 })),
  [
    { n: 1, x: -0.6, z: 0.25 },
    { n: 3, x: 0.6, z: 0.25 },
    { n: 0, x: -0.3, z: -0.55, color: PLAYER_COLORS[1] },
    { n: 0, x: 0.45, z: -0.55, color: PLAYER_COLORS[4] },
  ],
];

export function createTagsScene(canvas: HTMLCanvasElement, text: TagsText): TagsScene {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PALETTE.seaDeep);
  const camera = new THREE.PerspectiveCamera(28, 1, 0.5, 600);
  scene.add(new THREE.HemisphereLight('#e4f4f4', '#6f9a9c', 1.75));
  const sun = new THREE.DirectionalLight('#ffe9c4', 2.1);
  sun.position.set(-8, 16, 10);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, {
    left: -10,
    right: 10,
    top: 10,
    bottom: -10,
    near: 1,
    far: 50,
  });
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);

  const grain = createGrainTexture();
  const surfaceTexture = createSurfaceTexture();
  const strengthTexture = createStrengthTexture(createStrengthData(ALL_CELLS, new Set()));
  const paper = createPaperMaterial(
    { vertexColors: true, map: grain },
    surfaceDetail(surfaceTexture, strengthTexture, 5),
  );
  const seaDetail = surfaceDetail(surfaceTexture, strengthTexture, 9);
  const seaTexture = createIslandSeaTexture();
  const sea = new THREE.Mesh(
    textured(new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE).rotateX(-Math.PI / 2), 'water'),
    createPaperMaterial({ map: seaTexture, transparent: true, opacity: WATER_OPACITY }, seaDetail),
  );
  sea.receiveShadow = true;
  scene.add(sea);

  const rng = createRng(11);
  const tileGeometry = tile('beach', rng);
  const labelLayer = document.createElement('div');
  labelLayer.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none';
  canvas.parentElement?.appendChild(labelLayer);
  const labels: { el: HTMLElement; at: THREE.Vector3; row: number | null }[] = [];
  const addLabel = (content: string, at: THREE.Vector3, row: number | null, className: string) => {
    const el = document.createElement('div');
    el.className = `tag-label ${className}`;
    el.textContent = content;
    labelLayer.appendChild(el);
    labels.push({ el, at, row });
  };

  const rows = TAG_VARIANTS.map((variant, index) => {
    const group = new THREE.Group();
    COLUMN_X.forEach((x, column) => {
      const spot = new THREE.Mesh(tileGeometry, paper);
      spot.position.set(x, 0, 0);
      spot.rotation.y = TILE_YAW;
      spot.castShadow = spot.receiveShadow = true;
      group.add(spot);
      for (const piece of SCENARIOS[column] ?? []) {
        const mine = piece.color === undefined;
        const figure = numberedExplorer(
          mine ? variant : null,
          piece.n,
          piece.color ?? MINE,
          paper,
          piece.selected,
        );
        figure.position.set(x + piece.x, TILE_TOP.beach, piece.z);
        group.add(figure);
      }
    });
    scene.add(group);
    addLabel(text.rows[variant], new THREE.Vector3(-5.9, 0, -1.55), index, 'row');
    return group;
  });
  text.columns.forEach((name, column) =>
    addLabel(name, new THREE.Vector3(COLUMN_X[column] ?? 0, 0, -2.1), -1, 'column'),
  );

  const controls = new OrbitControls(camera, canvas);
  controls.enableRotate = false;
  controls.screenSpacePanning = false;
  controls.zoomToCursor = true;
  controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY };
  controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };

  let choice: TagsChoice = 'all';
  let width = 1;
  let height = 1;
  const rowZ = (index: number): number =>
    choice === 'all' ? (index - (TAG_VARIANTS.length - 1) / 2) * ROW_GAP : 0;
  const visible = (index: number): boolean => choice === 'all' || TAG_VARIANTS[index] === choice;

  function layout() {
    rows.forEach((group, index) => {
      group.visible = visible(index);
      group.position.z = rowZ(index);
    });
    const first = Math.min(...rows.map((_, i) => (visible(i) ? rowZ(i) : Infinity)));
    for (const label of labels) {
      label.el.style.display =
        label.row === null || label.row === -1 || visible(label.row) ? '' : 'none';
      label.el.dataset.z = String(label.row === -1 ? first : rowZ(label.row ?? 0));
    }
  }

  function resetView() {
    camera.aspect = width / height;
    const zs = rows.flatMap((_, i) => (visible(i) ? [rowZ(i)] : []));
    const [near, far] = [Math.min(...zs) - 2.9, Math.max(...zs) + 1.4];
    const points = [-6.6, 6.6].flatMap((x) => [near, far].map((z) => new THREE.Vector3(x, 0, z)));
    const { distance, target } = fitCamera(camera, points, camera.aspect < 1 ? 62 : 54, 0.02, 0.04);
    controls.target.copy(target);
    controls.minDistance = distance * 0.25;
    controls.maxDistance = distance * 1.3;
    controls.update();
  }

  const projected = new THREE.Vector3();
  function placeLabels() {
    for (const label of labels) {
      projected.set(label.at.x, TILE_TOP.beach, Number(label.el.dataset.z ?? 0) + label.at.z);
      projected.project(camera);
      const [x, y] = [(projected.x + 1) * 0.5 * width, (1 - projected.y) * 0.5 * height];
      label.el.style.transform = `translate(${x}px, ${y}px) translate(${label.row === -1 ? '-50%' : '0'}, -100%)`;
    }
  }

  const observer = new ResizeObserver(([entry]) => {
    if (!entry) return;
    width = Math.max(1, Math.round(entry.contentRect.width));
    height = Math.max(1, Math.round(entry.contentRect.height));
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height, false);
    resetView();
  });
  observer.observe(canvas.parentElement ?? canvas);

  let frame = 0;
  function render() {
    frame = requestAnimationFrame(render);
    controls.update();
    renderer.render(scene, camera);
    placeLabels();
  }
  layout();
  frame = requestAnimationFrame(render);

  return {
    show(next) {
      choice = next;
      layout();
      resetView();
    },
    resetView,
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      labelLayer.remove();
      tileGeometry.dispose();
      sea.geometry.dispose();
      sea.material.dispose();
      seaTexture.dispose();
      paper.dispose();
      grain.dispose();
      surfaceTexture.dispose();
      strengthTexture.dispose();
      sun.shadow.map?.dispose();
      renderer.dispose();
    },
  };
}
