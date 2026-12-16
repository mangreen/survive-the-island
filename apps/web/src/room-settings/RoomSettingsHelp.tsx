import { Fragment } from 'react';
import { t } from '../i18n';
import {
  IMPLEMENTED_RULES,
  RULE_GROUPS,
  RULE_PRESETS,
  ROOM_SETTINGS,
  changeSetting,
  visibleSettings,
  type RoomSelection,
  type RoomSettingId,
  type RuleGroupId,
} from './options';

interface Props {
  readonly value: RoomSelection;
  readonly onChange: (value: RoomSelection) => void;
  readonly playerCount: number;
  /** 線上對戰才有的設定（每步限時）只在線上顯示 */
  readonly online?: boolean;
  /** 哪些規則開關要顯示；預設是引擎已完成的。測試用它檢查畫面 */
  readonly implemented?: readonly RoomSettingId[];
}

const GROUPS = Object.keys(RULE_GROUPS) as RuleGroupId[];
const groupOf = (id: RoomSettingId): RuleGroupId | undefined =>
  GROUPS.find((group) => (RULE_GROUPS[group] as readonly RoomSettingId[]).includes(id));

/** 房間設定與說明。之後的連線房間沿用這個元件。 */
export function RoomSettingsHelp({
  value: selected,
  onChange,
  playerCount,
  online = false,
  implemented = IMPLEMENTED_RULES,
}: Props) {
  const text = t.roomSettings;
  const visible = visibleSettings(selected, playerCount, online, implemented);

  const field = (id: RoomSettingId) => {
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
              onChange={() => onChange(changeSetting(selected, { [id]: value }))}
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
  };

  const ruleGroups = GROUPS.filter((group) => visible.some((id) => groupOf(id) === group));
  const others = visible.filter((id) => groupOf(id) === undefined);

  return (
    <section className="room-settings">
      <h2>{text.heading}</h2>
      <p className="intro">{text.intro}</p>
      {ruleGroups.map((group) => (
        // 版本一直展開；擴充與挑戰預設收合，小螢幕才不用捲很久
        <details key={group} className="rule-group" open={group === 'version' || undefined}>
          <summary>{text.groups[group]}</summary>
          {group !== 'version' && (
            <div className="presets">
              {group === 'expansion' && (
                <button
                  type="button"
                  onClick={() => onChange(changeSetting(selected, RULE_PRESETS.expansions))}
                >
                  {text.presets.expansions}
                </button>
              )}
              <button
                type="button"
                onClick={() => onChange(changeSetting(selected, RULE_PRESETS.base))}
              >
                {text.presets.base}
              </button>
            </div>
          )}
          {visible
            .filter((id) => groupOf(id) === group)
            .map((id) => (
              <Fragment key={id}>{field(id)}</Fragment>
            ))}
        </details>
      ))}
      {others.map(field)}
    </section>
  );
}
