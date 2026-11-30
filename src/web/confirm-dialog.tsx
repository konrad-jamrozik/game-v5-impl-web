/**
 * VIS, Dialogs: a confirmation's title names the action as a question, its body says what the action does, and its
 * buttons are Cancel, a neutral button, and the confirming button, labelled with the action: destructive when the
 * action cannot be undone, and primary otherwise. Cancel, the Escape key, and a click on the Scrim each close it
 * without the action, as a Go back, and the focus starts on Cancel, so that a stray Enter never confirms.
 */
import { useEffect, useRef } from 'react';
import { answerConfirmation, declineConfirmation, useConfirmation } from './confirm.ts';
import { Button } from './ui.tsx';

/** The open confirmation, if any; rendered once, outside the screen it covers. */
export function ConfirmHost() {
  const open = useConfirmation();
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open === null) {
      return undefined;
    }
    dialog.current?.querySelector<HTMLButtonElement>('[data-testid="confirm-cancel"]')?.focus();
    // While the confirmation is open, the screen beneath takes no keyboard shortcut; Escape declines it, and Enter or
    // Space press the focused button as usual.
    const onKey = (event: KeyboardEvent) => {
      event.stopImmediatePropagation();
      if (event.key === 'Escape') {
        event.preventDefault();
        declineConfirmation();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  if (open === null) {
    return null;
  }
  return (
    <div
      className="scrim confirm-scrim"
      data-testid="confirm-scrim"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          declineConfirmation();
        }
      }}
    >
      <div
        ref={dialog}
        className="dialog confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-body"
        data-testid="confirm"
      >
        <header className="dialog-head">
          <h2 id="confirm-title">{open.title}</h2>
        </header>
        <div className="dialog-body confirm-body" id="confirm-body">
          {open.body}
        </div>
        <div className="dialog-actions">
          <Button
            testId="confirm-cancel"
            sound="back"
            onClick={() => {
              answerConfirmation(false);
            }}
          >
            Cancel
          </Button>
          <Button
            kind={open.irreversible ? 'danger' : 'primary'}
            testId="confirm-ok"
            onClick={() => {
              answerConfirmation(true);
            }}
          >
            {open.confirm}
          </Button>
        </div>
      </div>
    </div>
  );
}
