import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SEA_LEVELS } from '../scene/seaStyles';
import { levelWaterline, paperKaiju } from './kaijuPaper';
import {
  FACINGS,
  KAIJU_SEA,
  bodyGeometries,
  facingParts,
  ringGeometry,
  kaijuBody,
  fitFor,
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

  describe('朝左（左右鏡像）', () => {
    const cut = (level: number, mirror: boolean): [number, number][] => {
      const points: [number, number][] = [];
      for (const geometry of bodyGeometries(kaijuBody(level, mirror))) {
        const position = geometry.getAttribute('position');
        for (let i = 0; i < position.count; i++)
          if (Math.abs(position.getY(i)) < 1e-3) points.push([position.getX(i), position.getZ(i)]);
      }
      return points;
    };

    it.each(LEVELS)('第 %i 圈：朝左時水紋圈也蓋得住切口（圈心前後反過來）', (level) => {
      const fit = fitFor(KAIJU_SEA[level]!, true);
      expect(fit.kx).toBe(-KAIJU_SEA[level]!.kx);
      for (const point of cut(level, true)) expect(inside(fit, point)).toBe(true);
    });

    it('朝右不動：fitFor 原樣回傳', () => {
      expect(fitFor(KAIJU_SEA[3]!, false)).toBe(KAIJU_SEA[3]);
    });

    it('切口正好左右對稱（x 反過來，z 不變），所以四肢不會對不齊', () => {
      const right = cut(5, false)
        .map(([x, z]) => `${(-x).toFixed(3)},${z.toFixed(3)}`)
        .sort();
      const left = cut(5, true)
        .map(([x, z]) => `${x.toFixed(3)},${z.toFixed(3)}`)
        .sort();
      expect(left).toEqual(right);
    });

    it('鏡像後三角形的正面還是朝外（法線和繞向一致），不會被當成背面剔掉', () => {
      for (const mirror of [false, true]) {
        const geometry = kaijuBody(0, mirror).body;
        const position = geometry.getAttribute('position');
        const normal = geometry.getAttribute('normal');
        const index = geometry.getIndex();
        const count = index ? index.count : position.count;
        const vertex = (k: number) => (index ? index.getX(k) : k);
        let agree = 0;
        let total = 0;
        const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
        for (let t = 0; t + 2 < count; t += 3) {
          a.fromBufferAttribute(position, vertex(t));
          b.fromBufferAttribute(position, vertex(t + 1));
          c.fromBufferAttribute(position, vertex(t + 2));
          const face = b.sub(a).cross(c.sub(a));
          if (face.lengthSq() < 1e-12) continue;
          const n = new THREE.Vector3().fromBufferAttribute(normal, vertex(t));
          total++;
          if (face.dot(n) > 0) agree++;
        }
        expect(agree / total).toBeGreaterThan(0.98);
      }
    });
  });

  describe('六個走向（右、右後、右前、左、左後、左前）', () => {
    it('右後轉 +60°、右前轉 −60°，左邊三個是它們的鏡像', () => {
      expect(facingParts('right')).toEqual({ yaw: 0, mirror: false });
      expect(facingParts('rightBack').yaw).toBeCloseTo(Math.PI / 3);
      expect(facingParts('rightFront').yaw).toBeCloseTo(-Math.PI / 3);
      for (const side of ['', 'Back', 'Front']) {
        const right = facingParts(`right${side}` as (typeof FACINGS)[number]);
        const left = facingParts(`left${side}` as (typeof FACINGS)[number]);
        expect(left.yaw).toBe(right.yaw);
        expect(left.mirror).toBe(true);
        expect(right.mirror).toBe(false);
      }
    });

    it.each(FACINGS.filter((f) => f !== 'right' && f !== 'left'))(
      '%s：量出來的圈蓋得住每一格的切口點',
      (facing) => {
        const { yaw, mirror } = facingParts(facing);
        for (const level of LEVELS) {
          const body = bodyGeometries(kaijuBody(level, mirror, yaw));
          const fit = measureFit(body);
          const points: [number, number][] = [];
          for (const geometry of body) {
            const position = geometry.getAttribute('position');
            for (let i = 0; i < position.count; i++)
              if (Math.abs(position.getY(i)) < 1e-3)
                points.push([position.getX(i), position.getZ(i)]);
          }
          // 圈心 = 怪獸原點 − (kx, kz)；每個切口點都在橢圓裡
          for (const [x, z] of points) {
            const [dx, dz] = [(x + fit.kx) / fit.rx, (z + fit.kz) / fit.rz];
            expect(dx * dx + dz * dz).toBeLessThanOrEqual(1.0001);
          }
          expect(ringGeometry(fit).getAttribute('position').count).toBeGreaterThan(0);
        }
      },
    );
  });

  it('遊戲用的 kaijuGeometry：六個走向都做得出來，斜走的圈是量出來的', () => {
    for (const facing of FACINGS) {
      const { yaw, mirror } = facingParts(facing);
      const merged = kaijuGeometry(3, undefined, mirror, yaw);
      expect(merged.getAttribute('position').count).toBeGreaterThan(100);
      expect(merged.groups).toHaveLength(4);
      merged.dispose();
    }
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
