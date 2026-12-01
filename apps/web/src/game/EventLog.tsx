/** 棋盤上方的最新消息和整局紀錄。 */
import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import type { NameOf } from './describe';
import type { LogItem } from './log';

/** 最新消息停在畫面上多久；之後只留「紀錄」按鈕，讓出棋盤 */
const NEWS_MS = 7000;
/** 最多寫幾行，才不會蓋掉太多棋盤；整段在紀錄裡看得到 */
const NEWS_LINES = 4;

type News = LogItem & { readonly kind: 'news' };

interface ToastProps {
  readonly news: News | undefined;
  /** 玩家正在點棋盤時收起消息，只留按鈕 */
  readonly quiet: boolean;
  readonly onOpen: () => void;
}

export function NewsToast({ news, quiet, onOpen }: ToastProps) {
  const text = t.game;
  const content = news?.lines.join('\n') ?? '';
  const key = `${news?.step} ${content}`;
  const lines = news?.lines ?? [];
  // 放不下時少放一行，留給「還有幾件」
  const shown = lines.length > NEWS_LINES ? lines.slice(0, NEWS_LINES - 1) : lines;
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
        {news && !quiet && faded !== key && (
          <p>
            {shown.map((line, i) => (
              <span key={i}>{line}</span>
            ))}
            {shown.length < lines.length && (
              <span>{text.moreNews(lines.length - shown.length)}</span>
            )}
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

/** 照發生順序由上往下，回合標題才會在它那一回合的上面 */
export function LogPanel({ items, name, onClose }: PanelProps) {
  const text = t.game;
  const list = useRef<HTMLOListElement>(null);
  // 打開時停在最新的地方
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, []);
  return (
    <div className="log-panel" role="dialog" aria-label={text.logTitle}>
      <header>
        <h2>{text.logTitle}</h2>
        <button type="button" className="primary" onClick={onClose}>
          {text.logClose}
        </button>
      </header>
      {items.length === 0 && <p>{text.logEmpty}</p>}
      <ol ref={list}>
        {items.map((item, i) => (
          <li key={i} className={`log-${item.kind}`}>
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
