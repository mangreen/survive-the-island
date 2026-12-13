/** 把 recipes.ts 的配方用 Web Audio 播出來。瀏覽器沒有 Web Audio 或還沒被使用者點過，就安靜地什麼也不做。 */
import { barHits, DRUMS, humanize, intensityAt, pulseSeconds, PULSES } from './music';
import { RECIPES, type CueName, type Noise, type Tone } from './recipes';
import { DEFAULT_SOUND, type SoundSettings } from './settings';

export interface SoundPlayer {
  /** delayMs 之後開始播 */
  play(cue: CueName, delayMs?: number): void;
  setSettings(settings: SoundSettings): void;
  /** 瀏覽器規定要在使用者點擊之後才能出聲；在點擊事件裡呼叫 */
  unlock(): void;
  /** 開始（或繼續）背景音樂；設定裡音樂關著、或瀏覽器還沒解鎖時什麼也不做，之後設定打開會自己開始 */
  startMusic(): void;
  stopMusic(): void;
  /** 遊戲狀態推動的緊張度（0–1），疊在隨時間爬升的強度上 */
  setTension(push: number): void;
}

/** 同時最多幾個聲部，避免整局連續演出時堆太多 */
const MAX_ACTIVE = 28;
/** 整體音量的上限係數，讓滑桿 100% 也不刺耳 */
const MASTER = 0.5;
/** 背景音樂比音效再小一些，才不蓋過演出 */
const MUSIC_MASTER = 0.32;
/**
 * 背景音樂排程中＋發聲中的聲部上限（和音效分開算，音樂不會把音效擠掉）。
 * 整小節會提前排好，最高強度一小節約一百個聲部，所以這只是防呆，不是日常會碰到的限制。
 */
const MUSIC_ACTIVE = 220;
/** 提前排多久的音（秒）與檢查的間隔（毫秒）：分頁被節流到 1 秒一次也撐得住 */
const LOOKAHEAD = 0.35;
const TICK_MS = 100;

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
  let musicBus: GainNode | undefined;
  let noiseBuffer: AudioBuffer | undefined;
  let active = 0;
  let musicActive = 0;

  const ensure = (): AudioContext | undefined => {
    if (ctx) return ctx;
    try {
      ctx = make();
      if (!ctx) return undefined;
      master = ctx.createGain();
      master.connect(ctx.destination);
      musicBus = ctx.createGain();
      // 層數多的時候同時發聲的鼓很多：先過一道壓縮器，免得破音（沒有壓縮器的環境就直接輸出）
      const squash = ctx.createDynamicsCompressor?.();
      if (squash) {
        squash.threshold.value = -14;
        squash.knee.value = 12;
        squash.ratio.value = 4;
        squash.attack.value = 0.003;
        squash.release.value = 0.12;
        musicBus.connect(squash).connect(ctx.destination);
      } else {
        musicBus.connect(ctx.destination);
      }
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

  const finish = (node: AudioScheduledSourceNode, music: boolean) => {
    if (music) musicActive++;
    else active++;
    node.onended = () => {
      if (music) musicActive--;
      else active--;
    };
  };

  const playTone = (
    audio: AudioContext,
    out: AudioNode,
    voice: Tone,
    base: number,
    music = false,
    level = 1,
  ) => {
    const start = base + voice.at / 1000;
    const dur = voice.dur / 1000;
    const osc = audio.createOscillator();
    osc.type = voice.wave;
    osc.frequency.setValueAtTime(voice.from, start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, voice.to), start + dur);
    const gain = audio.createGain();
    envelope(gain, start, dur, voice.gain * level);
    osc.connect(gain).connect(out);
    finish(osc, music);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  };

  const playNoise = (
    audio: AudioContext,
    out: AudioNode,
    voice: Noise,
    base: number,
    music = false,
    level = 1,
  ) => {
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
    envelope(gain, start, dur, voice.gain * level);
    source.connect(filter).connect(gain).connect(out);
    finish(source, music);
    source.start(start);
    source.stop(start + dur + 0.02);
  };

  // ---- 背景音樂 ----
  let wanted = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  let nextBarAt = 0;
  let bar = 0;
  let startedAt = 0;
  let tension = 0;

  const musicOn = () => settings.music && settings.musicVolume > 0;
  const applyVolumes = () => {
    if (master) master.gain.value = settings.volume * MASTER;
    if (musicBus) musicBus.gain.value = settings.musicVolume * MUSIC_MASTER;
  };

  /** 把一小節排進去：每一下照脈衝的時間點排好（Web Audio 自己準時，不靠計時器的精度） */
  const scheduleBar = (audio: AudioContext, at: number, index: number): number => {
    const elapsed = audio.currentTime - startedAt;
    const intensity = intensityAt(elapsed, tension);
    const pulse = pulseSeconds(intensity);
    for (const hit of barHits(index, intensity)) {
      const feel = humanize(index, hit.pulse);
      // 人味的偏差可能讓第一下早於「現在」：不能排在過去
      const when = Math.max(audio.currentTime, at + hit.pulse * pulse + feel.late);
      for (const voice of DRUMS[hit.drum]) {
        if (musicActive >= MUSIC_ACTIVE || !musicBus) break;
        const level = hit.accent * feel.gain;
        if (voice.kind === 'tone') playTone(audio, musicBus, voice, when, true, level);
        else playNoise(audio, musicBus, voice, when, true, level);
      }
    }
    return at + PULSES * pulse;
  };

  const pump = () => {
    try {
      pumpOnce();
    } catch {
      // 排程出錯不能拖垮遊戲：這一輪放棄，下一輪再試
    }
  };
  const pumpOnce = () => {
    const audio = ctx;
    if (!audio || !wanted || !musicOn()) return;
    if (audio.state !== 'running') {
      void audio.resume().catch(() => undefined);
      return;
    }
    // 落後太多（分頁凍結、剛解鎖）就從現在重新開始，不要一口氣補播
    if (nextBarAt < audio.currentTime - 0.2) nextBarAt = audio.currentTime + 0.08;
    while (nextBarAt < audio.currentTime + LOOKAHEAD) {
      nextBarAt = scheduleBar(audio, nextBarAt, bar++);
    }
  };

  const syncMusic = () => {
    const shouldRun = wanted && musicOn();
    if (shouldRun && timer === undefined) {
      const audio = ensure();
      if (!audio) return;
      applyVolumes();
      startedAt = audio.currentTime;
      nextBarAt = audio.currentTime + 0.08;
      bar = 0;
      timer = setInterval(pump, TICK_MS);
      pump();
    } else if (!shouldRun && timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
  };

  return {
    setSettings(next) {
      settings = next;
      applyVolumes();
      syncMusic();
    },
    startMusic() {
      wanted = true;
      syncMusic();
    },
    stopMusic() {
      wanted = false;
      syncMusic();
    },
    setTension(push) {
      tension = Math.min(1, Math.max(0, push));
    },
    unlock() {
      const audio = settings.enabled || musicOn() ? ensure() : ctx;
      if (audio && audio.state === 'suspended') void audio.resume().catch(() => undefined);
      syncMusic();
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
      applyVolumes();
      const base = audio.currentTime + Math.max(0, delayMs) / 1000;
      for (const voice of RECIPES[cue]) {
        if (active >= MAX_ACTIVE) return;
        if (voice.kind === 'tone') playTone(audio, master, voice, base);
        else playNoise(audio, master, voice, base);
      }
    },
  };
}
