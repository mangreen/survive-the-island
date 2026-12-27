import { createRoom, type GameRecord, type Room } from '@sti/room';
import { applyAction, createGame, viewFor } from '@sti/rules';
import { settings } from '@sti/rules/testing';
import { describe, expect, it } from 'vitest';
import { replay } from './save';
import { rewindTargets, truncate } from './rewind';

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

const stateAt = (record: GameRecord, keep: number) => {
  let state = createGame(record.setup.settings, record.setup.seed);
  for (const action of record.actions.slice(0, keep)) {
    const result = applyAction(state, action);
    if (!result.ok) throw new Error(result.reason);
    state = result.state;
  }
  return state;
};

describe('開發者回溯：要留幾個動作', () => {
  it('回上一個決定：留到我最後一個動作之前，之後輪到我自己', () => {
    const record = play(120).record();
    const { decision } = rewindTargets(record);
    expect(decision).not.toBeNull();
    expect(record.actions[decision!]!.player).toBe(1);
    // 那個動作之後沒有我的動作了
    expect(record.actions.slice(decision! + 1).every((a) => a.player !== 1)).toBe(true);
    const back = replay(truncate(record, decision!)).room;
    expect(back.actor()).toBe(1);
    // 再做同一個動作，回到原本的局面
    const again = back.submit(1, record.actions[decision!]!);
    expect(again.ok).toBe(true);
  });

  it('回到回合開始前：留到我這個回合的第一個動作之前', () => {
    const record = play(160).record();
    const { turn } = rewindTargets(record);
    expect(turn).not.toBeNull();
    const before = stateAt(record, turn!);
    expect(before.phase.kind === 'turn' && before.phase.player).toBe(1);
    // 前一個動作屬於別的回合（回合數不同）或是布置階段
    if (turn! > 0) {
      const earlier = stateAt(record, turn! - 1);
      expect(earlier.turnCount === before.turnCount && earlier.phase.kind === 'turn').toBe(false);
    }
  });

  it('輪到我而且這回合動過：回合單位回到這回合的開頭；還沒動過就回到上一個我的回合', () => {
    const room = play(120);
    // 走到「輪到我」為止（電腦走完）
    while (room.actor() !== 1 && room.actor() !== null) room.stepBot();
    const fresh = rewindTargets(room.record());
    const acted = room.actions(1);
    const first = acted.find((a) => a.type !== 'rollDie') ?? acted[0]!;
    if (!room.submit(1, first).ok) throw new Error('reject');
    const during = rewindTargets(room.record());
    // 動過之後，回合單位的目標比沒動時更晚（落在這個回合的開頭，而不是上一個回合）
    expect(during.turn!).toBeGreaterThan(fresh.turn!);
    expect(during.turn!).toBeLessThanOrEqual(room.record().actions.length - 1);
  });

  it('還沒有我的動作時，兩種都不能退；截短後重播的結果和當時一致', () => {
    const room = createRoom(setup(), [], undefined, { dev: true });
    expect(rewindTargets(room.record())).toEqual({ decision: null, turn: null });
    const record = play(90).record();
    const keep = rewindTargets(record).decision!;
    const rebuilt = replay(truncate(record, keep)).room;
    expect(rebuilt.record().actions).toEqual(record.actions.slice(0, keep));
    expect(JSON.stringify(rebuilt.view(1))).toBe(JSON.stringify(viewFor(stateAt(record, keep), 1)));
  });
});
