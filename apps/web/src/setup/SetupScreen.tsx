import { useState } from 'react';
import { limitName } from '../game/profile';
import type { Loaded } from '../game/save';
import type { OfflineState } from '../offline';
import { t } from '../i18n';
import { RoomSettingsHelp } from '../room-settings/RoomSettingsHelp';
import type { RoomSelection } from '../room-settings/options';

export type PlayMode = 'offline' | 'online';

export interface SetupChoice {
  /** 玩法：離線單機（預設）或線上對戰；兩種的按鈕不同，避免按錯 */
  readonly mode: PlayMode;
  readonly opponents: number;
  /** 線上對戰時顯示在遊戲中的暱稱（可以空） */
  readonly nickname: string;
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
  /** 上次開的線上房間還能接回時的房號；沒有就是 null（只在有中繼可連時才會有） */
  readonly hostRoom: string | null;
  readonly onResumeHost: () => void;
  readonly onDiscardHost: () => void;
  /** 加入過、還能回去的線上房間的房號（房客誤離頁面後用）；沒有就是 null */
  readonly guestRoom: string | null;
  readonly onRejoin: () => void;
  readonly onDiscardGuest: () => void;
  /** 連線遊玩；這個版本沒有中繼伺服器可連時是 null */
  readonly online: { readonly host: () => void; readonly join: () => void } | null;
}

export function SetupScreen(props: Props) {
  const { value, onChange, saved, onStart, onPrototype } = props;
  const text = t.setup;
  const resumable = saved === 'ready';
  const online = value.mode === 'online';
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

        {props.hostRoom && (
          <section className="host-resume" aria-label={text.hostResume.title(props.hostRoom)}>
            <h2>{text.hostResume.title(props.hostRoom)}</h2>
            <p>{text.hostResume.help}</p>
            <div className="host-resume-actions">
              <button type="button" className="primary" onClick={props.onResumeHost}>
                {text.hostResume.resume}
              </button>
              <button type="button" onClick={props.onDiscardHost}>
                {text.hostResume.discard}
              </button>
            </div>
          </section>
        )}

        {props.guestRoom && (
          <section className="host-resume" aria-label={text.guestResume.title(props.guestRoom)}>
            <h2>{text.guestResume.title(props.guestRoom)}</h2>
            <p>{text.guestResume.help}</p>
            <div className="host-resume-actions">
              <button type="button" className="primary" onClick={props.onRejoin}>
                {text.guestResume.resume}
              </button>
              <button type="button" onClick={props.onDiscardGuest}>
                {text.guestResume.discard}
              </button>
            </div>
          </section>
        )}

        <fieldset className="mode">
          <legend>{text.mode}</legend>
          <label className="mode-card">
            <input
              type="radio"
              name="mode"
              checked={online}
              disabled={!props.online}
              onChange={() => onChange({ ...value, mode: 'online' })}
            />
            <span className="mode-title">{text.modeOnline}</span>
            <span className="mode-help">
              {props.online ? text.modeOnlineHelp : text.modeOnlineUnavailable}
            </span>
          </label>
          <label className="mode-card">
            <input
              type="radio"
              name="mode"
              checked={!online}
              onChange={() => onChange({ ...value, mode: 'offline' })}
            />
            <span className="mode-title">{text.modeOffline}</span>
            <span className="mode-help">{text.modeOfflineHelp}</span>
          </label>
        </fieldset>

        {online && (
          <label className="nickname">
            {text.nickname}
            <input
              value={value.nickname}
              maxLength={16}
              autoComplete="nickname"
              aria-describedby="nickname-help"
              onChange={(e) => onChange({ ...value, nickname: limitName(e.target.value) })}
            />
            <small id="nickname-help">{text.nicknameHelp}</small>
          </label>
        )}

        <fieldset className="opponents" aria-describedby="opponents-help">
          <legend>{online ? text.players : text.opponents}</legend>
          <div>
            {OPPONENTS.map((count) => (
              <button
                key={count}
                type="button"
                aria-pressed={value.opponents === count}
                onClick={() => onChange({ ...value, opponents: count })}
              >
                {online ? text.playerCount(count + 1) : text.opponentCount(count)}
              </button>
            ))}
          </div>
          <p id="opponents-help">{online ? text.playersHelp : text.opponentsHelp}</p>
        </fieldset>

        <RoomSettingsHelp
          value={value.room}
          playerCount={value.opponents + 1}
          online={online}
          onChange={(room) => onChange({ ...value, room })}
        />
      </div>

      {online && props.online ? (
        <footer className="setup-actions">
          <p>{text.createRoomHelp}</p>
          <button type="button" className="primary" onClick={props.online.host}>
            {text.createRoom}
          </button>
          <button type="button" onClick={props.online.join}>
            {text.joinRoom}
          </button>
        </footer>
      ) : (
        <footer className="setup-actions">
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
      )}
    </main>
  );
}
