import { chooseAction, createRoom, type Room } from '@sti/room';
import { createRandom } from '@sti/rules';
import { settings } from '@sti/rules/testing';
import { describe, expect, it } from 'vitest';
import { logItems } from './log';
import { SAVE_KEY, decodeSave, keepSave, loadSave } from './save';
import { createLocalSession, type Session, type Timers } from './session';
import { settle } from './testing';

function memoryStore(initial?: string) {
  const items = new Map<string, string>(initial === undefined ? [] : [[SAVE_KEY, initial]]);
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

function manualTimers() {
  let job: (() => void) | null = null;
  const timers: Timers = {
    set: (run) => (job = run),
    clear: () => (job = null),
  };
  const tick = async () => {
    const run = job;
    job = null;
    run?.();
    await settle();
    return run !== null;
  };
  return { timers, tick };
}

const newRoom = () =>
  createRoom({
    settings: settings(3),
    seed: [1, 2, 3, 4],
    botSeed: 5,
    seats: ['human', 'bot', 'bot'],
  });

/** 玩 turns 步；真人能一次走好幾格時就一次走完，和畫面上的操作一樣 */
async function play(room: Room, session: Session, tick: () => Promise<boolean>, turns: number) {
  const random = createRandom([9, 8, 7, 6]);
  let walked = 0;
  for (let i = 0; i < turns && room.actor() !== null; i++) {
    if (room.actor() !== 0) {
      await tick();
      continue;
    }
    const far = session.getSnapshot().routes.find((route) => route.steps.length > 1);
    if (far) {
      walked++;
      session.submit(...far.steps);
    } else {
      session.submit(chooseAction(room.view(0), room.actions(0), random));
    }
    await settle();
  }
  return walked;
}

async function startSaved(turns: number) {
  const room = newRoom();
  const store = memoryStore();
  const clock = manualTimers();
  const session = createLocalSession(room, 0, clock.timers, {
    onStep: () => keepSave(room, store),
  });
  session.subscribe(() => {});
  keepSave(room, store);
  const walked = await play(room, session, clock.tick, turns);
  return { room, session, store, walked };
}

/** 紀錄裡玩家看得到的部分 */
const visible = (session: Session) =>
  logItems(session.getSnapshot().history, {
    name: (player) => (player === 0 ? '你' : `電腦${player}號`),
    ownerOf: (id) => session.getSnapshot().view.explorers.find((e) => e.id === id)!.owner,
    creaturesSteered: true,
  }).map((item) => (item.kind === 'turn' ? `回合 ${item.player}` : `${item.no} ${item.lines}`));

describe('單機存檔：隨機座位與顏色', () => {
  it('真人不在第一位、有顏色排列和 Z 字置放時，存了讀得回來', () => {
    const room = createRoom({
      settings: { ...settings(3), placement: 'snake', colorOrder: [2, 0, 1] },
      seed: [1, 2, 3, 4],
      botSeed: 5,
      seats: ['bot', 'bot', 'human'],
    });
    const store = memoryStore();
    keepSave(room, store);
    const loaded = loadSave(store);
    if (loaded.kind !== 'ready') throw new Error(loaded.kind);
    expect(loaded.room.view(2)).toEqual(room.view(2));
    expect(loaded.room.view(2).you).toBe(2);
    expect(loaded.room.record().setup.settings).toMatchObject({ colorOrder: [2, 0, 1] });
  });

  it('座位被改成真人不在存檔記的位置時當作壞檔', () => {
    const room = createRoom({
      settings: settings(3),
      seed: [1, 2, 3, 4],
      botSeed: 5,
      seats: ['bot', 'human', 'bot'],
    });
    const store = memoryStore();
    keepSave(room, store);
    const saved = JSON.parse(store.items.get(SAVE_KEY)!) as {
      record: { setup: { seats: string[] } };
    };
    saved.record.setup.seats = ['bot', 'bot', 'bot'];
    expect(decodeSave(JSON.stringify(saved)).kind).toBe('broken');
  });
});

describe('單機存檔', () => {
  it('接續後盤面相同，遊戲紀錄和編號照原樣補回', async () => {
    const { room, session, store, walked } = await startSaved(160);
    // 要真的走過一次多格，才測得到紀錄合併
    expect(walked).toBeGreaterThan(0);
    const loaded = loadSave(store);
    if (loaded.kind !== 'ready') throw new Error(loaded.kind);
    expect(loaded.room.view(0)).toEqual(room.view(0));
    const resumed = createLocalSession(loaded.room, 0, manualTimers().timers, {
      history: loaded.history,
    });
    expect(visible(resumed)).toEqual(visible(session));
    expect(resumed.getSnapshot().events).toEqual([]);
  });

  it('打完就刪掉存檔', async () => {
    const { room, store } = await startSaved(5000);
    expect(room.actor()).toBeNull();
    expect(store.items.size).toBe(0);
  });

  it('沒有存檔、內容壞掉、版本不同、重播出不同盤面，各自分得出來', async () => {
    expect(decodeSave(null).kind).toBe('none');
    const { store } = await startSaved(30);
    const text = store.items.get(SAVE_KEY)!;
    const data = JSON.parse(text) as { version: number; check: number };
    expect(decodeSave(text).kind).toBe('ready');
    expect(decodeSave('{壞掉').kind).toBe('broken');
    expect(decodeSave('{"version":1}').kind).toBe('broken');
    expect(decodeSave(JSON.stringify({ ...data, version: 2 })).kind).toBe('broken');
    expect(decodeSave(JSON.stringify({ ...data, check: data.check + 1 })).kind).toBe('broken');
  });

  it('瀏覽器不給存也不會讓遊戲出錯', () => {
    const refuse = () => {
      throw new Error('denied');
    };
    const store = { getItem: refuse, setItem: refuse, removeItem: refuse };
    expect(loadSave(store).kind).toBe('none');
    expect(() => keepSave(newRoom(), store)).not.toThrow();
    expect(loadSave(null).kind).toBe('none');
  });
});
