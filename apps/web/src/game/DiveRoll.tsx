/** 擲潛水骰（挑戰 #6）：兩顆紙骰子一起翻滾，停下時正面就是結果。 */
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { DIVE_FACES, DIVE_REACHES, type DiveFace, type DiveReach } from '@sti/rules';
import { t } from '../i18n';
import { PALETTE } from '../paper/palette';
import { Silhouette } from './DiceRoll';

/** 六個面的位置；第 i 個面朝前時要轉到 FORWARD[i]。寫法和翻滾動畫的起點一致 */
const PLACES = [
  'rotateY(0deg)',
  'rotateY(180deg)',
  'rotateY(90deg)',
  'rotateY(-90deg)',
  'rotateX(90deg)',
  'rotateX(-90deg)',
] as const;
const FORWARD = [
  'rotateX(0deg) rotateY(0deg)',
  'rotateX(0deg) rotateY(180deg)',
  'rotateX(0deg) rotateY(-90deg)',
  'rotateX(0deg) rotateY(90deg)',
  'rotateX(-90deg) rotateY(0deg)',
  'rotateX(90deg) rotateY(0deg)',
] as const;

const FACE_FILL: Readonly<Record<DiveFace, string>> = {
  serpent: PALETTE.serpent,
  shark: PALETTE.shark,
  whale: PALETTE.whale,
  dolphin: PALETTE.dolphin,
  boat: PALETTE.cream,
  starfish: PALETTE.cream,
};

/** 淺底的面用深色字 */
const DARK_TEXT: ReadonlySet<DiveFace> = new Set(['shark', 'dolphin', 'boat', 'starfish']);

function Glyph({ face }: { readonly face: DiveFace }): ReactNode {
  if (face === 'serpent' || face === 'shark' || face === 'whale') {
    return <Silhouette creature={face} />;
  }
  return (
    <svg viewBox="0 0 64 40" aria-hidden="true">
      {face === 'dolphin' && (
        <g fill={PALETTE.ink}>
          <path d="M6 28 C10 14 26 8 40 12 C46 14 50 18 58 16 C56 22 50 24 44 24 C34 34 14 36 6 28 Z" />
          <path d="M26 12 q4 -9 11 -8 q-3 3 -4 8 Z" />
          <path d="M4 30 q-2 -8 4 -12 q-1 6 2 10 Z" />
        </g>
      )}
      {face === 'boat' && (
        <g fill={PALETTE.ink}>
          <path d="M8 24 H56 L48 34 H16 Z" />
          <path d="M31 6 V24 M31 8 L46 22 H31 Z" stroke={PALETTE.ink} strokeWidth="1.5" />
        </g>
      )}
      {face === 'starfish' && (
        <path
          fill={PALETTE.ink}
          d="M32 3 L38 16 L52 17 L41 26 L45 38 L32 31 L19 38 L23 26 L12 17 L26 16 Z"
        />
      )}
    </svg>
  );
}

interface CubeProps {
  readonly slot: number;
  readonly rollMs: number;
  readonly faces: readonly {
    readonly key: string;
    readonly fill: string;
    readonly dark: boolean;
    readonly body: ReactNode;
    readonly label: string;
  }[];
}

function Cube({ slot, rollMs, faces }: CubeProps) {
  const style = { '--end': FORWARD[slot], '--roll': `${rollMs}ms` } as CSSProperties;
  return (
    <div className="die-view" aria-hidden="true">
      <div className="die" style={style}>
        {faces.map((face, i) => (
          <div
            key={face.key}
            className={face.dark ? 'die-face light' : 'die-face'}
            style={{
              transform: `${PLACES[i]} translateZ(calc(var(--die) / 2))`,
              background: face.fill,
            }}
          >
            {face.body}
            <span>{face.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

interface Props {
  readonly roller: string;
  readonly face: DiveFace;
  readonly reach: DiveReach;
  /** 場上沒有能動的棋子 */
  readonly wasted: boolean;
  /** 還在翻滾，不能先講結果 */
  readonly rolling: boolean;
  readonly rollMs: number;
  /** 停下後再停留多久才收起來 */
  readonly holdMs: number;
}

export function DiveRoll({ roller, face, reach, wasted, rolling, rollMs, holdMs }: Props) {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (rolling) return;
    const timer = setTimeout(() => setGone(true), holdMs);
    return () => clearTimeout(timer);
  }, [rolling, holdMs]);
  if (gone) return null;
  const show = t.game.show;
  const faces = DIVE_FACES.map((f) => ({
    key: f,
    fill: FACE_FILL[f],
    dark: DARK_TEXT.has(f),
    body: <Glyph face={f} />,
    label: show.diveFaceShort[f],
  }));
  const reaches = DIVE_REACHES.map((r, i) => ({
    key: `${r}-${i}`,
    fill: PALETTE.cream,
    dark: true,
    body: <b className="die-number">{show.diveReachShort[r]}</b>,
    label: '',
  }));
  const log = t.game.log;
  return (
    <div className="dice-show">
      <div className="dice-pair">
        <Cube slot={DIVE_FACES.indexOf(face)} rollMs={rollMs} faces={faces} />
        <Cube slot={DIVE_REACHES.indexOf(reach)} rollMs={rollMs} faces={reaches} />
      </div>
      <p className="dice-caption" role="status">
        {rolling
          ? show.rollingDive(roller)
          : show.rolledDive(roller, log.diveFaces[face], log.diveReaches[reach])}
        {!rolling && wasted && <small>{show.wastedDive}</small>}
      </p>
    </div>
  );
}
