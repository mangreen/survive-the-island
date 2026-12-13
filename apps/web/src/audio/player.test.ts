import { describe, expect, it, vi } from 'vitest';
import { createSoundPlayer } from './player';

/** 只記錄被呼叫幾次的假 AudioContext */
function fakeContext(state: 'running' | 'suspended') {
  const started: number[] = [];
  const node = () => {
    const self: Record<string, unknown> = {
      connect: (next: unknown) => next ?? self,
      gain: {
        value: 1,
        setValueAtTime() {},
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
  return { ctx: ctx as unknown as AudioContext, started, resume };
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
    player.setSettings({ enabled: false, volume: 0.7 });
    player.play('chime');
    player.setSettings({ enabled: true, volume: 0 });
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
});
