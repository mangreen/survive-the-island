/** 「設定」分頁：音效、背景音樂、畫質。都只存在這台裝置的瀏覽器，不上傳。 */
import { sound, useSoundSettings } from '../audio';
import { t } from '../i18n';
import { CHOICES, type QualityChoice } from '../scene/qualitySettings';
import { marks, useMarks } from '../scene/shapeMarks';
import { quality, useQuality } from '../scene/quality';
import { perf, usePerfOn } from '../scene/perfReadout';
import { dev, devAllowed, useDevMode } from '../scene/devMode';
import { fullscreenSupported, setFullscreen, useFullscreen } from './fullscreen';

export function SettingsPanel({ online = false }: { readonly online?: boolean }) {
  const text = t.game;
  const settings = useSoundSettings();
  const view = useQuality();
  const shapes = useMarks();
  const perfOn = usePerfOn();
  const devOn = useDevMode();
  const full = useFullscreen();
  const auto = view.settings.choice === 'auto';
  return (
    <div className="settings-panel">
      <section>
        <h2>{text.soundGroup}</h2>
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
            aria-label={text.volume}
            onChange={(event) =>
              sound.set({ ...settings, volume: Number(event.target.value) / 100 })
            }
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
            aria-label={text.musicVolume}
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
      </section>
      <section>
        <h2>{text.qualityGroup}</h2>
        <div className="segmented-row" role="radiogroup" aria-label={text.qualityGroup}>
          {CHOICES.map((choice: QualityChoice) => (
            <button
              key={choice}
              type="button"
              role="radio"
              aria-checked={view.settings.choice === choice}
              onClick={() => quality.choose(choice)}
            >
              {text.qualityNames[choice]}
            </button>
          ))}
        </div>
        <p>{text.qualityHelp[view.settings.choice]}</p>
        {auto && (
          <p role="status" className="quality-now">
            {view.settings.cap === 'high'
              ? text.qualityNowAuto(text.qualityNames[view.effective])
              : text.qualityDowngraded(text.qualityNames[view.effective])}
          </p>
        )}
      </section>
      <section>
        <h2>{text.markGroup}</h2>
        <label className="setting-row">
          <input
            type="checkbox"
            checked={shapes}
            onChange={(event) => marks.set(event.target.checked)}
          />
          <span>{text.markShapes}</span>
        </label>
        <p>{text.markHelp}</p>
      </section>
      {fullscreenSupported() && (
        <section>
          <h2>{text.screenGroup}</h2>
          <label className="setting-row">
            <input
              type="checkbox"
              checked={full}
              onChange={(event) => void setFullscreen(event.target.checked)}
            />
            <span>{text.fullscreen}</span>
          </label>
          <p>{text.fullscreenHelp}</p>
        </section>
      )}
      <section>
        <h2>{text.perfGroup}</h2>
        <label className="setting-row">
          <input
            type="checkbox"
            checked={perfOn}
            onChange={(event) => perf.set(event.target.checked)}
          />
          <span>{text.perfShow}</span>
        </label>
        <p>{text.perfHelp}</p>
      </section>
      {!online && devAllowed() && (
        <section>
          <h2>{text.devGroup}</h2>
          <label className="setting-row">
            <input
              type="checkbox"
              checked={devOn}
              onChange={(event) => dev.set(event.target.checked)}
            />
            <span>{text.devOn}</span>
          </label>
          <p>{text.devHelp}</p>
        </section>
      )}
    </div>
  );
}
