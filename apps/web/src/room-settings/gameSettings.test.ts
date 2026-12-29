import { createGame } from '@sti/rules';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SELECTION, gameSettings } from './options';

describe('gameSettings', () => {
  it('每種人數都能用選到的設定開局', () => {
    for (let players = 2; players <= 6; players++) {
      const settings = gameSettings({ ...DEFAULT_SELECTION, crew: 'twenty' }, players);
      expect(settings.explorersPerPlayer).toBe(players === 2 ? 20 : 10);
      expect(() => createGame(settings, [1, 2, 3, 4])).not.toThrow();
    }
  });

  it('預設值是限制內隨機、玩家控制、玩家選沉哪塊、每人 10 個人物、一般置放順序', () => {
    expect(gameSettings(DEFAULT_SELECTION, 4)).toEqual({
      playerCount: 4,
      tileBacks: 'bounded',
      creatures: 'player',
      sinking: 'player',
      explorersPerPlayer: 10,
      placement: 'linear',
    });
  });

  it('Z 字置放順序帶進規則設定，且能開局', () => {
    const settings = gameSettings({ ...DEFAULT_SELECTION, placement: 'snake' }, 3);
    expect(settings.placement).toBe('snake');
    expect(() => createGame(settings, [1, 2, 3, 4])).not.toThrow();
  });

  it('規則開關帶進引擎設定；全關時完全不帶 rules（跟 M8 之前的格式一樣）', () => {
    expect('rules' in gameSettings(DEFAULT_SELECTION, 4)).toBe(false);
    const settings = gameSettings(
      {
        ...DEFAULT_SELECTION,
        dolphins: 'on',
        squid: 'replace',
        squidStrength: 'mild',
        crowding: 'packed',
      },
      6,
    );
    expect(settings.rules).toEqual({
      dolphins: true,
      squid: 'replace',
      squidStrength: 'mild',
      packed: true,
    });
    expect(() => createGame(settings, [1, 2, 3, 4])).not.toThrow();
  });

  it('改成 4 人後，之前選的大擁擠不會帶進去（只有 5–6 人能用）', () => {
    const selection = { ...DEFAULT_SELECTION, crowding: 'packed' } as typeof DEFAULT_SELECTION;
    expect(gameSettings(selection, 4).rules).toBeUndefined();
    expect(() => createGame(gameSettings(selection, 4), [1, 2, 3, 4])).not.toThrow();
  });
});
