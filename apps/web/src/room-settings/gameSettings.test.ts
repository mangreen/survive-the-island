import { createGame } from '@sti/rules';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SELECTION, gameSettings } from './options';

describe('gameSettings', () => {
  it('每種人數都能用選到的設定開局', () => {
    for (let players = 2; players <= 6; players++) {
      const settings = gameSettings({ ...DEFAULT_SELECTION, colors: 'two' }, players);
      expect(settings.twoColors).toBe(players === 2);
      expect(() => createGame(settings, [1, 2, 3, 4])).not.toThrow();
    }
  });

  it('預設值是限制內隨機、玩家控制、玩家選沉哪塊、各一色、一般置放順序', () => {
    expect(gameSettings(DEFAULT_SELECTION, 4)).toEqual({
      playerCount: 4,
      tileBacks: 'bounded',
      creatures: 'player',
      sinking: 'player',
      twoColors: false,
      placement: 'linear',
    });
  });

  it('Z 字置放順序帶進規則設定，且能開局', () => {
    const settings = gameSettings({ ...DEFAULT_SELECTION, placement: 'snake' }, 3);
    expect(settings.placement).toBe('snake');
    expect(() => createGame(settings, [1, 2, 3, 4])).not.toThrow();
  });
});
