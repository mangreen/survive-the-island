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
  const styles = {
    subjects: [{ geometry: ring(0.8, 0.9), material: flat('#ffd23f', 0.95) }],
    targets: [
      { geometry: ring(0, 0.88), material: flat('#fff8e6', 0.2) },
      { geometry: ring(0.8, 0.88), material: flat('#fff8e6', 0.75) },
    ],
    selected: [{ geometry: ring(0.78, 0.96), material: flat('#ffd23f', 1) }],
    focus: [
      { geometry: ring(0, 0.96), material: flat('#ff5a2e', 0.18) },
      { geometry: ring(0.76, 0.98), material: flat('#ff5a2e', 1) },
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
