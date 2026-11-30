import { useState } from 'react';
import { startSolo } from './game/newGame';
import { GameScreen } from './game/GameScreen';
import type { Session } from './game/session';
import { PrototypeScreen } from './prototype/PrototypeScreen';
import { DEFAULT_SELECTION, gameSettings } from './room-settings/options';
import { SetupScreen, type SetupChoice } from './setup/SetupScreen';

type Screen =
  | { kind: 'setup' }
  | { kind: 'prototype' }
  /** round 每開一局加一，讓遊戲畫面整個重建，不留上一局的選擇 */
  | { kind: 'game'; session: Session; round: number };

export function App() {
  const [screen, setScreen] = useState<Screen>({ kind: 'setup' });
  const [choice, setChoice] = useState<SetupChoice>({ opponents: 3, room: DEFAULT_SELECTION });
  const back = () => setScreen({ kind: 'setup' });
  const start = (round: number) =>
    setScreen({
      kind: 'game',
      session: startSolo(gameSettings(choice.room, choice.opponents + 1)),
      round,
    });

  if (screen.kind === 'prototype') return <PrototypeScreen onBack={back} />;
  if (screen.kind === 'game') {
    return (
      <GameScreen
        key={screen.round}
        session={screen.session}
        onLeave={back}
        onRestart={() => start(screen.round + 1)}
      />
    );
  }
  return (
    <SetupScreen
      value={choice}
      onChange={setChoice}
      onStart={() => start(0)}
      onPrototype={() => setScreen({ kind: 'prototype' })}
    />
  );
}
