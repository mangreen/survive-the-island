/** 每種演出演完都要收掉替身並通知放回真的棋子（殘影不能留在盤面上） */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createSpectacles, travelMillis, type Ghost, type TravelPlan } from './spectacles';

const ghost = (key: string, x: number): Ghost => ({
  key,
  geometry: new THREE.BoxGeometry(),
  base: new THREE.Matrix4().makeTranslation(x, 0, 0),
  isTile: false,
});

const plan = (patch: Partial<TravelPlan>): TravelPlan => ({
  key: 'creature:whale:1',
  role: 'creature',
  creature: 'whale',
  via: [],
  from: 'sea',
  to: 'sea',
  riders: [],
  times: { lead: 100, leg: 200, tail: 100 },
  ...patch,
});

/** 不是生物的棋子（人、船）：沒有 creature 欄位 */
const noCreature = (patch: Partial<TravelPlan>): TravelPlan => {
  const full: { -readonly [K in keyof TravelPlan]?: TravelPlan[K] } = plan(patch);
  delete full.creature;
  return full as TravelPlan;
};

function run(
  plans: readonly TravelPlan[],
  keys: readonly string[],
  arrivals: readonly string[] = keys,
) {
  const paper = new THREE.MeshBasicMaterial();
  const spectacles = createSpectacles(paper, paper);
  let ended = 0;
  spectacles.travel(
    plans,
    keys.map((key) => ghost(key, 0)),
    arrivals.map((key) => ghost(key, 4)),
    () => ended++,
  );
  const at = (ms: number) => spectacles.update(100 + ms / 1000, true);
  spectacles.update(100, true);
  return { spectacles, at, ended: () => ended };
}

describe('移動演出演完要收乾淨', () => {
  for (const [name, patch, key] of [
    ['海面游動的生物', { dive: false }, 'creature:whale:1'],
    ['潛行的生物', { dive: true }, 'creature:whale:1'],
    ['船', { role: 'boat', creature: undefined, key: 'boat:1' }, 'boat:1'],
    ['人', { role: 'explorer', creature: undefined, key: 'explorer:0' }, 'explorer:0'],
  ] as const) {
    it(`${name}：演到一半替身還在，演完收掉並放回真的`, () => {
      const plans = [plan(patch as Partial<TravelPlan>)];
      const { spectacles, at, ended } = run(plans, [key]);
      const length = travelMillis(plans);
      at(length / 2);
      expect(spectacles.group.children.length).toBe(1);
      expect(ended()).toBe(0);
      at(length + 50);
      expect(spectacles.group.children.length).toBe(0);
      expect(ended()).toBe(1);
    });
  }
});

describe('船航行時船頭朝前', () => {
  const yawOf = (mesh: THREE.Object3D) => {
    const m = (mesh as THREE.Mesh).matrix.elements;
    return Math.atan2(m[8]!, m[0]!);
  };
  const boat = noCreature({ role: 'boat', key: 'boat:1', via: [{ x: 2, z: 3 }] });

  it('航行中朝著前進的方向，載的人跟著轉；出發前和到了之後回到原本的角度', () => {
    const { spectacles, at } = run([boat], ['boat:1']);
    at(100);
    const [own] = spectacles.group.children as THREE.Group[];
    const mesh = own!.children.find((child) => (child as THREE.Mesh).isMesh)!;
    // 第一段從 (0,0) 往 (2,3)：朝向 -atan2(3,2)
    expect(yawOf(mesh)).toBeLessThan(-0.3);
    at(0);
    expect(Math.abs(yawOf(mesh))).toBeLessThan(0.01);
    at(travelMillis([boat]) + 1);
  });
});

