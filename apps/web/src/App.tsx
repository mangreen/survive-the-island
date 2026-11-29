import { useState } from 'react';
import { startWatching } from './game/newGame';
import { GameScreen } from './game/GameScreen';
import type { Session } from './game/session';
import { PrototypeScreen } from './prototype/PrototypeScreen';
import { DEFAULT_SELECTION, gameSettings } from './room-settings/options';
import { SetupScreen, type SetupChoice } from './setup/SetupScreen';

type Screen = { kind: 'setup' } | { kind: 'prototype' } | { kind: 'game'; session: Session };

export function App() {
  const [screen, setScreen] = useState<Screen>({ kind: 'setup' });
  const [choice, setChoice] = useState<SetupChoice>({ opponents: 3, room: DEFAULT_SELECTION });
  const back = () => setScreen({ kind: 'setup' });

  if (screen.kind === 'prototype') return <PrototypeScreen onBack={back} />;
  if (screen.kind === 'game') return <GameScreen session={screen.session} onLeave={back} />;
  return (
    <SetupScreen
      value={choice}
      onChange={setChoice}
      onStart={() =>
        setScreen({
          kind: 'game',
          session: startWatching(gameSettings(choice.room, choice.opponents + 1)),
        })
      }
      onPrototype={() => setScreen({ kind: 'prototype' })}
    />
  );
}
