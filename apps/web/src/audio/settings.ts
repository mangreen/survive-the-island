/** 音效設定：存在這台裝置的瀏覽器裡，不上傳；瀏覽器不給存就用預設。 */

export interface SoundSettings {
  readonly enabled: boolean;
  /** 0–1 */
  readonly volume: number;
  /** 背景音樂（和音效分開開關與音量） */
  readonly music: boolean;
  readonly musicVolume: number;
}

export const DEFAULT_SOUND: SoundSettings = {
  enabled: true,
  volume: 0.7,
  music: true,
  musicVolume: 0.6,
};

const KEY = 'sti.sound';

type Reader = Pick<Storage, 'getItem'>;
type Writer = Pick<Storage, 'setItem'>;

/** 把任何來源的內容整理成合法設定（來路不明的內容一律不信任） */
export function cleanSound(raw: unknown): SoundSettings {
  if (typeof raw !== 'object' || raw === null) return DEFAULT_SOUND;
  const { enabled, volume, music, musicVolume } = raw as Record<string, unknown>;
  const level = (value: unknown, fallback: number) =>
    typeof value === 'number' && Number.isFinite(value)
      ? Math.min(1, Math.max(0, value))
      : fallback;
  return {
    enabled: typeof enabled === 'boolean' ? enabled : DEFAULT_SOUND.enabled,
    volume: level(volume, DEFAULT_SOUND.volume),
    music: typeof music === 'boolean' ? music : DEFAULT_SOUND.music,
    musicVolume: level(musicVolume, DEFAULT_SOUND.musicVolume),
  };
}

const browserStorage = (): Storage | undefined => {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
};

export function loadSound(storage: Reader | undefined = browserStorage()): SoundSettings {
  try {
    const text = storage?.getItem(KEY);
    return text ? cleanSound(JSON.parse(text)) : DEFAULT_SOUND;
  } catch {
    return DEFAULT_SOUND;
  }
}

export function saveSound(
  settings: SoundSettings,
  storage: Writer | undefined = browserStorage(),
): void {
  try {
    storage?.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* 存不了就算了，下次開啟用預設 */
  }
}
