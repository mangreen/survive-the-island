/**
 * M9 整局模擬：Island 2024 全部電腦，2～6 人都要走得完、不被拒絕、不卡死。
 * 平常跑少量種子（快）；要看平衡統計時用 `SIM_SEEDS=40 SIM_REPORT=1 vitest run islandSimulation`。
 */
import { createRandom } from '@sti/rules';
import {
  applyIslandAction,
  createIslandGame,
  islandLegalActions,
  islandView,
  type IslandState,
} from '@sti/rules/island';
import { describe, expect, it } from 'vitest';
import { chooseIslandAction } from './islandBot';

const MAX_STEPS = 20_000;
const node = (
  globalThis as {
    process?: { env: Record<string, string | undefined>; stdout: { write(text: string): void } };
  }
).process;
const SEEDS = Number(node?.env.SIM_SEEDS ?? 1);

interface Outcome {
  readonly steps: number;
  readonly turns: number;
  readonly cause: string;
  readonly winners: readonly number[];
  readonly scores: readonly number[];
  readonly rescued: readonly number[];
  readonly lost: number;
}

/** botSeats 以外的座位亂挑合法動作 */
function playOut(players: number, seed: number, botSeats?: readonly number[]): Outcome {
  let state: IslandState = createIslandGame({ playerCount: players }, [seed, 11, players, 3]);
  const random = createRandom([seed, 21, 4, 8]);
  let steps = 0;
  while (state.phase.kind !== 'over') {
    if (steps >= MAX_STEPS)
      throw new Error(`超過 ${MAX_STEPS} 個動作還沒結束（第 ${state.turnCount} 回合）`);
    const actions = islandLegalActions(state);
    if (actions.length === 0) throw new Error('沒有合法動作（卡死）');
    const player = actions[0]!.player;
    const action =
      botSeats === undefined || botSeats.includes(player)
        ? chooseIslandAction(islandView(state, player), actions, random)
        : actions[random.int(actions.length)]!;
    const result = applyIslandAction(state, action);
    if (!result.ok) throw new Error(`電腦的動作被拒絕：${result.reason}`);
    state = result.state;
    steps += 1;
  }
  const { result, cause } = state.phase;
  const bySeat = (pick: (s: (typeof result.standings)[number]) => number) =>
    Array.from({ length: players }, (_, p) => pick(result.standings.find((s) => s.player === p)!));
  return {
    steps,
    turns: state.turnCount,
    cause,
    winners: result.winners,
    scores: bySeat((s) => s.score),
    rescued: bySeat((s) => s.rescued),
    lost: state.adventurers.filter((a) => a.at.kind === 'lost').length,
  };
}

describe('M9 Island 2024 整局模擬（全部電腦）', () => {
  it('2～6 人每一局都走得到終局，沒有被拒絕的動作', () => {
    const rows: string[] = [];
    for (const players of [2, 3, 4, 5, 6]) {
      const outcomes: Outcome[] = [];
      for (let seed = 1; seed <= SEEDS; seed += 1) {
        try {
          const outcome = playOut(players, seed);
          expect(outcome.winners.length).toBeGreaterThan(0);
          outcomes.push(outcome);
        } catch (error) {
          throw new Error(`${players} 人（種子 ${seed}）：${(error as Error).message}`, {
            cause: error,
          });
        }
      }
      const mean = (pick: (o: Outcome) => number) =>
        outcomes.reduce((sum, o) => sum + pick(o), 0) / outcomes.length;
      const wins = Array.from({ length: players }, (_, p) =>
        outcomes.reduce((sum, o) => sum + (o.winners.includes(p) ? 1 / o.winners.length : 0), 0),
      );
      const volcano = outcomes.filter((o) => o.cause === 'volcano').length;
      rows.push(
        `${players} 人：平均 ${mean((o) => o.turns).toFixed(0)} 回合／${mean((o) => o.steps).toFixed(0)} 個動作；` +
          `第 3 座火山結束 ${volcano}/${outcomes.length}；獲救 ${mean((o) => o.rescued.reduce((a, b) => a + b, 0)).toFixed(1)} 人、` +
          `淘汰 ${mean((o) => o.lost).toFixed(1)} 人；各座位勝率 ${wins.map((w) => ((100 * w) / outcomes.length).toFixed(0) + '%').join(' / ')}`,
      );
    }
    if (node?.env.SIM_REPORT) node.stdout.write(`\n${rows.join('\n')}\n`);
  }, 600_000);

  it('電腦明顯比亂走強：同樣 3 人局，座位 0 是電腦、其他亂挑，平均獲救人數至少多 1.5 倍', () => {
    let bot = 0;
    let random = 0;
    const games = Math.max(SEEDS, 20);
    for (let seed = 1; seed <= games; seed += 1) {
      const outcome = playOut(3, seed, [0]);
      bot += outcome.rescued[0]!;
      random += (outcome.rescued[1]! + outcome.rescued[2]!) / 2;
    }
    if (node?.env.SIM_REPORT) {
      node.stdout.write(
        `\n電腦 vs 亂走（3 人、${games} 局）：電腦平均獲救 ${(bot / games).toFixed(1)}、亂走 ${(random / games).toFixed(1)}\n`,
      );
    }
    expect(bot).toBeGreaterThan(random * 1.5);
  }, 600_000);
});
