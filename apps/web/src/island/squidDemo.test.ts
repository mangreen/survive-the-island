import { describe, expect, it } from 'vitest';
import { legalActions, neighbors } from '@sti/rules';
import { planSquid, squidState, stopReason } from './squidDemo';

const state = squidState({
  explorers: [
    [0, '-3,3'],
    [1, '-1,3'],
    [2, '1,3'],
    [3, '3,3'],
    [0, '-4,2'],
    [1, '-2,2'],
    [2, '0,2'],
    [3, '2,2'],
    [0, '4,2'],
  ],
  squid: '-2,4',
  boats: ['-3,5'],
  boatCrew: [[1, 0]],
  whales: ['1,5'],
});
const plan = planSquid(state);

describe('烏賊停止格示範（規則書：進到有人的船、鯨魚、或相鄰有人的陸地就停下）', () => {
  it('可以去的格子就是規則引擎給的合法走法的終點', () => {
    const ends = new Set(
      legalActions(state).flatMap((action) =>
        action.type === 'diveMove' && action.piece.kind === 'squid' && action.path.length > 0
          ? [action.path.at(-1)!]
          : [],
      ),
    );
    expect(new Set(plan.targets)).toEqual(ends);
    expect(plan.targets.length).toBeGreaterThan(5);
  });

  it('三種原因都有：相鄰有人的陸地、載人的船、鯨魚', () => {
    expect(new Set(plan.stops.values())).toEqual(new Set(['land', 'boat', 'whale']));
    expect(plan.stops.get('-3,5')).toBe('boat');
    expect(plan.stops.get('1,5')).toBe('whale');
  });

  it('沒有人的陸地旁邊、空海格不會停', () => {
    expect(stopReason(state, '-2,6')).toBeNull();
  });

  it('走不到的格子：不在可去的格子裡，而且指到的那個停止格真的會停、真的在它和烏賊之間', () => {
    expect(plan.blocked.size).toBeGreaterThan(0);
    for (const [cell, via] of plan.blocked) {
      expect(plan.targets).not.toContain(cell);
      expect(plan.stops.has(via)).toBe(true);
      expect(neighbors(via).length).toBeGreaterThan(0);
    }
  });

  it('使用者的例子：貼著有人陸地的停止格後面的海格，走不到，原因是那格相鄰有人陸地', () => {
    // 烏賊左下的 -4,4 緊鄰有人的陸地板塊（-3,3），再過去的 -6,4 只能經過它
    expect(plan.stops.get('-4,4')).toBe('land');
    expect(plan.targets).not.toContain('-6,4');
    expect(plan.blocked.get('-6,4')).toBeDefined();
  });
});
