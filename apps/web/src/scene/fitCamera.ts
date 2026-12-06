import * as THREE from 'three';

export interface CameraFit {
  readonly distance: number;
  readonly target: THREE.Vector3;
}

/**
 * 找出能讓所有點留在畫面內的最近鏡頭距離，並讓內容上下置中。
 * camera 的 fov 與 aspect 由呼叫端先設好；函式會更新投影矩陣並移動 camera。
 * reserveBottom 是畫面下方要空出來放按鈕的高度比例（0 到 1）。
 */
export function fitCamera(
  camera: THREE.PerspectiveCamera,
  points: readonly THREE.Vector3[],
  elevationDegrees: number,
  margin = 0.03,
  reserveBottom = 0,
): CameraFit {
  // 投影座標的畫面高是 2；下緣往上抬，內容改以剩下區域的中線置中
  const floor = -1 + reserveBottom * 2;
  const elevation = THREE.MathUtils.degToRad(elevationDegrees);
  const direction = new THREE.Vector3(0, Math.sin(elevation), Math.cos(elevation));
  const target = new THREE.Vector3();
  const projected = new THREE.Vector3();
  // 投影要反映目前的 aspect
  camera.updateProjectionMatrix();

  const bounds = (distance: number) => {
    camera.position.copy(target).addScaledVector(direction, distance);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    let maxX = 0;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const point of points) {
      projected.copy(point).project(camera);
      maxX = Math.max(maxX, Math.abs(projected.x));
      minY = Math.min(minY, projected.y);
      maxY = Math.max(maxY, projected.y);
    }
    return { maxX, minY, maxY };
  };

  let distance = 0;
  for (let pass = 0; pass < 6; pass++) {
    let near = 1;
    let far = 1000;
    for (let i = 0; i < 32; i++) {
      const middle = (near + far) / 2;
      const { maxX, minY, maxY } = bounds(middle);
      const fits = Math.max(maxX, maxY) <= 1 - margin && minY >= floor + margin;
      if (fits) far = middle;
      else near = middle;
    }
    distance = far;
    if (pass < 5) {
      const { minY, maxY } = bounds(distance);
      const halfHeight = distance * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
      const offset = (minY + maxY) / 2 - reserveBottom;
      target.z -= (offset * halfHeight) / Math.sin(elevation);
    }
  }
  bounds(distance);
  return { distance, target };
}
