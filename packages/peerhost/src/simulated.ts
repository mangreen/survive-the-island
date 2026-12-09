/**
 * 測試用的網路模擬：虛擬時鐘與「有延遲、抖動、掉包、斷線」的連線。
 * 回合制與之後的即時遊戲都要在壞網路下驗證，所以放在 peerhost 裡讓每個遊戲都能用。
 * 不碰真實時間與亂數（時鐘與亂數都由呼叫端或這裡的種子決定），所以結果可重現。
 */
import type { Link } from './link';
import type { Timers } from './options';

const flush = async (): Promise<void> => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};

export interface ManualClock {
  readonly timers: Timers;
  now(): number;
  /** 往前推進時間；依到期順序執行計時器（包含執行中新排的），每次之後讓非同步工作跑完 */
  advance(ms: number): Promise<void>;
  /** 還沒執行的計時器數量 */
  pending(): number;
}

/** 手動推進的虛擬時鐘 */
export function manualClock(start = 0): ManualClock {
  let t = start;
  let next = 1;
  const jobs = new Map<number, { at: number; run: () => void }>();
  return {
    timers: {
      set(run, ms) {
        jobs.set(next, { at: t + Math.max(0, ms), run });
        return next++;
      },
      clear: (handle) => void jobs.delete(handle as number),
    },
    now: () => t,
    pending: () => jobs.size,
    async advance(ms) {
      // 先讓已排隊的非同步工作（例如剛才 drop 的關閉通知）跑完，它們排的計時器才趕得上這一段時間
      await flush();
      const end = t + ms;
      for (;;) {
        // 先到期的先跑；同一時間的依排入順序（Map 的順序）
        let due: [number, { at: number; run: () => void }] | undefined;
        for (const entry of jobs)
          if (entry[1].at <= end && (!due || entry[1].at < due[1].at)) due = entry;
        if (!due) break;
        jobs.delete(due[0]);
        t = due[1].at;
        due[1].run();
        await flush();
      }
      t = end;
      await flush();
    },
  };
}

/** 可重現的亂數（mulberry32），回傳 [0, 1) */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface NetworkConditions {
  /** 單程延遲（毫秒），預設 0 */
  readonly latencyMs: number;
  /** 抖動：每則訊息的延遲再加上 0～jitterMs 的亂數，預設 0 */
  readonly jitterMs: number;
  /** 掉包機率 0～1；只有 `reliable: false` 才會掉，預設 0 */
  readonly lossRate: number;
}

export interface SimulatedOptions extends Partial<NetworkConditions> {
  /** 虛擬時鐘（`manualClock().timers`） */
  readonly timers: Timers;
  /** 現在時間，要和 timers 同一個時鐘（`manualClock().now`） */
  readonly now: () => number;
  /**
   * `true`（預設）：像 WebSocket／TCP，**依序、不掉**——抖動只會讓後面的訊息一起等；
   * `false`：像不可靠的資料通道，可能掉、可能亂序。
   */
  readonly reliable?: boolean;
  /** 亂數，預設用種子 1 的可重現亂數 */
  readonly random?: () => number;
}

export interface SimulatedControl {
  /** 改網路狀況（只改有傳的欄位）；已經在路上的訊息不受影響 */
  set(conditions: Partial<NetworkConditions>): void;
  /** 黑洞：之後送出的訊息默默消失，兩端都不知道（模擬斷網、休眠）；連線不會關閉 */
  cut(): void;
  /** 結束黑洞 */
  heal(): void;
  /** 目前是不是黑洞 */
  readonly isCut: boolean;
  /** 立刻中斷連線，兩端都收到 onClose（模擬分頁關閉、對方當機） */
  drop(): void;
  /** 已送出但還沒到達的訊息數 */
  inFlight(): number;
}

/**
 * 一對有網路狀況的連線。回傳 `[a, b, control]`，和 `loopbackPair` 同方向：
 * `a` 收 B 送 A，`b` 收 A 送 B。訊息一律轉成 JSON 再還原。
 * 每條連線有 `buffered()`：自己送出、對方還沒收到的位元組數（給廣播反壓用）。
 */
export function simulatedPair<A, B>(
  options: SimulatedOptions,
): [Link<B, A>, Link<A, B>, SimulatedControl] {
  const cond = {
    latencyMs: options.latencyMs ?? 0,
    jitterMs: options.jitterMs ?? 0,
    lossRate: options.lossRate ?? 0,
  };
  const reliable = options.reliable ?? true;
  const random = options.random ?? seededRandom(1);
  let cut = false;
  let open = true;
  let inFlight = 0;

  type Side<In> = {
    onMessage: ((m: In) => void)[];
    onClose: (() => void)[];
    /** 這個方向（送給對方）上一則訊息預定到達的時間：可靠模式用來保持順序 */
    lastAt: number;
    buffered: number;
  };
  const left: Side<B> = { onMessage: [], onClose: [], lastAt: 0, buffered: 0 };
  const right: Side<A> = { onMessage: [], onClose: [], lastAt: 0, buffered: 0 };

  function closeBoth() {
    if (!open) return;
    open = false;
    // 非同步通知，和 loopbackPair 一致
    void Promise.resolve().then(() => {
      for (const h of left.onClose) h();
      for (const h of right.onClose) h();
    });
  }

  const end = <In, Out>(self: Side<In>, other: Side<Out>): Link<In, Out> => ({
    send(message) {
      if (!open) return;
      const text = JSON.stringify(message);
      if (cut) return;
      if (!reliable && random() < cond.lossRate) return;
      const t = options.now();
      let at = t + cond.latencyMs + random() * cond.jitterMs;
      if (reliable) {
        at = Math.max(at, other.lastAt);
        other.lastAt = at;
      }
      const size = text.length;
      // `other` 是收訊息的那一側；這一側送出的位元組算在「我的 buffered」
      self.buffered += size;
      inFlight++;
      options.timers.set(() => {
        self.buffered -= size;
        inFlight--;
        if (!open || cut) return;
        const copy = JSON.parse(text) as Out;
        for (const handler of other.onMessage) handler(copy);
      }, at - t);
    },
    onMessage: (handler) => void self.onMessage.push(handler),
    onClose: (handler) => void self.onClose.push(handler),
    buffered: () => self.buffered,
    close: closeBoth,
  });

  // a（left）送的訊息由 right 的 handler 收，所以兩側要交叉：
  // end(self, other) 的 other.onMessage 是「收的人」。
  const a = end<B, A>(left, right);
  const b = end<A, B>(right, left);
  const control: SimulatedControl = {
    set(conditions) {
      Object.assign(cond, conditions);
    },
    cut: () => void (cut = true),
    heal: () => void (cut = false),
    get isCut() {
      return cut;
    },
    drop: closeBoth,
    inFlight: () => inFlight,
  };
  return [a, b, control];
}
