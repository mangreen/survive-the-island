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

export function Silhouette({ creature }: { readonly creature: Creature }) {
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
        <g fill={PALETTE.ink}>
          <path d="M16 30 C24 24 28 14 42 4 C40 16 44 24 52 30 Z" />
          <path d="M4 32 q7 -6 14 0 t14 0 t14 0 t14 0 v5 q-7 -6 -14 0 t-14 0 t-14 0 t-14 0 Z" />
        </g>
      )}
      {creature === 'whale' && (
        <g fill={paper}>
          <path d="M8 26 C8 12 30 10 42 18 L50 18 C50 12 54 10 60 9 C58 14 58 18 60 20 C57 20 54 21 52 24 C46 34 14 38 8 26 Z" />
          <circle cx="18" cy="24" r="2" fill={PALETTE.ink} />
          <path
            d="M24 12 q-2 -8 -10 -6 M24 12 q2 -8 10 -6"
            fill="none"
            stroke={paper}
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </g>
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
