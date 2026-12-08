import { useState } from 'react';
import type { Loaded } from '../game/save';
import type { OfflineState } from '../offline';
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
  /** 有沒有可以接續的上一局 */
  readonly saved: Loaded['kind'];
  readonly savedPlayers: number;
  readonly canSave: boolean;
  readonly offline: OfflineState;
  readonly onResume: () => void;
  readonly onStart: () => void;
  readonly onPrototype: () => void;
  /** 連線遊玩；這個版本沒有中繼伺服器可連時是 null */
  readonly online: { readonly host: () => void; readonly join: () => void } | null;
}

export function SetupScreen(props: Props) {
  const { value, onChange, saved, onStart, onPrototype } = props;
  const text = t.setup;
  const resumable = saved === 'ready';
  // 有上一局時開新局要按兩次，才不會手滑蓋掉
  const [replacing, setReplacing] = useState(false);
  const help = replacing
    ? text.replaceAsk
    : resumable
      ? text.resumeHelp(props.savedPlayers)
      : saved === 'broken'
        ? text.brokenSave
        : props.canSave
          ? text.startHelp
          : text.noSaveHelp;
  return (
    <main className="setup">
      <div className="setup-body">
        <h1>{t.appTitle}</h1>
        <p>{text.subtitle}</p>
        {props.offline.update ? (
          <div className="update" role="status">
            <p>{text.updateReady}</p>
            <button type="button" onClick={props.offline.update}>
              {text.updateNow}
            </button>
          </div>
        ) : (
          props.offline.ready && <p className="offline-note">{text.offlineReady}</p>
        )}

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
        <p className="online-help">{props.online ? text.onlineHelp : text.onlineUnavailable}</p>
        <button type="button" disabled={!props.online} onClick={props.online?.host}>
          {text.onlineHost}
        </button>
        <button type="button" disabled={!props.online} onClick={props.online?.join}>
          {text.onlineJoin}
        </button>
        <p role="status">{help}</p>
        {resumable && (
          <button type="button" className="primary" onClick={props.onResume}>
            {text.resume}
          </button>
        )}
        <button
          type="button"
          className={!resumable ? 'primary' : replacing ? 'confirm' : undefined}
          onClick={() => (resumable && !replacing ? setReplacing(true) : onStart())}
        >
          {!resumable ? text.start : replacing ? text.replaceYes : text.newGame}
        </button>
        <button type="button" onClick={onPrototype}>
          {text.prototype}
        </button>
      </footer>
    </main>
  );
}
