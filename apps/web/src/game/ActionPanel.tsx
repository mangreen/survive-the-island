import type { Action, PlayerView } from '@sti/rules';
import { t } from '../i18n';
import { PLAYER_COLORS } from '../paper/palette';
import { isleOfPlace } from '../scene/marks';
import { NOTHING, nextTarget, type Board, type Selection, type Subject } from './choices';
import type { NameOf } from './describe';
import { HandRow } from './HandRow';
import { buttonLabel, confirmLabel, promptText, subjectColor, subjectLabel } from './labels';

interface Props {
  readonly view: PlayerView;
  readonly actions: readonly Action[];
  readonly board: Board;
  readonly selection: Selection;
  readonly onSelect: (selection: Selection) => void;
  readonly onSubmit: (action: Action) => void;
  readonly name: NameOf;
}

export function SubjectButton(props: {
  view: PlayerView;
  subject: Subject;
  all: readonly Subject[];
  pressed: boolean;
  onClick: () => void;
}) {
  const color = subjectColor(props.view, props.subject);
  return (
    <button type="button" aria-pressed={props.pressed} onClick={props.onClick}>
      {color !== null && <span className="swatch" style={{ background: PLAYER_COLORS[color] }} />}
      {subjectLabel(props.view, props.subject, props.all)}
    </button>
  );
}

export function ActionPanel(props: Props) {
  const { view, actions, board, selection, onSelect, onSubmit, name } = props;
  const text = t.game;
  const pieces = board.subjects.filter((s) => s.kind !== 'cell');
  const { selected, targets, pending } = board;
  const at = selection.target === null ? 0 : targets.indexOf(selection.target) + 1;
  const canDefend = actions.some((a) => a.type === 'defend');

  return (
    <section className="actions" aria-label={text.actions}>
      <p className="prompt">{promptText(view, actions)}</p>

      <HandRow
        view={view}
        usable={board.tools}
        chosen={board.tools.find((tool) => tool === selection.tool) ?? null}
        onChoose={(tool) => onSelect({ ...NOTHING, tool })}
      />

      {pieces.length > 0 && (
        <div className="chips">
          {pieces.map((subject) => (
            <SubjectButton
              key={subject.key}
              view={view}
              subject={subject}
              all={board.subjects}
              pressed={selected?.key === subject.key}
              onClick={() => onSelect({ tool: selection.tool, subject: subject.key, target: null })}
            />
          ))}
        </div>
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
          {targets
            .filter((target) => isleOfPlace(target) !== null && target !== selection.target)
            .map((target) => (
              <button
                key={target}
                type="button"
                onClick={() => onSelect({ tool: selection.tool, subject: selected.key, target })}
              >
                {text.safeTarget}
              </button>
            ))}
        </div>
      )}

      <div className="chips decide">
        {pending.map((action, i) => (
          <button key={i} type="button" className="primary" onClick={() => onSubmit(action)}>
            {confirmLabel(action)}
          </button>
        ))}
        {selection.subject !== null && pieces.length > 0 && (
          <button type="button" onClick={() => onSelect({ ...NOTHING, tool: selection.tool })}>
            {text.cancel}
          </button>
        )}
        {board.buttons.map((action, i) => (
          <button key={i} type="button" onClick={() => onSubmit(action)}>
            {buttonLabel(view, action, name, { canDefend, canPlay: board.tools.length > 0 })}
          </button>
        ))}
      </div>
    </section>
  );
}
