/**
 * 人物「固定編號牌」的候選畫法（開發比較用，網址加 `?tags`）。
 * 號碼是這位玩家放上場的順序（人1、人2…），一輩子不變；牌子讓同一格站多個自己的人物時分得出誰是誰。
 * 五種方案都只用紙片與平面貼字，不增加多少三角形；選定之後才會接進遊戲。
 */
import * as THREE from 'three';
import { card, ellipse, merge, place, slab, type Point } from '../paper/cut';
import { PALETTE } from '../paper/palette';
import { explorer, swimmer } from '../paper/pieces';

export type TagVariant = 'crown' | 'tab' | 'jersey' | 'flag' | 'pips';
export const TAG_VARIANTS: readonly TagVariant[] = ['crown', 'tab', 'jersey', 'flag', 'pips'];

const SELECT_COLOR = '#ffd23f';

/** 倒角的長方形，輪廓畫在 (x, y)（立牌）或 (x, z)（平放） */
function plate(width: number, height: number, cut = 0.035): Point[] {
  const [w, h] = [width / 2, height / 2];
  return [
    [-w + cut, -h],
    [w - cut, -h],
    [w, -h + cut],
    [w, h - cut],
    [w - cut, h],
    [-w + cut, h],
    [-w, h - cut],
    [-w, -h + cut],
  ];
}

const textures = new Map<number, THREE.CanvasTexture>();
const materials = new Map<number, THREE.MeshBasicMaterial>();

function digitTexture(n: number): THREE.CanvasTexture {
  const cached = textures.get(n);
  if (cached) return cached;
  const text = String(n);
  const canvas = document.createElement('canvas');
  canvas.width = text.length > 1 ? 192 : 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = PALETTE.ink;
    ctx.font = 'bold 104px "Helvetica Neue", Arial, "Noto Sans TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 6);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  textures.set(n, texture);
  return texture;
}

/** 印在牌面上的數字：透明底的平面，深色字 */
function digits(n: number, height: number): THREE.Mesh {
  let material = materials.get(n);
  if (!material) {
    material = new THREE.MeshBasicMaterial({
      map: digitTexture(n),
      transparent: true,
      alphaTest: 0.35,
    });
    materials.set(n, material);
  }
  const aspect = String(n).length > 1 ? 1.5 : 1;
  return new THREE.Mesh(new THREE.PlaneGeometry(height * aspect, height), material);
}

function at(mesh: THREE.Mesh, x: number, y: number, z: number): THREE.Mesh {
  mesh.position.set(x, y, z);
  return mesh;
}

/** 平放在地上的牌舌（俯視看得到），中心在底座前方 */
function tab(width: number, depth: number): { body: THREE.BufferGeometry; top: number } {
  const z = 0.24 + depth / 2 + 0.02;
  const edge = slab(plate(width + 0.06, depth + 0.06), PALETTE.ink, 0, 0.04);
  const face = slab(plate(width, depth), PALETTE.cream, 0, 0.055);
  return { body: merge([place(edge, 0, 0, z), place(face, 0, 0, z)]), top: 0.058 };
}

/** 一個人物（含編號牌）；同一組幾何與材質可重複使用 */
export function numberedExplorer(
  variant: TagVariant | null,
  n: number,
  color: string,
  paper: THREE.Material,
  {
    selected = false,
    habitat = 'land',
  }: { selected?: boolean | undefined; habitat?: 'land' | 'sea' } = {},
): THREE.Group {
  const group = new THREE.Group();
  const figure = habitat === 'sea' ? swimmer(color) : explorer(color);
  figure.computeBoundingBox();
  const top = figure.boundingBox!.max.y;
  const parts: THREE.BufferGeometry[] = [figure];
  const labels: THREE.Mesh[] = [];

  if (selected) parts.push(slab(ellipse(0, 0, 0.37, 0.37, 18), SELECT_COLOR, 0, 0.02));

  if (variant === 'crown') {
    // 頭頂飄一張牌，和玩家形狀標誌同一個位置
    const y = top + 0.27;
    parts.push(place(card(plate(0.44, 0.38), PALETTE.ink, 0.05), 0, y, 0));
    parts.push(place(card(plate(0.38, 0.32), PALETTE.cream, 0.06), 0, y, 0));
    labels.push(at(digits(n, 0.25), 0, y, 0.036));
  } else if (variant === 'tab') {
    const { body, top: surface } = tab(0.4, 0.26);
    parts.push(body);
    const label = digits(n, 0.22);
    label.rotation.x = -Math.PI / 2;
    label.position.set(0, surface + 0.003, 0.24 + 0.13 + 0.02);
    labels.push(label);
  } else if (variant === 'jersey') {
    // 胸前的號碼布：貼在身體前面
    parts.push(place(card(plate(0.32, 0.32), PALETTE.ink, 0.03), 0, 0.28, 0.04));
    parts.push(place(card(plate(0.28, 0.28), PALETTE.cream, 0.036), 0, 0.28, 0.04));
    labels.push(at(digits(n, 0.23), 0, 0.28, 0.06));
  } else if (variant === 'flag') {
    // 底座旁插一支小旗，旗面是玩家色
    parts.push(place(card(plate(0.035, 0.8, 0.01), PALETTE.ink, 0.035), 0.3, 0.4, 0));
    parts.push(place(card(plate(0.4, 0.27), PALETTE.ink, 0.03), 0.52, 0.66, 0));
    parts.push(place(card(plate(0.37, 0.24), color, 0.036), 0.52, 0.66, 0));
    parts.push(place(card(plate(0.26, 0.17), PALETTE.cream, 0.042), 0.52, 0.66, 0));
    labels.push(at(digits(n, 0.15), 0.52, 0.66, 0.024));
  } else if (variant === 'pips') {
    // 骰子點：沒有文字，數到 6 還清楚
    const columns = Math.min(n, 3);
    const rows = Math.ceil(n / 3);
    const depth = 0.1 + rows * 0.12;
    const { body, top: surface } = tab(0.1 + columns * 0.12 + 0.06, depth);
    parts.push(body);
    const front = 0.24 + depth / 2 + 0.02;
    for (let i = 0; i < n; i++) {
      const [row, column] = [Math.floor(i / 3), i % 3];
      const inRow = Math.min(3, n - row * 3);
      const x = (column - (inRow - 1) / 2) * 0.12;
      const z = front + (row - (rows - 1) / 2) * 0.12;
      parts.push(slab(ellipse(x, z, 0.04, 0.04, 8), PALETTE.ink, surface, 0.012));
    }
  }

  const mesh = new THREE.Mesh(merge(parts), paper);
  mesh.castShadow = mesh.receiveShadow = true;
  group.add(mesh, ...labels);
  return group;
}
