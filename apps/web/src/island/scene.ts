/**
 * Island 2024 的 3D 場景（M9-9a 骨架）：底紙海面、149 格棋盤、40 片島嶼板塊（依地形）、四座救援島、鏡頭。
 * 棋子（冒險者、筏、生物、火山、營火）由 `showView` 依局面擺放（M9-9b）。和 Atlantis 的 `boardScene` 分開寫，只共用 `paper/` 的材質與零件。
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { IslandTerrain, IslandView } from '@sti/rules/island';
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
import { PALETTE, PLAYER_COLORS } from '../paper/palette';
import { TILE_YAW, boat, explorerForms, flame, tile } from '../paper/pieces';
import { createRng } from '../paper/random';
import { serpent, shark } from '../paper/seaBodies';
import { createStrengthData } from '../paper/strengthMap';
import { QUALITY, type Quality, type RenderInfo, type RenderStats } from '../scene/boardScene';
import { fitCamera } from '../scene/fitCamera';
import { summarizeFrames } from '../scene/frameStats';
import { jitter } from '../scene/layout';
import { createTapTracker } from '../scene/tap';
import { ALL_CELLS, boardPoints, cellAtPoint, toWorld } from './board';
import { GROUND_SIZE, createIslandSeaTexture } from './ground';
import { rescueIslands } from './isles';
import { arrangeIsland, type IslandPiece } from './layout';
import { createKaijuMaterials } from './kaijuMaterials';
import { KAIJU_LOOK, VOLCANO_VARIANTS, kaiju, volcano } from './pieces';

export interface IslandScene {
  setQuality(quality: Quality): void;
  /** 依目前局面擺放島嶼板塊（只有地形；沉掉的格子不在清單裡） */
  showTiles(tiles: readonly { readonly cell: string; readonly terrain: IslandTerrain }[]): void;
  /** 依目前局面擺放板塊與所有棋子（人物、木筏、生物、火山、營火） */
  showView(view: IslandView): void;
  /** 點到格子（含救援島的格子）時通知；拖曳與縮放不算 */
  onTap(handler: ((cell: string) => void) | null): void;
  /** 鏡頭回到把整個棋盤框進畫面的位置 */
  resetView(): void;
  /** 畫面下方要空出來放按鈕的高度（CSS px） */
  setBottomReserve(pixels: number): void;
  info(): RenderInfo;
  dispose(): void;
}

