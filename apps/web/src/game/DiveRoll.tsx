/** 擲潛水骰（挑戰 #6）：兩顆紙骰子一起翻滾，停下時正面就是結果。 */
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { DIVE_FACES, DIVE_REACHES, type DiveFace, type DiveReach } from '@sti/rules';
import { t } from '../i18n';
import { PALETTE } from '../paper/palette';
import { faceLook, Silhouette, SplitArt } from './DiceRoll';
import { whaleFaceName, type SquidMode } from './describe';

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
  dolphin: '#3d8ac4',
  boat: PALETTE.cream,
  starfish: PALETTE.cream,
};

/** 淺底的面用深色字 */
const DARK_TEXT: ReadonlySet<DiveFace> = new Set(['shark', 'boat', 'starfish']);

function Glyph({ face, squid }: { readonly face: DiveFace; readonly squid: SquidMode }): ReactNode {
  if (face === 'whale') {
    return squid === 'add' ? (
      <SplitArt />
    ) : (
      <Silhouette creature={squid === 'replace' ? 'squid' : 'whale'} />
    );
  }
  if (face === 'serpent' || face === 'shark' || face === 'dolphin') {
    return <Silhouette creature={face} />;
  }
  return (
    <svg viewBox="0 0 64 40" aria-hidden="true">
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
    /** 額外的樣式名（對切面用 split） */
    readonly extra?: string;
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
            className={['die-face', face.dark ? 'light' : '', face.extra ?? '']
              .filter(Boolean)
              .join(' ')}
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
  readonly squid: SquidMode;
  readonly reach: DiveReach;
  /** 場上沒有能動的棋子 */
  readonly wasted: boolean;
  /** 還在翻滾，不能先講結果 */
  readonly rolling: boolean;
  readonly rollMs: number;
  /** 停下後再停留多久才收起來 */
  readonly holdMs: number;
}

export function DiveRoll({ roller, face, squid, reach, wasted, rolling, rollMs, holdMs }: Props) {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (rolling) return;
    const timer = setTimeout(() => setGone(true), holdMs);
    return () => clearTimeout(timer);
  }, [rolling, holdMs]);
  if (gone) return null;
  const show = t.game.show;
  const faces = DIVE_FACES.map((f) => {
    if (f === 'whale' && squid !== 'off') {
      // 烏賊取代：整面換成烏賊；加入：對切成鯨魚、烏賊兩個三角形
      const look = faceLook('whale', squid);
      return {
        key: f,
        fill: look.background,
        dark: squid === 'replace',
        extra: squid === 'add' ? 'split' : '',
        body: <Glyph face={f} squid={squid} />,
        label: squid === 'replace' ? t.game.whaleDie.squid : '',
      };
    }
    return {
      key: f,
      fill: FACE_FILL[f],
      dark: DARK_TEXT.has(f),
      body: <Glyph face={f} squid={squid} />,
      label: show.diveFaceShort[f],
    };
  });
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
          : show.rolledDive(
              roller,
              face === 'whale' ? whaleFaceName(squid) : log.diveFaces[face],
              log.diveReaches[reach],
            )}
        {!rolling && wasted && <small>{show.wastedDive}</small>}
      </p>
    </div>
  );
}
