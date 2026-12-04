/** 海中游動的姿態：鯊魚只露背鰭、鯨魚不噴水且沉得更深，尾鰭能上下拍 */
import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { shark, sharkFin, whale, whaleCruise } from './seaBodies';

const top = (geometry: THREE.BufferGeometry) => {
  geometry.computeBoundingBox();
  return geometry.boundingBox!.max.y;
};
/** 離水面（y = 0）最高的點在 x 的哪裡 */
const highestX = (geometry: THREE.BufferGeometry) => {
  const position = geometry.getAttribute('position');
  let best = { x: 0, y: -Infinity };
  for (let i = 0; i < position.count; i++) {
    if (position.getY(i) > best.y) best = { x: position.getX(i), y: position.getY(i) };
  }
  return best;
};

describe('鯊魚游動：只露背鰭', () => {
  it('露出水面的高度比整隻鯊魚矮得多，但看得見', () => {
    const fin = top(sharkFin());
    expect(fin).toBeGreaterThan(0.25);
    expect(fin).toBeLessThan(top(shark()) * 0.8);
  });
});

describe('鯨魚游動：不噴水、尾鰭上下拍', () => {
  it('沒有噴水柱：頂點比有噴水的少，也沒有高過噴水柱', () => {
    const [cruise, spouting] = [whaleCruise(), whale(1)];
    expect(cruise.getAttribute('position').count).toBeLessThan(
      spouting.getAttribute('position').count,
    );
    expect(top(cruise)).toBeLessThan(top(spouting));
  });

  it('尾鰭上下拍：往上拍時尾端比往下拍時高', () => {
    const [up, down] = [whaleCruise(0.3), whaleCruise(-0.3)];
    expect(highestX(up).y).toBeGreaterThan(highestX(down).y);
    expect(highestX(up).x).toBeLessThan(0); // 最高點在尾巴那一頭（朝 +x 游，尾巴在 -x）
  });
});
