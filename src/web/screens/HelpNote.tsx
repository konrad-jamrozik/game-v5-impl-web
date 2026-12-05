/**
 * CSIM2, Layout, Help: a "?" that looks like a Tutorial bubble and opens a note as one does. The note stands under the
 * "?", over the screen, with no Scrim, and closes on its close control, on the Escape key, and on a press anywhere
 * else.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { CloseControl } from '../ui.tsx';

/** TUTOR, Tutorial notes: the note is 320 px wide. */
const NOTE_WIDTH = 320;
/** How far the note stands from its "?", room for its arrow, and how far it keeps from the window's edges. */
const GAP = 10;
const MARGIN = 8;

interface NotePlace {
  readonly left: number;
  readonly top: number;
  /** Where along the top side of the note its arrow points, from the note's left edge. */
  readonly arrow: number;
}

export interface HelpPart {
  readonly heading: string;
  readonly text: string;
}

export function HelpNote(props: { title: string; parts: readonly HelpPart[]; testId: string }) {
  const [place, setPlace] = useState<NotePlace | null>(null);
  const button = useRef<HTMLButtonElement | null>(null);
  const note = useRef<HTMLDivElement | null>(null);
  const open = place !== null;

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const close = () => {
      setPlace(null);
    };
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (note.current?.contains(target) !== true && button.current?.contains(target) !== true) {
        close();
      }
    };
    // The Escape key closes the note first, and nothing under it.
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    };
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', escape, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('keydown', escape, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  return (
    <>
      <button
        ref={button}
        type="button"
        className="tutorial-bubble tutorial-bubble-seen tutorial-bubble-inline"
        aria-label={props.title}
        aria-expanded={open}
        data-testid={props.testId}
        data-sound="select"
        onClick={(event) => {
          event.currentTarget.blur();
          if (open) {
            setPlace(null);
            return;
          }
          const box = event.currentTarget.getBoundingClientRect();
          const middle = box.left + box.width / 2;
          const left = Math.max(
            MARGIN,
            Math.min(window.innerWidth - NOTE_WIDTH - MARGIN, middle - NOTE_WIDTH / 2),
          );
          setPlace({ left, top: box.bottom + GAP, arrow: middle - left });
        }}
      >
        ?
      </button>
      {place === null
        ? null
        : createPortal(
            <div className="tutorial-layer">
              <div
                ref={note}
                className="tutorial-note tutorial-note-arrow-top help-note"
                role="dialog"
                aria-label={props.title}
                data-testid={`${props.testId}-note`}
                style={{ left: place.left, top: place.top, '--arrow': `${place.arrow}px` } as CSSProperties}
              >
                <div className="tutorial-note-head">
                  <span className="tutorial-eyebrow">
                    <span className="tutorial-eyebrow-mark" aria-hidden="true">
                      ?
                    </span>
                    Help
                  </span>
                  <span className="tutorial-note-expiry" />
                  <CloseControl
                    testId={`${props.testId}-close`}
                    onClose={() => {
                      setPlace(null);
                    }}
                  />
                </div>
                <div className="tutorial-note-title">{props.title}</div>
                {props.parts.map((part) => (
                  <p key={part.heading} className="tutorial-note-text">
                    <strong>{part.heading}:</strong> {part.text}
                  </p>
                ))}
              </div>
            </div>,
            document.body,
          )}
    </>
  );
}
