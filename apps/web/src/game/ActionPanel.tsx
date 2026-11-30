import type { Action, PlayerView } from '@sti/rules';
import { t } from '../i18n';
import { PLAYER_COLORS } from '../paper/palette';
import { isleOfPlace } from '../scene/marks';
import { NOTHING, nextTarget, type Board, type Selection, type Subject } from './choices';
import { HandRow } from './HandRow';
import { promptText, subjectColor, subjectLabel } from './labels';

interface Props {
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
}) {
  const color = subjectColor(props.view, props.subject);
  return (
    <button type="button" aria-pressed={props.pressed} onClick={props.onClick}>
      {props.prefix}
      {color !== null && <span className="swatch" style={{ background: PLAYER_COLORS[color] }} />}
      {subjectLabel(props.view, props.subject, props.all)}
    </button>
  );
}

/** 側欄或底部面板：提示、手牌、分值，以及不點棋盤時的替代操作。決定按鈕都在棋盤上 */
export function ActionPanel({ view, actions, board, selection, onSelect }: Props) {
  const text = t.game;
  const { selected, targets } = board;
  const pieces = board.subjects.filter((s) => s.kind !== 'cell');
  const placing = pieces.some((s) => s.kind === 'value');
  const at = selection.target === null ? 0 : targets.indexOf(selection.target) + 1;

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
      <p className="prompt">{promptText(view, actions)}</p>

      {placing ? (
        // 放人物的階段還不會有手牌，位置讓給分值按鈕
        <div className="chips wrap values">{chips}</div>
      ) : (
        <HandRow
          view={view}
          usable={board.tools}
          chosen={board.tools.find((tool) => tool === selection.tool) ?? null}
          onChoose={(tool) => onSelect({ ...NOTHING, tool })}
        />
      )}

      {selected && targets.length > 0 && (
        <div className="chips">
          <button
            type="button"
            aria-label={text.previousTarget}
            onClick={() => onSelect(nextTarget(board, selection, -1))}
          >
            ◀
          </button>
          <span className="count" aria-live="polite">
            {selection.target && isleOfPlace(selection.target) !== null
              ? text.safeTarget
              : text.targetCount(at, targets.length)}
          </span>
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
        <details className="piece-list">
          <summary>{text.pickFromList(pieces.length)}</summary>
          <div className="chips wrap">{chips}</div>
        </details>
      )}
    </section>
  );
}
