/** 開發者模式（單人離線）：翻板塊時先挑背面種類，再從背面相符的板塊裡選。 */
import type { TileKind } from '@sti/rules';
import { t } from '../i18n';
import { cardText, whaleFaceName, type SquidMode } from './describe';
import type { backChoices } from './devSink';

interface Props {
  readonly choices: ReturnType<typeof backChoices>;
  readonly picked: TileKind | null;
  readonly squid: SquidMode;
  readonly onPick: (kind: TileKind | null) => void;
}

/** 背面種類的名稱：立即生效的用生物／事件名，手牌用牌名 */
export function backName(kind: TileKind, squid: SquidMode): string {
  const names = t.game.devBackNames;
  switch (kind) {
    case 'whale':
      return whaleFaceName(squid);
    case 'whaleDefense':
    case 'whaleDive':
      return cardText(kind, squid).label;
    case 'sharkDefense':
    case 'serpentDive':
    case 'sharkDive':
    case 'boatMove':
      return t.game.cards[kind].label;
    default:
      return names[kind];
  }
}

export function DevSink({ choices, picked, squid, onPick }: Props) {
  const text = t.game;
  if (choices.length === 0) return null;
  return (
    <div className="dev-roll dev-sink" role="group" aria-label={text.devSink}>
      {/* 大螢幕：一排按鈕 */}
      <div className="dev-roll__row dev-sink__chips">
        <span className="dev-roll__label">{text.devSinkLabel}</span>
        {choices.map(({ kind, count }) => (
          <button
            key={kind}
            type="button"
            aria-pressed={picked === kind}
            onClick={() => onPick(picked === kind ? null : kind)}
          >
            {`${backName(kind, squid)} ${count}`}
          </button>
        ))}
      </div>
      {/* 小螢幕：下拉選單，卡片只佔一行，不遮棋盤 */}
      <label className="dev-roll__row dev-sink__select">
        <span className="dev-roll__label">{text.devSinkLabel}</span>
        <select
          value={picked ?? ''}
          onChange={(event) =>
            onPick(event.target.value === '' ? null : (event.target.value as TileKind))
          }
        >
          <option value="">{text.devSinkAny}</option>
          {choices.map(({ kind, count }) => (
            <option key={kind} value={kind}>
              {`${backName(kind, squid)} ${count}`}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
