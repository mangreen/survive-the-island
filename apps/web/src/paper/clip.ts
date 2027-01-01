/**
 * 把幾何沿一個水平面切掉下半：水面以下的身體不畫（不透明的水紋圈只蓋得住身體的橫切面，
 * 尾巴、腳等水下的部分會從圈外露出來，所以直接切掉）。所有頂點屬性（顏色、法線、貼圖座標…）線性內插。
 * 切口在水面上，由水紋圈蓋住。
 */
import * as THREE from 'three';

export function clipBelow(source: THREE.BufferGeometry, y = 0): THREE.BufferGeometry {
  const geometry = source.index ? source.toNonIndexed() : source;
  const names = Object.keys(geometry.attributes);
  const attributes = names.map((name) => geometry.getAttribute(name) as THREE.BufferAttribute);
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  const out: number[][] = names.map(() => []);

  // 一個頂點 = 每個屬性的一段數字
  const vertexAt = (i: number): number[][] =>
    attributes.map((a) => Array.from({ length: a.itemSize }, (_, k) => a.getComponent(i, k)));
  const lerp = (a: number[][], b: number[][], t: number): number[][] =>
    a.map((part, p) => part.map((v, k) => v + (b[p]![k]! - v) * t));
  const push = (vertex: number[][]) => vertex.forEach((part, p) => out[p]!.push(...part));

  for (let i = 0; i + 2 < position.count; i += 3) {
    const tri = [vertexAt(i), vertexAt(i + 1), vertexAt(i + 2)];
    const height = [0, 1, 2].map((k) => position.getY(i + k) - y);
    // 對水平面做 Sutherland–Hodgman，留下 y >= 水面 的部分
    const kept: number[][][] = [];
    for (let k = 0; k < 3; k++) {
      const next = (k + 1) % 3;
      const [here, there] = [height[k]!, height[next]!];
      if (here >= 0) kept.push(tri[k]!);
      if (here >= 0 !== there >= 0) kept.push(lerp(tri[k]!, tri[next]!, here / (here - there)));
    }
    for (let k = 1; k + 1 < kept.length; k++) {
      push(kept[0]!);
      push(kept[k]!);
      push(kept[k + 1]!);
    }
  }

  const clipped = new THREE.BufferGeometry();
  names.forEach((name, p) => {
    const a = attributes[p]!;
    // 保留原本的陣列型別與 normalized，才能和別的幾何（水紋圈）合併
    const ArrayType = a.array.constructor as new (length: number) => ArrayLike<number>;
    const copy = new THREE.BufferAttribute(
      new ArrayType(out[p]!.length) as unknown as THREE.TypedArray,
      a.itemSize,
      a.normalized,
    );
    for (let i = 0; i < copy.count; i++) {
      for (let k = 0; k < a.itemSize; k++) copy.setComponent(i, k, out[p]![i * a.itemSize + k]!);
    }
    clipped.setAttribute(name, copy);
  });
  if (geometry !== source) geometry.dispose();
  return clipped;
}
