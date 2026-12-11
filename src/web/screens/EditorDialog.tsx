/**
 * MAPED: the frame of each dialog of the Map editor (VIS, Dialogs). While it is open the screen beneath takes no
 * keyboard shortcut; the Escape key and a click on the Scrim close it, as a Go back.
 */
import { useEffect, type ReactNode } from 'react';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';

export function EditorDialog(props: {
  title: string;
  testId: string;
  onClose: () => void;
  children: ReactNode;
  actions: ReactNode;
}) {
  const { onClose } = props;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      event.stopImmediatePropagation();
      if (event.key === 'Escape') {
        event.preventDefault();
        playSound(SOUND.back);
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, [onClose]);
  return (
    <div
      className="scrim"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          playSound(SOUND.back);
          onClose();
        }
      }}
    >
      <div
        className="dialog map-editor-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={props.title}
        data-testid={props.testId}
      >
        <header className="dialog-head">
          <h2>{props.title}</h2>
        </header>
        <div className="dialog-body">{props.children}</div>
        <div className="dialog-actions">{props.actions}</div>
      </div>
    </div>
  );
}
