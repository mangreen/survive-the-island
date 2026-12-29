/** 整局的隱藏資訊：每一步都檢查畫面資料和公開事件（HID-1～5）。 */
import { describe, expect, it } from 'vitest';
import { applyAction, createGame } from './game';
import { createRandom } from './random';
import { PLAYER_COUNTS, act, escapingAction, scrambleHidden, settings } from './testing';
import type { Action, GameSettings, GameState } from './types';
import { viewFor } from './view';

/** 這些動作的結果本來就取決於隱藏資訊（板塊背面或亂數） */
const REVEALING: ReadonlySet<Action['type']> = new Set(['sinkTile', 'sinkRandom', 'rollDie']);

function checkGame(options: GameSettings, seed: number) {
  const random = createRandom([seed, options.playerCount, 2, 7]);
  let state: GameState = createGame(options, [seed, options.playerCount, 7, 2]);
  let checkedEvents = 0;
  let rescued = 0;
  let natureMoves = 0;
  for (let step = 0; state.phase.kind !== 'over'; step++) {
    expect(step).toBeLessThan(2000);
    const action = escapingAction(state, random);

    const viewer = step % options.playerCount;
    expect(viewFor(scrambleHidden(state, viewer), viewer)).toEqual(viewFor(state, viewer));

    // 其他玩家的手牌、板塊背面和人物分值怎麼變，公開事件都一樣
    if (!REVEALING.has(action.type)) {
      const real = applyAction(state, action);
      if (real.ok) rescued += real.events.filter((e) => e.type === 'explorerRescued').length;
      const scrambled = scrambleHidden(state, action.player);
      // 電腦移動生物要用亂數：亂數照舊，其他看不到的內容換掉，結果也要一樣（ROOM-4）
      const natureMove = action.type === 'creatureRandom';
      if (natureMove) natureMoves++;
      const other = applyAction(natureMove ? { ...scrambled, rng: state.rng } : scrambled, action);
      if (!real.ok || !other.ok) throw new Error(`${action.type} 套用失敗`);
      expect(other.events).toEqual(real.events);
      checkedEvents++;
    }
    state = act(state, action);
  }
  // 終局名次和場上獲救的人要對得起來
  const standings = state.phase.result.standings;
  const safe = state.explorers.filter((e) => e.at.kind === 'safe');
  expect(standings.reduce((sum, s) => sum + s.rescued, 0)).toBe(safe.length);
  expect(standings.reduce((sum, s) => sum + s.score, 0)).toBe(
    safe.reduce((sum, e) => sum + e.value, 0),
  );
  return { checkedEvents, rescued, natureMoves };
}

describe('整局隱藏資訊', () => {
  it.each(PLAYER_COUNTS)(
    'HID-1～5：%i 人整局，看不到的內容不影響畫面資料和公開事件',
    (players) => {
      let rescued = 0;
      for (let seed = 0; seed < 3; seed++) {
        const game = checkGame(settings(players), seed);
        expect(game.checkedEvents).toBeGreaterThan(40);
        rescued += game.rescued;
      }
      // 沒有人獲救的話，上岸和計分就沒被整局測到
      expect(rescued).toBeGreaterThan(0);
    },
    60_000,
  );

  it('HID-1～5：生物和沉島都用自然模式也一樣', () => {
    let natureMoves = 0;
    let rescued = 0;
    for (const players of PLAYER_COUNTS) {
      const game = checkGame({ ...settings(players), creatures: 'nature', sinking: 'nature' }, 2);
      natureMoves += game.natureMoves;
      rescued += game.rescued;
    }
    expect(natureMoves).toBeGreaterThan(20);
    expect(rescued).toBeGreaterThan(0);
  }, 60_000);

  it('HID-1～5：2 人每人 20 個人物也一樣', () => {
    const game = checkGame({ ...settings(2), explorersPerPlayer: 20 as const }, 1);
    expect(game.checkedEvents).toBeGreaterThan(40);
    expect(game.rescued).toBeGreaterThan(0);
  }, 60_000);
});
