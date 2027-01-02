import { describe, expect, it } from 'vitest';
import { SEA_LEVELS } from '../scene/seaStyles';
import { levelWaterline, paperKaiju } from './kaijuPaper';
import {
  KAIJU_SEA,
  bodyGeometries,
  kaijuBody,
  fitAt,
  kaijuGeometry,
  measureFit,
  seaTable,
  type SeaFit,
} from './kaijuSea';

const LEVELS = Array.from({ length: SEA_LEVELS }, (_, i) => i);

/** 水面（y=0）那一圈的切口點（x, z） */
function cutPoints(level: number): [number, number][] {
  const points: [number, number][] = [];
  for (const geometry of bodyGeometries(kaijuBody(level))) {
    const position = geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++)
      if (Math.abs(position.getY(i)) < 1e-3) points.push([position.getX(i), position.getZ(i)]);
  }
  return points;
}

/** 使用者用眼睛調的，允許差 5%（第 0 圈最邊緣的切口點差 1%） */
const TOLERANCE = 1.05;
const inside = ({ rx, rz, kx, kz }: SeaFit, [x, z]: [number, number]) =>
  ((x + kx) / rx) ** 2 + ((z + kz) / rz) ** 2 <= TOLERANCE;

describe('怪獸站在海裡', () => {
  it('每一圈（等高線）都有一組水紋圈參數，數值在合理範圍', () => {
    expect(KAIJU_SEA).toHaveLength(SEA_LEVELS);
    for (const fit of KAIJU_SEA) {
      expect(fit.rx).toBeGreaterThan(0.2);
      expect(fit.rx).toBeLessThan(1.6);
      expect(fit.rz).toBeGreaterThan(0.15);
      expect(fit.rz).toBeLessThan(1.2);
      expect(Math.abs(fit.kx)).toBeLessThan(0.8);
      expect(Math.abs(fit.kz)).toBeLessThan(0.8);
    }
  });

  it.each(LEVELS)('第 %i 圈：水紋圈蓋得住水面那一圈的身體（含近鏡頭的腳）', (level) => {
    const points = cutPoints(level);
    expect(points.length).toBeGreaterThan(3);
    for (const point of points) expect(inside(KAIJU_SEA[level]!, point)).toBe(true);
  });

  describe('轉向（8 個方向，先轉再後仰）', () => {
    const yawOf = (heading: number) => (heading * Math.PI) / 4;
    const cut = (level: number, yaw: number): [number, number][] => {
      const points: [number, number][] = [];
      for (const geometry of bodyGeometries(kaijuBody(level, yaw))) {
        const position = geometry.getAttribute('position');
        for (let i = 0; i < position.count; i++)
          if (Math.abs(position.getY(i)) < 1e-3) points.push([position.getX(i), position.getZ(i)]);
      }
      return points;
    };

    it('朝右（yaw 0）用使用者調的表；其他方向用量測的', () => {
      const body = kaijuBody(3);
      expect(fitAt(3, 0, body)).toBe(KAIJU_SEA[3]);
      expect(fitAt(3, Math.PI / 2, kaijuBody(3, Math.PI / 2))).not.toBe(KAIJU_SEA[3]);
    });

    it.each([1, 2, 3, 4, 5, 6, 7])('方向 %i：每一圈的水紋圈都蓋得住切口', (heading) => {
      for (const level of [0, 5, 11]) {
        const yaw = yawOf(heading);
        const fit = fitAt(level, yaw, kaijuBody(level, yaw));
        for (const point of cut(level, yaw)) expect(inside(fit, point)).toBe(true);
      }
    });

    it('朝左（180°）是朝右的左右鏡像（水面高度與範圍相同）', () => {
      const right = cut(5, 0).map(([x]) => x);
      const left = cut(5, Math.PI).map(([x]) => x);
      expect(Math.min(...left)).toBeCloseTo(-Math.max(...right), 1);
      expect(Math.max(...left)).toBeCloseTo(-Math.min(...right), 1);
    });
  });

  it('量測：剛好圈住所有切口點，而且圈比切口大一圈', () => {
    const fit = measureFit(bodyGeometries(kaijuBody(0)));
    const points = cutPoints(0);
    for (const point of points) expect(inside(fit, point)).toBe(true);
    const xs = points.map((p) => p[0]);
    expect(fit.rx).toBeGreaterThan((Math.max(...xs) - Math.min(...xs)) / 2);
  });

  it('水位：最淺只蓋腳掌、最深只露出頭，每一圈逐步升高', () => {
    for (let level = 1; level < SEA_LEVELS; level++)
      expect(levelWaterline(level)).toBeGreaterThan(levelWaterline(level - 1));
  });

  it('水面以下整個切掉，越深露出得越少', () => {
    const tops: number[] = [];
    for (const level of [0, 3, 6, 9, SEA_LEVELS - 1]) {
      const geometry = kaijuGeometry(level);
      const position = geometry.getAttribute('position');
      let [low, high] = [Infinity, -Infinity];
      for (let i = 0; i < position.count; i++) {
        low = Math.min(low, position.getY(i));
        high = Math.max(high, position.getY(i));
      }
      expect(low).toBeGreaterThan(-1e-4);
      tops.push(high);
    }
    for (let i = 1; i < tops.length; i++) expect(tops[i]!).toBeLessThan(tops[i - 1]!);
  });
});

describe('參數表文字（面板的「複製」）', () => {
  it('12 格各一行，貼回程式能還原同樣的數字', () => {
    const text = seaTable(KAIJU_SEA);
    const rows = [
      ...text.matchAll(/\{ rx: ([-\d.]+), rz: ([-\d.]+), kx: ([-\d.]+), kz: ([-\d.]+) \}/g),
    ];
    expect(rows).toHaveLength(SEA_LEVELS);
    rows.forEach((row, level) => {
      const fit = KAIJU_SEA[level]!;
      expect(Number(row[1])).toBeCloseTo(fit.rx, 2);
      expect(Number(row[2])).toBeCloseTo(fit.rz, 2);
      expect(Number(row[3])).toBeCloseTo(fit.kx, 2);
      expect(Number(row[4])).toBeCloseTo(fit.kz, 2);
    });
  });
});

describe('怪獸幾何分三件，遊戲用一個幾何、四組材質', () => {
  it('紙、身體、腹帶各有頂點；遊戲幾何 groups 是 0 紙、1 水、2 身體、3 腹帶', () => {
    const parts = paperKaiju(0);
    for (const geometry of [parts.paper, parts.body, parts.belly])
      expect(geometry.getAttribute('position').count).toBeGreaterThan(100);
    const groups = kaijuGeometry(0).groups.map((group) => group.materialIndex);
    expect(new Set(groups)).toEqual(new Set([0, 1, 2, 3]));
  });

  it('外觀選項只換材質：幾何裡沒有隨外觀變的東西（同一圈每次做出來一樣）', () => {
    const a = Array.from(paperKaiju(3).body.getAttribute('color').array);
    const b = Array.from(paperKaiju(3).body.getAttribute('color').array);
    expect(a).toEqual(b);
  });

  it('腹帶與身體殼都有 uv，皮膚紋理才貼得上去', () => {
    const { body, belly } = paperKaiju(0);
    expect(body.getAttribute('uv')).toBeDefined();
    expect(belly.getAttribute('uv')).toBeDefined();
  });
});
