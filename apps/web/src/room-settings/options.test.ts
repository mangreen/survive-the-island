import { describe, expect, it } from 'vitest';
import { t } from '../i18n';
import {
  DEFAULT_SELECTION,
  ONLINE_ONLY,
  ROOM_SETTINGS,
  turnLimitMs,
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
