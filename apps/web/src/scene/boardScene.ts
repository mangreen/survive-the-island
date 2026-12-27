/** 棋盤的 three.js 場景。React 只透過 BoardScene 介面控制它。 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CAMPS, CELLS, HEX_RADIUS, hexKey, toWorld, type Terrain } from '../board/atlantis';
import { textured } from '../paper/cut';
import {
  createGrainTexture,
  WATER_OPACITY,
  createPaperMaterial,
  createWaterMaterial,
  createStrengthTexture,
  createSurfaceTexture,
  surfaceDetail,
} from '../paper/material';
import { PALETTE, PLAYER_COLORS } from '../paper/palette';
import { setMarksEnabled } from '../paper/playerShapes';
import {
  TILE_TOP,
  TILE_YAW,
  boat,
  dolphin,
  dolphinRipple,
  flame,
  explorerForms,
  tile,
} from '../paper/pieces';
import { squid } from '../paper/squidBody';
import { serpent, shark, whale } from '../paper/seaBodies';
import { createRng } from '../paper/random';
import {
  SEA_BOB,
  type ClashTimes,
  type DolphinTimes,
  type VolcanoTimes,
  type WhirlpoolTimes,
} from './motions';
import {
  createSpectacles,
  type Ghost,
  type Hunter,
  type SeaCreature,
  type TravelPlan,
} from './spectacles';
import { createPerformers, type Actor } from './performers';
import { createStrengthData } from '../paper/strengthMap';
import { demoLayout, type Load } from './demoLayout';
import { fitCamera } from './fitCamera';
import { summarizeFrames, type FrameSummary } from './frameStats';
import { GROUND_SIZE, createGridOverlayTexture, createSeaTexture } from './ground';
import { ISLE_TOP, safeIsles } from './isles';
import { arrange, cellAtPoint, isleAtPoint, jitter, type BoardLayout, type Spot } from './layout';
import { MARK_HEIGHT, createMarkLayer, isleOfPlace, islePlace, type Marks } from './marks';
import { createTapTracker } from './tap';
import { toHex } from './viewLayout';

/** 攻擊或被擊退的那隻，在盤面上的替身代號 */
const hunterKey = (creature: Hunter, id: number) =>
  creature === 'squid' ? `squid:${id}` : `creature:${creature}:${id}`;

export type Quality = 'high' | 'medium' | 'low';

export const QUALITY: Readonly<
  Record<Quality, { maxPixelRatio: number; shadowMap: number; surfaceDetail: number }>
> = {
  // surfaceDetail 是地面紙紋的明暗強度，只有高畫質開啟
  high: { maxPixelRatio: 1.5, shadowMap: 2048, surfaceDetail: 1.7 },
  medium: { maxPixelRatio: 1.25, shadowMap: 1024, surfaceDetail: 0 },
  low: { maxPixelRatio: 1, shadowMap: 0, surfaceDetail: 0 },
};

export interface RenderStats extends FrameSummary {
  /** 含陰影繪製 */
  readonly drawCalls: number;
  readonly triangles: number;
}

export interface RenderInfo {
  readonly gpu: string;
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
  readonly devicePixelRatio: number;
}

export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
  /** canvas 目前的大小 */
  readonly width: number;
  readonly height: number;
}

