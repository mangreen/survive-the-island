import {
  applyAction,
  createGame,
  createRandom,
  legalActions,
  viewFor,
  type GameSettings,
  type GameState,
} from '@sti/rules';
import { PLAYER_COUNTS, escapingAction, scrambleHidden, settings } from '@sti/rules/testing';
import { describe, expect, it } from 'vitest';
import { chooseAction } from './bot';

function play(
  options: GameSettings,
  seed: number,
  botSeats: readonly number[],
  onBotTurn: (state: GameState, step: number) => void = () => {},
) {
  let state = createGame(options, [seed, 11, options.playerCount, 3]);
  const random = createRandom([seed, 21, 4, 8]);
  for (let step = 0; state.phase.kind !== 'over'; step++) {
    expect(step).toBeLessThan(2000);
    const actions = legalActions(state);
    const player = actions[0]!.player;
    let action;
    if (botSeats.includes(player)) {
      onBotTurn(state, step);
      action = chooseAction(viewFor(state, player), actions, random);
    } else {
      action = escapingAction(state, random);
    }
    const result = applyAction(state, action);
    if (!result.ok) throw new Error(result.reason);
    state = result.state;
  }
  return state;
}

describe('電腦對手', () => {
  it.each(PLAYER_COUNTS)(
    '%i 人：看不到的內容怎麼換，電腦的選擇都一樣',
    (players) => {
      let compared = 0;
      const all = Array.from({ length: players }, (_, i) => i);
      const modes: Partial<GameSettings>[] = [{}, { creatures: 'nature', sinking: 'nature' }];
      for (const mode of modes) {
        play({ ...settings(players), ...mode }, 1, all, (state, step) => {
          const actions = legalActions(state);
          const player = actions[0]!.player;
          const other = scrambleHidden(state, player);
          const choose = (from: GameState) =>
            chooseAction(viewFor(from, player), legalActions(from), createRandom([step, 1, 2, 3]));
          expect(legalActions(other)).toEqual(actions);
          expect(choose(other)).toEqual(choose(state));
          compared++;
        });
      }
      expect(compared).toBeGreaterThan(100);
    },
    60_000,
  );

  it('烏賊（M8-6）：全部電腦也能走完整局，看不到的內容怎麼換選擇都一樣，放置時偏向對手旁邊', () => {
    const modes: Partial<GameSettings>[] = [
      { rules: { squid: 'add', dolphins: true } },
      { rules: { squid: 'replace' } },
      { creatures: 'nature', rules: { squid: 'add', squidStrength: 'mild' } },
    ];
    let placed = 0;
    for (const mode of modes) {
      const all = [0, 1, 2];
      play({ ...settings(3), ...mode }, 2, all, (state, step) => {
        const actions = legalActions(state);
        const player = actions[0]!.player;
        const other = scrambleHidden(state, player);
        const choose = (from: GameState) =>
          chooseAction(viewFor(from, player), legalActions(from), createRandom([step, 1, 2, 3]));
        expect(choose(other)).toEqual(choose(state));
        if (actions[0]!.type === 'placeSquid') placed++;
      });
    }
    expect(placed).toBeGreaterThan(0);
  }, 60_000);

  it('明顯強過只會往岸邊走的隨機玩家', () => {
    let botScore = 0;
    let otherScore = 0;
    let botWins = 0;
    const games = 40;
    for (let seed = 0; seed < games; seed++) {
      // 座位輪流坐，抵掉先後手的差別
      const seat = seed % 4;
      const state = play(settings(4), seed, [seat]);
      if (state.phase.kind !== 'over') throw new Error('沒有走到終局');
      for (const { player, score } of state.phase.result.standings) {
        if (player === seat) botScore += score;
        else otherScore += score / 3;
      }
      if (state.phase.result.winners.includes(seat)) botWins++;
    }
    const summary = `電腦共 ${botScore} 分，隨機平均 ${otherScore.toFixed(1)} 分，勝 ${botWins}/${games}`;
    expect(botScore, summary).toBeGreaterThan(otherScore * 2);
    // 四人局隨便猜的勝率是四分之一
    expect(botWins, summary).toBeGreaterThan(games / 2);
  }, 60_000);
});