describe('人游上安全島', () => {
  it('游泳、爬上岸、坐下三種樣子輪流出現，每個時刻只有一個替身看得到，演完收乾淨', () => {
    const rescue = noCreature({
      role: 'explorer',
      key: 'explorer:0',
      from: 'sea',
      to: 'safe',
      via: [{ x: 1, z: 0 }],
      times: { lead: 0, leg: 300, tail: 600 },
    });
    const { spectacles, at, ended } = run(
      [rescue],
      ['explorer:0'],
      ['explorer:0', 'explorer:0#climb'],
    );
    const [own] = spectacles.group.children as THREE.Group[];
    const meshes = () => own!.children.filter((child) => (child as THREE.Mesh).isMesh);
    const shown = () => meshes().filter((mesh) => mesh.visible).length;
    for (const ms of [0, 150, 450, 550, 700, 900, 1100]) {
      at(ms);
      expect(shown()).toBe(1);
    }
    at(travelMillis([rescue]) + 50);
    expect(spectacles.group.children.length).toBe(0);
    expect(ended()).toBe(1);
  });
});

describe('鯨魚游動', () => {
  it('全身前後晃：游的途中身體一下抬頭一下低頭', () => {
    const swim = plan({ dive: false, times: { lead: 0, leg: 1500, tail: 100 } });
    const { spectacles, at } = run([swim], ['creature:whale:1']);
    const [own] = spectacles.group.children as THREE.Group[];
    const mesh = own!.children.find((child) => (child as THREE.Mesh).isMesh)!;
    const pitches = [200, 450, 700, 950, 1200].map((ms) => {
      at(ms);
      return (mesh as THREE.Mesh).matrix.elements[1]!;
    });
    expect(Math.max(...pitches)).toBeGreaterThan(0.03);
    expect(Math.min(...pitches)).toBeLessThan(-0.03);
  });
});

describe('板塊單純沉下去', () => {
  const TIMES = { sink: 400, after: 200 };
  const meshOf = (group: THREE.Group, index: number) => {
    const meshes: THREE.Mesh[] = [];
    group.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) meshes.push(child as THREE.Mesh);
    });
    return meshes[index]!;
  };

  it('板塊和掉進海裡的人一起沉，演完收乾淨並通知結束', () => {
    const paper = new THREE.MeshBasicMaterial();
    const spectacles = createSpectacles(paper, paper);
    const tile: Ghost = { ...ghost('tile:0,0', 0), isTile: true };
    let ended = 0;
    spectacles.sink({ x: 0, z: 0 }, [tile, ghost('explorer:1', 0)], [], TIMES, () => ended++);
    const at = (ms: number) => spectacles.update(100 + ms / 1000, true);
    spectacles.update(100, true);
    at(200);
    expect(spectacles.group.children.length).toBe(1);
    expect(ended).toBe(0);
    at(700);
    expect(spectacles.group.children.length).toBe(0);
    expect(ended).toBe(1);
  });

  it('有游泳替身時：站在板塊上的人很早就收掉，游泳的人先浮出水面（板塊還沒沉完）', () => {
    const paper = new THREE.MeshBasicMaterial();
    const spectacles = createSpectacles(paper, paper);
    const tile: Ghost = { ...ghost('tile:0,0', 0), isTile: true };
    spectacles.sink(
      { x: 0, z: 0 },
      [tile, ghost('explorer:1', 0)],
      [ghost('explorer:1', 0)],
      TIMES,
      () => undefined,
    );
    spectacles.update(100, true);
    const group = () => spectacles.group.children[0] as THREE.Group;
    // 一開始游泳的人還沒出現（縮成 0），站著的人在
    spectacles.update(100.01, true);
    const scaleOf = (index: number) => meshOf(group(), index).matrix.elements[0]!;
    const standing = (index: number) => Math.abs(scaleOf(index));
    const before = [standing(1), standing(2)];
    // 過了五成：站著的收了、游泳的在
    spectacles.update(100.25, true);
    const after = [standing(1), standing(2)];
    expect(before[0]).toBeGreaterThan(0.5);
    expect(before[1]).toBeLessThan(0.5);
    expect(after[0]).toBeLessThan(0.01);
    expect(after[1]).toBeGreaterThan(0.5);
  });

  it('開局放棋子：從上方落下、落地後回到原位，演完收乾淨', () => {
    const paper = new THREE.MeshBasicMaterial();
    const spectacles = createSpectacles(paper, paper);
    let ended = 0;
    spectacles.place(
      { x: 0, z: 0 },
      [ghost('boat:1', 0)],
      true,
      { drop: 300, after: 200 },
      () => ended++,
    );
    spectacles.update(100, true);
    const group = () => spectacles.group.children[0] as THREE.Group;
    const height = () => meshOf(group(), 0).matrix.elements[13]!;
    spectacles.update(100.01, true);
    const high = height();
    spectacles.update(100.15, true);
    const mid = height();
    spectacles.update(100.3, true);
    const landed = height();
    expect(high).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(landed);
    expect(landed).toBeCloseTo(0, 1);
    spectacles.update(100.6, true);
    expect(spectacles.group.children.length).toBe(0);
    expect(ended).toBe(1);
  });

  it('翻出船：人先浮出水面，船等人浮上來才出現，演完收乾淨', () => {
    const paper = new THREE.MeshBasicMaterial();
    const spectacles = createSpectacles(paper, paper);
    const tile: Ghost = { ...ghost('tile:0,0', 0), isTile: true };
    let ended = 0;
    spectacles.surface(
      'boat',
      { x: 0, z: 0 },
      [tile, ghost('boat:1', 0)],
      [ghost('explorer:1', 0)],
      { sink: 400, rise: 400, after: 200 },
      () => ended++,
    );
    spectacles.update(100, true);
    const group = () => spectacles.group.children[0] as THREE.Group;
    spectacles.update(100.2, true);
    // 0.2 秒：人已經浮出、船還沒出現
    expect(meshOf(group(), 2).visible).toBe(true);
    expect(meshOf(group(), 1).visible).toBe(false);
    spectacles.update(100.6, true);
    expect(meshOf(group(), 1).visible).toBe(true);
    spectacles.update(101.2, true);
    expect(spectacles.group.children.length).toBe(0);
    expect(ended).toBe(1);
  });

  it('動態關掉時直接跳到最後、不留殘影', () => {
    const paper = new THREE.MeshBasicMaterial();
    const spectacles = createSpectacles(paper, paper);
    let ended = 0;
    spectacles.sink(
      { x: 0, z: 0 },
      [{ ...ghost('tile:0,0', 0), isTile: true }],
      [],
      TIMES,
      () => ended++,
    );
    spectacles.update(100, false);
    spectacles.update(100.01, false);
    expect(spectacles.group.children.length).toBe(0);
    expect(ended).toBe(1);
  });
});

