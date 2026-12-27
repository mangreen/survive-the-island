import { chooseAction, createRoom, type GameRecord } from '@sti/room';
import { createRandom } from '@sti/rules';
import { settings } from '@sti/rules/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { localPort } from './roomPort';
import {
  createRoomHost,
  openWorkerRoom,
  type FromRoom,
  type ToRoom,
  type WorkerLike,
} from './roomWorker';
import { decodeSave, SAVE_KEY } from './save';
import { openSolo, startSolo } from './newGame';
import { replay } from './save';
import { settle } from './testing';

const record = (): GameRecord => ({
  setup: { settings: settings(3), seed: [1, 2, 3, 4], botSeed: 5, seats: ['human', 'bot', 'bot'] },
  actions: [],
});

/** 記憶體裡的「Worker」：訊息像真的一樣經過結構化複製，所以放了不能複製的東西會當場出錯 */
function fakeWorker(options: { silent?: boolean } = {}) {
  let toMain: (event: { data: FromRoom }) => void = () => {};
  let onError: (event: unknown) => void = () => {};
  const host = createRoomHost((reply) =>
    queueMicrotask(() => toMain({ data: structuredClone(reply) })),
  );
  const state = { terminated: false };
  const worker: WorkerLike = {
    postMessage: (message: ToRoom) => {
      if (!options.silent) host(structuredClone(message));
    },
    addEventListener: ((type: string, listener: unknown) => {
      if (type === 'message') toMain = listener as typeof toMain;
      else if (type === 'error') onError = listener as typeof onError;
    }) as WorkerLike['addEventListener'],
    terminate: () => void (state.terminated = true),
  };
  return { worker, state, fail: () => onError({}) };
}

afterEach(() => vi.useRealTimers());

describe('房間在 Worker 裡', () => {
  it('開局回傳座位與第一份狀態，和主執行緒的房間一模一樣', async () => {
    const { worker } = fakeWorker();
    const remote = await openWorkerRoom(worker, record());
    const room = createRoom(record().setup, [], undefined, { dev: true });
    expect(remote.port.seats).toEqual(room.seats);
    expect(remote.state).toEqual(await localPort(room).state(0));
    expect(remote.latestSave()).toEqual(expect.any(String)); // 開局就有第一份存檔
  });

  it('record：回傳目前整局的紀錄（開發者回溯用），動作變多紀錄跟著變長', async () => {
    const { worker } = fakeWorker();
    const remote = await openWorkerRoom(worker, record());
    expect((await remote.record()).actions).toHaveLength(0);
    const first = (await remote.port.state(0)).actions[0]!;
    await remote.port.submit(0, [first]);
    const after = await remote.record();
    expect(after.actions).toEqual([first]);
    expect(after.setup).toEqual(record().setup);
  });

  it('同樣的動作與電腦步數：Worker 房間和主執行緒房間每一步的結果都相同，直到打完', async () => {
    const { worker } = fakeWorker();
    const remote = await openWorkerRoom(worker, record());
    const room = createRoom(record().setup, [], undefined, { dev: true });
    const local = localPort(room);
    const random = createRandom([9, 8, 7, 6]);
    let finished = false;
    for (let guard = 0; guard < 6000 && !finished; guard++) {
      const actor = room.actor();
      if (actor === null) {
        finished = true;
        break;
      }
      if (actor === 0) {
        const action = chooseAction(room.view(0), room.actions(0), random);
        const [a, b] = await Promise.all([
          remote.port.submit(0, [action]),
          local.submit(0, [action]),
        ]);
        expect(a).toEqual(b);
      } else {
        const [a, b] = await Promise.all([remote.port.stepBot(0), local.stepBot(0)]);
        expect(a).toEqual(b);
      }
    }
    expect(finished).toBe(true);
    expect(await remote.port.state(0)).toEqual(await local.state(0));
    expect(remote.latestSave()).toBeNull(); // 打完的局不用存
  }, 60_000);

  it('每一步附的存檔讀得回來，接續後盤面一致', async () => {
    const { worker } = fakeWorker();
    const remote = await openWorkerRoom(worker, record());
    const random = createRandom([1, 2, 3, 4]);
    for (let i = 0; i < 12; i++) {
      const state = await remote.port.state(0);
      if (state.actor === 0) {
        await remote.port.submit(0, [chooseAction(state.view, state.actions, random)]);
      } else await remote.port.stepBot(0);
    }
    const loaded = decodeSave(remote.latestSave() as string);
    expect(loaded.kind).toBe('ready');
    if (loaded.kind !== 'ready') return;
    expect(await localPort(loaded.room).state(0)).toEqual(await remote.port.state(0));
  });

  it('被拒絕的動作不改變盤面，也不附新存檔', async () => {
    const { worker } = fakeWorker();
    const remote = await openWorkerRoom(worker, record());
    const before = remote.latestSave();
    const state = await remote.port.state(0);
    expect(state.actor).toBe(0);
    // 不是自己的座位送的動作會被拒絕
    expect(await remote.port.submit(1, [state.actions[0]!])).toBeNull();
    expect(remote.latestSave()).toBe(before);
  });

  it('Worker 沒回應就逾時拒絕並收掉它；出錯也拒絕', async () => {
    vi.useFakeTimers();
    const quiet = fakeWorker({ silent: true });
    const opened = openWorkerRoom(quiet.worker, record(), 1000);
    const caught = expect(opened).rejects.toThrow('沒有回應');
    await vi.advanceTimersByTimeAsync(1000);
    await caught;
    expect(quiet.state.terminated).toBe(true);

    const broken = fakeWorker({ silent: true });
    const failing = openWorkerRoom(broken.worker, record(), 10_000);
    const caught2 = expect(failing).rejects.toThrow('發生錯誤');
    broken.fail();
    await caught2;
    expect(broken.state.terminated).toBe(true);
  });

  it('關閉後的呼叫會被拒絕，Worker 被收掉', async () => {
    const { worker, state } = fakeWorker();
    const remote = await openWorkerRoom(worker, record());
    remote.close();
    expect(state.terminated).toBe(true);
    await expect(remote.port.state(0)).rejects.toThrow('已經關閉');
  });
});

