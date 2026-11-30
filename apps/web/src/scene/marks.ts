/** 棋盤上的提示框：可以選的棋子、可以去的格子、目前指到哪。 */
import * as THREE from 'three';
import { CAMPS, CAMP_RADIUS, HEX_RADIUS, toWorld } from '../board/atlantis';
import type { CellKey } from '@sti/rules';
import { toHex } from './viewLayout';

/** 提示框畫在哪裡：棋盤格，或「isle:編號」代表那座島的營地 */
export type Place = CellKey;

export const islePlace = (isle: number): Place => `isle:${isle}`;

/** 是營地就回傳島的編號 */
export const isleOfPlace = (place: Place): number | null =>
  place.startsWith('isle:') ? Number(place.slice(5)) : null;

/** 全遊戲統一的框線顏色。畫面上的說明文字要和這裡一致 */
export const MARK_COLORS = {
  /** 可以選（棋子或格子） */
  choosable: '#4dff3a',
  /** 已經選起來的棋子 */
  selected: '#ffd23f',
  /** 要去的地方，或正在發生事情的地方 */
  target: '#ff3b1f',
  outline: '#123d0c',
} as const;

export interface Marks {
  /** 有可以選的棋子 */
  readonly subjects: readonly CellKey[];
  /** 可以去的格子 */
  readonly targets: readonly CellKey[];
  /** 已選的棋子所在格 */
  readonly selected: CellKey | null;
  /** 等確認的目標，或正在發生事情的格子 */
  readonly focus: CellKey | null;
}

export const NO_MARKS: Marks = { subjects: [], targets: [], selected: null, focus: null };

/** 尖角朝前後的六角形，和棋盤格同方向 */
const ring = (inner: number, outer: number) =>
  new THREE.RingGeometry(inner * HEX_RADIUS, outer * HEX_RADIUS, 6, 1, Math.PI / 6).rotateX(
    -Math.PI / 2,
  );

const flat = (color: string, opacity: number) =>
  new THREE.MeshBasicMaterial({
    color,
    opacity,
    transparent: true,
    // 提示要蓋在樹和山上面才看得到
    depthTest: false,
    depthWrite: false,
  });

export function createMarkLayer(heightOf: (cell: CellKey) => number) {
  const group = new THREE.Group();
  // 可以選的一律亮綠細框；外面襯一圈深色，在草地和沙灘上才分得出來
  const choosable = () => [
    { geometry: ring(0.9, 0.95), material: flat(MARK_COLORS.outline, 0.7) },
    { geometry: ring(0.81, 0.9), material: flat(MARK_COLORS.choosable, 1) },
  ];
  const styles = {
    subjects: choosable(),
    targets: [
      { geometry: ring(0, 0.81), material: flat(MARK_COLORS.choosable, 0.12) },
      ...choosable(),
    ],
    // 比目標框細，才不會蓋住被選到那隻生物的動作
    selected: [{ geometry: ring(0.85, 0.98), material: flat(MARK_COLORS.selected, 1) }],
    focus: [
      { geometry: ring(0, 0.76), material: flat(MARK_COLORS.target, 0.2) },
      { geometry: ring(0.76, 0.98), material: flat(MARK_COLORS.target, 1) },
    ],
  };

  function clear() {
    for (const child of group.children) (child as THREE.InstancedMesh).dispose();
    group.clear();
  }

  return {
    group,
    show(marks: Marks) {
      clear();
      const cells: Record<keyof Marks, readonly CellKey[]> = {
        subjects: marks.subjects,
        targets: marks.targets,
        selected: marks.selected ? [marks.selected] : [],
        focus: marks.focus ? [marks.focus] : [],
      };
      const matrix = new THREE.Matrix4();
      (Object.keys(styles) as (keyof Marks)[]).forEach((kind, order) => {
        if (cells[kind].length === 0) return;
        for (const { geometry, material } of styles[kind]) {
          const mesh = new THREE.InstancedMesh(geometry, material, cells[kind].length);
          cells[kind].forEach((place, i) => {
            const isle = isleOfPlace(place);
            const { x, z } = isle === null ? toWorld(toHex(place)) : CAMPS[isle]!;
            const size = isle === null ? 1 : CAMP_RADIUS / HEX_RADIUS;
            matrix.makeScale(size, 1, size).setPosition(x, heightOf(place), z);
            mesh.setMatrixAt(i, matrix);
          });
          mesh.renderOrder = 20 + order;
          mesh.frustumCulled = false;
          group.add(mesh);
        }
      });
    },
    dispose() {
      clear();
      for (const { geometry, material } of Object.values(styles).flat()) {
        geometry.dispose();
        material.dispose();
      }
    },
  };
}
