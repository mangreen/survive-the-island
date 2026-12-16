import { describe, expect, it } from 'vitest';
import { t } from '../i18n';
import { rulesProblem } from '@sti/rules';
import {
  DEFAULT_SELECTION,
  IMPLEMENTED_RULES,
  ONLINE_ONLY,
  ROOM_SETTINGS,
  RULE_GROUPS,
  RULE_PRESETS,
  changeSetting,
  rulesSetting,
  turnLimitMs,
  visibleSettings,
  type RoomSettingId,
} from './options';

const ids = Object.keys(ROOM_SETTINGS) as RoomSettingId[];

describe('房間設定', () => {
  it('每項的預設值都是可選項目', () => {
    for (const id of ids) {
      expect(ROOM_SETTINGS[id].options).toContain(ROOM_SETTINGS[id].defaultValue);
    }
  });

  it('每個選項都有名稱與一句效果說明', () => {
    for (const id of ids) {
      const text = t.roomSettings[id];
      expect(Object.keys(text.options).sort()).toEqual([...ROOM_SETTINGS[id].options].sort());
      for (const option of Object.values(text.options)) {
        expect(option.label).not.toBe('');
        expect(option.effect).not.toBe('');
      }
    }
  });

  // 需求是「精簡的說明」：限制字數，避免之後越寫越長
  it('說明保持精簡', () => {
    expect(t.roomSettings.intro.length).toBeLessThanOrEqual(20);
    for (const label of [
      ...Object.values(t.roomSettings.groups),
      ...Object.values(t.roomSettings.presets),
    ]) {
      expect(label.length).toBeLessThanOrEqual(8);
    }
    for (const id of ids) {
      expect(t.roomSettings[id].title.length).toBeLessThanOrEqual(8);
      for (const option of Object.values(t.roomSettings[id].options)) {
        expect(option.effect.length).toBeLessThanOrEqual(18);
      }
    }
  });
});

describe('每步限時', () => {
  it('只有 30、60 秒，預設 60 秒；秒數換成毫秒', () => {
    expect(ROOM_SETTINGS.turnLimit.options).toEqual(['30', '60']);
    expect(turnLimitMs(DEFAULT_SELECTION)).toBe(60_000);
    expect(turnLimitMs({ ...DEFAULT_SELECTION, turnLimit: '30' })).toBe(30_000);
  });

  it('每步限時是線上對戰才有的設定', () => {
    expect(ONLINE_ONLY).toContain('turnLimit');
  });
});

const RULE_IDS = Object.values(RULE_GROUPS).flat() as RoomSettingId[];
const ALL_IMPLEMENTED = [...RULE_IDS];
const on = (selection = DEFAULT_SELECTION, changes: Partial<Record<RoomSettingId, string>> = {}) =>
  changeSetting(selection, changes);

describe('規則版本與擴充、挑戰', () => {
  it('每個規則開關都屬於一個分組，預設全關＝基本規則', () => {
    for (const id of RULE_IDS) expect(ROOM_SETTINGS).toHaveProperty(id);
    expect(rulesSetting(DEFAULT_SELECTION, 4)).toBeUndefined();
    expect(IMPLEMENTED_RULES.every((id) => RULE_IDS.includes(id))).toBe(true);
  });

  it('還沒做完的規則不顯示；只有一個版本時也不顯示版本', () => {
    const shown = visibleSettings(DEFAULT_SELECTION, 4, false, []);
    expect(shown.some((id) => RULE_IDS.includes(id))).toBe(false);
    expect(shown).toContain('tileBacks');
  });

  it('做完的規則才顯示；烏賊強度要先開烏賊；大擁擠只有 5–6 人', () => {
    const shown = (selection = DEFAULT_SELECTION, players = 4) =>
      visibleSettings(selection, players, false, ALL_IMPLEMENTED);
    expect(shown()).toEqual(expect.arrayContaining(['dolphins', 'squid', 'crowded', 'lastStand']));
    expect(shown()).not.toContain('squidStrength');
    expect(shown(on(DEFAULT_SELECTION, { squid: 'add' }))).toContain('squidStrength');
    expect(shown(DEFAULT_SELECTION, 4)).not.toContain('packed');
    expect(shown(DEFAULT_SELECTION, 5)).toContain('packed');
    expect(shown(DEFAULT_SELECTION, 6)).toContain('packed');
  });

  it('開 #1 會關掉 #5，開 #5 會關掉 #1', () => {
    const packed = on(DEFAULT_SELECTION, { packed: 'on' });
    expect(on(packed, { crowded: 'on' })).toMatchObject({ crowded: 'on', packed: 'off' });
    const crowded = on(DEFAULT_SELECTION, { crowded: 'on' });
    expect(on(crowded, { packed: 'on' })).toMatchObject({ crowded: 'off', packed: 'on' });
  });

  it('快捷：全部擴充只開擴充、不動挑戰；全部關閉回到基本規則', () => {
    const challenge = on(DEFAULT_SELECTION, { lastStand: 'on' });
    const expanded = changeSetting(challenge, RULE_PRESETS.expansions);
    expect(rulesSetting(expanded, 4)).toEqual({ dolphins: true, squid: 'add', lastStand: true });
    const cleared = changeSetting(expanded, RULE_PRESETS.base);
    expect(rulesSetting(cleared, 4)).toBeUndefined();
  });

  it('不管怎麼選、幾個人，轉出來的規則設定引擎都接受', () => {
    const flag = ['off', 'on'];
    const bad: string[] = [];
    for (const dolphins of flag)
      for (const squid of ROOM_SETTINGS.squid.options)
        for (const squidStrength of ROOM_SETTINGS.squidStrength.options)
          for (const crowded of flag)
            for (const lastStand of flag)
              for (const headcount of flag)
                for (const sunkIsland of flag)
                  for (const packed of flag)
                    for (const players of [2, 3, 4, 5, 6]) {
                      // 兩個互斥的也直接塞進去：設定轉換這層要自己處理掉
                      const selection = {
                        ...DEFAULT_SELECTION,
                        dolphins,
                        squid,
                        squidStrength,
                        crowded,
                        lastStand,
                        headcount,
                        sunkIsland,
                        packed,
                      } as typeof DEFAULT_SELECTION;
                      const problem = rulesProblem(players, rulesSetting(selection, players));
                      if (problem)
                        bad.push(`${players} 人 ${JSON.stringify(selection)} → ${problem}`);
                    }
    expect(bad).toEqual([]);
  });
});