export interface BoardScene {
  setQuality(quality: Quality): void;
  /** 人物頭頂的玩家形狀（色弱輔助）開或關：重建人物外形並重新擺放 */
  setShapeMarks(on: boolean): void;
  /** 效能原型的示範擺法 */
  setLoad(load: Load): void;
  showLayout(layout: BoardLayout): void;
  showMarks(marks: Marks): void;
  /** 讓這些棋子或板塊做提示動作（explorer:3、boat:1、creature:shark:0、tile:格子） */
  perform(keys: readonly string[]): void;
  /** 打海豚牌選到人物時，海豚先浮出來在旁邊探頭；null 是收起來 */
  peekDolphin(explorer: number | null): void;
  /** 海豚浮出來，載著人沿路徑游到終點 */
  rideDolphin(ride: {
    explorer: number;
    color: number;
    token?: number | undefined;
    path: readonly string[];
    times: DolphinTimes;
  }): void;
  /** 大漩渦捲走東西。要在重排盤面之前呼叫，才拍得到被捲走的棋子 */
  playWhirlpool(show: { cell: string; swallowed: readonly string[]; times: WhirlpoolTimes }): void;
  /** 火山從沉掉的板塊位置隆起噴發，之後留在盤面上。一樣要在重排盤面之前呼叫 */
  playVolcano(show: { cell: string; caught: readonly string[]; times: VolcanoTimes }): void;
  playSink(show: {
    cell: string;
    caught: readonly string[];
    times: { sink: number; after: number };
  }): void;
  /** 開局放人物或船：新放的那一個從上方落下。要在重排盤面之後呼叫 */
  playPlace(show: {
    key: string;
    cell: string;
    onWater: boolean;
    times: { drop: number; after: number };
  }): void;
  /** 沉掉的板塊翻出船，船從水裡浮出來。一樣要在重排盤面之前呼叫 */
  playBoatRise(show: {
    boatId: number;
    cell: string;
    caught: readonly string[];
    times: { sink: number; rise: number; after: number };
  }): void;
  /** 生物游過去攻擊：撞翻或纏碎船、吃掉人。要在重排盤面之前呼叫 */
  playAttack(show: {
    creature: Hunter;
    id: number | null;
    cell: string;
    path: readonly string[];
    wrecked: readonly string[];
    eaten: readonly string[];
    fallen: readonly string[];
    /** 被鯨魚撞走的烏賊 */
    expelled: readonly string[];
    /** 自己游進這一格才被吃的人：先沿路走過去 */
    arrivals: readonly { key: string; path: readonly string[] }[];
    times: ClashTimes;
    /** 烏賊先趕走的鯨魚：先演打飛，再演吃人 */
    driven?: readonly {
      readonly creature: Hunter;
      readonly id: number;
      readonly cell: string;
      readonly times: { strike: number; after: number };
    }[];
    /** 攻擊前先演的移動（海豚離開保護的泳者） */
    prelude?: readonly (Omit<TravelPlan, 'via' | 'creature'> & {
      readonly via: readonly string[];
      readonly creature?: SeaCreature;
    })[];
  }): void;
  /** 防禦成功，生物被打飛。要在重排盤面之前呼叫 */
  playRepel(show: {
    creature: Hunter;
    id: number;
    cell: string;
    /** 出牌防禦的人物（key）：先演他出擊 */
    defender?: string;
    times: { lead?: number; strike: number; after: number };
  }): void;
  /** 板塊沉下去，生物從水裡冒出來。要在重排盤面之前呼叫（生物自己在重排後才拍得到） */
  playSurface(show: {
    creature: 'shark' | 'whale';
    id: number;
    cell: string;
    caught: readonly string[];
    times: { sink: number; rise: number; after: number };
  }): void;
  /**
   * 人走、船航行、生物潛行（沒有攻擊）。要在重排盤面之前呼叫：
   * 先拍下出發前的樣子，盤面排好後再拍到達的位置。
   */
  playTravel(show: {
    trips: readonly (Omit<TravelPlan, 'via' | 'creature'> & {
      readonly via: readonly string[];
      readonly creature?: SeaCreature;
    })[];
  }): void;
  /** 場景裡有演出在跑（或等著開演）。電腦下一步、玩家的選擇都要等它演完 */
  busy(): boolean;
  /** 忙或閒有變就通知（不是每一格畫面）；回傳取消訂閱 */
  onBusy(listener: (busy: boolean) => void): () => void;
  /** 點一下棋盤格時呼叫；拖曳和雙指縮放不算 */
  onCellTap(handler: ((cell: string) => void) | null): void;
  setGrid(visible: boolean): void;
  setMotion(enabled: boolean): void;
  resetView(): void;
  /** 取景時畫面下方要空出多少 CSS px 給浮在上面的按鈕 */
  reserveBottom(pixels: number): void;
  /**
   * 某一格或營地現在在畫面上的位置（相對 canvas 左上角，CSS px）。
   * towardViewer 是從格子中央往鏡頭方向挪多少，單位是格子半徑
   */
  screenPoint(place: string, towardViewer?: number): ScreenPoint;
  /** 鏡頭或畫面大小改變時呼叫；回傳取消訂閱 */
  onViewChange(listener: () => void): () => void;
  /** 先暖機再取樣。分頁被隱藏會讓結果失真，此時 reject。 */
  measure(warmupMs: number, sampleMs: number): Promise<RenderStats>;
  info(): RenderInfo;
  dispose(): void;
}

