/**
 * 造型比較場景（開發用）：每一列是一組方案，每個方案放在海上並標名字。
 * 只共用 `paper/` 的材質，不碰 Island 棋盤與規則。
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
  createWaterMaterial,
  surfaceDetail,
} from '../paper/material';
import { PALETTE } from '../paper/palette';
import { createStrengthData } from '../paper/strengthMap';
import { fitCamera } from '../scene/fitCamera';
import { SEA_PIECE_Y } from '../scene/layout';
import { ALL_CELLS } from './board';
import { GROUND_SIZE, createIslandSeaTexture } from './ground';

export interface GalleryItem {
  readonly label: string;
  /** 產生放在原點的物件；材質陣列 [紙, 水] 給有水紋圈的幾何用 */
  build(materials: { paper: THREE.Material; water: THREE.Material }): THREE.Object3D;
  /** 是海上的棋子（放在海面高度、稍微轉個角度看側面）；火山自己有岩座，放在 0 */
  readonly afloat?: boolean;
  /** 放大倍數（遊戲裡怪獸比其他生物大） */
  readonly scale?: number;
}
export interface GalleryRow {
  readonly label: string;
  readonly items: readonly GalleryItem[];
}
export interface GalleryScene {
  /** null 是全部並排 */
  show(row: number | null): void;
  resetView(): void;
  dispose(): void;
}

const COLUMN_GAP = 3.4;
const ROW_GAP = 3.6;

export function createGalleryScene(
  canvas: HTMLCanvasElement,
  rows: readonly GalleryRow[],
): GalleryScene {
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
    left: -12,
    right: 12,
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
  const landDetail = surfaceDetail(surfaceTexture, strengthTexture, 5);
  const paper = createPaperMaterial({ vertexColors: true, map: grain }, landDetail);
  const water = createWaterMaterial(grain, landDetail);
  const seaTexture = createIslandSeaTexture();
  const sea = new THREE.Mesh(
    textured(new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE).rotateX(-Math.PI / 2), 'water'),
    createPaperMaterial(
      { map: seaTexture, transparent: true, opacity: WATER_OPACITY },
      surfaceDetail(surfaceTexture, strengthTexture, 9),
    ),
  );
  sea.receiveShadow = true;
  scene.add(sea);

  const labelLayer = document.createElement('div');
  labelLayer.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none';
  canvas.parentElement?.appendChild(labelLayer);
  const labels: { el: HTMLElement; world: THREE.Vector3; row: number }[] = [];
  const addLabel = (text: string, world: THREE.Vector3, row: number, className: string) => {
    const el = document.createElement('div');
    el.className = `tag-label ${className}`;
    el.textContent = text;
    labelLayer.appendChild(el);
    labels.push({ el, world, row });
  };

  const meshes: THREE.Mesh[] = [];
  const groups = rows.map((row, rowIndex) => {
    const group = new THREE.Group();
    row.items.forEach((item, column) => {
      const x = (column - (row.items.length - 1) / 2) * COLUMN_GAP;
      const object = item.build({ paper, water });
      object.position.set(x, item.afloat ? SEA_PIECE_Y : 0, 0);
      if (item.afloat) object.rotation.y = -0.25;
      object.scale.setScalar(item.scale ?? 1);
      object.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.castShadow = child.receiveShadow = true;
          meshes.push(child);
        }
      });
      group.add(object);
      addLabel(item.label, new THREE.Vector3(x, 0, 1.55), rowIndex, 'column');
    });
    scene.add(group);
    return group;
  });

  const controls = new OrbitControls(camera, canvas);
  controls.enableRotate = false;
  controls.screenSpacePanning = false;
  controls.zoomToCursor = true;
  controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY };
  controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };

  let choice: number | null = null;
  let width = 1;
  let height = 1;
  const visible = (index: number) => choice === null || choice === index;
  const rowZ = (index: number) => (choice === null ? (index - (rows.length - 1) / 2) * ROW_GAP : 0);
  const widest = Math.max(...rows.map((row) => row.items.length));

  function layout() {
    groups.forEach((group, index) => {
      group.visible = visible(index);
      group.position.z = rowZ(index);
    });
    for (const label of labels) label.el.style.display = visible(label.row) ? '' : 'none';
  }

  function resetView() {
    camera.aspect = width / height;
    const zs = groups.flatMap((_, i) => (visible(i) ? [rowZ(i)] : []));
    const half = (widest * COLUMN_GAP) / 2 + 0.3;
    const points = [-half, half].flatMap((x) =>
      [Math.min(...zs) - 1.8, Math.max(...zs) + 2.4].map((z) => new THREE.Vector3(x, 0, z)),
    );
    const { distance, target } = fitCamera(camera, points, camera.aspect < 1 ? 62 : 54, 0.02, 0.04);
    controls.target.copy(target);
    controls.minDistance = distance * 0.25;
    controls.maxDistance = distance * 1.3;
    controls.update();
  }

  const projected = new THREE.Vector3();
  function placeLabels() {
    for (const label of labels) {
      projected.set(label.world.x, 0, label.world.z + rowZ(label.row)).project(camera);
      const [x, y] = [(projected.x + 1) * 0.5 * width, (1 - projected.y) * 0.5 * height];
      label.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, 0)`;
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
      for (const mesh of meshes) mesh.geometry.dispose();
      sea.geometry.dispose();
      sea.material.dispose();
      seaTexture.dispose();
      paper.dispose();
      water.dispose();
      grain.dispose();
      surfaceTexture.dispose();
      strengthTexture.dispose();
      sun.shadow.map?.dispose();
      renderer.dispose();
    },
  };
}
