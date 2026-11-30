import { describe, expect, it } from 'vitest';
import { dolphinPose, frameAt, sway } from './motions';

const times = { surface: 700, step: 600, dive: 700 };
const path = [
  { x: 0, z: 0 },
  { x: 2, z: 0 },
  { x: 1, z: 2 },
];

describe('dolphinPose', () => {
  it('從起點水下浮出', () => {
    const pose = dolphinPose(path, 0, times);
    expect(pose).toMatchObject({ x: 0, z: 0, phase: 'surface' });
    expect(pose.y).toBeLessThan(-1);
    expect(dolphinPose(path, 699, times).y).toBeGreaterThan(0);
  });

  it('照路徑一格一格游，往左走時鏡射', () => {
    expect(dolphinPose(path, 700 + 300, times)).toMatchObject({ x: 1, z: 0, facing: 1 });
    expect(dolphinPose(path, 700 + 900, times)).toMatchObject({ x: 1.5, z: 1, facing: -1 });
  });

  it('最後在終點潛下去，之後結束', () => {
    expect(dolphinPose(path, 700 + 1200 + 100, times)).toMatchObject({
      x: 1,
      z: 2,
      phase: 'dive',
    });
    const end = dolphinPose(path, 700 + 1200 + 700, times);
    expect(end.phase).toBe('done');
    expect(end.y).toBeLessThan(-1);
  });

  it('只走正上正下時也有固定的朝向', () => {
    const upright = [
      { x: 0, z: 0 },
      { x: 0, z: 2 },
    ];
    expect(dolphinPose(upright, 900, times).facing).toBe(1);
  });
});

describe('提示動作', () => {
  it('still 完全不動', () => {
    expect(sway('still', 1.23)).toEqual({ roll: 0, pitch: 0, lift: 0 });
  });

  it('換片會循環', () => {
    expect([0, 0.1, 0.2, 0.3, 0.4].map((t) => frameAt(t + 0.01, 10, 4))).toEqual([0, 1, 2, 3, 0]);
  });
});
