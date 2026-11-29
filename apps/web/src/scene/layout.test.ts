import { applyAction, createGame, createRandom, viewFor } from '@sti/rules';
import { PLAYER_COUNTS, escapingAction, settings } from '@sti/rules/testing';
import { describe, expect, it } from 'vitest';
import { toWorld } from '../board/atlantis';
import { demoLayout } from './demoLayout';
import { arrange, jitter, shareCell, shareTile, type BoardLayout } from './layout';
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

  it('單獨一個海上棋子放在格子正中間', () => {
    const hex = { c: 3, r: 1 };
    const [piece] = arrange({ ...EMPTY, sharks: [hex] }, HEIGHTS);
    expect(spotKey(piece!)).toBe(spotKey(toWorld(hex)));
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
      expect([count('boat'), count('serpent'), count('shark'), count('whale')]).toEqual([
        view.boats.length,
        view.serpents.length,
        view.sharks.length,
        view.whales.length,
      ]);
    }
  });
});