describe('人物自己游進生物那格再被吃', () => {
  const times = { approach: 1000, strike: 1000, after: 200 };
  for (const kind of ['shark', 'serpent', 'whale'] as const) {
    it(`${kind}：先游到那一格，再下口；演完通知放回`, () => {
      const paper = new THREE.MeshBasicMaterial();
      const spectacles = createSpectacles(paper, paper);
      let ended = 0;
      // 人在 x=-3 的隔壁格，生物和攻擊目標在原點
      const hunter = ghost(`creature:${kind}:0`, 0);
      const person = ghost('explorer:3', -3);
      spectacles.attack(
        kind,
        [{ x: 0, z: 0 }],
        [hunter, person],
        new Set(),
        times,
        () => ended++,
        new Map([
          [
            'explorer:3',
            [
              { x: -1.5, z: 0 },
              { x: 0, z: 0 },
            ],
          ],
        ]),
      );
      const personAt = () => {
        const mesh = spectacles.group.children[0]!.children.find(
          (child) => child instanceof THREE.Mesh && child.matrixAutoUpdate === false,
        );
        return mesh;
      };
      spectacles.update(100, true);
      const x = (ms: number) => {
        spectacles.update(100 + ms / 1000, true);
        const meshes = spectacles.group.children[0]!.children.filter(
          (child): child is THREE.Mesh => child instanceof THREE.Mesh && !child.matrixAutoUpdate,
        );
        // 第二個是人
        return new THREE.Vector3().setFromMatrixPosition(meshes[1]!.matrix).x;
      };
      expect(personAt()).toBeDefined();
      const start = x(0);
      const middle = x(500);
      const landed = x(1000);
      expect(start).toBeCloseTo(-3, 1);
      expect(middle).toBeGreaterThan(start);
      expect(Math.abs(landed)).toBeLessThan(0.5);
      spectacles.update(100 + 2.3, true);
      expect(ended).toBe(1);
    });
  }
});

