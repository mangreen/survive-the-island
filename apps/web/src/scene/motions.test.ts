import { describe, expect, it } from 'vitest';
import {
  PEEK_RISE_MS,
  along,
  arc,
  clashPose,
  dolphinPose,
  ejecta,
  frameAt,
  peekPose,
  sway,
  swirl,
  travelPose,
  volcanoPose,
  whirlpoolPose,
} from './motions';

const times = { surface: 700, step: 600, dive: 700 };
const path = [
  { x: 0, z: 0 },
  { x: 2, z: 0 },
  { x: 1, z: 2 },
];

describe('peekPose', () => {
  it('從水下冒出來', () => {
    expect(peekPose(0).y).toBeLessThan(-1);
    expect(peekPose(PEEK_RISE_MS).y).toBeCloseTo(0);
    expect(peekPose(0).sway).toBe(0);
  });

  it('停在水面附近輕輕晃，不會沉回去', () => {
    const later = Array.from({ length: 40 }, (_, i) => peekPose(PEEK_RISE_MS + i * 100));
    for (const { y, sway: lean } of later) {
      expect(Math.abs(y)).toBeLessThanOrEqual(0.05);
      expect(Math.abs(lean)).toBeLessThanOrEqual(0.16);
    }
    expect(Math.max(...later.map((pose) => Math.abs(pose.sway)))).toBeGreaterThan(0.1);
  });
});

describe('dolphinPose：帶著自己的海豚游（不浮出、不潛下）', () => {
  const carry = { surface: 0, step: 600, dive: 0 };
  const line = [
    { x: 0, z: 0 },
    { x: 1, z: 0 },
  ];

  it('一開始就在海面上游，不從水下冒出來', () => {
    const pose = dolphinPose(line, 0, carry);
    expect(pose.phase).toBe('swim');
    expect(pose.y).toBeGreaterThan(0);
  });

  it('游完一步就結束，沒有潛水那一段', () => {
    expect(dolphinPose(line, 599, carry).phase).toBe('swim');
    expect(dolphinPose(line, 600, carry)).toMatchObject({ x: 1, phase: 'done' });
  });
});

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
  it('rock 輕輕搖但不離水', () => {
    const moves = [0, 0.3, 0.7, 1.1].map((t) => sway('rock', t));
    expect(moves.every((m) => m.lift === 0)).toBe(true);
    expect(Math.max(...moves.map((m) => Math.abs(m.roll)))).toBeGreaterThan(0.03);
    expect(Math.max(...moves.map((m) => Math.abs(m.roll)))).toBeLessThanOrEqual(0.1);
  });

  it('still 完全不動', () => {
    expect(sway('still', 1.23)).toEqual({ roll: 0, pitch: 0, lift: 0 });
  });

  it('換片會循環', () => {
    expect([0, 0.1, 0.2, 0.3, 0.4].map((t) => frameAt(t + 0.01, 10, 4))).toEqual([0, 1, 2, 3, 0]);
  });
});

describe('大漩渦', () => {
  const times = { open: 700, swallow: 2000, calm: 1100 };

  it('先張開、再捲走、最後恢復平靜', () => {
    expect(whirlpoolPose(0, times)).toMatchObject({ phase: 'open', size: 0, pull: 0, ripple: 0 });
    expect(whirlpoolPose(700, times)).toMatchObject({ phase: 'swallow', size: 1, tileDown: 1 });
    expect(whirlpoolPose(2699, times).pull).toBeCloseTo(1, 2);
    expect(whirlpoolPose(3000, times).phase).toBe('calm');
    expect(whirlpoolPose(3800, times)).toMatchObject({ phase: 'done', size: 0, ripple: 1 });
  });

  it('漩渦只往同一個方向轉', () => {
    let last = 0;
    for (let ms = 0; ms <= 4200; ms += 100) {
      const { spin } = whirlpoolPose(ms, times);
      expect(spin).toBeGreaterThanOrEqual(last);
      last = spin;
    }
  });

  it('東西從原位出發，越轉越近，最後在中心消失', () => {
    const start = { x: 3, y: 0.6, z: 1 };
    const center = { x: 1, z: 1 };
    const first = swirl(start, center, 0);
    expect(first.x).toBeCloseTo(3);
    expect(first.y).toBeCloseTo(0.6);
    expect(first.scale).toBe(1);
    const middle = swirl(start, center, 0.6);
    expect(Math.hypot(middle.x - 1, middle.z - 1)).toBeLessThan(2);
    const end = swirl(start, center, 1);
    expect(end.x).toBeCloseTo(1);
    expect(end.y).toBeLessThan(-0.5);
    expect(end.scale).toBe(0);
  });
});

describe('火山爆發', () => {
  const times = { sink: 600, rise: 1700, erupt: 2800 };

  it('板塊先沉下去，火山才從海裡隆起，完全露出後噴發', () => {
    expect(volcanoPose(300, times)).toMatchObject({ phase: 'sink', risen: 0 });
    const half = volcanoPose(1450, times);
    expect(half.phase).toBe('rise');
    expect(half.risen).toBeCloseTo(0.5);
    expect(half.burst).toBeLessThan(0);
    expect(volcanoPose(2300, times)).toMatchObject({ phase: 'erupt', risen: 1, burst: 0 });
    expect(volcanoPose(6000, times)).toMatchObject({ phase: 'done', risen: 1, shake: 0 });
  });

  it('火山彈噴出後落回水面就消失', () => {
    expect(ejecta(0, 0, -2)).toBeNull();
    expect(ejecta(0, 1400, -2)?.y).toBeGreaterThan(-2);
    expect(ejecta(0, 5000, -2)).toBeNull();
  });
});

