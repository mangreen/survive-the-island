/** 開發者模式（單人離線）：擲骰時直接選骰面。沒選的那顆照常隨機。 */
import { useState } from 'react';
import type { Action, Creature, DiveFace, DiveReach } from '@sti/rules';
import { t } from '../i18n';
import { whaleFaceName, type SquidMode } from './describe';

const CREATURES: readonly Creature[] = ['serpent', 'shark', 'whale'];
const FACES: readonly DiveFace[] = ['serpent', 'shark', 'whale', 'dolphin', 'boat', 'starfish'];
const REACHES: readonly DiveReach[] = [1, 2, 3, 'dive'];

interface Props {
  readonly roll: Extract<Action, { type: 'rollDie' }>;
  readonly dive: boolean;
  readonly squid: SquidMode;
  readonly onRoll: (action: Action) => void;
}

export function DevRoll({ roll, dive, squid, onRoll }: Props) {
  const text = t.game;
  const [face, setFace] = useState<DiveFace | null>(null);
  const [reach, setReach] = useState<DiveReach | null>(null);
  const name = (f: DiveFace) =>
    f === 'whale' ? whaleFaceName(squid) : (text.log.diveFaces[f] ?? String(f));

  if (!dive) {
    return (
      <div className="dev-roll" role="group" aria-label={text.devRoll}>
        <div className="dev-roll__row">
          <span className="dev-roll__label">{text.devFirst}</span>
          {CREATURES.map((die) => (
            <button key={die} type="button" onClick={() => onRoll({ ...roll, force: { die } })}>
              {die === 'whale' ? whaleFaceName(squid) : text.creatures[die]}
            </button>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="dev-roll" role="group" aria-label={text.devRoll}>
      <div className="dev-roll__row">
        <span className="dev-roll__label">{text.devFirst}</span>
        {FACES.map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={face === f}
            onClick={() => setFace(face === f ? null : f)}
          >
            {name(f)}
          </button>
        ))}
      </div>
      <div className="dev-roll__row">
        <span className="dev-roll__label">{text.devSecond}</span>
        {REACHES.map((r) => (
          <button
            key={String(r)}
            type="button"
            aria-pressed={reach === r}
            onClick={() => setReach(reach === r ? null : r)}
          >
            {text.show.diveReachShort[r]}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="primary dev-roll__go"
        disabled={face === null && reach === null}
        onClick={() =>
          onRoll({
            ...roll,
            force: { ...(face !== null ? { face } : {}), ...(reach !== null ? { reach } : {}) },
          })
        }
      >
        {text.devGo}
      </button>
    </div>
  );
}
