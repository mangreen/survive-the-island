/** 出牌防禦的人先出擊，出擊完要回到原位、一直看得見，直到演出收場 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createSpectacles, type Ghost } from './spectacles';

const ghost = (key: string, x: number, y = 0): Ghost => ({
  key,
  geometry: new THREE.BoxGeometry(),
  base: new THREE.Matrix4().makeTranslation(x, y, 0),
  isTile: false,
});

describe('防禦出擊的人', () => {
  for (const [name, y] of [
    ['陸上人物', 0.4],
    ['泳者', 0.05],
  ] as const) {
    it(`${name}：出擊完回到原位且看得見`, () => {
      const paper = new THREE.MeshBasicMaterial();
      const s = createSpectacles(paper, paper);
      s.repel(
        'shark',
        { x: 1.5, z: 0 },
        [ghost('creature:shark:1', 1.5), ghost('explorer:3', 1, y)],
        { lead: 800, strike: 1000, after: 200 },
        () => {},
      );
      s.update(100, true);
      const find = () => {
        let found: THREE.Object3D | undefined;
        s.group.traverse((o) => {
          if (o.userData.ghostKey === 'explorer:3') found = o;
        });
        return found!;
      };
      for (const ms of [100, 400, 700, 800, 900, 1500, 1900]) {
        s.update(100 + ms / 1000, true);
        const mesh = find();
        const pos = new THREE.Vector3().setFromMatrixPosition(mesh.matrix);
        expect(mesh.visible).toBe(true);
        if (ms >= 800) expect(pos.distanceTo(new THREE.Vector3(1, y, 0))).toBeLessThan(0.01);
      }
    });
  }
});
