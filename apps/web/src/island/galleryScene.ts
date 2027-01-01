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
import { SKIN_KINDS, createSkinTextures, applySkin, type SkinKind } from '../paper/skins';
import { PALETTE } from '../paper/palette';
import { createStrengthData } from '../paper/strengthMap';
import { fitCamera } from '../scene/fitCamera';
import { SEA_PIECE_Y } from '../scene/layout';
import { ALL_CELLS } from './board';
import { GROUND_SIZE, createIslandSeaTexture } from './ground';

export interface GalleryMaterials {
  readonly paper: THREE.Material;
  readonly water: THREE.Material;
  /** 怪獸皮膚：貼紋理的紙（用 setSkin 換貼圖） */
  readonly skin: THREE.Material;
}
export interface GalleryItem {
  readonly label: string;
  /** 標題下面的小字（參數）；refresh() 時重新讀 */
  readonly caption?: () => string;
  /** 目前被選來調整（標籤打亮） */
  readonly active?: () => boolean;
  /** 產生放在原點的物件；材質陣列 [紙, 水] 給有水紋圈的幾何用 */
  build(materials: GalleryMaterials): THREE.Object3D;
  /** refresh() 時更新物件（參數變了）；物件本身不重建 */
  update?(object: THREE.Object3D, materials: GalleryMaterials): void;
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
  /** null 是全部並排；給一串列號就只並排那幾列 */
  show(rows: readonly number[] | null): void;
  /** 只看某一列，並把鏡頭拉近到其中一個 */
  focus(row: number, column: number): void;
  /** 參數變了：更新每個物件與標籤 */
  refresh(): void;
  /** 換怪獸皮膚的貼圖 */
  setSkin(kind: SkinKind): void;
  resetView(): void;
  dispose(): void;
}

const COLUMN_GAP = 3.4;
const ROW_GAP = 4.4;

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
  const skinTextures = Object.fromEntries(
    SKIN_KINDS.map((kind) => [kind, createSkinTextures(kind)]),
  ) as Record<SkinKind, ReturnType<typeof createSkinTextures>>;
  const skin = createPaperMaterial({ vertexColors: true, bumpScale: 3 }, landDetail);
  applySkin(skin, SKIN_KINDS[0], skinTextures[SKIN_KINDS[0]]);
  const materials: GalleryMaterials = { paper, water, skin };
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
  const addLabel = (world: THREE.Vector3, row: number, className: string) => {
    const el = document.createElement('div');
    el.className = `tag-label ${className}`;
    el.style.whiteSpace = 'pre';
    labelLayer.appendChild(el);
    labels.push({ el, world, row });
    return el;
  };

  const meshes = new Set<THREE.Mesh>();
  const track = (object: THREE.Object3D) =>
    object.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = child.receiveShadow = true;
        meshes.add(child);
      }
    });
  const objects: THREE.Object3D[][] = [];
  const captions: { el: HTMLElement; item: GalleryItem }[] = [];
  const groups = rows.map((row, rowIndex) => {
    const group = new THREE.Group();
    objects.push([]);
    row.items.forEach((item, column) => {
      const x = (column - (row.items.length - 1) / 2) * COLUMN_GAP;
      const object = item.build(materials);
      object.position.set(x, item.afloat ? SEA_PIECE_Y : 0, 0);
      if (item.afloat) object.rotation.y = -0.25;
      object.scale.setScalar(item.scale ?? 1);
      track(object);
      group.add(object);
      objects[rowIndex]!.push(object);
      const el = addLabel(new THREE.Vector3(x, 0, 1.55), rowIndex, 'column');
      captions.push({ el, item });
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

  let choice: readonly number[] | null = null;
  let focused: { row: number; column: number } | null = null;
  let width = 1;
  let height = 1;
  const visible = (index: number) => choice === null || choice.includes(index);
  const shown = () => rows.map((_, index) => index).filter(visible);
  const rowZ = (index: number) => (shown().indexOf(index) - (shown().length - 1) / 2) * ROW_GAP;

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
    const count = Math.max(...shown().map((i) => rows[i]!.items.length));
    let half = (count * COLUMN_GAP) / 2 + 0.3;
    let centre = 0;
    let [near, far] = [Math.min(...zs) - 1.8, Math.max(...zs) + 2.4];
    if (focused) {
      // 拉近到單一隻：左右各留一格半，前後看得到水紋圈與標籤
      const { row, column } = focused;
      centre = (column - (rows[row]!.items.length - 1) / 2) * COLUMN_GAP;
      half = 1.7;
      [near, far] = [rowZ(row) - 1.3, rowZ(row) + 2.2];
    }
    // fitCamera 假設內容左右對稱於 x = 0：先以 0 為中心算，再把鏡頭整個平移到 centre
    const points = [-half, half].flatMap((x) => [near, far].map((z) => new THREE.Vector3(x, 0, z)));
    // 怪獸站得高：把頭頂也算進畫面（放大 0.85 倍的怪獸約 1.5 高）
    if (focused)
      points.push(
        new THREE.Vector3(-half, 2.3, rowZ(focused.row)),
        new THREE.Vector3(half, 2.3, rowZ(focused.row)),
      );
    const { distance, target } = fitCamera(camera, points, camera.aspect < 1 ? 62 : 54, 0.02, 0.04);
    camera.position.x += centre;
    controls.target.copy(target);
    controls.target.x += centre;
    controls.minDistance = distance * 0.25;
    controls.maxDistance = distance * 1.3;
    controls.update();
  }

  const projected = new THREE.Vector3();
  function updateLabels() {
    for (const { el, item } of captions) {
      const caption = item.caption?.();
      el.textContent = caption ? `${item.label}\n${caption}` : item.label;
      el.classList.toggle('active', item.active?.() ?? false);
    }
  }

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
  updateLabels();
  frame = requestAnimationFrame(render);

  return {
    show(next) {
      choice = next;
      focused = null;
      layout();
      resetView();
    },
    focus(row, column) {
      choice = [row];
      focused = { row, column };
      layout();
      resetView();
    },
    refresh() {
      rows.forEach((row, rowIndex) =>
        row.items.forEach((item, column) => {
          const object = objects[rowIndex]![column]!;
          item.update?.(object, materials);
          track(object);
        }),
      );
      updateLabels();
    },
    setSkin(kind) {
      applySkin(skin, kind, skinTextures[kind]);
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
      skin.dispose();
      for (const textures of Object.values(skinTextures)) {
        textures.color.dispose();
        textures.bump.dispose();
      }
      grain.dispose();
      surfaceTexture.dispose();
      strengthTexture.dispose();
      sun.shadow.map?.dispose();
      renderer.dispose();
    },
  };
}
