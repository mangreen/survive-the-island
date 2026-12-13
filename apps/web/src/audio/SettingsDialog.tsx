import { useEffect } from 'react';
import { sound, useSoundSettings } from '.';
import { t } from '../i18n';

/** ⚙ 設定：目前只有音效的開關與音量；存在這台裝置的瀏覽器，不上傳。 */
export function SettingsDialog({ onClose }: { readonly onClose: () => void }) {
  const text = t.game;
  const settings = useSoundSettings();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="result confirm settings" role="dialog" aria-label={text.settingsTitle}>
      <h2>{text.settingsTitle}</h2>
      <label className="setting-row">
        <input
          type="checkbox"
          checked={settings.enabled}
          onChange={(event) => {
            sound.unlock();
            sound.set({ ...settings, enabled: event.target.checked });
            if (event.target.checked) sound.play('tick');
          }}
        />
        <span>{text.sound}</span>
      </label>
      <p>{text.soundHelp}</p>
      <label className="setting-row">
        <span>{text.volume}</span>
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={Math.round(settings.volume * 100)}
          disabled={!settings.enabled}
          onChange={(event) => sound.set({ ...settings, volume: Number(event.target.value) / 100 })}
        />
      </label>
      <label className="setting-row">
        <input
          type="checkbox"
          checked={settings.music}
          onChange={(event) => {
            sound.unlock();
            sound.set({ ...settings, music: event.target.checked });
          }}
        />
        <span>{text.music}</span>
      </label>
      <p>{text.musicHelp}</p>
      <label className="setting-row">
        <span>{text.musicVolume}</span>
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={Math.round(settings.musicVolume * 100)}
          disabled={!settings.music}
          onChange={(event) =>
            sound.set({ ...settings, musicVolume: Number(event.target.value) / 100 })
          }
        />
      </label>
      <button
        type="button"
        disabled={!settings.enabled}
        onClick={() => {
          sound.unlock();
          sound.play('chime');
        }}
      >
        {text.soundTest}
      </button>
      <button type="button" className="primary" onClick={onClose}>
        {text.settingsClose}
      </button>
    </div>
  );
}
