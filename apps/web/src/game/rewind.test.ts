import { createRoom, type Room } from '@sti/room';
import { applyAction, createGame, viewFor } from '@sti/rules';
import { settings } from '@sti/rules/testing';
import { describe, expect, it } from 'vitest';
import { logItems } from './log';
import { replay } from './save';
import { truncate } from './rewind';

const setup = () => ({
  settings: settings(3),
  seed: [4, 2, 7, 1] as [number, number, number, number],
  botSeed: 5,
  seats: ['bot', 'human', 'bot'] as ('bot' | 'human')[],
});

/** 真人照第一個合法動作走、電腦自己走，直到走了 `steps` 個動作 */
function play(steps: number): Room {
  const room = createRoom(setup(), [], undefined, { dev: true });
  for (let i = 0; i < steps; i++) {
    if (room.actor() === null) break;
    if (room.actor() === 1) {
      const mine = room.actions(1);
      const pick =
        mine.find((a) => a.type === 'endMove') ??
        mine.find((a) => a.type !== 'rollDie') ??
        mine[0]!;
      if (!room.submit(1, pick).ok) throw new Error('reject');
    } else if (!room.stepBot()?.ok) throw new Error('bot');
  }
  return room;
}

describe('開發者回溯：點紀錄回到那一步', () => {
  it('紀錄每一列的 step 都是「做完第幾個動作」，截到那裡重播，盤面和當時完全一樣', () => {
    const { room, history } = replay(play(150).record());
    const record = room.record();
    expect(history.length).toBe(record.actions.length);
    const names = {
      name: (id: number) => `P${id}`,
      ownerOf: () => 0,
      creaturesSteered: false,
    };
    const steps = [...new Set(logItems(history, names).map((item) => item.step))];
    expect(steps.length).toBeGreaterThan(10);
    for (const keep of [steps[0]!, steps[Math.floor(steps.length / 2)]!, steps.at(-2)!]) {
      let state = createGame(record.setup.settings, record.setup.seed);
      for (const action of record.actions.slice(0, keep)) {
        const result = applyAction(state, action);
        if (!result.ok) throw new Error(result.reason);
        state = result.state;
      }
      const rebuilt = replay(truncate(record, keep)).room;
      expect(rebuilt.record().actions).toEqual(record.actions.slice(0, keep));
      expect(JSON.stringify(rebuilt.view(1))).toBe(JSON.stringify(viewFor(state, 1)));
    }
  });

  it('截到 0 就是開局；截得比紀錄長就是原樣', () => {
    const record = play(40).record();
    expect(truncate(record, 0).actions).toEqual([]);
    expect(truncate(record, 9999).actions).toEqual(record.actions);
    expect(truncate(record, 5).setup).toBe(record.setup);
  });
});
