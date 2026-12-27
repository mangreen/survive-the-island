/** 棋盤上方的最新消息，和行動面板「紀錄」分頁裡的整局紀錄。 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import type { NameOf } from './describe';
import type { LogItem } from './log';

/** 最新消息停在畫面上多久，之後讓出棋盤 */
const NEWS_MS = 7000;
/** 最多寫幾行，才不會蓋掉太多棋盤；整段在紀錄裡看得到 */
const NEWS_LINES = 4;
/** 離底部這麼近（CSS px）就當作玩家在看最新的，有新消息跟著捲 */
const FOLLOW_PX = 24;

type News = LogItem & { readonly kind: 'news' };

interface ToastProps {
  readonly news: News | undefined;
  /** 演出中或玩家正在點棋盤時先收起來 */
  readonly quiet: boolean;
}

/** 只是提示，不吃點擊；蓋到格子也點得下去 */
export function NewsToast({ news, quiet }: ToastProps) {
  const text = t.game;
  const lines = news?.lines ?? [];
  const key = `${news?.no} ${lines.join('\n')}`;
  const [faded, setFaded] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setFaded(key), NEWS_MS);
    return () => clearTimeout(timer);
  }, [key]);
  // 放不下時少放一行，留給「還有幾件」
  const shown = lines.length > NEWS_LINES ? lines.slice(0, NEWS_LINES - 1) : lines;

  return (
    <div className="news" role="log" aria-live="polite">
      {news && !quiet && faded !== key && (
        <p>
          <b className="log-no">{news.no}</b>
          <span>
            {shown.map((line, i) => (
              <span key={i}>{line}</span>
            ))}
            {shown.length < lines.length && (
              <span>{text.moreNews(lines.length - shown.length)}</span>
            )}
          </span>
        </p>
      )}
    </div>
  );
}

interface LogListProps {
  readonly items: readonly LogItem[];
  readonly name: NameOf;
  /** 現在是第幾步；開發者回溯時，這一步之前的紀錄才能點 */
  readonly now?: number;
  /** 開發者回溯：回到第 step 步剛做完的時候。沒給就是一般紀錄 */
  readonly onRewind?: (step: number) => void;
}

/** 照發生順序由上往下，回合標題才會在它那一回合的上面 */
export function LogList({ items, name, now, onRewind }: LogListProps) {
  const text = t.game;
  const list = useRef<HTMLOListElement>(null);
  const following = useRef(true);
  /** 點了哪一列：先要求確認，避免誤觸 */
  const [armed, setArmed] = useState<{ row: number; at: number | undefined } | null>(null);
  // 打開時停在最新的地方；玩家往回翻的時候，新消息不把畫面拉走
  useLayoutEffect(() => {
    if (following.current && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [items]);

  if (items.length === 0) return <p>{text.logEmpty}</p>;
  return (
    <>
      {onRewind && <p className="log-hint">{text.devLogHint}</p>}
      <ol
        ref={list}
        className="log-list"
        aria-label={text.logTitle}
        tabIndex={0}
        onScroll={({ currentTarget: el }) => {
          following.current = el.scrollHeight - el.scrollTop - el.clientHeight < FOLLOW_PX;
        }}
      >
        {items.map((item, i) => {
          const body =
            item.kind === 'turn' ? (
              text.logTurn(name(item.player))
            ) : (
              <>
                <b className="log-no">{item.no}</b>
                <span>
                  {item.lines.map((line, j) => (
                    <span key={j}>{line}</span>
                  ))}
                </span>
              </>
            );
          // 最新的一步沒有可退的
          const canJump = onRewind !== undefined && now !== undefined && item.step < now;
          if (!canJump) {
            return (
              <li key={i} className={`log-${item.kind}`}>
                {body}
              </li>
            );
          }
          return (
            <li key={i} className={`log-${item.kind} log-jump`}>
              {armed?.row === i && armed.at === now ? (
                <div className="log-confirm">
                  <span>{text.devLogAsk(item.step)}</span>
                  <button type="button" onClick={() => onRewind(item.step)}>
                    {text.devLogYes}
                  </button>
                  <button type="button" onClick={() => setArmed(null)}>
                    {text.devLogNo}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="log-row"
                  onClick={() => setArmed({ row: i, at: now })}
                >
                  {body}
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </>
  );
}
