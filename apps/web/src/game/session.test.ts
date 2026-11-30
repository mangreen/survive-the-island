import { createRoom, type Seat } from '@sti/room';
import { settings } from '@sti/rules/testing';
import { describe, expect, it, vi } from 'vitest';
import { playerToAct, statusText } from './describe';
import { BOT_DELAY, createLocalSession, type Timers } from './session';
import { showFor, showMillis } from './shows';

/** 手動推進的計時器 */
function manualTimers() {
  const queue = new Map<number, { run: () => void; ms: number }>();
  let next = 1;
  const timers: Timers = {
    set(run, ms) {
      queue.set(next, { run, ms });
      return next++;
    },
    clear: (handle) => void queue.delete(handle as number),
  };
  const tick = () => {
    const [id, job] = [...queue][0] ?? [];
    if (id === undefined) return false;
    queue.delete(id);
    job!.run();
    return true;
  };
  return { timers, tick, delays: () => [...queue.values()].map((job) => job.ms) };
}

function open(seats: Seat[]) {
  const room = createRoom({
    settings: settings(seats.length),
    seed: [1, 2, 3, 4],
    botSeed: 5,
    seats,
  });
  const clock = manualTimers();
  return { room, clock, session: createLocalSession(room, 0, clock.timers) };
}

describe('本機對局', () => {
  it('有人訂閱電腦才走，同時只排一步；全電腦能走到終局', () => {
    const { session, clock } = open(['bot', 'bot']);
    expect(clock.delays()).toEqual([]);
    const listener = vi.fn();
    session.subscribe(listener);
    expect(clock.delays()).toEqual([BOT_DELAY.setup]);
    let steps = 0;
    while (clock.tick()) {
      expect(clock.delays().length).toBeLessThanOrEqual(1);
      const { view, actor } = session.getSnapshot();
      expect(playerToAct(view)).toBe(actor);
      expect(statusText(view, (p) => `玩家${p}`)).toBeTruthy();
      expect(++steps).toBeLessThan(2000);
    }
    expect(session.getSnapshot().view.phase.kind).toBe('over');
    expect(listener).toHaveBeenCalledTimes(steps);
  });

  it('電腦等演出播完才走下一步', () => {
    const { session, clock } = open(['bot', 'bot']);
    session.subscribe(() => {});
    let waited = 0;
    while (clock.tick()) {
      const { view, events } = session.getSnapshot();
      const [delay] = clock.delays();
      if (delay === undefined) continue;
      const needed = showMillis(showFor(events, view), false);
      expect(delay).toBeGreaterThanOrEqual(needed);
      if (needed > BOT_DELAY.turn) waited++;
    }
    expect(waited).toBeGreaterThan(0);
  });

  it('快照沒變時回傳同一個物件', () => {
    const { session } = open(['bot', 'bot']);
    expect(session.getSnapshot()).toBe(session.getSnapshot());
  });

  it('暫停就停，繼續後接著走；加快會縮短間隔', () => {
    const { session, clock } = open(['bot', 'bot']);
    session.subscribe(() => {});
    session.setPaused(true);
    expect(clock.delays()).toEqual([]);
    session.setPaused(false);
    expect(clock.delays()).toHaveLength(1);
    session.setFast(true);
    expect(clock.delays()).toEqual([BOT_DELAY.fast]);
  });

  it('沒有人訂閱後不再走；重新訂閱就繼續', () => {
    const { session, clock } = open(['bot', 'bot']);
    const stop = session.subscribe(() => {});
    stop();
    expect(clock.delays()).toEqual([]);
    session.subscribe(() => {});
    expect(clock.delays()).toHaveLength(1);
  });

  it('輪到真人時等他送出，送出後輪到電腦才排下一步', () => {
    const { session, clock } = open(['human', 'bot']);
    const listener = vi.fn();
    session.subscribe(listener);
    expect(clock.delays()).toEqual([]);
    const [action] = session.getSnapshot().actions;
    session.submit({ ...action!, player: 1 });
    expect(listener).not.toHaveBeenCalled();
    expect(session.getSnapshot().step).toBe(0);
    session.submit(action!);
    expect(session.getSnapshot().step).toBe(1);
    expect(session.getSnapshot().actions).toEqual([]);
    expect(clock.delays()).toHaveLength(1);
  });
});
