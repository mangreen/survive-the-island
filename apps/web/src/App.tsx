import { useState, useSyncExternalStore } from 'react';
import type { GameSettings } from '@sti/rules';
import { openSolo, startSolo } from './game/newGame';
import { GameScreen } from './game/GameScreen';
import { loadNickname } from './game/profile';
import { canSave, loadSave } from './game/save';
import { offlineStore } from './offline';
import type { Session } from './game/session';
import {
  HostLobbyScreen,
  JoinScreen,
  useConnectionLost,
  useRoster,
  type OnlineGame,
} from './online/OnlineScreens';
import { currentRelayUrl, roomFromSearch } from './online/relay';
import { PrototypeScreen } from './prototype/PrototypeScreen';
import { t } from './i18n';
import { DEFAULT_SELECTION, gameSettings } from './room-settings/options';
import { SetupScreen, type SetupChoice } from './setup/SetupScreen';

type Screen =
  | { kind: 'setup' }
  | { kind: 'prototype' }
  /** 連線：房主建房等人／客人輸入房號 */
  | { kind: 'online-host'; settings: GameSettings; shuffle: boolean; name: string }
  | { kind: 'online-join'; code: string }
  /** 連線的一局：離開時要收掉房間或連線 */
  | { kind: 'online-game'; game: OnlineGame }
  /** round 每開一局加一，讓遊戲畫面整個重建，不留上一局的選擇 */
  | { kind: 'game'; session: Session; settings: GameSettings; shuffle: boolean; round: number };

/** 打開的是朋友分享的連結（?room=房號）就直接進加入畫面；沒有中繼可連時不用 */
function firstScreen(): Screen {
  const code = currentRelayUrl() ? roomFromSearch(location.search) : null;
  return code ? { kind: 'online-join', code } : { kind: 'setup' };
}

function OnlineGameScreen({ game, onLeave }: { game: OnlineGame; onLeave: () => void }) {
  const lost = useConnectionLost(game.guest);
  const roster = useRoster(game.guest);
  return (
    <>
      <GameScreen
        session={game.session}
        onLeave={onLeave}
        onRestart={onLeave}
        online
        roster={roster}
      />
      {lost && (
        <div className="result confirm" role="alertdialog" aria-label={t.online.game.lost}>
          <h2>{t.online.game.lost}</h2>
          <button type="button" className="primary" onClick={onLeave}>
            {t.online.game.leave}
          </button>
        </div>
      )}
    </>
  );
}

export function App() {
  const [screen, setScreen] = useState<Screen>(firstScreen);
  const [choice, setChoice] = useState<SetupChoice>(() => ({
    mode: 'offline',
    opponents: 3,
    nickname: loadNickname(),
    room: DEFAULT_SELECTION,
  }));
  // 每次回到開局畫面重讀，拿到的房間還沒被任何一局用過
  const [saved, setSaved] = useState(loadSave);
  const offline = useSyncExternalStore(offlineStore.subscribe, offlineStore.get);
  const relay = currentRelayUrl();
  const back = () => {
    setSaved(loadSave());
    setScreen({ kind: 'setup' });
    // 分享連結帶的房號用過就拿掉，重新整理才不會又跳進加入畫面
    if (location.search) history.replaceState(null, '', location.pathname);
  };
  const start = (settings: GameSettings, shuffle: boolean, round: number) =>
    setScreen({ kind: 'game', session: startSolo(settings, shuffle), settings, shuffle, round });

  if (screen.kind === 'prototype') return <PrototypeScreen onBack={back} />;
  if (screen.kind === 'online-host' && relay) {
    return (
      <HostLobbyScreen
        relay={relay}
        settings={screen.settings}
        shuffle={screen.shuffle}
        name={screen.name}
        onStarted={(game) => setScreen({ kind: 'online-game', game })}
        onBack={back}
      />
    );
  }
  if (screen.kind === 'online-join' && relay) {
    return (
      <JoinScreen
        relay={relay}
        initialCode={screen.code}
        initialName={choice.nickname}
        onJoined={(game) => setScreen({ kind: 'online-game', game })}
        onBack={back}
      />
    );
  }
  if (screen.kind === 'online-game') {
    const { game } = screen;
    return (
      <OnlineGameScreen
        game={game}
        onLeave={() => {
          game.close();
          back();
        }}
      />
    );
  }
  if (screen.kind === 'game') {
    return (
      <GameScreen
        key={screen.round}
        session={screen.session}
        onLeave={back}
        // 重玩沿用這一局的設定；接續的局和開局畫面目前選的可能不同
        onRestart={() => start(screen.settings, screen.shuffle, screen.round + 1)}
      />
    );
  }
  return (
    <SetupScreen
      value={choice}
      onChange={setChoice}
      saved={saved.kind}
      savedPlayers={saved.kind === 'ready' ? saved.room.seats.length : 0}
      canSave={canSave()}
      offline={offline}
      onResume={() => {
        if (saved.kind !== 'ready') return;
        const { settings } = saved.room.record().setup;
        // 接續的局有顏色排列，代表當初開了隨機分配；重玩時要不要再抽照這個
        const shuffle = settings.colorOrder !== undefined;
        setScreen({ kind: 'game', session: openSolo(saved), settings, shuffle, round: 0 });
      }}
      onStart={() =>
        start(gameSettings(choice.room, choice.opponents + 1), choice.room.seating === 'random', 0)
      }
      onPrototype={() => setScreen({ kind: 'prototype' })}
      online={
        relay
          ? {
              host: () =>
                setScreen({
                  kind: 'online-host',
                  settings: gameSettings(choice.room, choice.opponents + 1),
                  shuffle: choice.room.seating === 'random',
                  name: choice.nickname,
                }),
              join: () => setScreen({ kind: 'online-join', code: '' }),
            }
          : null
      }
    />
  );
}
