/**
 * 「演出 vs 詢問／結算」的順序（使用者 12-21）：每一步發生的事，畫面都要先演給玩家看，
 * 看完才出現詢問、紅框和結論。這裡用整局電腦對戰的每一步事件檢查，演出不能漏掉其中一段。
 */
import { createRoom, type RoomSetup } from '@sti/room';
import type { GameEvent } from '@sti/rules';
import { describe, expect, it } from 'vitest';
import { botDelay } from './session';
import { holdMillis, showFor, showMillis } from './shows';

const setupOf = (squid: 'off' | 'add' | 'replace', dolphins: boolean, a: number) =>
  ({
    settings: {
      playerCount: 4,
      tileBacks: 'bounded',
      creatures: 'player',
      sinking: 'player',
      twoColors: false,
      rules: { ...(squid === 'off' ? {} : { squid }), ...(dolphins ? { dolphins: true } : {}) },
    },
    seed: [3, 7, 9, a],
    botSeed: a,
    seats: ['bot', 'bot', 'bot', 'bot'],
  }) as unknown as RoomSetup;

const combos = [
  ['off', false],
  ['off', true],
  ['add', true],
  ['replace', false],
] as const;

type Step = {
  events: readonly GameEvent[];
  view: ReturnType<ReturnType<typeof createRoom>['view']>;
};

function steps(): Step[] {
  const all: Step[] = [];
  for (const [squid, dolphins] of combos) {
    for (let a = 1; a <= 8; a++) {
      const room = createRoom(setupOf(squid, dolphins, a));
      for (let i = 0; i < 900 && room.actor() !== null; i++) {
        const result = room.stepBot();
        if (!result?.ok) break;
        all.push({ events: result.events, view: room.view(0) });
      }
    }
  }
  return all;
}

const eaten = (e: GameEvent) =>
  e.type === 'explorerLost' && e.cause !== 'whirlpool' && e.cause !== 'squid';

describe('每一步的演出不漏掉任何一段', () => {
  const all = steps();

  it('有人移動，這一步就有演出，操作會等它演完（不能先問再演）', () => {
    let seen = 0;
    for (const { events, view } of all) {
      const moves = events.some(
        (e) =>
          e.type === 'explorerMoved' ||
          e.type === 'boatMoved' ||
          e.type === 'creatureMoved' ||
          e.type === 'squidMoved' ||
          (e.type === 'dolphinMoved' && e.cause !== 'move'),
      );
      if (!moves) continue;
      seen++;
      const show = showFor(events, view);
      expect(show, JSON.stringify(events)).not.toBeNull();
      expect(holdMillis(show, false)).toBeGreaterThan(0);
    }
    expect(seen).toBeGreaterThan(500);
  });

  it('人物自己游進生物那格被吃：演出先讓他游過去（arrivals），不是吃到隔壁格的人', () => {
    let seen = 0;
    for (const { events, view } of all) {
      for (const lost of events.filter(eaten)) {
        if (lost.type !== 'explorerLost') continue;
        const walked = events.some(
          (e) => e.type === 'explorerMoved' && e.explorerId === lost.explorerId,
        );
        if (!walked) continue;
        seen++;
        const show = showFor(events, view);
        expect(show?.kind).toBe('attack');
        if (show?.kind !== 'attack') continue;
        expect(show.arrivals.map((x) => x.key)).toContain(`explorer:${lost.explorerId}`);
        const arrival = show.arrivals.find((x) => x.key === `explorer:${lost.explorerId}`)!;
        expect(arrival.path.at(-1)).toBe(show.cell);
        expect(arrival.path.length).toBeGreaterThan(1);
      }
    }
    expect(seen).toBeGreaterThan(5);
  });

  it('生物移動後吃人：攻擊的路徑從它原本的格子出發', () => {
    let seen = 0;
    for (const { events, view } of all) {
      const first = events.find((e) => e.type === 'creatureMoved');
      if (!first || first.type !== 'creatureMoved' || !events.some(eaten)) continue;
      const show = showFor(events, view);
      if (show?.kind !== 'attack' || show.path.length === 0) continue;
      seen++;
      expect(show.path[0]).toBe(first.from);
      expect(show.path.at(-1)).toBe(show.cell);
    }
    expect(seen).toBeGreaterThan(20);
  });

  it('烏賊吃人、被防禦牌趕走、趕走鯨魚：都有各自的演出，不再直接消失', () => {
    const seen = new Set<string>();
    for (const { events, view } of all) {
      const show = showFor(events, view);
      if (events.some((e) => e.type === 'explorerLost' && e.cause === 'squid')) {
        seen.add('eat');
        expect(show, JSON.stringify(events)).toMatchObject({ kind: 'attack', creature: 'squid' });
        expect(holdMillis(show, false)).toBeGreaterThan(0);
      } else if (events.some((e) => e.type === 'squidRemoved' && e.cause === 'defense')) {
        seen.add('defend');
        expect(show).toMatchObject({ kind: 'repel', creature: 'squid' });
      } else if (events.some((e) => e.type === 'squidRemoved' && e.cause === 'whale')) {
        seen.add('rammed');
        expect(show, JSON.stringify(events)).toMatchObject({ kind: 'attack', creature: 'whale' });
        if (show?.kind === 'attack') expect(show.expelled.length).toBeGreaterThan(0);
      } else if (events.some((e) => e.type === 'creatureRemoved' && e.cause === 'squid')) {
        seen.add('expel');
        expect(show).toMatchObject({ kind: 'repel', by: 'squid' });
      }
    }
    expect(seen.has('eat') && seen.has('defend')).toBe(true);
  });

  it('電腦下一步的等待時間不短於這一步的演出', () => {
    for (const { events, view } of all) {
      for (const fast of [false, true]) {
        const show = showFor(events, view);
        expect(botDelay(events, view, fast)).toBeGreaterThanOrEqual(showMillis(show, fast));
      }
    }
  });
});
