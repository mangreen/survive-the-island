/** 行動面板上方的分頁切換。 */
import { t } from '../i18n';

export type PanelTab = 'act' | 'log' | 'set';
const TABS = ['act', 'log', 'set'] as const;

interface Props {
  readonly tab: PanelTab;
  /** 正在看別的分頁時輪到自己了 */
  readonly waiting: boolean;
  readonly onChange: (tab: PanelTab) => void;
}

export function PanelTabs({ tab, waiting, onChange }: Props) {
  const text = t.game;
  const labels: Record<PanelTab, string> = {
    act: waiting ? text.tabs.yourTurn : text.tabs.act,
    log: text.tabs.log,
    set: text.tabs.set,
  };
  return (
    <div className="tabs" role="group" aria-label={text.tabs.label}>
      {TABS.map((key) => (
        <button
          key={key}
          type="button"
          className={key === 'act' && waiting ? 'waiting' : undefined}
          aria-pressed={tab === key}
          onClick={() => onChange(key)}
        >
          {labels[key]}
        </button>
      ))}
    </div>
  );
}
