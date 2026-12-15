import { describe, expect, it, vi } from 'vitest';
import { createSoundPlayer } from './player';
import { DEFAULT_SOUND } from './settings';

/** 只記錄被呼叫幾次的假 AudioContext */
function fakeContext(state: 'running' | 'suspended') {
  const started: number[] = [];
  const times: number[] = [];
  const node = () => {
    const self: Record<string, unknown> = {
      connect: (next: unknown) => next ?? self,
      gain: {
        value: 1,
        setValueAtTime: (_value: number, at: number) => void times.push(at),
        linearRampToValueAtTime() {},
        exponentialRampToValueAtTime() {},
      },
      frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
      Q: { value: 0 },
      start: () => started.push(1),
      stop() {},
    };
    return self;
  };
  const resume = vi.fn(() => Promise.resolve());
  const ctx = {
    state,
    sampleRate: 100,
    currentTime: 0,
    destination: {},
    resume,
    createGain: node,
    createOscillator: node,
    createBiquadFilter: node,
    createBufferSource: node,
    createBuffer: () => ({ getChannelData: () => new Float32Array(100) }),
  };
  return { ctx: ctx as unknown as AudioContext, started, resume, times };
}

describe('音效播放器', () => {
  it('開著且已解鎖時會排出聲音', () => {
    const { ctx, started } = fakeContext('running');
    const player = createSoundPlayer(() => ctx);
    player.play('chime');
    expect(started.length).toBeGreaterThan(0);
  });

  it('關掉音效或音量 0 時完全不碰 Web Audio', () => {
    const make = vi.fn(() => fakeContext('running').ctx);
    const player = createSoundPlayer(make);
    player.setSettings({ ...DEFAULT_SOUND, enabled: false, music: false });
    player.play('chime');
    player.setSettings({ ...DEFAULT_SOUND, volume: 0, music: false });
    player.play('chime');
    expect(make).not.toHaveBeenCalled();
  });

  it('瀏覽器還沒解鎖（suspended）時不排聲音，並嘗試恢復', () => {
    const { ctx, started, resume } = fakeContext('suspended');
    const player = createSoundPlayer(() => ctx);
    player.play('thud');
    expect(started).toHaveLength(0);
    expect(resume).toHaveBeenCalled();
  });

  it('沒有 Web Audio 的環境不會丟例外', () => {
    const player = createSoundPlayer(() => undefined);
    expect(() => {
      player.unlock();
      player.play('step');
    }).not.toThrow();
  });

  describe('背景音樂', () => {
    const music = () => {
      vi.useFakeTimers();
      const made = fakeContext('running');
      const clock = made.ctx as unknown as { currentTime: number };
      const player = createSoundPlayer(() => made.ctx);
      return { ...made, clock, player };
    };

    it('開著就持續往前排音，關掉就停', () => {
      const { started, clock, player } = music();
      player.setSettings({ ...DEFAULT_SOUND, enabled: false });
      player.startMusic();
      const first = started.length;
      expect(first).toBeGreaterThan(0);
      for (let i = 0; i < 30; i++) {
        clock.currentTime += 0.1;
        vi.advanceTimersByTime(100);
      }
      const later = started.length;
      expect(later).toBeGreaterThan(first);
      player.setSettings({ ...DEFAULT_SOUND, enabled: false, music: false });
      for (let i = 0; i < 10; i++) {
        clock.currentTime += 0.1;
        vi.advanceTimersByTime(100);
      }
      expect(started.length).toBe(later);
      vi.useRealTimers();
    });

    it('排進去的時間從不早於現在（Web Audio 不接受負數）', () => {
      const { times, player, clock } = music();
      player.setSettings({ ...DEFAULT_SOUND, enabled: false });
      player.startMusic();
      for (let i = 0; i < 60; i++) {
        clock.currentTime += 0.1;
        vi.advanceTimersByTime(100);
      }
      expect(times.length).toBeGreaterThan(0);
      expect(Math.min(...times)).toBeGreaterThanOrEqual(0);
      vi.useRealTimers();
    });

    it('音樂關著時 startMusic 不碰 Web Audio；之後打開設定才開始', () => {
      vi.useFakeTimers();
      const make = vi.fn(() => fakeContext('running').ctx);
      const player = createSoundPlayer(make);
      player.setSettings({ ...DEFAULT_SOUND, music: false });
      player.startMusic();
      expect(make).not.toHaveBeenCalled();
      player.setSettings({ ...DEFAULT_SOUND, music: true });
      expect(make).toHaveBeenCalled();
      player.stopMusic();
      vi.useRealTimers();
    });

    it('瀏覽器還沒解鎖時不排音，只嘗試恢復；解鎖後從現在開始，不補播', () => {
      vi.useFakeTimers();
      const made = fakeContext('suspended');
      const state = made.ctx as unknown as { state: string; currentTime: number };
      const player = createSoundPlayer(() => made.ctx);
      player.setSettings(DEFAULT_SOUND);
      player.startMusic();
      expect(made.started).toHaveLength(0);
      expect(made.resume).toHaveBeenCalled();
      state.state = 'running';
      state.currentTime = 500; // 凍結很久之後才恢復
      vi.advanceTimersByTime(100);
      const burst = made.started.length;
      expect(burst).toBeGreaterThan(0);
      expect(burst).toBeLessThan(400); // 只排接下來一兩小節，不是補回 500 秒（約三百小節、三萬個聲部）
      player.stopMusic();
      vi.useRealTimers();
    });
  });
});
