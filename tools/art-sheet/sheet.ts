/**
 * 生物紙偶樣張：每個版本一格並排，材質、光、鏡頭角度（仰角 56°）都和棋盤一樣。
 * 網址參數 ?who=shark|whale|serpent；?label=0 不畫標題（比對用）。版本清單在 variants.ts。
 */
import * as THREE from 'three';
import {
  createGrainTexture,
  createPaperMaterial,
  createWaterMaterial,
  surfaceDetail,
  WATER_OPACITY,
} from '../../apps/web/src/paper/material';
import { PALETTE } from '../../apps/web/src/paper/palette';
import { VARIANTS } from './variants';

const params = new URLSearchParams(location.search);
const who = params.get('who') ?? 'shark';
const list = VARIANTS[who] ?? [];
const CELL = 560;
/** ?cw=：格子寬是高的幾倍（並排比較用）；寬的時候一列一格 */
const CW = Math.round(CELL * Number(params.get('cw') ?? 1));
const COLS = CW > CELL ? 1 : Math.min(3, Math.max(1, list.length));
const ROWS = Math.max(1, Math.ceil(list.length / COLS));
/** ?sea=0：拿掉海面，看整隻（含水下的部分） */
const showSea = params.get('sea') !== '0';
/** ?yaw=：繞著垂直軸轉幾弧度（棋盤上的生物都斜斜朝著鏡頭） */
const yaw = Number(params.get('yaw') ?? 0);

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(CW * COLS, CELL * ROWS);
const wrap = document.createElement('div');
wrap.id = 'wrap';
wrap.style.cssText = 'position:relative;display:inline-block;margin:0;line-height:0';
wrap.append(renderer.domElement);
document.body.style.margin = '0';
document.body.append(wrap);

const grain = createGrainTexture();
const detail = surfaceDetail(grain, grain, 5);
const paper = createPaperMaterial({ vertexColors: true, map: grain }, detail);
const water = createWaterMaterial(grain, detail);
const seaMaterial = new THREE.MeshLambertMaterial({
  color: PALETTE.sea,
  transparent: true,
  opacity: WATER_OPACITY,
});

const scene = new THREE.Scene();
scene.background = new THREE.Color(PALETTE.seaDeep);
scene.add(new THREE.HemisphereLight('#e4f4f4', '#6f9a9c', 1.75));
const sun = new THREE.DirectionalLight('#ffe9c4', 2.1);
sun.position.set(-16, 22, 9);
scene.add(sun);
const sea = new THREE.Mesh(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2), seaMaterial);
sea.renderOrder = -10;
sea.visible = showSea;
scene.add(sea);

const camera = new THREE.PerspectiveCamera(28, CW / CELL, 0.5, 100);
const elevation = THREE.MathUtils.degToRad(56);
// ?dist=：鏡頭距離（小件的人物、樹用較近的距離）
const dist = Number(params.get('dist') ?? 5.2);
camera.position.set(0, Math.sin(elevation) * dist, Math.cos(elevation) * dist + 0.2);
const lookY = Number(params.get('ly') ?? 0.12);
camera.position.y += lookY - 0.12;
camera.lookAt(0, lookY, 0.2);

list.forEach((variant, i) => {
  const geometry = variant.build();
  if (!showSea) geometry.groups = geometry.groups.filter((g) => g.materialIndex === 0);
  const mesh = new THREE.Mesh(geometry, geometry.groups.length > 0 ? [paper, water] : paper);
  mesh.rotation.y = yaw;
  scene.add(mesh);
  const [cx, cy] = [(i % COLS) * CW, (ROWS - 1 - Math.floor(i / COLS)) * CELL];
  renderer.setViewport(cx, cy, CW, CELL);
  renderer.setScissor(cx, cy, CW, CELL);
  renderer.setScissorTest(true);
  renderer.render(scene, camera);
  scene.remove(mesh);
  geometry.dispose();
  const label = document.createElement('div');
  label.textContent = `${i + 1}. ${variant.name}`;
  label.style.cssText = `position:absolute;left:${cx + 10}px;top:${Math.floor(i / COLS) * CELL + 8}px;font:600 20px sans-serif;color:#fff;text-shadow:0 1px 3px #000`;
  wrap.append(label);
});
document.title = 'ready';
(globalThis as { SHEET_NAMES?: string[] }).SHEET_NAMES = list.map((v) => v.name);
