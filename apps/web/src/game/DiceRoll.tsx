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
        // 使用者自己畫的海豚（原始 1000×1000 座標，照原路徑縮放置中）
        <path
          fill={paper}
          transform="translate(-6.65 -17.94) scale(0.07616)"
          d="M 135 688 C 122 685, 126 670, 136 655 C 146 638, 144 610, 135 580 C 124 542, 126 495, 148 455 C 172 412, 222 392, 295 382 C 316 332, 362 308, 418 308 C 448 308, 474 313, 485 318 C 462 336, 430 352, 402 368 C 462 368, 522 380, 582 406 C 628 426, 668 446, 704 456 C 748 468, 795 456, 845 436 C 864 428, 876 420, 885 422 C 892 435, 888 465, 872 490 C 855 516, 825 530, 766 520 C 800 540, 826 568, 830 606 C 832 634, 824 662, 804 673 C 782 635, 745 585, 695 545 C 655 514, 620 505, 575 508 C 508 512, 438 534, 372 558 C 365 585, 372 612, 386 635 C 358 642, 326 630, 304 602 C 296 592, 292 585, 290 580 C 256 594, 224 614, 206 642 C 188 670, 160 692, 135 688 Z"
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
