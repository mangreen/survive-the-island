/** 開局置放順序（一般／Z 字）與顏色排列。 */
import { describe, expect, it } from 'vitest';
import { createGame, legalActions } from './game';
import { PLAYER_COUNTS, act, settings } from './testing';
import type { GameSettings, GameState } from './types';
import { viewFor } from './view';

/** 一路放到布置結束，記下每一步是誰放的 */
function placers(config: GameSettings, seed = 1): { order: number[]; state: GameState } {
  let state = createGame(config, [seed, 2, 3, 4]);
  const order: number[] = [];
  while (state.phase.kind === 'placeExplorers') {
    order.push(state.phase.player);
    state = act(state, legalActions(state)[0]!);
  }
  return { order, state };
}

describe('置放順序', () => {
  it.each(PLAYER_COUNTS)('%i 人一般順序：0 1 2… 輪流', (players) => {
    const { order } = placers(settings(players));
    expect(order.slice(0, players * 2)).toEqual(
      Array.from({ length: players * 2 }, (_, i) => i % players),
    );
  });

  it('沒指定時和 linear 一樣', () => {
    expect(placers(settings(3)).order).toEqual(
      placers({ ...settings(3), placement: 'linear' }).order,
    );
  });

  it('Z 字：去程順著放、回程倒著放（3 人：0 1 2 2 1 0 0 1 2…）', () => {
    const { order } = placers({ ...settings(3), placement: 'snake' });
    expect(order.slice(0, 9)).toEqual([0, 1, 2, 2, 1, 0, 0, 1, 2]);
  });

  it.each(PLAYER_COUNTS)('%i 人 Z 字：每人放的數量和一般順序相同，放完才換放船', (players) => {
    const linear = placers(settings(players));
    const snake = placers({ ...settings(players), placement: 'snake' });
    const count = (order: number[]) =>
      Array.from({ length: players }, (_, p) => order.filter((x) => x === p).length);
    expect(count(snake.order)).toEqual(count(linear.order));
    expect(snake.order).toHaveLength(linear.order.length);
    expect(snake.state.phase).toEqual({ kind: 'placeBoats', player: 0 });
    expect(snake.state.explorers).toHaveLength(linear.state.explorers.length);
  });

  it('2 人兩色也能用 Z 字（0 1 1 0 0 1…）', () => {
    const { order, state } = placers({ ...settings(2), twoColors: true, placement: 'snake' });
    expect(order.slice(0, 6)).toEqual([0, 1, 1, 0, 0, 1]);
    expect(state.explorers).toHaveLength(40);
  });

  it('不認得的置放順序會丟錯誤', () => {
    const bad = { ...settings(3), placement: 'spiral' } as unknown as GameSettings;
    expect(() => createGame(bad, [1, 2, 3, 4])).toThrow();
  });
});

describe('顏色排列', () => {
  it('沒指定就是座位順序：玩家 p 拿顏色 p', () => {
    const view = viewFor(createGame(settings(4), [1, 2, 3, 4]), 2);
    expect(view.unplaced.map((u) => u.color)).toEqual([2]);
  });

  it('依排列分配：玩家 0 拿 3、玩家 1 拿 0…，放下的人物帶這個顏色', () => {
    const config = { ...settings(4), colorOrder: [3, 0, 2, 1] };
    let state = createGame(config, [1, 2, 3, 4]);
    expect([0, 1, 2, 3].map((p) => viewFor(state, p).unplaced.map((u) => u.color))).toEqual([
      [3],
      [0],
      [2],
      [1],
    ]);
    for (let i = 0; i < 4; i++) state = act(state, legalActions(state)[0]!);
    expect(state.explorers.map((e) => [e.owner, e.color])).toEqual([
      [0, 3],
      [1, 0],
      [2, 2],
      [3, 1],
    ]);
  });

  it('2 人兩色：排列的是四個顏色欄位', () => {
    const config = { ...settings(2), twoColors: true, colorOrder: [2, 0, 3, 1] };
    const state = createGame(config, [1, 2, 3, 4]);
    expect(viewFor(state, 0).unplaced.map((u) => u.color)).toEqual([2, 0]);
    expect(viewFor(state, 1).unplaced.map((u) => u.color)).toEqual([3, 1]);
  });

  it('不是排列（長度不對、重複、超出範圍）會丟錯誤', () => {
    for (const colorOrder of [
      [0, 1, 2],
      [0, 1, 1, 3],
      [0, 1, 2, 4],
    ]) {
      expect(() => createGame({ ...settings(4), colorOrder }, [1, 2, 3, 4])).toThrow();
    }
  });

  it('整局玩得完（隨機排列＋Z 字）', () => {
    const config = { ...settings(5), placement: 'snake' as const, colorOrder: [4, 2, 0, 1, 3] };
    const { state } = placers(config);
    expect(state.explorers.every((e) => config.colorOrder.includes(e.color))).toBe(true);
    expect(new Set(state.explorers.map((e) => e.color)).size).toBe(5);
  });
});
