/** 把 recipes.ts 的配方用 Web Audio 播出來。瀏覽器沒有 Web Audio 或還沒被使用者點過，就安靜地什麼也不做。 */
import { RECIPES, type CueName, type Noise, type Tone } from './recipes';
import { DEFAULT_SOUND, type SoundSettings } from './settings';

export interface SoundPlayer {
  /** delayMs 之後開始播 */
  play(cue: CueName, delayMs?: number): void;
  setSettings(settings: SoundSettings): void;
  /** 瀏覽器規定要在使用者點擊之後才能出聲；在點擊事件裡呼叫 */
  unlock(): void;
}

/** 同時最多幾個聲部，避免整局連續演出時堆太多 */
const MAX_ACTIVE = 28;
/** 整體音量的上限係數，讓滑桿 100% 也不刺耳 */
const MASTER = 0.5;

type Factory = () => AudioContext | undefined;

const defaultFactory: Factory = () => {
  const Context =
    globalThis.AudioContext ??
    (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return Context ? new Context() : undefined;
};

export function createSoundPlayer(make: Factory = defaultFactory): SoundPlayer {
  let settings: SoundSettings = DEFAULT_SOUND;
  let ctx: AudioContext | undefined;
  let master: GainNode | undefined;
  let noiseBuffer: AudioBuffer | undefined;
  let active = 0;

  const ensure = (): AudioContext | undefined => {
    if (ctx) return ctx;
    try {
      ctx = make();
      if (!ctx) return undefined;
      master = ctx.createGain();
      master.connect(ctx.destination);
      const length = ctx.sampleRate;
      noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      // 固定種子的雜訊（不用 Math.random，聲音每次一樣）
      let seed = 12345;
      for (let i = 0; i < length; i++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        data[i] = seed / 2 ** 31 - 1;
      }
    } catch {
      ctx = undefined;
    }
    return ctx;
  };

  const envelope = (gain: GainNode, start: number, dur: number, peak: number) => {
    const attack = Math.min(0.012, dur / 4);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peak, start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  };

  const finish = (node: AudioScheduledSourceNode) => {
    active++;
    node.onended = () => {
      active--;
    };
  };

  const playTone = (audio: AudioContext, out: AudioNode, voice: Tone, base: number) => {
    const start = base + voice.at / 1000;
    const dur = voice.dur / 1000;
    const osc = audio.createOscillator();
    osc.type = voice.wave;
    osc.frequency.setValueAtTime(voice.from, start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, voice.to), start + dur);
    const gain = audio.createGain();
    envelope(gain, start, dur, voice.gain);
    osc.connect(gain).connect(out);
    finish(osc);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  };

  const playNoise = (audio: AudioContext, out: AudioNode, voice: Noise, base: number) => {
    if (!noiseBuffer) return;
    const start = base + voice.at / 1000;
    const dur = voice.dur / 1000;
    const source = audio.createBufferSource();
    source.buffer = noiseBuffer;
    source.loop = true;
    const filter = audio.createBiquadFilter();
    filter.type = voice.filter;
    filter.Q.value = voice.q;
    filter.frequency.setValueAtTime(voice.from, start);
    filter.frequency.exponentialRampToValueAtTime(Math.max(20, voice.to), start + dur);
    const gain = audio.createGain();
    envelope(gain, start, dur, voice.gain);
    source.connect(filter).connect(gain).connect(out);
    finish(source);
    source.start(start);
    source.stop(start + dur + 0.02);
  };

  return {
    setSettings(next) {
      settings = next;
      if (master) master.gain.value = next.volume * MASTER;
    },
    unlock() {
      const audio = settings.enabled ? ensure() : ctx;
      if (audio && audio.state === 'suspended') void audio.resume().catch(() => undefined);
    },
    play(cue, delayMs = 0) {
      if (!settings.enabled || settings.volume <= 0) return;
      const audio = ensure();
      if (!audio || !master) return;
      // 還沒被使用者點過（或分頁在背景）時瀏覽器會把聲音凍結；不排進去，免得之後一次爆出來
      if (audio.state !== 'running') {
        // 剛被使用者點擊解鎖的話很快就會恢復；等太久才恢復的舊聲音就不補播了
        const asked = Date.now();
        void audio
          .resume()
          .then(() => {
            if (audio.state === 'running' && Date.now() - asked < 300) this.play(cue, delayMs);
          })
          .catch(() => undefined);
        return;
      }
      master.gain.value = settings.volume * MASTER;
      const base = audio.currentTime + Math.max(0, delayMs) / 1000;
      for (const voice of RECIPES[cue]) {
        if (active >= MAX_ACTIVE) return;
        if (voice.kind === 'tone') playTone(audio, master, voice, base);
        else playNoise(audio, master, voice, base);
      }
    },
  };
}
