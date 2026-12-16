/** 規則版本與開關：預設是基本規則、互斥與人數限制、舊設定照常可用。 */
import { describe, expect, it } from 'vitest';
import { createGame } from './game';
import { BASE_RULES, ruleOptions, rulesProblem, type RulesSetting } from './rules';
import { settings } from './testing';
import type { GameSettings } from './types';

describe('ruleOptions', () => {
  it('省略 rules ＝ Atlantis 基本規則（全部關閉）', () => {
    expect(ruleOptions(settings(4))).toEqual(BASE_RULES);
    expect(ruleOptions({ rules: {} })).toEqual(BASE_RULES);
    expect(BASE_RULES.version).toBe('atlantis');
    expect(BASE_RULES.dolphins).toBe(false);
    expect(BASE_RULES.squid).toBe('off');
  });

  it('只給部分欄位：其餘補預設，undefined 視為沒給', () => {
    const options = ruleOptions({
      rules: { dolphins: true, squid: undefined } as unknown as RulesSetting,
    });
    expect(options).toEqual({ ...BASE_RULES, dolphins: true });
  });
});

describe('rulesProblem', () => {
  it('沒問題的組合回傳 null；#2 #3 #4 與擴充可以任意同開', () => {
    expect(rulesProblem(4, undefined)).toBeNull();
    const all: RulesSetting = {
      dolphins: true,
      squid: 'replace',
      squidStrength: 'mild',
      lastStand: true,
      headcount: true,
      sunkIsland: true,
    };
    expect(rulesProblem(3, all)).toBeNull();
  });

  it('#1 與 #5 不能同開', () => {
    expect(rulesProblem(5, { crowded: true, packed: true })).toBe('exclusive');
    expect(rulesProblem(5, { crowded: true })).toBeNull();
    expect(rulesProblem(5, { packed: true })).toBeNull();
  });

  it('#5 只有 5–6 人能選，#1 任何人數都行', () => {
    for (const players of [2, 3, 4]) {
      expect(rulesProblem(players, { packed: true })).toBe('players');
      expect(rulesProblem(players, { crowded: true })).toBeNull();
    }
    expect(rulesProblem(6, { packed: true })).toBeNull();
  });

  it('不認得的版本或值（例如壞掉的存檔）被擋下', () => {
    expect(rulesProblem(4, { version: 'island' } as unknown as RulesSetting)).toBe('version');
    expect(rulesProblem(4, { squid: 'many' } as unknown as RulesSetting)).toBe('value');
    expect(rulesProblem(4, { squidStrength: 1 } as unknown as RulesSetting)).toBe('value');
    expect(rulesProblem(4, { dolphins: 'yes' } as unknown as RulesSetting)).toBe('value');
  });
});

describe('開局檢查規則設定', () => {
  const withRules = (playerCount: number, rules: RulesSetting): GameSettings => ({
    ...settings(playerCount),
    rules,
  });

  it('M8 之前的設定（沒有 rules）照常開局，局面與有給空 rules 完全相同', () => {
    const before = createGame(settings(4), [1, 2, 3, 4]);
    const after = createGame(withRules(4, {}), [1, 2, 3, 4]);
    expect({ ...after, settings: before.settings }).toEqual(before);
  });

  it('不合法的組合開不了局', () => {
    expect(() => createGame(withRules(4, { packed: true }), [1, 2, 3, 4])).toThrow('5–6 人');
    expect(() => createGame(withRules(5, { crowded: true, packed: true }), [1, 2, 3, 4])).toThrow(
      '不能同時開',
    );
  });

  it('設定會原樣存進局面（存檔重播要用）', () => {
    const rules: RulesSetting = { dolphins: true, squid: 'add' };
    expect(createGame(withRules(3, rules), [1, 2, 3, 4]).settings.rules).toEqual(rules);
  });
});