describe('烏賊的場面', () => {
  const times = { approach: 600, strike: 1000, after: 200 };
  const sample = (build: (s: ReturnType<typeof createSpectacles>, onEnd: () => void) => void) => {
    const paper = new THREE.MeshBasicMaterial();
    const spectacles = createSpectacles(paper, paper);
    let ended = 0;
    build(spectacles, () => ended++);
    spectacles.update(100, true);
    const matrices = () =>
      spectacles.group.children[0]?.children.flatMap((child) =>
        child instanceof THREE.Mesh ? [child.matrix.elements] : [],
      ) ?? [];
    return { spectacles, matrices, ended: () => ended };
  };

  it('烏賊吃人：每個時刻矩陣都是有限的數；演完通知放回', () => {
    const { spectacles, matrices, ended } = sample((s, onEnd) =>
      s.attack(
        'squid',
        [
          { x: -2, z: 0 },
          { x: 0, z: 0 },
        ],
        [ghost('squid:1', -2), ghost('explorer:3', 1)],
        new Set(),
        times,
        onEnd,
      ),
    );
    for (let ms = 0; ms <= 1800; ms += 100) {
      spectacles.update(100 + ms / 1000, true);
      for (const m of matrices()) expect(m.every(Number.isFinite)).toBe(true);
    }
    spectacles.update(103, true);
    expect(ended()).toBe(1);
  });

  it('烏賊吃人：長觸手伸出去、跟著人拉回來，吞下後收起來', () => {
    const { spectacles, ended } = sample((s, onEnd) =>
      s.attack(
        'squid',
        [
          { x: -2, z: 0 },
          { x: 0, z: 0 },
        ],
        [ghost('squid:1', -2), ghost('explorer:3', 1)],
        new Set(),
        times,
        onEnd,
      ),
    );
    const visible = () =>
      spectacles.group.children[0]!.children.filter(
        (child) => child instanceof THREE.Mesh && child.visible,
      ).length;
    let most = 0;
    for (let ms = 0; ms <= 1800; ms += 50) {
      spectacles.update(100 + ms / 1000, true);
      most = Math.max(most, visible());
    }
    // 兩個替身以外，還有一條 12 節的觸手
    expect(most).toBeGreaterThanOrEqual(2 + 12);
    spectacles.update(103, true);
    expect(ended()).toBe(1);
  });

  it('烏賊被防禦趕走、鯨魚被烏賊趕走：矩陣有限、演完通知放回', () => {
    for (const [kind, key] of [
      ['squid', 'squid:1'],
      ['whale', 'creature:whale:2'],
    ] as const) {
      const { spectacles, matrices, ended } = sample((s, onEnd) =>
        s.repel(kind, { x: 1, z: 1 }, [ghost(key, 1)], { strike: 1000, after: 200 }, onEnd),
      );
      for (let ms = 0; ms <= 1200; ms += 100) {
        spectacles.update(100 + ms / 1000, true);
        for (const m of matrices()) expect(m.every(Number.isFinite)).toBe(true);
      }
      spectacles.update(103, true);
      expect(ended(), kind).toBe(1);
    }
  });

  it('鯨魚撞走烏賊：烏賊被拋起、縮小；演完通知放回', () => {
    const { spectacles, ended } = sample((s, onEnd) =>
      s.attack(
        'whale',
        [
          { x: -2, z: 0 },
          { x: 0, z: 0 },
        ],
        [ghost('creature:whale:2', -2), ghost('squid:1', 0)],
        new Set(),
        times,
        onEnd,
      ),
    );
    const scaleOf = () => {
      const meshes = spectacles.group.children[0]!.children.filter(
        (child): child is THREE.Mesh => child instanceof THREE.Mesh && !child.matrixAutoUpdate,
      );
      return new THREE.Vector3().setFromMatrixScale(meshes[1]!.matrix).x;
    };
    spectacles.update(100.7, true);
    const before = scaleOf();
    spectacles.update(101.7, true);
    expect(scaleOf()).toBeLessThan(before);
    spectacles.update(103, true);
    expect(ended()).toBe(1);
  });
});
