import { useState } from 'react';
import type { HandKind, PlayerView } from '@sti/rules';
import { t } from '../i18n';
import type { Tool } from './choices';
import { cardText, squidModeOf } from './describe';
import { cardStatus } from './labels';

interface Props {
  readonly view: PlayerView;
  /** 現在能打的牌 */
  readonly usable: readonly Tool[];
  readonly chosen: Tool | null;
  readonly onChoose: (tool: Tool | null) => void;
}

/** 自己的手牌，任何時候都看得到。點任何一張看用途和現在能不能打 */
export function HandRow({ view, usable, chosen, onChoose }: Props) {
  const text = t.game;
  const [looking, setLooking] = useState<HandKind | null>(null);
  const mode = squidModeOf(view.settings);
  const shown = chosen ?? (looking && view.hand.includes(looking) ? looking : null);

  return (
    <div className="hand">
      <div className="chips">
        <span className="count">
          {view.hand.length > 0 ? text.yourHand : `${text.yourHand}：${text.noCards}`}
        </span>
        {view.hand.map((card, i) => {
          const tool = usable.find((u) => u === card) ?? null;
          return (
            <button
              key={`${card} ${i}`}
              type="button"
              className={tool ? 'card' : 'card idle'}
              aria-pressed={shown === card}
              onClick={() => {
                setLooking(looking === card ? null : card);
                if (tool) onChoose(chosen === tool ? null : tool);
                else if (chosen) onChoose(null);
              }}
            >
              {cardText(card, mode).label}
            </button>
          );
        })}
      </div>
      {shown && (
        <p className="hint" role="status">
          {cardText(shown, mode).effect}
          {cardStatus(
            view,
            shown,
            usable.some((u) => u === shown),
          )}
        </p>
      )}
    </div>
  );
}
