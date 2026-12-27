/**
 * M8 整局模擬：全部電腦對電腦，所有擴充與挑戰的組合都要走得完、不被拒絕、不卡死。
 * 平常跑少量種子（快）；要看局長統計時用 `SIM_SEEDS=10 SIM_REPORT=1 vitest run simulation`。
 */
import {
  applyAction,
  createGame,
  createRandom,
  legalActions,
  rulesProblem,
  viewFor,
  type GameSettings,
  type RulesSetting,
} from '@sti/rules';
import { settings } from '@sti/rules/testing';
import { describe, expect, it } from 'vitest';
import { chooseAction } from './bot';

const MAX_STEPS = 4000;
// room 套件沒有 node 型別（也不為了這個加依賴），環境變數經 globalThis 讀
const node = (
  globalThis as {
    process?: { env: Record<string, string | undefined>; stdout: { write(text: string): void } };
  }
).process;
const SEEDS = Number(node?.env.SIM_SEEDS ?? 1);

const SQUIDS: RulesSetting[] = [
  { squid: 'off' },
  { squid: 'add', squidStrength: 'standard' },
  { squid: 'add', squidStrength: 'mild' },
  { squid: 'replace' },
];
const CHALLENGES: [string, RulesSetting][] = [
  ['無', {}],
  ['擁擠', { crowded: true }],
  ['撐到最後', { lastStand: true }],
  ['人數決勝', { headcount: true }],
  ['全島沉沒', { sunkIsland: true }],
  ['撐到最後＋人數決勝', { lastStand: true, headcount: true }],
  ['全島沉沒＋人數決勝', { sunkIsland: true, headcount: true }],
  ['撐到最後＋全島沉沒', { lastStand: true, sunkIsland: true }],
];

interface Combo {
  readonly name: string;
  readonly rules: RulesSetting;
  readonly players: number;
}

function combos(): Combo[] {
  const list: Combo[] = [];
  let n = 0;
  for (const squid of SQUIDS) {
    for (const dolphins of [false, true]) {
      for (const [label, challenge] of CHALLENGES) {
        // 人數輪流 2～6，涵蓋每種人數
        const players = 2 + (n++ % 5);
        list.push({
          name: `${label}｜烏賊${squid.squid}${squid.squidStrength === 'mild' ? '（溫和）' : ''}｜海豚${dolphins ? '開' : '關'}｜${players}人`,
          rules: { ...squid, ...challenge, dolphins },
          players,
        });
      }
    }
  }
  // 大擁擠（5–6 人）另外組合
  for (const squid of SQUIDS) {
    for (const dolphins of [false, true]) {
      for (const players of [5, 6]) {
        list.push({
          name: `大擁擠｜烏賊${squid.squid}${squid.squidStrength === 'mild' ? '（溫和）' : ''}｜海豚${dolphins ? '開' : '關'}｜${players}人`,
          rules: { ...squid, packed: true, dolphins },
          players,
        });
      }
    }
  }
  return list;
}

function playOut(setup: GameSettings, seed: number): { steps: number; winners: number } {
  let state = createGame(setup, [seed, 11, setup.playerCount, 3]);
  const random = createRandom([seed, 21, 4, 8]);
  let steps = 0;
  while (state.phase.kind !== 'over') {
    if (steps >= MAX_STEPS) throw new Error(`超過 ${MAX_STEPS} 個動作還沒結束`);
    const actions = legalActions(state);
    if (actions.length === 0) throw new Error('沒有合法動作（卡死）');
    const player = actions[0]!.player;
    const action = chooseAction(viewFor(state, player), actions, random);
    const result = applyAction(state, action);
    if (!result.ok) throw new Error(`電腦的動作被拒絕：${result.reason}`);
    state = result.state;
    steps++;
  }
  return { steps, winners: state.phase.result.winners.length };
}

describe('M8 整局模擬（全部電腦）', () => {
  const all = combos();

  it('組合都是合法的設定', () => {
    expect(all.length).toBeGreaterThanOrEqual(80);
    for (const { rules, players, name } of all) {
      expect(rulesProblem(players, rules), name).toBeNull();
    }
  });

  it('回歸：挑戰 #2＋#3、2 人、種子 10：兩個泳者被生物圍著，電腦以前互相等到天荒地老', () => {
    const { steps } = playOut({ ...settings(2), rules: { lastStand: true, headcount: true } }, 10);
    expect(steps).toBeLessThan(MAX_STEPS);
  });

  it('所有擴充與挑戰的組合，每一局都走得到終局', () => {
    const rows: string[] = [];
    for (const { name, rules, players } of all) {
      const steps: number[] = [];
      for (let seed = 1; seed <= SEEDS; seed++) {
        try {
          const { steps: count, winners } = playOut({ ...settings(players), rules }, seed);
          expect(winners).toBeGreaterThan(0);
          steps.push(count);
        } catch (error) {
          throw new Error(`${name}（種子 ${seed}）：${(error as Error).message}`, { cause: error });
        }
      }
      const mean = steps.reduce((a, b) => a + b, 0) / steps.length;
      rows.push(
        `${name}：平均 ${mean.toFixed(0)} 個動作（${Math.min(...steps)}–${Math.max(...steps)}）`,
      );
    }
    if (node?.env.SIM_REPORT) node.stdout.write(`\n${rows.join('\n')}\n`);
  }, 600_000);
});
