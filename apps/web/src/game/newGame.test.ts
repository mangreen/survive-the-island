import { createGame } from '@sti/rules';
import { settings } from '@sti/rules/testing';
import { describe, expect, it } from 'vitest';
import { assignSeats } from './newGame';

const entropy = (...values: number[]) => Uint32Array.from([...values, ...Array(12).fill(0)]);

describe('assignSeats', () => {
  it('固定：真人第一位、沒有顏色排列（也會拿掉舊設定帶來的排列）', () => {
    const placed = assignSeats({ ...settings(4), colorOrder: [3, 2, 1, 0] }, false, entropy(7));
    expect(placed.seats).toEqual(['human', 'bot', 'bot', 'bot']);
    expect(placed.settings).not.toHaveProperty('colorOrder');
  });

  it.each([0, 1, 2, 3])('隨機：亂數 %i 抽中的座位坐真人', (seat) => {
    const placed = assignSeats(settings(4), true, entropy(seat));
    expect(placed.seats.indexOf('human')).toBe(seat);
    expect(placed.seats.filter((s) => s === 'human')).toHaveLength(1);
  });

  it('隨機：顏色排列是每個顏色一次、能直接拿去開局，且和座位互相獨立', () => {
    for (let players = 2; players <= 6; players++) {
      for (let seed = 0; seed < 40; seed++) {
        const noise = Uint32Array.from(
          { length: 12 },
          (_, i) => (seed * 2654435761 + i * 97) >>> 0,
        );
        const placed = assignSeats(settings(players), true, noise);
        const order = [...(placed.settings.colorOrder ?? [])].sort((a, b) => a - b);
        expect(order).toEqual(Array.from({ length: players }, (_, i) => i));
        expect(() => createGame(placed.settings, [1, 2, 3, 4])).not.toThrow();
      }
    }
  });

  it('2 人每人 20 個人物：排的還是兩個顏色', () => {
    const placed = assignSeats(
      { ...settings(2), explorersPerPlayer: 20 },
      true,
      entropy(1, 2, 3, 4),
    );
    expect([...(placed.settings.colorOrder ?? [])].sort()).toEqual([0, 1]);
  });

  it('每種座位和顏色的組合都抽得到（不會有永遠抽不到的顏色）', () => {
    const seen = new Set<string>();
    for (let a = 0; a < 3; a++) {
      for (let b = 0; b < 3; b++) {
        for (let c = 0; c < 2; c++) {
          const placed = assignSeats(settings(3), true, entropy(a, 0, b, c));
          seen.add(`${placed.seats.indexOf('human')}:${placed.settings.colorOrder}`);
        }
      }
    }
    expect(seen.size).toBeGreaterThan(6);
  });
});
