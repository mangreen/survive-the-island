import { t } from '../i18n';
import { RoomSettingsHelp } from '../room-settings/RoomSettingsHelp';
import type { RoomSelection } from '../room-settings/options';

export interface SetupChoice {
  readonly opponents: number;
  readonly room: RoomSelection;
}

const OPPONENTS = [1, 2, 3, 4, 5];

interface Props {
  readonly value: SetupChoice;
  readonly onChange: (value: SetupChoice) => void;
  readonly onStart: () => void;
  readonly onPrototype: () => void;
}

export function SetupScreen({ value, onChange, onStart, onPrototype }: Props) {
  const text = t.setup;
  return (
    <main className="setup">
      <div className="setup-body">
        <h1>{t.appTitle}</h1>
        <p>{text.subtitle}</p>

        <fieldset className="opponents" aria-describedby="opponents-help">
          <legend>{text.opponents}</legend>
          <div>
            {OPPONENTS.map((count) => (
              <button
                key={count}
                type="button"
                aria-pressed={value.opponents === count}
                onClick={() => onChange({ ...value, opponents: count })}
              >
                {text.opponentCount(count)}
              </button>
            ))}
          </div>
          <p id="opponents-help">{text.opponentsHelp}</p>
        </fieldset>

        <RoomSettingsHelp
          value={value.room}
          playerCount={value.opponents + 1}
          onChange={(room) => onChange({ ...value, room })}
        />
      </div>

      <footer className="setup-actions">
        <p>{text.startHelp}</p>
        <button type="button" className="primary" onClick={onStart}>
          {text.start}
        </button>
        <button type="button" onClick={onPrototype}>
          {text.prototype}
        </button>
      </footer>
    </main>
  );
}
