/** 棋盤上方的最新消息和整局紀錄。 */
import { useEffect, useState } from 'react';
import { t } from '../i18n';
import type { NameOf } from './describe';
import type { LogItem } from './log';

/** 最新消息停在畫面上多久；之後只留「紀錄」按鈕，讓出棋盤 */
const NEWS_MS = 7000;

type News = LogItem & { readonly kind: 'news' };

export function NewsToast({ news, onOpen }: { news: News | undefined; onOpen: () => void }) {
  const text = t.game;
  const content = news?.lines.join('\n') ?? '';
  const key = `${news?.step} ${content}`;
  const [faded, setFaded] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setFaded(key), NEWS_MS);
    return () => clearTimeout(timer);
  }, [key]);

  return (
    <div className="news">
      <button type="button" onClick={onOpen}>
        {text.openLog}
      </button>
      <div role="log" aria-live="polite">
        {news && faded !== key && (
          <p>
            {news.lines.map((line, i) => (
              <span key={i}>{line}</span>
            ))}
          </p>
        )}
      </div>
    </div>
  );
}

interface PanelProps {
  readonly items: readonly LogItem[];
  readonly name: NameOf;
  readonly onClose: () => void;
}

export function LogPanel({ items, name, onClose }: PanelProps) {
  const text = t.game;
  return (
    <div className="log-panel" role="dialog" aria-label={text.logTitle}>
      <header>
        <h2>{text.logTitle}</h2>
        <button type="button" className="primary" onClick={onClose}>
          {text.logClose}
        </button>
      </header>
      {items.length === 0 && <p>{text.logEmpty}</p>}
      <ol>
        {[...items].reverse().map((item, i) => (
          <li key={items.length - i} className={item.kind}>
            {item.kind === 'turn' ? (
              text.logTurn(name(item.player))
            ) : (
              <>
                {item.lines.map((line, j) => (
                  <span key={j}>{line}</span>
                ))}
              </>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
