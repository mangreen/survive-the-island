/** Island 專用的棋子：怪獸與火山。其餘（人物、木筏、海蛇、鯊魚）直接用 `paper/` 現成的零件。 */
import type * as THREE from 'three';
import { card, cross, ellipse, hexagon, merge, place, slab, type Point } from '../paper/cut';
import { PALETTE } from '../paper/palette';

/** 怪獸：朝 +x 的側面剪影，原點在身體中段的水面高度。原創造型：頭上兩支角、背上一排尖板、短手臂。 */
export function kaiju(): THREE.BufferGeometry {
  const body: Point[] = [
    [-0.86, 0.04],
    [-0.62, 0.2],
    [-0.4, 0.16],
    [-0.24, 0.34],
    [-0.16, 0.64],
    [0.0, 0.8],
    [0.16, 0.94],
    [0.42, 0.98],
    [0.62, 0.86],
    [0.72, 0.66],
    [0.6, 0.58],
    [0.66, 0.5],
    [0.4, 0.44],
    [0.3, 0.12],
    [0.12, 0.0],
    [-0.4, 0.0],
  ];
  const belly: Point[] = [
    [-0.2, 0.08],
    [0.16, 0.05],
    [0.26, 0.2],
    [0.3, 0.42],
    [0.1, 0.62],
    [-0.1, 0.48],
  ];
  const plates = [
    [-0.5, 0.2],
    [-0.36, 0.24],
    [-0.26, 0.38],
    [-0.2, 0.62],
    [-0.1, 0.76],
  ].map(([x, y]): Point[] => [
    [x! - 0.07, y!],
    [x! + 0.02, y! + 0.2],
    [x! + 0.09, y! - 0.02],
  ]);
  const horn = (x: number): Point[] => [
    [x, 0.9],
    [x + 0.14, 1.22],
    [x + 0.2, 0.94],
  ];
  const arm: Point[] = [
    [0.22, 0.36],
    [0.46, 0.3],
    [0.5, 0.22],
    [0.4, 0.2],
    [0.26, 0.24],
  ];
  const parts = [
    cross(body, PALETTE.kaiju, 0.06),
    place(card(belly, PALETTE.kaijuBelly, 0.07), 0, 0, 0),
    ...plates.map((points) => cross(points, PALETTE.kaijuPlate, 0.04)),
    cross(horn(0.3), PALETTE.kaijuPlate, 0.04),
    cross(horn(0.46), PALETTE.kaijuPlate, 0.04),
    cross(arm, PALETTE.kaiju, 0.05),
    place(card(ellipse(0.5, 0.78, 0.055, 0.055, 8), PALETTE.kaijuEye, 0.09), 0, 0, 0),
    // 水紋圈：平放在水面，讓怪獸看起來是站在水裡
    slab(ellipse(-0.05, 0, 0.98, 0.5, 18), PALETTE.seaFoam, 0, 0.012),
  ];
  return merge(parts);
}

/** 火山：深色岩座上立一座錐形山，山頂一圈岩漿，山腰幾道流下來的岩漿。朝鏡頭面為正面，不往前後延伸。 */
export function volcano(): THREE.BufferGeometry {
  const base = slab(hexagon(1.0), PALETTE.volcanoRock, 0, 0.2);
  const cone = (
    width: number,
    height: number,
    color: string,
    thickness: number,
  ): THREE.BufferGeometry =>
    cross(
      [
        [-width, 0.2],
        [-width * 0.28, height],
        [width * 0.28, height],
        [width, 0.2],
      ],
      color,
      thickness,
    );
  const streaks = [-0.25, 0.1, 0.32].map((x, i) =>
    place(
      card(
        [
          [-0.045, 0],
          [0.045, 0],
          [0.07 + i * 0.01, -0.5 + i * 0.05],
          [-0.03, -0.46],
        ],
        PALETTE.lava,
        0.03,
      ),
      x * 0.8,
      0.98,
      0.05,
    ),
  );
  return merge([
    base,
    cone(0.78, 0.9, PALETTE.volcanoRock, 0.06),
    place(cone(0.5, 0.88, PALETTE.volcanoRockLight, 0.05), 0, 0.01, 0),
    place(card(ellipse(0, 0, 0.22, 0.07, 10), PALETTE.lava, 0.08), 0, 0.9, 0),
    ...streaks,
  ]);
}
