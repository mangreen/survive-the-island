import { describe, expect, it } from 'vitest';
import { SEA_LEVELS } from '../scene/seaStyles';
import { PLAIN_LOOK, levelWaterline, paperKaiju, type KaijuLook } from './kaijuPaper';
import { KAIJU_SEA, kaijuBody, kaijuGeometry, measureFit, seaTable, type SeaFit } from './kaijuSea';

const LEVELS = Array.from({ length: SEA_LEVELS }, (_, i) => i);

/** 水面（y=0）那一圈的切口點（x, z） */
function cutPoints(level: number, look: KaijuLook = PLAIN_LOOK): [number, number][] {
  const { paper, skin } = kaijuBody(level, look);
  const points: [number, number][] = [];
  for (const geometry of [paper, skin]) {
    if (!geometry) continue;
    const position = geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++)
      if (Math.abs(position.getY(i)) < 1e-3) points.push([position.getX(i), position.getZ(i)]);
  }
  return points;
}

const inside = ({ rx, rz, kx, kz }: SeaFit, [x, z]: [number, number]) =>
  ((x + kx) / rx) ** 2 + ((z + kz) / rz) ** 2 <= 1 + 1e-6;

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

  it('量測：剛好圈住所有切口點，而且圈比切口大一圈', () => {
    const { paper, skin } = kaijuBody(0);
    const fit = measureFit([paper, ...(skin ? [skin] : [])]);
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

describe('怪獸外觀選項：紙厚亮邊與皮膚紋理', () => {
  const colors = (look: KaijuLook) => {
    const { paper, skin } = paperKaiju(0, look);
    return [paper, skin].flatMap((g) => (g ? [Array.from(g.getAttribute('color').array)] : []));
  };

  it('預設是素色紙：沒有皮膚幾何，遊戲幾何只有紙與水兩組', () => {
    expect(paperKaiju(0).skin).toBeNull();
    const groups = kaijuGeometry(0).groups.map((group) => group.materialIndex);
    expect(new Set(groups)).toEqual(new Set([0, 1]));
  });

  it('亮邊：只改頂點顏色，輪廓（頂點位置）不變；越亮越淺', () => {
    const plain = paperKaiju(0, PLAIN_LOOK).paper;
    const soft = paperKaiju(0, { rim: 1, skin: null }).paper;
    const bright = paperKaiju(0, { rim: 2, skin: null }).paper;
    expect(Array.from(soft.getAttribute('position').array)).toEqual(
      Array.from(plain.getAttribute('position').array),
    );
    const sum = (g: typeof plain) =>
      Array.from(g.getAttribute('color').array).reduce((a, b) => a + b, 0);
    expect(sum(soft)).toBeGreaterThan(sum(plain));
    expect(sum(bright)).toBeGreaterThan(sum(soft));
  });

  it('亮邊只染紙的側面：正反面的顏色不變', () => {
    const plain = colors(PLAIN_LOOK)[0]!;
    const lit = colors({ rim: 2, skin: null })[0]!;
    const changed = lit.filter((v, i) => v !== plain[i]).length;
    expect(changed).toBeGreaterThan(0);
    // 大部分頂點（正反面與貼紙）不變：改變的只是輪廓那一圈的側面
    expect(changed / lit.length).toBeLessThan(0.3);
  });

  it('皮膚：身體殼、下顎、四肢另成一個幾何（用皮膚材質），遊戲幾何多一組 2', () => {
    const { paper, skin } = paperKaiju(0, { rim: 0, skin: 'lizard' });
    expect(skin).not.toBeNull();
    expect(skin!.getAttribute('uv')).toBeDefined();
    expect(skin!.getAttribute('position').count).toBeGreaterThan(200);
    expect(paper.getAttribute('position').count).toBeGreaterThan(200);
    const groups = kaijuGeometry(0, { rim: 0, skin: 'pebble' }).groups.map((g) => g.materialIndex);
    expect(new Set(groups)).toEqual(new Set([0, 1, 2]));
  });

  it('皮膚不改變外形：水紋圈在有皮膚、有亮邊時一樣蓋得住', () => {
    const look: KaijuLook = { rim: 2, skin: 'lizard' };
    for (const level of [0, 5, SEA_LEVELS - 1])
      for (const point of cutPoints(level, look))
        expect(inside(KAIJU_SEA[level]!, point)).toBe(true);
  });
});
