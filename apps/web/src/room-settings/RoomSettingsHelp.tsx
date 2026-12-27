import { Fragment } from 'react';
import { t } from '../i18n';
import {
  DEFAULT_SELECTION,
  IMPLEMENTED_RULES,
  RULE_GROUPS,
  RULE_PRESETS,
  ROOM_SETTINGS,
  changeSetting,
  visibleOptions,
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

/** 「全部擴充」只開已經做完的；沒做完的開了沒有作用，還會讓房間設定看起來有開 */
const implementedOnly = (implemented: readonly RoomSettingId[]) =>
  Object.fromEntries(
    Object.entries(RULE_PRESETS.expansions).filter(([id]) =>
      implemented.includes(id as RoomSettingId),
    ),
  );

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
    const shown = visibleOptions(id, playerCount);
    const options = (
      Object.entries(setting.options) as [string, { label: string; effect: string }][]
    ).filter(([value]) => shown.includes(value));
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

  const sections: { id: RuleGroupId | 'advanced'; ids: RoomSettingId[] }[] = [
    ...GROUPS.map((id) => ({ id, ids: visible.filter((setting) => groupOf(setting) === id) })),
    { id: 'advanced' as const, ids: visible.filter((id) => groupOf(id) === undefined) },
  ].filter((section) => section.ids.length > 0);
  // 版本與進階設定（本來就有的那些）一直展開；擴充與挑戰預設收合，小螢幕才不用捲很久
  const openByDefault = (id: string) => id === 'version' || id === 'advanced';

  return (
    <section className="room-settings">
      <h2>{text.heading}</h2>
      <p className="intro">{text.intro}</p>
      <div className="presets">
        <button type="button" onClick={() => onChange(DEFAULT_SELECTION)}>
          {text.presets.reset}
        </button>
      </div>
      {sections.map(({ id, ids }) => (
        <details key={id} className="rule-group" open={openByDefault(id) || undefined}>
          <summary>{text.groups[id]}</summary>
          {id === 'expansion' && (
            <div className="presets">
              <button
                type="button"
                onClick={() => onChange(changeSetting(selected, implementedOnly(implemented)))}
              >
                {text.presets.expansions}
              </button>
            </div>
          )}
          {ids.map((setting) => (
            <Fragment key={setting}>{field(setting)}</Fragment>
          ))}
        </details>
      ))}
    </section>
  );
}
