/** 兩棲棋子在陸上和海裡各有一種外形：海裡的下半身沉在水中，只露出上半身和水波。 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { explorerForms } from './pieces';
import { PALETTE, PLAYER_COLORS } from './palette';
import { SURFACES } from './surfaces';

function bounds(geometry: THREE.BufferGeometry): THREE.Box3 {
  geometry.computeBoundingBox();
  return geometry.boundingBox!;
}

function hasWater(geometry: THREE.BufferGeometry): boolean {
  const surface = geometry.getAttribute('surface');
  const channel = SURFACES.indexOf('water');
  return Array.from({ length: surface.count }).some((_, i) => surface.getComponent(i, channel) > 0);
}

/** 指定紙色的所有頂點 */
function vertices(geometry: THREE.BufferGeometry, color: string): THREE.Vector3[] {
  const position = geometry.getAttribute('position');
  const colors = geometry.getAttribute('color');
  const want = new THREE.Color(color);
  return Array.from({ length: position.count }, (_, i) => i)
    .filter(
      (i) =>
        Math.abs(colors.getX(i) - want.r) < 1e-4 &&
        Math.abs(colors.getY(i) - want.g) < 1e-4 &&
        Math.abs(colors.getZ(i) - want.b) < 1e-4,
    )
    .map((i) => new THREE.Vector3().fromBufferAttribute(position, i));
}

/** 這裡只量人物本身的外形；頭頂的形狀標誌（編號 -1 表示沒有）另外在 playerShapes.test.ts 測 */
const BARE = -1;

describe('人物的陸上與海中外形', () => {
  it.each(PLAYER_COLORS)('%s：海中下半身沉入水裡，露出的高度明顯比陸上矮', (color) => {
    const { land, sea } = explorerForms(color, BARE);
    expect(bounds(sea).max.y).toBeLessThan(bounds(land).max.y * 0.75);
    // 水波下方不能露出身體
    expect(bounds(sea).min.y).toBeGreaterThanOrEqual(-0.02);
  });

  it.each(PLAYER_COLORS)('%s：海中仍看得出是哪位玩家', (color) => {
    expect(vertices(explorerForms(color, BARE).sea, color).some((p) => p.y > 0.1)).toBe(true);
  });

  it('只有海中外形帶水波', () => {
    const { land, sea } = explorerForms(PLAYER_COLORS[0], BARE);
    expect(hasWater(sea)).toBe(true);
    expect(hasWater(land)).toBe(false);
  });

  it('浮圈用陸上底座的奶油色，看得出是同一個棋子', () => {
    const { land, sea } = explorerForms(PLAYER_COLORS[0], BARE);
    for (const form of [land, sea]) {
      expect(vertices(form, PALETTE.cream).some((p) => p.y < 0.06)).toBe(true);
    }
  });

  it('浮圈只比陸上底座大一點，奶油色圈是細的一道', () => {
    const { land, sea } = explorerForms(PLAYER_COLORS[0], BARE);
    const reach = (form: THREE.BufferGeometry, color: string) =>
      Math.max(...vertices(form, color).map((p) => Math.hypot(p.x, p.z)));
    const outer = reach(sea, PALETTE.cream);
    expect(outer).toBeGreaterThan(reach(land, PALETTE.cream));
    expect(outer).toBeLessThan(0.27);
    // 中間的水面蓋掉內側，露出來的奶油色寬度
    const band = outer - reach(sea, PALETTE.seaLight);
    expect(band).toBeGreaterThan(0.025);
    expect(band).toBeLessThan(0.05);
  });

  it('胸前有一片浪：俯視看得到浪蓋住胸口下緣，上面仍露出胸口', () => {
    const { land, sea } = explorerForms(PLAYER_COLORS[0], BARE);
    const wave = vertices(sea, PALETTE.seaFoam);
    expect(wave.length).toBeGreaterThan(0);
    expect(vertices(land, PALETTE.seaFoam)).toHaveLength(0);
    // 不超出浮圈的水面
    expect(Math.max(...wave.map((p) => Math.hypot(p.x, p.z)))).toBeLessThan(0.22);

    // 橫向畫面的鏡頭俯角是 56 度，換算成畫面上的高低
    const elevation = THREE.MathUtils.degToRad(56);
    const onScreen = (p: THREE.Vector3) => p.y * Math.cos(elevation) - p.z * Math.sin(elevation);
    const crest = Math.max(...wave.map(onScreen));
    // 胸口正面的紙片在 z = 0 附近，水面以上
    const chest = vertices(sea, PLAYER_COLORS[0])
      .filter((p) => Math.abs(p.z) < 0.03 && p.y < 0.2 && Math.abs(p.x) < 0.2)
      .map(onScreen);
    expect(crest).toBeGreaterThan(Math.min(...chest) + 0.02);
    // 浪是矮的：最多蓋到胸口露出部分的三分之一
    const [low, high] = [Math.min(...chest), Math.max(...chest)];
    expect(crest).toBeLessThan(low + (high - low) / 3);
  });

  it('身體歪向一邊漂著', () => {
    const middle = (form: THREE.BufferGeometry, above: number) => {
      const xs = vertices(form, PLAYER_COLORS[0])
        .filter((p) => p.y > above)
        .map((p) => p.x);
      return (Math.min(...xs) + Math.max(...xs)) / 2;
    };
    const { land, sea } = explorerForms(PLAYER_COLORS[0], BARE);
    // 最高處是帽子：陸上正中，海中偏向一側
    expect(Math.abs(middle(land, 0.6))).toBeLessThan(0.02);
    expect(middle(sea, 0.44)).toBeLessThan(-0.08);
  });

  it('只舉起一隻手', () => {
    const skin = vertices(explorerForms(PLAYER_COLORS[0], BARE).sea, PALETTE.skin);
    // 頭往左歪，右邊高處的膚色只會是手；左邊沒有伸出去的手
    expect(skin.some((p) => p.x > 0.08 && p.y > 0.34)).toBe(true);
    expect(skin.some((p) => p.x < -0.26)).toBe(false);
  });
});