describe('生物場面的時間軸', () => {
  const times = { approach: 1000, strike: 2000, after: 500 };

  it('依序是游過去、動手、收尾、結束', () => {
    expect(clashPose(0, times)).toMatchObject({ phase: 'approach', glide: 0 });
    expect(clashPose(1000, times)).toMatchObject({ phase: 'strike', glide: 1, strike: 0 });
    expect(clashPose(2000, times)).toMatchObject({ phase: 'strike', strike: 0.5 });
    expect(clashPose(3200, times)).toMatchObject({ phase: 'after', strike: 1 });
    expect(clashPose(3500, times).phase).toBe('done');
  });

  it('沒有游過去的段落時，一開始就在動手', () => {
    expect(clashPose(0, { ...times, approach: 0 })).toMatchObject({ phase: 'strike', glide: 1 });
  });

  it('沿路徑走：經過每個點，方向跟著轉', () => {
    const route = [
      { x: 0, z: 0 },
      { x: 2, z: 0 },
      { x: 2, z: 2 },
    ];
    expect(along(route, 0)).toMatchObject({ x: 0, z: 0 });
    expect(along(route, 0.5)).toMatchObject({ x: 2, z: 0 });
    expect(along(route, 0.75)).toMatchObject({ x: 2, z: 1 });
    expect(along(route, 0.25).heading).toBeCloseTo(0);
    expect(along(route, 0.75).heading).toBeCloseTo(-Math.PI / 2);
    expect(along([{ x: 1, z: 1 }], 0.5)).toMatchObject({ x: 1, z: 1 });
  });

  it('拋物線在兩端是 0、中間是 1', () => {
    expect([arc(0), arc(0.5), arc(1)]).toEqual([0, 1, 0]);
  });
});

describe('travelPose', () => {
  const times = { lead: 500, leg: 400, tail: 600 };

  it('在海面游動的生物：不潛水，高度幾乎不變，走完整段', () => {
    const swim = { lead: 0, leg: 500, tail: 200 };
    for (const at of [0, 100, 250, 400, 600, 699]) {
      expect(Math.abs(travelPose('cruiser', 1, at, swim).lift)).toBeLessThan(0.05);
    }
    expect(travelPose('cruiser', 1, 250, swim).progress).toBeCloseTo(0.5, 5);
    expect(travelPose('cruiser', 1, 700, swim).phase).toBe('done');
  });

  it('游向安全島：前面輕輕起伏，最後一段爬上岸跳得較高，上岸後歡呼再落定', () => {
    const rescue = { lead: 0, leg: 500, tail: 900 };
    const swimBob = Math.max(
      ...[50, 125, 250, 375].map((at) => travelPose('rescue', 2, at, rescue).lift),
    );
    const climb = Math.max(
      ...[550, 625, 750, 875].map((at) => travelPose('rescue', 2, at, rescue).lift),
    );
    expect(climb).toBeGreaterThan(swimBob * 3);
    expect(travelPose('rescue', 2, 1000, rescue).progress).toBeCloseTo(1, 5);
    const cheers = [1100, 1250, 1400].map((at) => travelPose('rescue', 2, at, rescue));
    expect(cheers.every((pose) => pose.phase === 'tail')).toBe(true);
    expect(Math.max(...cheers.map((pose) => pose.lift))).toBeGreaterThan(0.1);
    const end = travelPose('rescue', 2, 1900, rescue);
    expect(end.phase).toBe('done');
    expect(end.lift).toBe(0);
  });

  it('生物：先潛下去、水下游過去、再浮上來', () => {
    expect(travelPose('creature', 1, 0, times).lift).toBeCloseTo(0, 5);
    const diving = travelPose('creature', 1, 250, times);
    expect(diving.phase).toBe('lead');
    expect(diving.lift).toBeLessThan(-0.3);
    expect(diving.tilt).toBeLessThan(0);
    const under = travelPose('creature', 1, 700, times);
    expect(under.phase).toBe('move');
    expect(under.lift).toBeLessThan(-1);
    const rising = travelPose('creature', 1, 1200, times);
    expect(rising.phase).toBe('tail');
    expect(rising.lift).toBeGreaterThan(-1.3);
    expect(rising.progress).toBe(1);
    expect(travelPose('creature', 1, 1500, times).phase).toBe('done');
  });

  it('人：一格跳一次，跳起來高、落地回到 0；游泳只輕輕起伏', () => {
    const t = { lead: 0, leg: 400, tail: 200 };
    expect(travelPose('explorer', 2, 200, t).lift).toBeGreaterThan(0.3);
    expect(travelPose('explorer', 2, 400, t).lift).toBeCloseTo(0, 5);
    expect(travelPose('explorer', 2, 200, t, true).lift).toBeLessThan(0.05);
    expect(travelPose('explorer', 2, 400, t).progress).toBeCloseTo(0.5, 5);
  });

  it('船：平順往前，沒有跳起來，到了慢慢停穩', () => {
    const t = { lead: 0, leg: 500, tail: 300 };
    const mid = travelPose('boat', 1, 250, t);
    expect(mid.progress).toBeCloseTo(0.5, 5);
    expect(Math.abs(mid.lift)).toBeLessThan(0.05);
    expect(travelPose('boat', 1, 799, t).progress).toBe(1);
  });
});
