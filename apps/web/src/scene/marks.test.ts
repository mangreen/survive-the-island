/**
 * 回歸：框線曾經畫在最上層，把樹、山、生物和船都蓋住。
 * 現在框線照深度遮擋，高度要壓在所有「地面」之上，立著的東西自然蓋過它。
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { HEX_RADIUS, type Terrain } from '../board/atlantis';
import { TILE_TOP, floatRing, ripple, tile } from '../paper/pieces';
import { createRng } from '../paper/random';
import { SEA_PIECE_Y } from './layout';
import { MARK_HEIGHT, NO_MARKS, createMarkLayer } from './marks';
import { SEA_BOB } from './motions';

const topOf = (geometry: THREE.BufferGeometry) => {
  geometry.computeBoundingBox();
  return geometry.boundingBox!.max.y;
};

const everyKind = {
  subjects: ['0,0'],
  targets: ['1,0'],
  selected: '2,0',
  focus: '3,0',
  blocked: ['4,0', '5,0'],
};

describe('框線和場景的前後關係', () => {
  it('框線照深度遮擋，不寫入深度', () => {
    const layer = createMarkLayer(() => 0.2);
    layer.show(everyKind);
    expect(layer.group.children.length).toBeGreaterThan(0);
    for (const child of layer.group.children) {
      const material = (child as THREE.Mesh).material as THREE.Material;
      expect(material.depthTest).toBe(true);
      expect(material.depthWrite).toBe(false);
    }
    layer.dispose();
  });

  it('走不到的格子：灰底黑灰框，每格兩層（底＋框），沒給就不畫', () => {
    const layer = createMarkLayer(() => 0.2);
    layer.show({ ...NO_MARKS, blocked: ['4,0', '5,0'] });
    expect(layer.group.children).toHaveLength(2);
    for (const child of layer.group.children) expect((child as THREE.InstancedMesh).count).toBe(2);
    layer.show(NO_MARKS);
    expect(layer.group.children).toHaveLength(0);
    layer.dispose();
  });

  it('海上的框線高過水紋和浮圈', () => {
    // 生物和泳者最大的縮放（含被選到時放大），再加海浪
    const water = Math.max(topOf(ripple(0.9, 0.45)) * 1.3 * 1.18, topOf(floatRing()) * 1.38);
    expect(MARK_HEIGHT.sea).toBeGreaterThan(SEA_PIECE_Y + water + SEA_BOB);
  });

  it.each(['beach', 'forest', 'mountain'] as const satisfies readonly Terrain[])(
    '%s：板塊的地面都在框線下面',
    (terrain) => {
      const rng = createRng(5);
      const raycaster = new THREE.Raycaster();
      const down = new THREE.Vector3(0, -1, 0);
      for (let variant = 0; variant < 4; variant++) {
        const mesh = new THREE.Mesh(
          tile(terrain, rng),
          new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
        );
        mesh.updateMatrixWorld();
        // 前半圈（靠鏡頭這側）沒有樹和山，打到的一定是地面
        for (let degrees = 10; degrees <= 170; degrees += 10) {
          for (const share of [0.8, 0.89, 0.98]) {
            const angle = (degrees * Math.PI) / 180;
            const radius = share * HEX_RADIUS * (Math.sqrt(3) / 2);
            raycaster.set(
              new THREE.Vector3(Math.cos(angle) * radius, 3, Math.sin(angle) * radius),
              down,
            );
            const [hit] = raycaster.intersectObject(mesh);
            if (hit) expect(hit.point.y).toBeLessThan(TILE_TOP[terrain] + MARK_HEIGHT.aboveTile);
          }
        }
      }
    },
  );

  it('晃動中的板塊，上面的框線跟著動；停下就回原位', () => {
    const layer = createMarkLayer(() => 0.42);
    layer.show({ ...NO_MARKS, targets: ['0,0', '1,0'] });
    const positions = () =>
      layer.group.children.flatMap((child) => {
        const mesh = child as THREE.InstancedMesh;
        const matrix = new THREE.Matrix4();
        return [0, 1].map((i) => {
          mesh.getMatrixAt(i, matrix);
          return new THREE.Vector3().setFromMatrixPosition(matrix).y;
        });
      });
    layer.follow(new Map([['0,0', new THREE.Matrix4().makeTranslation(0, 0.1, 0)]]));
    positions().forEach((y, i) => expect(y).toBeCloseTo(i % 2 === 0 ? 0.52 : 0.42));
    layer.follow(new Map());
    for (const y of positions()) expect(y).toBeCloseTo(0.42);
    layer.dispose();
  });
});