describe('單機開局（openSolo／startSolo）', () => {
  const store = new Map<string, string>();
  const fakeWindow = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
  };
  afterEach(() => {
    store.clear();
    vi.unstubAllGlobals();
  });

  it('用 Worker：走一步後存檔寫進瀏覽器，離開時收掉 Worker', async () => {
    vi.stubGlobal('window', fakeWindow);
    const { worker, state } = fakeWorker();
    const solo = await openSolo(replay(record()), () => worker);
    expect(store.get(SAVE_KEY)).toEqual(expect.any(String)); // 開局就存
    solo.session.subscribe(() => {});
    const before = store.get(SAVE_KEY);
    const snap = solo.session.getSnapshot();
    solo.session.submit(snap.actions[0]!);
    await settle();
    expect(store.get(SAVE_KEY)).not.toBe(before);
    expect(solo.session.getSnapshot().step).toBe(1);
    solo.dispose();
    expect(state.terminated).toBe(true);
  });

  it('Worker 開不起來（丟錯或沒回應）就退回主執行緒，一樣能玩、能存', async () => {
    vi.stubGlobal('window', fakeWindow);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const solo = await openSolo(replay(record()), () => {
      throw new Error('這個瀏覽器不能開 Worker');
    });
    expect(store.get(SAVE_KEY)).toEqual(expect.any(String));
    solo.session.subscribe(() => {});
    solo.session.submit(solo.session.getSnapshot().actions[0]!);
    await settle();
    expect(solo.session.getSnapshot().step).toBe(1);
    solo.dispose(); // 不會出錯
  });

  it('沒有 Worker（null）直接用主執行緒；startSolo 開新局', async () => {
    vi.stubGlobal('window', fakeWindow);
    const solo = await startSolo(settings(3), false, null);
    expect(solo.session.getSnapshot().view.you).toBe(0);
    expect(store.get(SAVE_KEY)).toEqual(expect.any(String));
  });
});
