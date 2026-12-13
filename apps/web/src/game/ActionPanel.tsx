import type { ReactNode } from 'react';
import type { Action, PlayerView } from '@sti/rules';
import { t } from '../i18n';
import { edgeOf } from './edge';
import { isleOfPlace } from '../scene/marks';
import { NOTHING, nextTarget, type Board, type Selection, type Subject } from './choices';
import { HandRow } from './HandRow';
import { promptText, subjectLabel } from './labels';
import { ColorGlyph } from './ColorGlyph';
import { subjectTint } from './tint';

interface Props {
  /** 回合狀態，固定在面板最上面 */
  readonly header: ReactNode;
  /** 說明已經在棋盤的卡片上時，這裡不重複 */
  readonly showPrompt: boolean;
  readonly view: PlayerView;
  readonly actions: readonly Action[];
  readonly board: Board;
  readonly selection: Selection;
  readonly onSelect: (selection: Selection) => void;
}

export function SubjectButton(props: {
  view: PlayerView;
  subject: Subject;
  all: readonly Subject[];
  pressed: boolean;
  onClick: () => void;
  prefix?: string;
  brief?: boolean;
}) {
  const color = subjectTint(props.view, props.subject);
  const { subject, view } = props;
  const playerColor =
    subject.kind === 'value'
      ? subject.color
      : subject.kind === 'explorer'
        ? (view.explorers.find((e) => e.id === subject.id)?.color ?? null)
        : null;
  return (
    <button
      type="button"
      className={color === null ? undefined : 'edge'}
      style={color === null ? undefined : edgeOf([color])}
      aria-pressed={props.pressed}
      onClick={props.onClick}
    >
      {playerColor !== null && <ColorGlyph color={playerColor} />}
      {props.prefix}
      {props.subject.kind === 'value' ? (
        // 分成兩段：手機直向時上下排，六個分值才能放成一列
        <span className="value-label">
          {subjectLabel(props.view, props.subject, props.all, props.brief)
            .split('・')
            .map((part) => (
              <span key={part}>{part}</span>
            ))}
        </span>
      ) : (
        subjectLabel(props.view, props.subject, props.all, props.brief)
      )}
    </button>
  );
}

/** 側欄或底部面板：狀態、提示、分值與不點棋盤時的替代操作，手牌另放在最下面。決定按鈕都在棋盤上 */
export function ActionPanel(props: Props) {
  const { header, showPrompt, view, actions, board, selection, onSelect } = props;
  const text = t.game;
  const { selected, targets } = board;
  const pieces = board.subjects.filter((s) => s.kind !== 'cell');
  const placing = pieces.some((s) => s.kind === 'value');
  const at = selection.target === null ? 0 : targets.indexOf(selection.target) + 1;
  const cost = selection.target === null ? undefined : board.costs.get(selection.target);

  const chips = pieces.map((subject) => (
    <SubjectButton
      key={subject.key}
      view={view}
      subject={subject}
      all={board.subjects}
      pressed={selected?.key === subject.key}
      onClick={() => onSelect({ tool: selection.tool, subject: subject.key, target: null })}
    />
  ));

  return (
    <section className="actions" aria-label={text.actions}>
      {header}
      {showPrompt && <p className="prompt">{promptText(view, actions)}</p>}

      {placing && <div className="chips wrap values">{chips}</div>}

      {selected && targets.length > 0 && (
        <div className="chips">
          <button
            type="button"
            aria-label={text.previousTarget}
            onClick={() => onSelect(nextTarget(board, selection, -1))}
          >
            ◀
          </button>
          {/* 棋盤上的綠色編號就是這裡的號碼：看到號碼直接在清單選，不用一格一格切 */}
          <label className="count">
            <select
              aria-label={text.jumpToTarget}
              value={at}
              onChange={(event) => {
                const next = targets[Number(event.target.value) - 1];
                if (next !== undefined) onSelect({ ...selection, target: next });
              }}
            >
              {at === 0 && <option value={0}>{text.targetCount(0, targets.length)}</option>}
              {targets.map((target, i) => (
                <option key={target} value={i + 1}>
                  {text.targetCount(i + 1, targets.length)}
                  {isleOfPlace(target) !== null && `・${text.safeIsle}`}
                </option>
              ))}
            </select>
            {cost !== undefined && `・${text.stepCost(cost)}`}
          </label>
          <button
            type="button"
            aria-label={text.nextTarget}
            onClick={() => onSelect(nextTarget(board, selection, 1))}
          >
            ▶
          </button>
        </div>
      )}

      {!placing && pieces.length > 0 && (
        <div className="piece-list">
          <div className="chips wrap">{chips}</div>
        </div>
      )}

      {/* 放人物的階段還不會有手牌 */}
      {!placing && (
        <HandRow
          view={view}
          usable={board.tools}
          chosen={board.tools.find((tool) => tool === selection.tool) ?? null}
          onChoose={(tool) => onSelect({ ...NOTHING, tool })}
        />
      )}
    </section>
  );
}
