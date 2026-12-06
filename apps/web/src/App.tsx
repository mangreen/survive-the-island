import { useState, useSyncExternalStore } from 'react';
import type { GameSettings } from '@sti/rules';
import { openSolo, startSolo } from './game/newGame';
import { GameScreen } from './game/GameScreen';
import { canSave, loadSave } from './game/save';
import { offlineStore } from './offline';
import type { Session } from './game/session';
import { PrototypeScreen } from './prototype/PrototypeScreen';
import { DEFAULT_SELECTION, gameSettings } from './room-settings/options';
import { SetupScreen, type SetupChoice } from './setup/SetupScreen';

type Screen =
  | { kind: 'setup' }
  | { kind: 'prototype' }
  /** round 每開一局加一，讓遊戲畫面整個重建，不留上一局的選擇 */
  | { kind: 'game'; session: Session; settings: GameSettings; shuffle: boolean; round: number };

export function App() {
  const [screen, setScreen] = useState<Screen>({ kind: 'setup' });
  const [choice, setChoice] = useState<SetupChoice>({ opponents: 3, room: DEFAULT_SELECTION });
  // 每次回到開局畫面重讀，拿到的房間還沒被任何一局用過
  const [saved, setSaved] = useState(loadSave);
  const offline = useSyncExternalStore(offlineStore.subscribe, offlineStore.get);
  const back = () => {
    setSaved(loadSave());
    setScreen({ kind: 'setup' });
  };
  const start = (settings: GameSettings, shuffle: boolean, round: number) =>
    setScreen({ kind: 'game', session: startSolo(settings, shuffle), settings, shuffle, round });

  if (screen.kind === 'prototype') return <PrototypeScreen onBack={back} />;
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
    />
  );
}
