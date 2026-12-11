import { t } from '../i18n';
import { ONLINE_ONLY, ROOM_SETTINGS, type RoomSelection, type RoomSettingId } from './options';

const IDS = Object.keys(ROOM_SETTINGS) as RoomSettingId[];

interface Props {
  readonly value: RoomSelection;
  readonly onChange: (value: RoomSelection) => void;
  readonly playerCount: number;
  /** 線上對戰才有的設定（每步限時）只在線上顯示 */
  readonly online?: boolean;
}

/** 房間設定與說明。之後的連線房間沿用這個元件。 */
export function RoomSettingsHelp({
  value: selected,
  onChange,
  playerCount,
  online = false,
}: Props) {
  const text = t.roomSettings;

  return (
    <section className="room-settings">
      <h2>{text.heading}</h2>
      <p className="intro">{text.intro}</p>
      {IDS.filter(
        (id) => (id !== 'colors' || playerCount === 2) && (online || !ONLINE_ONLY.includes(id)),
      ).map((id) => {
        const setting = text[id];
        const options = Object.entries(setting.options) as [
          string,
          { label: string; effect: string },
        ][];
        return (
          <fieldset key={id}>
            <legend>{setting.title}</legend>
            {options.map(([value, option]) => (
              <label key={value} className="option">
                <input
                  type="radio"
                  name={id}
                  value={value}
                  checked={selected[id] === value}
                  onChange={() => onChange({ ...selected, [id]: value })}
                />
                <span>
                  <strong>{option.label}</strong>
                  {value === ROOM_SETTINGS[id].defaultValue && (
                    <em className="tag">{text.defaultTag}</em>
                  )}
                  <span className="effect">{option.effect}</span>
                </span>
              </label>
            ))}
          </fieldset>
        );
      })}
    </section>
  );
}
