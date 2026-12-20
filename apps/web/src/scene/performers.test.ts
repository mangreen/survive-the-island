/** 演出時真的棋子要藏起來，替身演完才放回去：不能出現同一隻生物兩個紙偶 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createPerformers, type Actor } from './performers';

const KEY = 'creature:shark:1';

function setup() {
  const paper = new THREE.MeshBasicMaterial();
  const performers = createPerformers(paper, paper, []);
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), paper, 1);
  const base = new THREE.Matrix4().makeTranslation(3, 0, 2);
  mesh.setMatrixAt(0, base);
  const actor: Actor = {
    mesh,
    index: 0,
    base,
    bob: undefined,
    key: KEY,
    on: undefined,
    kind: 'shark',
    color: undefined,
  };
  performers.place([actor]);
  // 被選到時會多一個替身
  performers.perform([KEY]);
  const stands = () =>
    performers.group.children.filter((child): child is THREE.Mesh => child instanceof THREE.Mesh);
  const shown = () => {
    const matrix = new THREE.Matrix4();
    mesh.getMatrixAt(0, matrix);
    return matrix.elements[0] !== 0;
  };
  return { performers, stands, shown };
}

describe('演出時藏起真的棋子', () => {
  it('沒藏時：被選到的生物用替身顯示', () => {
    const { performers, stands } = setup();
    performers.update(1, true);
    expect(stands().some((stand) => stand.visible)).toBe(true);
  });

  it('藏起來之後，原本那份和被選到的替身都不畫；放回去才露面', () => {
    const { performers, stands, shown } = setup();
    performers.update(1, true);
    const release = performers.veil([KEY]);
    performers.update(1.1, true);
    expect(stands().some((stand) => stand.visible)).toBe(false);
    expect(shown()).toBe(false);

    release();
    performers.update(1.2, true);
    expect(stands().some((stand) => stand.visible)).toBe(true);
  });

  it('兩段演出都藏同一隻：先演完的不會把對方還在演的提早放出來', () => {
    const { performers, stands } = setup();
    const first = performers.veil([KEY]);
    const second = performers.veil([KEY]);
    first();
    performers.update(1, true);
    expect(stands().some((stand) => stand.visible)).toBe(false);
    second();
    performers.update(1.1, true);
    expect(stands().some((stand) => stand.visible)).toBe(true);
  });

  it('放回去的函式只有第一次有用', () => {
    const { performers, stands } = setup();
    const first = performers.veil([KEY]);
    const second = performers.veil([KEY]);
    first();
    first();
    performers.update(1, true);
    expect(stands().some((stand) => stand.visible)).toBe(false);
    second();
  });

  it('海豚被藏起來時，腳下的水紋圈跟著藏；放回去一起露面', () => {
    const paper = new THREE.MeshBasicMaterial();
    const performers = createPerformers(paper, paper, []);
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), paper, 2);
    const base = new THREE.Matrix4().makeTranslation(1, 0, 1);
    mesh.setMatrixAt(0, base);
    mesh.setMatrixAt(1, base);
    const make = (index: number, key: string, kind: Actor['kind']): Actor => ({
      mesh,
      index,
      base,
      bob: undefined,
      key,
      on: undefined,
      kind,
      color: undefined,
    });
    performers.place([make(0, 'dolphin:4', 'dolphin'), make(1, 'ripple:dolphin:4', 'still')]);
    const shown = (index: number) => {
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(index, matrix);
      return matrix.elements[0] !== 0;
    };
    const release = performers.veil(['dolphin:4']);
    performers.update(1, true);
    expect(shown(0)).toBe(false);
    expect(shown(1)).toBe(false);
    release();
    expect(shown(0)).toBe(true);
    expect(shown(1)).toBe(true);
  });
});