const UP = new THREE.Vector3(0, 1, 0);
/** 點擊位置換算成格子時用的高度，約是板塊表面 */
const TAP_PLANE = new THREE.Plane(UP, -0.2);
const TERRAINS: readonly IslandTerrain[] = ['beach', 'forest', 'mountain'];
export function createIslandScene(
  canvas: HTMLCanvasElement,
  onStats: (stats: RenderStats) => void,
): IslandScene {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.info.autoReset = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PALETTE.seaDeep);
  const camera = new THREE.PerspectiveCamera(28, 1, 0.5, 600);

  scene.add(new THREE.HemisphereLight('#e4f4f4', '#6f9a9c', 1.75));
  const sun = new THREE.DirectionalLight('#ffe9c4', 2.1);
  sun.position.set(-16, 22, 9);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, {
    left: -18,
    right: 18,
    top: 16,
    bottom: -16,
    near: 1,
    far: 70,
  });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);

  const grain = createGrainTexture();
  const surfaceTexture = createSurfaceTexture();
  const strengthData = createStrengthData(ALL_CELLS, new Set());
  const strengthTexture = createStrengthTexture(strengthData);
  const landDetail = surfaceDetail(surfaceTexture, strengthTexture, 5);
  const seaDetail = surfaceDetail(surfaceTexture, strengthTexture, 9);
  const paper = createPaperMaterial({ vertexColors: true, map: grain }, landDetail);
  const water = createWaterMaterial(grain, landDetail);
  const kaijuMaterials = createKaijuMaterials(grain, landDetail, sun.position);
  kaijuMaterials.apply(KAIJU_LOOK);

  const seaTexture = createIslandSeaTexture();
  const seaPlane = new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE).rotateX(-Math.PI / 2);
  const sea = new THREE.Mesh(
    textured(seaPlane, 'water'),
    createPaperMaterial({ map: seaTexture, transparent: true, opacity: WATER_OPACITY }, seaDetail),
  );
  sea.receiveShadow = true;
  sea.renderOrder = -10;
  const isles = new THREE.Mesh(rescueIslands(), paper);
  isles.castShadow = isles.receiveShadow = true;
  scene.add(sea, isles);

  const rng = createRng(7);
  // 每種地形剪幾個版本，用 instancing 畫，draw call 不隨板塊數增加
  const tileVariants = new Map(
    TERRAINS.map((terrain) => [terrain, Array.from({ length: 4 }, () => tile(terrain, rng))]),
  );
  const pieces = new THREE.Group();
  scene.add(pieces);

  function showTiles(tiles: readonly { readonly cell: string; readonly terrain: IslandTerrain }[]) {
    for (const child of pieces.children) (child as THREE.InstancedMesh).dispose();
    pieces.clear();
    const batches = new Map<THREE.BufferGeometry, THREE.Matrix4[]>();
    for (const { cell, terrain } of tiles) {
      const [c, r] = cell.split(',').map(Number) as [number, number];
      const variants = tileVariants.get(terrain)!;
      // 版本由格子決定，別的板塊沉掉時這片不會換樣子
      const geometry = variants[Math.floor(jitter(`tile ${cell}`) * variants.length)]!;
      const { x, z } = toWorld({ c, r });
      const matrix = new THREE.Matrix4().compose(
        new THREE.Vector3(x, 0, z),
        new THREE.Quaternion().setFromAxisAngle(UP, TILE_YAW),
        new THREE.Vector3(1, 1, 1),
      );
      batches.set(geometry, [...(batches.get(geometry) ?? []), matrix]);
    }
    for (const [geometry, matrices] of batches) {
      const mesh = new THREE.InstancedMesh(geometry, paper, matrices.length);
      matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      pieces.add(mesh);
    }
  }

  // 棋子：數量不多（人物、木筏、生物加起來幾十個），逐個畫；幾何依種類共用
  const figures = new THREE.Group();
  scene.add(figures);
  const forms = PLAYER_COLORS.map((color, index) => explorerForms(color, index));
  const geometries = new Map<string, THREE.BufferGeometry>();
  const geometryOf = (piece: IslandPiece): THREE.BufferGeometry => {
    const name =
      piece.kind === 'explorer'
        ? `explorer ${piece.color} ${piece.habitat}`
        : piece.kind === 'creature'
          ? piece.creature === 'kaiju'
            ? `kaiju ${piece.ring}`
            : piece.creature
          : piece.kind === 'volcano'
            ? `volcano ${piece.variant % VOLCANO_VARIANTS}`
            : piece.kind;
    let geometry = geometries.get(name);
    if (!geometry) {
      if (piece.kind === 'explorer') {
        const set = forms[piece.color % forms.length]!;
        geometry = set[piece.habitat].clone();
      } else if (piece.kind === 'raft') geometry = boat();
      else if (piece.kind === 'flame') geometry = flame();
      else if (piece.kind === 'volcano') geometry = volcano(piece.variant);
      else if (piece.creature === 'serpent') geometry = serpent();
      else if (piece.creature === 'shark') geometry = shark();
      else geometry = kaiju(piece.ring);
      geometries.set(name, geometry);
    }
    return geometry;
  };

  function showView(view: IslandView) {
    showTiles(view.tiles);
    figures.clear();
    for (const piece of arrangeIsland(view)) {
      const geometry = geometryOf(piece);
      // 有水紋圈的棋子（生物、木筏、泳者）用 [紙, 水] 兩種材質，和 Atlantis 一樣；怪獸再加身體與腹帶
      const isKaiju = piece.kind === 'creature' && piece.creature === 'kaiju';
      const materials = isKaiju
        ? [paper, water, kaijuMaterials.body, kaijuMaterials.belly]
        : [paper, water];
      const mesh = new THREE.Mesh(geometry, geometry.groups.length > 0 ? materials : paper);
      mesh.position.set(piece.x, piece.y, piece.z);
      mesh.rotation.y = piece.yaw;
      mesh.scale.setScalar(piece.scale);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.name = piece.key;
      figures.add(mesh);
    }
  }

  const controls = new OrbitControls(camera, canvas);
  controls.enableRotate = false;
  controls.screenSpacePanning = false;
  controls.zoomToCursor = true;
  controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY };
  controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };
  controls.addEventListener('change', () => {
    // 不讓棋盤被拖出畫面
    const clamped = controls.target.clone();
    clamped.x = THREE.MathUtils.clamp(clamped.x, -11, 11);
    clamped.z = THREE.MathUtils.clamp(clamped.z, -10, 10);
    camera.position.add(clamped.clone().sub(controls.target));
    controls.target.copy(clamped);
  });

  let quality: Quality = 'high';
  let width = 1;
  let height = 1;
  let bottomReserve = 0;
  const points = boardPoints().map(({ x, y, z }) => new THREE.Vector3(x, y, z));

  function resetView() {
    camera.aspect = width / height;
    // 直向畫面把鏡頭抬高，多用一點上下空間
    const elevation = camera.aspect < 1 ? 66 : 56;
    const { distance, target } = fitCamera(
      camera,
      points,
      elevation,
      0.01,
      Math.min(0.3, bottomReserve / height),
    );
    controls.target.copy(target);
    controls.minDistance = distance * 0.3;
    controls.maxDistance = distance * 1.15;
    controls.update();
  }

  function applyQuality() {
    const { shadowMap, surfaceDetail: strength } = QUALITY[quality];
    landDetail.detailStrength.value = seaDetail.detailStrength.value = strength;
    sun.castShadow = shadowMap > 0;
    if (shadowMap > 0 && sun.shadow.mapSize.x !== shadowMap) {
      sun.shadow.mapSize.set(shadowMap, shadowMap);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    applySize();
  }

  function applySize() {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, QUALITY[quality].maxPixelRatio));
    renderer.setSize(width, height, false);
  }

  const observer = new ResizeObserver(([entry]) => {
    if (!entry) return;
    width = Math.max(1, Math.round(entry.contentRect.width));
    height = Math.max(1, Math.round(entry.contentRect.height));
    applySize();
    resetView();
  });
  observer.observe(canvas.parentElement ?? canvas);

  let tapHandler: ((cell: string) => void) | null = null;
  const raycaster = new THREE.Raycaster();
  const hit = new THREE.Vector3();
  const tracker = createTapTracker((clientX, clientY) => {
    const rect = canvas.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(pointer, camera);
    if (!raycaster.ray.intersectPlane(TAP_PLANE, hit)) return;
    const cell = cellAtPoint(hit.x, hit.z);
    if (cell) tapHandler?.(cell);
  });
  const listeners: readonly [string, (event: PointerEvent) => void][] = [
    ['pointerdown', tracker.down],
    ['pointermove', tracker.move],
    ['pointerup', tracker.up],
    ['pointercancel', tracker.cancel],
  ];
  for (const [type, listener] of listeners) {
    canvas.addEventListener(type, listener as (event: Event) => void);
  }

  let recent: number[] = [];
  let last = 0;
  let lastReport = 0;
  let frame = 0;
  function render(now: number) {
    frame = requestAnimationFrame(render);
    const elapsed = last ? now - last : 0;
    last = now;
    controls.update();
    renderer.info.reset();
    renderer.render(scene, camera);
    // 分頁切回來的第一格會非常長，不算進統計
    if (elapsed <= 0 || elapsed > 1000) return;
    recent.push(elapsed);
    if (now - lastReport >= 500) {
      onStats({
        ...summarizeFrames(recent),
        drawCalls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
      });
      recent = [];
      lastReport = now;
    }
  }
  applyQuality();
  frame = requestAnimationFrame(render);

  return {
    setQuality(next) {
      quality = next;
      applyQuality();
    },
    showTiles,
    showView,
    onTap(handler) {
      tapHandler = handler;
    },
    resetView,
    setBottomReserve(pixels) {
      bottomReserve = pixels;
      resetView();
    },
    info() {
      const gl = renderer.getContext();
      const debug = gl.getExtension('WEBGL_debug_renderer_info');
      const gpu = String(gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
      return {
        gpu,
        width,
        height,
        pixelRatio: renderer.getPixelRatio(),
        devicePixelRatio: window.devicePixelRatio,
      };
    },
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      for (const [type, listener] of listeners) {
        canvas.removeEventListener(type, listener as (event: Event) => void);
      }
      for (const child of pieces.children) (child as THREE.InstancedMesh).dispose();
      for (const geometry of [...tileVariants.values()].flat()) geometry.dispose();
      for (const geometry of geometries.values()) geometry.dispose();
      for (const set of forms) for (const geometry of Object.values(set)) geometry.dispose();
      kaijuMaterials.dispose();
      sea.geometry.dispose();
      isles.geometry.dispose();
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
