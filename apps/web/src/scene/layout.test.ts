import { applyAction, createGame, createRandom, viewFor } from '@sti/rules';
import { PLAYER_COUNTS, escapingAction, settings } from '@sti/rules/testing';
import { describe, expect, it } from 'vitest';
import { toWorld } from '../board/atlantis';
import { demoLayout } from './demoLayout';
import {
  SEA_PIECE_Y,
  SEA_SHIFT,
  arrange,
  jitter,
  shareCell,
  shareTile,
  type BoardLayout,
} from './layout';
import { CAMPS, CAMP_RADIUS, CELLS, HEX_RADIUS, hexKey } from '../board/atlantis';
import { campOutward, cellAtPoint, isleAtPoint } from './layout';
import { viewLayout } from './viewLayout';

const HEIGHTS = { tileTop: { beach: 0.2, forest: 0.3, mountain: 0.4 }, isleTop: 0.1 };

const EMPTY: BoardLayout = {
  tiles: [],
  explorers: [],
  boats: [],
  serpents: [],
  sharks: [],
  whales: [],
};

const spotKey = ({ x, z }: { x: number; z: number }) => `${x.toFixed(3)} ${z.toFixed(3)}`;

describe('arrange', () => {
  it('同一格的東西不會放在同一點', () => {
    for (const share of [shareCell, shareTile]) {
      for (let count = 2; count <= 12; count++) {
        const spots = Array.from({ length: count }, (_, i) => share(i, count));
        expect(new Set(spots.map((s) => spotKey({ x: s.dx, z: s.dz }))).size).toBe(count);
        // 不能跑到隔壁格
        for (const s of spots) expect(Math.hypot(s.dx, s.dz)).toBeLessThan(0.9);
      }
    }
  });

  it('單獨一個海上棋子放在格子正中間（生物只多一個固定的平移，讓圈和身體都在格內）', () => {
    const hex = { c: 3, r: 1 };
    const [piece] = arrange({ ...EMPTY, sharks: [hex] }, HEIGHTS);
    const { x, z } = toWorld(hex);
    expect(spotKey(piece!)).toBe(spotKey({ x: x + SEA_SHIFT.shark.x, z: z + SEA_SHIFT.shark.z }));
    const [boat] = arrange({ ...EMPTY, boats: [hex] }, HEIGHTS);
    expect(spotKey(boat!)).toBe(spotKey({ x, z }));
  });

  it('停在海裡的海豚腳下有平放的水紋圈：載人、不載人都有，並跟著海豚的鍵與起伏', () => {
    const hex = { c: 2, r: 2 };
    const swimmer = { hex, player: 1, onTile: false, id: 7 };
    for (const dolphins of [[{ hex, id: 3 }], [{ hex, id: 3, protects: 7 }]]) {
      const pieces = arrange({ ...EMPTY, dolphins, explorers: [swimmer] }, HEIGHTS);
      const dolphin = pieces.find((p) => p.kind === 'dolphin')!;
      const rings = pieces.filter((p) => p.kind === 'ripple');
      expect(rings).toHaveLength(1);
      const ring = rings[0]!;
      expect(ring.key).toBe('ripple:dolphin:3');
      expect(ring.bob).toBe(dolphin.bob);
      expect(ring.yaw).toBe(dolphin.yaw);
      // 平放：不抬頭、不後仰；高度在水面，不跟著海豚下沉或抬高
      expect(ring.tilt).toBeUndefined();
      expect(ring.lean).toBeUndefined();
      expect(ring.y).toBeCloseTo(SEA_PIECE_Y, 6);
    }
  });

  it('烏賊放在海裡，鍵與引擎編號一致；和其他海中棋子共用一格時不重疊', () => {
    const hex = { c: 1, r: 1 };
    const pieces = arrange(
      {
        ...EMPTY,
        squids: [hex],
        sharks: [hex],
        ids: { boats: [], serpents: [], sharks: [4], whales: [], squids: [9] },
      },
      HEIGHTS,
    );
    const squid = pieces.find((p) => p.kind === 'squid')!;
    expect(squid.key).toBe('squid:9');
    const shark = pieces.find((p) => p.kind === 'shark')!;
    expect(Math.hypot(squid.x - shark.x, squid.z - shark.z)).toBeGreaterThan(0.3);
    // 沒開烏賊的局面不會多出棋子
    expect(arrange({ ...EMPTY, sharks: [hex] }, HEIGHTS).some((p) => p.kind === 'squid')).toBe(
      false,
    );
  });

  it('沒有編號的海豚也有水紋圈，只是沒有鍵', () => {
    const [, ring] = arrange({ ...EMPTY, dolphins: [{ hex: { c: 2, r: 2 } }] }, HEIGHTS);
    expect(ring?.kind).toBe('ripple');
    expect(ring?.key).toBeUndefined();
  });

  it('海豚放在格子裡；受保護的泳者騎在牠背上，跟著一起起伏、不另外占位', () => {
    const hex = { c: 2, r: 2 };
    const swimmer = { hex, player: 1, onTile: false, id: 7 };
    const other = { hex, player: 2, onTile: false, id: 8 };
    const pieces = arrange(
      { ...EMPTY, dolphins: [{ hex, id: 3, protects: 7 }], explorers: [swimmer, other] },
      HEIGHTS,
    );
    const dolphin = pieces.find((p) => p.kind === 'dolphin')!;
    const rider = pieces.find((p) => p.key === 'explorer:7')!;
    const free = pieces.find((p) => p.key === 'explorer:8')!;
    // 載人：繞胸鰭接點抬頭，尾巴沉下去
    expect(dolphin.pivot).toBeDefined();
    expect(dolphin.tilt).toBeGreaterThan(0);
    expect(dolphin.key).toBe('dolphin:3');
    expect(rider.on).toBe('dolphin:3');
    expect(rider.bob).toBe(dolphin.bob);
    expect(rider.y).toBeGreaterThan(dolphin.y);
    expect(free.on).toBeUndefined();
    // 海豚與沒受保護的泳者共用格子，只算兩個位置
    expect(new Set([dolphin, free].map(spotKey)).size).toBe(2);
  });

  it('海豚的方向一律讓尾巴朝裡側：不論載不載人、放在哪一格，尾鰭都不會翘出水面', () => {
    for (let c = 0; c < 12; c++) {
      const hex = { c, r: 2 };
      const swimmer = { hex, player: 1, onTile: false, id: 7 };
      const pieces = arrange(
        {
          ...EMPTY,
          dolphins: [{ hex, id: c, ...(c % 2 ? { protects: 7 } : {}) }],
          explorers: [swimmer],
        },
        HEIGHTS,
      );
      const { yaw } = pieces.find((p) => p.kind === 'dolphin')!;
      expect(yaw).toBeGreaterThanOrEqual(-0.45);
      expect(yaw).toBeLessThanOrEqual(-0.15);
    }
  });

  it('沒有保護誰的海豚單獨放在正中間；保護的人不在同一格時當作沒有', () => {
    const hex = { c: 3, r: 1 };
    const [alone] = arrange({ ...EMPTY, dolphins: [{ hex, id: 0 }] }, HEIGHTS);
    expect(spotKey(alone!)).toBe(spotKey(toWorld(hex)));
    // 沒載人：和選人時探頭一樣抬著頭，不繞接點轉
    expect(alone!.tilt).toBeGreaterThan(0);
    expect(alone!.pivot).toBeUndefined();
    const far = { hex: { c: 4, r: 1 }, player: 0, onTile: false, id: 5 };
    const pieces = arrange(
      { ...EMPTY, dolphins: [{ hex, id: 0, protects: 5 }], explorers: [far] },
      HEIGHTS,
    );
    expect(pieces.find((p) => p.key === 'explorer:5')!.on).toBeUndefined();
  });

  it('坐船的人跟著船起伏，三個座位分開', () => {
    const hex = { c: 2, r: 2 };
    const rider = { hex, player: 0, onTile: false, boat: 0 };
    const pieces = arrange({ ...EMPTY, boats: [hex], explorers: [rider, rider, rider] }, HEIGHTS);
    const boat = pieces.find((p) => p.kind === 'boat')!;
    const riders = pieces.filter((p) => p.kind === 'explorer');
    expect(riders.map((p) => p.bob)).toEqual([boat.bob, boat.bob, boat.bob]);
    expect(new Set(riders.map(spotKey)).size).toBe(3);
  });

  it('別格有變動時，沒動的棋子位置和轉向不變', () => {
    const layout = demoLayout('full', 4);
    const before = arrange(layout, HEIGHTS);
    const after = arrange({ ...layout, whales: layout.whales.slice(1) }, HEIGHTS);
    const gone = toWorld(layout.whales[0]!);
    const untouched = before.filter((p) => Math.hypot(p.x - gone.x, p.z - gone.z) > 1);
    expect(untouched.length).toBeGreaterThan(50);
    for (const piece of untouched) expect(after).toContainEqual(piece);
  });

  it('jitter 固定且落在 0 到 1', () => {
    expect(jitter('a')).toBe(jitter('a'));
    for (const text of ['', 'a', 'boat 1,2 0']) {
      expect(jitter(text)).toBeGreaterThanOrEqual(0);
      expect(jitter(text)).toBeLessThan(1);
    }
  });
});