interface Floating {
  readonly mesh: THREE.InstancedMesh;
  readonly bases: THREE.Matrix4[];
  /** 起伏的相位；undefined 的那幾個不動（站在陸上） */
  readonly phases: readonly (number | undefined)[];
}

const UP = new THREE.Vector3(0, 1, 0);
/** 點擊位置換算成格子時用的高度，約是板塊表面 */
const TAP_PLANE = new THREE.Plane(UP, -0.2);

/** 鏡頭要把整個棋盤和四個營地框進畫面，營地才點得到；往外多留一些，島上的草地和樹才看得到 */
const CAMP_POINTS = CAMPS.map(
  ({ x, z }) => new THREE.Vector3(x + Math.sign(x) * 2, 0.3, z + Math.sign(z) * 1.6),
);

const BOARD_POINTS = CELLS.flatMap((hex) => {
  const { x, z } = toWorld(hex);
  return [
    new THREE.Vector3(x - 1, 0, z),
    new THREE.Vector3(x + 1, 0, z),
    new THREE.Vector3(x, 0, z - HEX_RADIUS),
    new THREE.Vector3(x, 0.6, z + HEX_RADIUS),
  ];
});

export function createBoardScene(
  canvas: HTMLCanvasElement,
  onStats: (stats: RenderStats) => void,
): BoardScene {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // 自己重置，統計才會包含陰影的 draw call
  renderer.info.autoReset = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PALETTE.seaDeep);
  const camera = new THREE.PerspectiveCamera(28, 1, 0.5, 600);

  // 一盞暖色主光加上偏青的環境光，讓陰影帶有海的顏色而不是灰黑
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
  // 紙紋貼圖鋪滿的世界寬度（一格寬 2）。海面的摺痕比地面的顆粒大
  // 內容在 buildPieces 依盤面更新
  const strengthData = createStrengthData(CELLS, new Set());
  const strengthTexture = createStrengthTexture(strengthData);
  const landDetail = surfaceDetail(surfaceTexture, strengthTexture, 5);
  const seaDetail = surfaceDetail(surfaceTexture, strengthTexture, 9);
  const paper = createPaperMaterial({ vertexColors: true, map: grain }, landDetail);

  const seaTexture = createSeaTexture();
  const seaPlane = new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE).rotateX(-Math.PI / 2);
  const sea = new THREE.Mesh(
    // 海面紙紋照舊貼：只有高畫質看得到，中、低畫質本來就沒有
    textured(seaPlane, 'water'),
    createPaperMaterial({ map: seaTexture, transparent: true, opacity: WATER_OPACITY }, seaDetail),
  );
  sea.receiveShadow = true;
  // 海面是半透明的，要在所有半透明的東西（框線、選取圈）之前畫
  sea.renderOrder = -10;
  const water = createWaterMaterial(grain, landDetail);
  const isles = new THREE.Mesh(safeIsles(), paper);
  isles.castShadow = isles.receiveShadow = true;
  scene.add(sea, isles);

  let gridMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> | null = null;

  const rng = createRng(5);
  const TERRAINS: readonly Terrain[] = ['beach', 'forest', 'mountain'];
  // 每種地形剪幾個版本，用 instancing 畫，draw call 不隨板塊數增加
  const tileVariants = new Map(
    TERRAINS.map((terrain) => [terrain, Array.from({ length: 4 }, () => tile(terrain, rng))]),
  );
  const explorerShapes = PLAYER_COLORS.map((color, index) => explorerForms(color, index));
  const seaShapes = {
    boat: boat(),
    serpent: serpent(),
    shark: shark(),
    whale: whale(),
    dolphin: dolphin(),
    ripple: dolphinRipple(),
    squid: squid(),
    flame: flame(),
  };

  const pieces = new THREE.Group();
  scene.add(pieces);
  let floating: Floating[] = [];

  const matrixOf = ({ x, y, z, yaw, scale, lean, tilt, pivot }: Spot) => {
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromAxisAngle(UP, yaw),
      new THREE.Vector3(scale, scale, scale),
    );
    if (lean === undefined && tilt === undefined && pivot === undefined) return matrix;
    // 先繞自己的 z 軸抬頭（轉動中心在 pivot），再轉向，最後整隻往後仰
    const step = new THREE.Matrix4();
    const home = new THREE.Matrix4().makeTranslation(x, y, z);
    home.multiply(step.makeRotationX(lean ?? 0));
    home.multiply(step.makeRotationY(yaw));
    home.multiply(step.makeRotationZ(tilt ?? 0));
    home.multiply(step.makeScale(scale, scale, scale));
    home.multiply(step.makeTranslation(-(pivot?.x ?? 0), -(pivot?.y ?? 0), 0));
    return home;
  };

  const performers = createPerformers(paper, water, explorerShapes);
  scene.add(performers.group);
  let actors: Actor[] = [];
  const spectacles = createSpectacles(paper, water);
  scene.add(spectacles.group);

  /** 把這些棋子現在的樣子拍下來，盤面重排後由特效接手 */
  /**
   * 載人的船開進生物的格子被毀：船和船上的人（落水或被吃）從原本的格子搬到那一格。
   * 回傳每個要搬的東西各自的搬法；沒有這種船就是空的
   */
  function shiftsOfSailors(
    prelude: readonly {
      readonly key: string;
      readonly role: string;
      readonly riders: readonly string[];
    }[],
    wrecked: readonly string[],
    cell: string,
    staged: readonly Ghost[],
  ): Map<string, (ghost: Ghost) => Ghost> {
    const shifts = new Map<string, (ghost: Ghost) => Ghost>();
    const target = toWorld(toHex(cell));
    for (const trip of prelude) {
      if (trip.role !== 'boat' || !wrecked.includes(trip.key)) continue;
      const boat = staged.find((g) => g.key === trip.key);
      if (!boat) continue;
      const at = new THREE.Vector3().setFromMatrixPosition(boat.base);
      const from = cellAtPoint(at.x, at.z);
      if (!from) continue;
      const origin = toWorld(toHex(from));
      const move = new THREE.Matrix4().makeTranslation(target.x - origin.x, 0, target.z - origin.z);
      const shift = (ghost: Ghost): Ghost => ({
        ...ghost,
        base: move.clone().multiply(ghost.base),
      });
      for (const key of [trip.key, ...trip.riders]) shifts.set(key, shift);
    }
    return shifts;
  }

  const ghostsOf = (keys: readonly string[]): Ghost[] => {
    const wanted = new Set(keys);
    return actors
      .filter((actor) => actor.key !== undefined && wanted.has(actor.key))
      .map(({ mesh, base, kind, key }) => ({
        key: key!,
        geometry: mesh.geometry,
        base: base.clone(),
        isTile: kind === 'tile',
      }));
  };

  type Drawn = Spot & {
    bob?: number;
    key?: string | undefined;
    on?: string | undefined;
    role: Actor['kind'];
    color?: number;
  };

  function instances(geometry: THREE.BufferGeometry, spots: readonly Drawn[]) {
    const matrices = spots.map(matrixOf);
    const mesh = new THREE.InstancedMesh(
      geometry,
      geometry.groups.length > 0 ? [paper, water] : paper,
      matrices.length,
    );
    matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    pieces.add(mesh);
    spots.forEach(({ bob, key, on, role, color }, index) => {
      if (key === undefined && on === undefined) return;
      actors.push({ mesh, index, base: matrices[index]!, bob, key, on, kind: role, color });
    });
    const phases = spots.map((spot) => spot.bob);
    if (phases.some((phase) => phase !== undefined)) {
      floating.push({ mesh, bases: matrices, phases });
    }
  }

  const tileHeights = new Map<string, number>();
  const markHeight = (place: string) =>
    tileHeights.get(place) ?? (isleOfPlace(place) === null ? MARK_HEIGHT.sea : MARK_HEIGHT.isle);
  const markLayer = createMarkLayer(markHeight);
  scene.add(markLayer.group);

  /** 盤面重排好才能開演的演出；沒演就被新的蓋掉時，要把它藏起來的棋子放回去 */
  let pendingSurface: { readonly run: () => void; readonly release: () => void } | null = null;
  const defer = (run: () => void, release: () => void) => {
    pendingSurface?.release();
    pendingSurface = { run, release };
  };

  let lastLayout: BoardLayout | null = null;
  function showLayout(layout: BoardLayout) {
    lastLayout = layout;
    tileHeights.clear();
    for (const { hex, terrain } of layout.tiles) {
      tileHeights.set(hexKey(hex), TILE_TOP[terrain] + MARK_HEIGHT.aboveTile);
    }
    for (const child of pieces.children) (child as THREE.InstancedMesh).dispose();
    pieces.clear();
    floating = [];
    const occupied = new Set(
      [
        ...layout.explorers.map(({ hex }) => hex),
        ...layout.boats,
        ...layout.serpents,
        ...layout.sharks,
        ...layout.whales,
        ...(layout.dolphins ?? []).map(({ hex }) => hex),
      ].map(hexKey),
    );
    strengthData.set(createStrengthData(CELLS, occupied));
    strengthTexture.needsUpdate = true;

    actors = [];
    const batches = new Map<THREE.BufferGeometry, Drawn[]>();
    const add = (geometry: THREE.BufferGeometry, spot: Drawn) => {
      const list = batches.get(geometry);
      if (list) list.push(spot);
      else batches.set(geometry, [spot]);
    };
    for (const { hex, terrain } of layout.tiles) {
      const variants = tileVariants.get(terrain)!;
      // 版本由格子決定，別的板塊沉掉時這片不會換樣子
      const geometry = variants[Math.floor(jitter(`tile ${hexKey(hex)}`) * variants.length)]!;
      const { x, z } = toWorld(hex);
      const key = `tile:${hexKey(hex)}`;
      add(geometry, { x, y: 0, z, yaw: TILE_YAW, scale: 1, key, role: 'tile' });
    }
    for (const piece of arrange(layout, { tileTop: TILE_TOP, isleTop: ISLE_TOP })) {
      const geometry =
        piece.kind === 'explorer'
          ? explorerShapes[piece.player]![piece.habitat]
          : seaShapes[piece.kind];
      if (piece.kind === 'explorer') {
        const role = piece.habitat === 'camp' ? 'still' : piece.habitat;
        add(geometry, { ...piece, role, color: piece.player });
      } else {
        add(geometry, {
          ...piece,
          role: piece.kind === 'flame' || piece.kind === 'ripple' ? 'still' : piece.kind,
        });
      }
    }
    for (const [geometry, spots] of batches) instances(geometry, spots);
    performers.place(actors);
    // 冒出來的生物要等新盤面排好才拍得到
    const later = pendingSurface;
    pendingSurface = null;
    later?.run();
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
    viewChanged();
  });

  let quality: Quality = 'high';
  let width = 1;
  let height = 1;

  let bottomReserve = 0;
  const viewListeners = new Set<() => void>();
  const viewChanged = () => {
    for (const listener of viewListeners) listener();
  };

  function resetView() {
    camera.aspect = width / height;
    // 直向畫面把鏡頭抬高，多用一點上下空間
    const elevation = camera.aspect < 1 ? 66 : 56;
    const margin = 0.01;
    const { distance, target } = fitCamera(
      camera,
      [...BOARD_POINTS, ...CAMP_POINTS],
      elevation,
      margin,
      Math.min(0.3, bottomReserve / height),
    );
    controls.target.copy(target);
    controls.minDistance = distance * 0.3;
    controls.maxDistance = distance * 1.15;
    controls.update();
    viewChanged();
  }

  function applySurfaceDetail() {
    const strength = QUALITY[quality].surfaceDetail;
    landDetail.detailStrength.value = seaDetail.detailStrength.value = strength;
  }

  function applySize() {
    const ratio = Math.min(window.devicePixelRatio, QUALITY[quality].maxPixelRatio);
    renderer.setPixelRatio(ratio);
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
    const isle = cell ? null : isleAtPoint(hit.x, hit.z);
    const place = cell ?? (isle === null ? null : islePlace(isle));
    if (place) tapHandler?.(place);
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

  let motion = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const bob = new THREE.Matrix4();
  const moved = new THREE.Matrix4();

  function animate(seconds: number) {
    for (const { mesh, bases, phases } of floating) {
      bases.forEach((base, i) => {
        const phase = phases[i];
        if (phase === undefined) return;
        const offset = motion ? Math.sin(seconds * 1.6 + phase) * SEA_BOB : 0;
        bob.makeTranslation(0, offset, 0);
        mesh.setMatrixAt(i, moved.multiplyMatrices(bob, base));
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** 場景裡還有演出在跑，或等著重排後開演。畫面用它決定什麼時候才算演完、才能開放操作 */
  const busy = () => spectacles.active() || pendingSurface !== null;
  const busyListeners = new Set<(busy: boolean) => void>();
  let wasBusy = false;
  /** 每一格畫面收尾：演出都收場了就不該還有棋子被藏著；忙或閒有變就通知畫面 */
  function settle() {
    const now = busy();
    if (!now && performers.hasVeil()) performers.unveilAll();
    // 演出收場時，盤面一律照最新的局面重排一次：演出裡被吃掉、沉掉的棋子，
    // 不管中途發生什麼，場上都不會留下舊紙偶
    if (!now && wasBusy && lastLayout) showLayout(lastLayout);
    if (now === wasBusy) return;
    wasBusy = now;
    for (const listener of busyListeners) listener(now);
  }

  let sampler: ((frameMs: number) => void) | null = null;
  let recent: number[] = [];
  let last = 0;
  let lastReport = 0;
  let frame = 0;

  function render(now: number) {
    frame = requestAnimationFrame(render);
    const elapsed = last ? now - last : 0;
    last = now;
    animate(now / 1000);
    markLayer.follow(performers.update(now / 1000, motion));
    spectacles.update(now / 1000, motion);
    settle();
    controls.update();
    renderer.info.reset();
    renderer.render(scene, camera);
    // 分頁切回來的第一格會非常長，不算進統計
    if (elapsed <= 0 || elapsed > 1000) return;
    sampler?.(elapsed);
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

  applySurfaceDetail();
  frame = requestAnimationFrame(render);

  let abortMeasure: (() => void) | null = null;

  return {
    setQuality(next) {
      quality = next;
      const { shadowMap } = QUALITY[next];
      applySurfaceDetail();
      sun.castShadow = shadowMap > 0;
      if (shadowMap > 0 && sun.shadow.mapSize.x !== shadowMap) {
        sun.shadow.mapSize.set(shadowMap, shadowMap);
        sun.shadow.map?.dispose();
        sun.shadow.map = null;
      }
      applySize();
    },
    setShapeMarks(on) {
      setMarksEnabled(on);
      PLAYER_COLORS.forEach((color, index) => {
        const old = explorerShapes[index]!;
        explorerShapes[index] = explorerForms(color, index);
        for (const geometry of [old.land, old.sea, old.camp]) geometry.dispose();
      });
      performers.rebuildFrames();
      if (lastLayout) showLayout(lastLayout);
    },
    setLoad: (load) => showLayout(demoLayout(load, 2026)),
    showLayout,
    showMarks: markLayer.show,
    perform: performers.perform,
    peekDolphin: (explorer) => performers.peek(explorer === null ? null : `explorer:${explorer}`),
    rideDolphin({ path, ...ride }) {
      if (motion) performers.ride({ ...ride, path: path.map((cell) => toWorld(toHex(cell))) });
    },
    playWhirlpool({ cell, swallowed, times }) {
      if (!motion) return;
      const ghosts = ghostsOf([`tile:${cell}`, ...swallowed]);
      spectacles.whirlpool(toWorld(toHex(cell)), ghosts, times);
    },
    playAttack({
      creature,
      id,
      cell,
      path,
      wrecked,
      eaten,
      fallen,
      expelled,
      arrivals,
      times,
      prelude = [],
      driven = [],
    }) {
      if (!motion) return;
      const hunter = id === null ? [] : [hunterKey(creature, id)];
      const staged = ghostsOf([...hunter, ...wrecked, ...eaten, ...fallen, ...expelled]);
      // 開進生物格子才被毀的船：船和船上的人演完航行後就停在那一格，攻擊的替身要從那裡開始
      const sailing = shiftsOfSailors(prelude, wrecked, cell, staged);
      const ghosts = staged.map((g) => sailing.get(g.key)?.(g) ?? g);
      // 真的那隻和落水的人先藏起來，演完才露面
      const release = performers.veil([...hunter, ...fallen, ...expelled]);
      const route = (path.length > 1 ? path : [cell]).map((c) => toWorld(toHex(c)));
      const coming = new Map(
        arrivals.map(({ key, path: walked }) => [
          key,
          walked.slice(1).map((c) => toWorld(toHex(c))),
        ]),
      );
      // 被趕走的鯨魚：替身演被打飛，真身先藏起來
      const dispatched = driven.map(({ creature: kind, id: which, cell: where, times: own }) => ({
        kind,
        center: toWorld(toHex(where)),
        ghosts: ghostsOf([hunterKey(kind, which)]),
        times: own,
        key: hunterKey(kind, which),
      }));
      const releaseDriven = performers.veil(dispatched.map((d) => d.key));
      if (prelude.length === 0) {
        const releaseBoth = () => {
          release();
          releaseDriven();
        };
        spectacles.attack(
          creature,
          route,
          ghosts,
          new Set(fallen),
          times,
          releaseBoth,
          coming,
          undefined,
          dispatched,
        );
        return;
      }
      // 海豚先游走：它的真身也先藏起來，盤面重排後才拍得到它到達的位置
      const keys = prelude.flatMap((trip) => [trip.key, ...trip.riders]);
      const olds = ghostsOf(keys);
      const releaseDolphin = performers.veil(keys);
      const plans = prelude.map((trip) => ({
        ...trip,
        via: trip.via.map((c) => toWorld(toHex(c))),
      }));
      const releaseAll = () => {
        release();
        releaseDolphin();
        releaseDriven();
      };
      defer(() => {
        // 毀掉的船航行後已不在盤面上：用搬到終點的替身當航行的終點
        const news = [
          ...ghostsOf(prelude.map((trip) => trip.key)),
          ...olds.flatMap((g) => {
            const moved = sailing.get(g.key);
            return moved && prelude.some((trip) => trip.key === g.key) ? [moved(g)] : [];
          }),
        ];
        spectacles.attack(
          creature,
          route,
          ghosts,
          new Set(fallen),
          times,
          releaseAll,
          coming,
          { plans, olds, news },
          dispatched,
          new Set(sailing.keys()),
        );
      }, releaseAll);
    },
    playRepel({ creature, id, cell, defender, times }) {
      if (!motion) return;
      const key = hunterKey(creature, id);
      const keys = defender === undefined ? [key] : [key, defender];
      const ghosts = ghostsOf(keys);
      // 被打飛的那隻和出擊的人由替身演，真的演完才露面
      const release = performers.veil(keys);
      spectacles.repel(creature, toWorld(toHex(cell)), ghosts, times, release);
    },
    playSurface({ creature, id, cell, caught, times }) {
      if (!motion) return;
      const key = `creature:${creature}:${id}`;
      const old = ghostsOf([`tile:${cell}`, ...caught]);
      const release = performers.veil([key, ...caught]);
      defer(() => {
        const ghosts = [...old, ...ghostsOf([key])];
        spectacles.surface(
          creature,
          toWorld(toHex(cell)),
          ghosts,
          ghostsOf(caught),
          times,
          release,
        );
      }, release);
    },
    playTravel({ trips }) {
      if (!motion) return;
      const keys = trips.flatMap((trip) => [trip.key, ...trip.riders]);
      const olds = ghostsOf(keys);
      const moving = trips.map((trip) => trip.key);
      // 真的先藏起來，演完才露面
      const release = performers.veil(keys);
      const plans = trips.map((trip) => ({
        ...trip,
        via: trip.via.map((cell) => toWorld(toHex(cell))),
      }));
      defer(() => {
        const news = ghostsOf(moving);
        // 游上安全島的人：爬上岸那一下要站起來，另外備一個站著的替身
        const climbers = trips.flatMap((trip) => {
          const arrived = news.find((g) => g.key === trip.key);
          const color = actors.find((actor) => actor.key === trip.key)?.color;
          if (trip.to !== 'safe' || !arrived || color === undefined) return [];
          return [{ ...arrived, key: `${trip.key}#climb`, geometry: explorerShapes[color]!.land }];
        });
        spectacles.travel(plans, olds, [...news, ...climbers], release);
      }, release);
    },
    playVolcano({ cell, caught, times }) {
      const ghosts = motion ? ghostsOf([`tile:${cell}`, ...caught]) : [];
      performers.conceal(caught);
      spectacles.volcano(toWorld(toHex(cell)), ghosts, times);
    },
    playSink({ cell, caught, times }) {
      if (!motion) return;
      const old = ghostsOf([`tile:${cell}`, ...caught]);
      // 掉進海裡的人：真的先藏起來，演完才露面；演出裡用游泳的替身比生物先浮出來
      const release = performers.veil(caught);
      defer(
        () => spectacles.sink(toWorld(toHex(cell)), old, ghostsOf(caught), times, release),
        release,
      );
    },
    playPlace({ key, cell, onWater, times }) {
      if (!motion) return;
      const release = performers.veil([key]);
      defer(
        () => spectacles.place(toWorld(toHex(cell)), ghostsOf([key]), onWater, times, release),
        release,
      );
    },
    playBoatRise({ boatId, cell, caught, times }) {
      if (!motion) return;
      const key = `boat:${boatId}`;
      const old = ghostsOf([`tile:${cell}`, ...caught]);
      const release = performers.veil([key, ...caught]);
      defer(() => {
        const ghosts = [...old, ...ghostsOf([key])];
        spectacles.surface('boat', toWorld(toHex(cell)), ghosts, ghostsOf(caught), times, release);
      }, release);
    },
    busy,
    onBusy(listener) {
      busyListeners.add(listener);
      return () => void busyListeners.delete(listener);
    },
    reserveBottom(pixels) {
      if (pixels === bottomReserve) return;
      bottomReserve = pixels;
      resetView();
    },
    screenPoint(place, towardViewer = 0) {
      const isle = isleOfPlace(place);
      const { x, z } = isle === null ? toWorld(toHex(place)) : CAMPS[isle]!;
      camera.updateMatrixWorld();
      const nudge = new THREE.Vector3()
        .subVectors(camera.position, controls.target)
        .setY(0)
        .normalize()
        .multiplyScalar(towardViewer * HEX_RADIUS);
      const point = new THREE.Vector3(x, markHeight(place), z).add(nudge).project(camera);
      return {
        x: ((point.x + 1) / 2) * width,
        y: ((1 - point.y) / 2) * height,
        width,
        height,
      };
    },
    onViewChange(listener) {
      viewListeners.add(listener);
      return () => void viewListeners.delete(listener);
    },
    onCellTap(handler) {
      tapHandler = handler;
    },
    setGrid(visible) {
      if (visible && !gridMesh) {
        gridMesh = new THREE.Mesh(
          new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE).rotateX(-Math.PI / 2),
          new THREE.MeshBasicMaterial({
            map: createGridOverlayTexture(),
            transparent: true,
            depthTest: false,
          }),
        );
        gridMesh.position.y = 0.01;
        gridMesh.renderOrder = 10;
        scene.add(gridMesh);
      }
      if (gridMesh) gridMesh.visible = visible;
    },
    setMotion(enabled) {
      motion = enabled;
    },
    resetView,
    measure(warmupMs, sampleMs) {
      abortMeasure?.();
      return new Promise((resolve, reject) => {
        const samples: number[] = [];
        let waited = 0;
        let sampled = 0;
        const finish = () => {
          sampler = null;
          abortMeasure = null;
          document.removeEventListener('visibilitychange', onHidden);
        };
        const fail = (reason: string) => {
          finish();
          reject(new Error(reason));
        };
        const onHidden = () => {
          if (document.hidden) fail('hidden');
        };
        document.addEventListener('visibilitychange', onHidden);
        abortMeasure = () => fail('aborted');
        sampler = (ms) => {
          if (waited < warmupMs) {
            waited += ms;
            return;
          }
          samples.push(ms);
          sampled += ms;
          if (sampled < sampleMs) return;
          finish();
          resolve({
            ...summarizeFrames(samples),
            drawCalls: renderer.info.render.calls,
            triangles: renderer.info.render.triangles,
          });
        };
      });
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
      abortMeasure?.();
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      for (const [type, listener] of listeners) {
        canvas.removeEventListener(type, listener as (event: Event) => void);
      }
      markLayer.dispose();
      performers.dispose();
      spectacles.dispose();
      const geometries = [
        ...[...tileVariants.values()].flat(),
        ...explorerShapes.flatMap(({ land, sea, camp }) => [land, sea, camp]),
        ...Object.values(seaShapes),
        sea.geometry,
        isles.geometry,
      ];
      for (const geometry of geometries) geometry.dispose();
      for (const child of pieces.children) (child as THREE.InstancedMesh).dispose();
      if (gridMesh) {
        gridMesh.geometry.dispose();
        gridMesh.material.map?.dispose();
        gridMesh.material.dispose();
      }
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
