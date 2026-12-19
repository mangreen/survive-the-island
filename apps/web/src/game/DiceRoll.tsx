/** 擲生物骰的過程：一顆紙骰子在棋盤上方翻滾，停下時正面就是結果。 */
import { useEffect, useState, type CSSProperties } from 'react';
import type { Creature } from '@sti/rules';
import { t } from '../i18n';
import { PALETTE } from '../paper/palette';

/** 六個面各在哪裡、各畫什麼：每種生物兩面，位置相對 */
const FACES: readonly { readonly place: string; readonly creature: Creature }[] = [
  { place: 'rotateY(0deg)', creature: 'shark' },
  { place: 'rotateY(180deg)', creature: 'shark' },
  { place: 'rotateY(90deg)', creature: 'whale' },
  { place: 'rotateY(-90deg)', creature: 'whale' },
  { place: 'rotateX(90deg)', creature: 'serpent' },
  { place: 'rotateX(-90deg)', creature: 'serpent' },
];

/** 停下時要轉到哪個角度，那一面才會朝前。寫法要和翻滾動畫的起點一致 */
export const FACE_FORWARD: Readonly<Record<Creature, string>> = {
  shark: 'rotateX(0deg) rotateY(0deg)',
  whale: 'rotateX(0deg) rotateY(-90deg)',
  serpent: 'rotateX(-90deg) rotateY(0deg)',
};

export function Silhouette({ creature }: { readonly creature: Creature | 'dolphin' }) {
  const paper = PALETTE.cream;
  return (
    <svg viewBox="0 0 64 40" aria-hidden="true">
      {creature === 'serpent' && (
        <g fill="none" stroke={paper} strokeLinecap="round">
          <path d="M6 30 C14 8 22 8 28 24 S42 40 48 16" strokeWidth="7" />
          <path d="M48 16 q2 -8 9 -6" strokeWidth="9" />
          <path d="M58 10 l5 -2 M58 10 l5 3" strokeWidth="1.5" />
        </g>
      )}
      {creature === 'shark' && (
        <g>
          <path
            fill={PALETTE.ink}
            d="M10 31 C22 29 29 15 36 3 C37 13 42 25 56 31 C40 29 28 30 10 31 Z"
          />
          <g fill="none" stroke={paper} strokeWidth="2.4" strokeLinecap="round">
            <path d="M3 32 q7 -5 14 0 t14 0 t14 0 t18 0" />
            <path d="M8 38 q7 -5 14 0 t14 0 t14 0 t14 0" />
          </g>
        </g>
      )}
      {creature === 'whale' && (
        <g fill={paper}>
          <path d="M6 27 C6 17 14 12 25 12 C35 12 41 17 44 24 C46 22 48 18 48 14 C52 14 55 12 57 9 C58 14 56 19 52 22 C50 23 49 24 48 27 C44 34 34 36 22 36 C12 36 6 33 6 27 Z" />
          <path
            d="M34 12 V6 M34 6 C34 1 27 1 25 5 M34 6 C34 1 41 1 43 5"
            fill="none"
            stroke={paper}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <circle cx="25" cy="3" r="0.9" />
          <circle cx="43" cy="3" r="0.9" />
          <circle cx="17" cy="25" r="1.8" fill={PALETTE.ink} />
        </g>
      )}
      {creature === 'dolphin' && (
        <path
          fill={paper}
          d="M3.5 32.8 C3.3 31.9 1.9 29.8 2.0 27.7 C2.1 25.7 2.5 22.7 3.9 20.5 C5.3 18.3 8.2 16.1 10.4 14.4 C12.5 12.7 14.6 11.7 16.8 10.4 C19.1 9.2 21.5 7.9 23.9 7.0 C26.2 6.1 29.9 5.5 31.1 5.2 C30.6 5.6 29.2 6.6 28.2 7.4 C27.3 8.2 25.8 9.6 25.4 10.1 C26.7 10.3 30.5 10.6 33.4 11.3 C36.2 12.1 39.4 13.5 42.3 14.4 C45.1 15.3 48.1 16.2 50.5 16.6 C52.8 16.9 54.3 16.9 56.3 16.4 C58.3 15.9 61.4 14.1 62.4 13.7 C62.0 14.4 60.9 16.8 60.0 17.8 C59.0 18.9 57.8 19.5 56.7 20.0 C55.7 20.5 54.2 20.7 53.7 20.9 C54.1 21.5 55.4 23.2 56.1 24.5 C56.9 25.7 57.9 26.9 58.0 28.3 C58.2 29.6 57.3 31.9 57.1 32.6 C56.4 31.9 54.2 29.9 52.9 28.4 C51.6 27.0 50.9 25.1 49.1 23.8 C47.3 22.4 44.9 21.1 42.3 20.5 C39.7 20.0 36.1 20.2 33.4 20.5 C30.6 20.8 27.7 21.7 25.8 22.3 C23.8 23.0 22.1 24.1 21.4 24.5 C21.6 25.0 22.6 26.4 22.9 27.4 C23.2 28.3 23.2 29.8 23.3 30.2 C22.7 29.9 21.2 28.8 20.1 28.1 C18.9 27.4 17.7 26.1 16.4 25.9 C15.1 25.7 13.7 26.2 12.3 27.0 C10.8 27.8 9.2 30.0 7.7 31.0 C6.2 31.9 4.2 32.5 3.5 32.8 Z"
        />
      )}
    </svg>
  );
}

interface Props {
  readonly roller: string;
  readonly die: Creature;
  /** 場上沒有這種生物 */
  readonly wasted: boolean;
  /** 還在翻滾，不能先講結果 */
  readonly rolling: boolean;
  readonly rollMs: number;
  /** 停下後再停留多久才收起來 */
  readonly holdMs: number;
}

export function DiceRoll({ roller, die, wasted, rolling, rollMs, holdMs }: Props) {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (rolling) return;
    const timer = setTimeout(() => setGone(true), holdMs);
    return () => clearTimeout(timer);
  }, [rolling, holdMs]);
  if (gone) return null;
  const creature = t.game.creatures[die];
  const style = { '--end': FACE_FORWARD[die], '--roll': `${rollMs}ms` } as CSSProperties;
  return (
    <div className="dice-show">
      <div className="die-view" aria-hidden="true">
        <div className="die" style={style}>
          {FACES.map((face) => (
            <div
              key={face.place}
              className={`die-face ${face.creature}`}
              style={{
                transform: `${face.place} translateZ(calc(var(--die) / 2))`,
                background: PALETTE[face.creature],
              }}
            >
              <Silhouette creature={face.creature} />
              <span>{t.game.creatures[face.creature]}</span>
            </div>
          ))}
        </div>
      </div>
      <p className="dice-caption" role="status">
        {rolling ? t.game.show.rolling(roller) : t.game.show.rolled(roller, creature)}
        {!rolling && wasted && <small>{t.game.show.wasted(creature)}</small>}
      </p>
    </div>
  );
}
