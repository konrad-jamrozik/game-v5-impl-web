/**
 * CSCR, Undo and redo: the two buttons that take a step back or forward. They stand in the status bar, and, AVIEW, Title
 * row, with short labels in the title rows of the Agents View, whose orders act at once and which hides the status bar.
 */
import { STEP_LABELS, stepButtonKind, type UndoRedoForm, type UndoRedoStep } from '../undo-redo.ts';
import { Button } from '../ui.tsx';

const WHICH = ['undo', 'redo'] as const;

/** What the two buttons do now, as the Campaign screen works it out. */
export interface UndoRedo {
  /** The step each of them takes, or null where it has none. */
  readonly steps: Readonly<Record<(typeof WHICH)[number], UndoRedoStep | null>>;
  /** Why no step can be taken at all now, or null. */
  readonly locked: string | null;
  /** Whether Ctrl is held, so that a step goes across Turns. */
  readonly acrossTurns: boolean;
  readonly take: (which: (typeof WHICH)[number]) => void;
}

export function UndoRedoButtons(props: { undoRedo: UndoRedo; short?: boolean }) {
  const { steps, locked, acrossTurns, take } = props.undoRedo;
  return WHICH.map((which) => {
    const step = steps[which];
    // CSCR, Undo and redo: with Ctrl held and no Turn step, the disabled button is labelled for a Turn step.
    const form: UndoRedoForm = step?.form ?? (acrossTurns ? 'turn' : 'action');
    const labels = STEP_LABELS[which];
    return (
      <Button
        key={which}
        kind={stepButtonKind(step)}
        className="undo-redo"
        shortcut={which === 'undo' ? 'U' : 'R'}
        testId={which}
        // AVIEW, Title row: a short label leaves out what the step takes back, so the tooltip says it.
        tooltip={props.short === true && step !== null ? (step.tooltip ?? labels[form]) : step?.tooltip}
        disabledReason={
          locked ?? (step === null ? (which === 'undo' ? 'Nothing to undo.' : 'Nothing to redo.') : null)
        }
        onClick={() => {
          take(which);
        }}
      >
        {props.short === true ? (
          which === 'undo' ? (
            'Undo'
          ) : (
            'Redo'
          )
        ) : (
          // CSCR, Undo and redo: the button keeps one width, that of its widest label.
          <span className="label-swap">
            {(['action', 'turn', 'autopilot'] as const).map((item) => (
              <span
                key={item}
                className={item === form ? '' : 'label-off'}
                aria-hidden={item === form ? undefined : true}
              >
                {labels[item]}
              </span>
            ))}
          </span>
        )}
      </Button>
    );
  });
}