describe('安全島營地', () => {
  const near = (piece: { x: number; z: number }, isle: number) =>
    Math.hypot(piece.x - CAMPS[isle]!.x, piece.z - CAMPS[isle]!.z);
  const rescued = (isle: number, players: number[]) => players.map((player) => ({ player, isle }));

  // 回歸：曾經用紙色決定放哪座島，右下上岸的人出現在左上
  it.each([0, 1, 2, 3])('在 %i 號島上岸的人只出現在那座島，和紙色無關', (isle) => {
    const pieces = arrange({ ...EMPTY, rescued: rescued(isle, [0, 1, 2, 3, 4, 5]) }, HEIGHTS);
    const people = pieces.filter((p) => p.kind === 'explorer');
    expect(people).toHaveLength(6);
    for (const person of people) {
      expect(near(person, isle)).toBeLessThan(CAMP_RADIUS + 0.3);
      expect(person).toMatchObject({ habitat: 'camp' });
    }
  });

  it('獲救的人面向營火，不是面向螢幕', () => {
    const pieces = arrange({ ...EMPTY, rescued: rescued(1, [0, 1, 2, 3, 4, 5]) }, HEIGHTS);
    for (const person of pieces.filter((p) => p.kind === 'explorer')) {
      const [toX, toZ] = [CAMPS[1]!.x - person.x, CAMPS[1]!.z - person.z];
      const length = Math.hypot(toX, toZ);
      // 棋子前方 (sin yaw, cos yaw) 和「指向火堆」的方向一致
      const facing = (Math.sin(person.yaw) * toX + Math.cos(person.yaw) * toZ) / length;
      expect(facing).toBeGreaterThan(0.999);
    }
  });

  it('獲救的人先坐在靠草地（島的外側）那一邊，面向營火就是望著棋盤', () => {
    for (const isle of [0, 1, 2, 3]) {
      const out = campOutward(CAMPS[isle]!);
      const pieces = arrange({ ...EMPTY, rescued: rescued(isle, [0, 1, 2, 3]) }, HEIGHTS);
      const people = pieces.filter(
        (p) => p.kind === 'explorer' && near(p, isle) < CAMP_RADIUS + 0.3,
      );
      expect(people).toHaveLength(4);
      for (const person of people) {
        const along = (person.x - CAMPS[isle]!.x) * out.x + (person.z - CAMPS[isle]!.z) * out.z;
        expect(along).toBeGreaterThan(0.3);
      }
    }
  });

  it('同色的人連著坐：同一位玩家的人在圓周上相鄰', () => {
    const pieces = arrange({ ...EMPTY, rescued: rescued(0, [0, 0, 0, 1, 1, 2]) }, HEIGHTS);
    const people = pieces.filter((p) => p.kind === 'explorer');
    const angle = (p: (typeof people)[number]) => Math.atan2(p.x - CAMPS[0]!.x, p.z - CAMPS[0]!.z);
    const order = [...people].sort((a, b) => angle(a) - angle(b)).map((p) => p.player);
    // 沿圓周數一圈，顏色最多換 3 次（3 種顏色各一段）
    const changes = order.filter((player, i) => player !== order[(i + 1) % order.length]).length;
    expect(changes).toBeLessThanOrEqual(3);
  });

  it('營地和任何棋盤格（含碼頭）都不重疊', () => {
    for (const camp of CAMPS) {
      for (const hex of CELLS) {
        const cell = toWorld(hex);
        expect(Math.hypot(cell.x - camp.x, cell.z - camp.z), `${hexKey(hex)}`).toBeGreaterThan(
          HEX_RADIUS + CAMP_RADIUS * 0.9,
        );
      }
    }
  });

  it('坐滿 40 人也各有位置，而且不擋到上岸格', () => {
    const crowd = Array.from({ length: 40 }, (_, i) => i % 4);
    const pieces = arrange({ ...EMPTY, rescued: rescued(3, crowd) }, HEIGHTS);
    const people = pieces.filter((p) => p.kind === 'explorer');
    expect(new Set(people.map(spotKey)).size).toBe(40);
    for (const person of people) expect(cellAtPoint(person.x, person.z)).toBeNull();
  });

  it('同色連著坐', () => {
    const pieces = arrange({ ...EMPTY, rescued: rescued(0, [2, 0, 2, 1, 0, 2]) }, HEIGHTS);
    const order = pieces.flatMap((p) => (p.kind === 'explorer' ? [p.player] : []));
    expect(order).toEqual([0, 0, 1, 2, 2, 2]);
  });

  it('有人的島才生火', () => {
    const flames = (layout: BoardLayout) =>
      arrange(layout, HEIGHTS).filter((p) => p.kind === 'flame');
    expect(flames(EMPTY)).toEqual([]);
    expect(flames({ ...EMPTY, rescued: rescued(2, [0]) })).toHaveLength(1);
  });

  it('點營地認得出是哪座島；點棋盤格不算', () => {
    CAMPS.forEach((camp, isle) => {
      expect(isleAtPoint(camp.x, camp.z)).toBe(isle);
      expect(cellAtPoint(camp.x, camp.z)).toBeNull();
    });
    expect(isleAtPoint(0, 0)).toBeNull();
  });
});

describe('viewLayout', () => {
  it.each(PLAYER_COUNTS)('%i 人整局的每一步：離場以外的人物和所有棋子都畫得出來', (players) => {
    let state = createGame(settings(players), [players, 4, 4, 4]);
    const random = createRandom([players, 9, 9, 9]);
    while (state.phase.kind !== 'over') {
      const result = applyAction(state, escapingAction(state, random));
      if (!result.ok) throw new Error(result.reason);
      state = result.state;
      const view = viewFor(state, 0);
      const pieces = arrange(viewLayout(view), HEIGHTS);
      const count = (kind: string) => pieces.filter((p) => p.kind === kind).length;
      expect(count('explorer')).toBe(view.explorers.filter((e) => e.at.kind !== 'lost').length);
      for (const { at } of view.explorers) {
        if (at.kind === 'safe') expect(pieces.some((p) => p.kind === 'flame')).toBe(true);
      }
      expect([count('boat'), count('serpent'), count('shark'), count('whale')]).toEqual([
        view.boats.length,
        view.serpents.length,
        view.sharks.length,
        view.whales.length,
      ]);
    }
  });
});
