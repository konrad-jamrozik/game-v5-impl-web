/**
 * CSIM, Layout, Help: a "?" that looks like a Tutorial bubble and opens a note as one does. The note stands under the
 * "?", or above it when the window has more room there, over the screen, with no Scrim, and closes on its close control, on the Escape key, and on a press anywhere
 * else. It has two columns side by side: what the pointer and the keys do, and what each symbol tells. AVIEW, Agent
 * badges: the Agent grid's "?" is the same note, its second column drawing Agent badges in place of symbols.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { SymbolId } from '../tactical-combat/symbols.ts';
import { CloseControl } from '../ui.tsx';
import { SymbolIcon } from './SymbolIcon.tsx';

/** The note is as wide as two Tutorial notes side by side, one for each of its columns. */
const NOTE_WIDTH = 760;
/** What the note holds above its columns and around them is this high, so that the columns take the rest of the window. */
const NOTE_FRAME = 76;
/** How far the note stands from its "?", room for its arrow, and how far it keeps from the window's edges. */
const GAP = 10;
const MARGIN = 8;

interface NotePlace {
  readonly left: number;
  /** The note's top edge under the "?", or, when it opens above the "?", its bottom edge from the window's bottom. */
  readonly top: number | null;
  readonly bottom: number | null;
  /** Where along the side of the note facing the "?" its arrow points, from the note's left edge. */
  readonly arrow: number;
  /** How high its columns may be, so that the note ends inside the window; what does not fit is scrolled to. */
  readonly room: number;
}

export interface HelpPart {
  readonly heading: string;
  readonly text: string;
}

/** One line of the second column: a symbol, in Accent where it is drawn so, with what it tells. */
export interface HelpSymbol {
  readonly symbol: SymbolId | null;
  readonly accent: boolean;
  readonly heading: string;
  readonly text: string;
  /** The symbol at each of some values, with the value at which it looks so. */
  readonly steps?: readonly { readonly label: string; readonly colour: string; readonly opacity: number }[];
  /** A drawing of each look the line tells of, e.g. AVIEW's Agent badges at several values. */
  readonly figure?: ReactNode;
}

export function HelpNote(props: {
  title: string;
  parts: readonly HelpPart[];
  symbolsTitle: string;
  symbols: readonly HelpSymbol[];
  testId: string;
}) {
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
        className="tutorial-bubble tutorial-bubble-inline"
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
          // The note opens on the side of the "?" with more room, e.g. above the "?" of AVIEW in the bottom corner.
          const below = window.innerHeight - box.bottom - GAP;
          const above = box.top - GAP;
          setPlace(
            below >= above
              ? {
                  left,
                  top: box.bottom + GAP,
                  bottom: null,
                  arrow: middle - left,
                  room: Math.max(120, below - NOTE_FRAME - MARGIN),
                }
              : {
                  left,
                  top: null,
                  bottom: window.innerHeight - box.top + GAP,
                  arrow: middle - left,
                  room: Math.max(120, above - NOTE_FRAME - MARGIN),
                },
          );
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
                className={`tutorial-note ${place.top === null ? 'tutorial-note-arrow-bottom' : 'tutorial-note-arrow-top'} help-note`}
                role="dialog"
                aria-label={props.title}
                data-testid={`${props.testId}-note`}
                style={
                  {
                    left: place.left,
                    top: place.top ?? undefined,
                    bottom: place.bottom ?? undefined,
                    '--arrow': `${place.arrow}px`,
                    '--room': `${place.room}px`,
                  } as CSSProperties
                }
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
                <div className="help-note-columns">
                  <div className="help-note-column">
                    <div className="tutorial-note-title">{props.title}</div>
                    {props.parts.map((part) => (
                      <p key={part.heading} className="tutorial-note-text">
                        <strong>{part.heading}:</strong> {part.text}
                      </p>
                    ))}
                  </div>
                  <div className="help-note-column" data-testid={`${props.testId}-symbols`}>
                    <div className="tutorial-note-title">{props.symbolsTitle}</div>
                    {props.symbols.map((item) => (
                      <div key={item.heading} className="tutorial-note-text help-note-symbol">
                        <span className={item.accent ? 'help-note-icon tone-accent' : 'help-note-icon'}>
                          {item.symbol === null ? null : <SymbolIcon symbol={item.symbol} />}
                        </span>
                        <div>
                          <strong>{item.heading}:</strong> {item.text}
                          {item.steps === undefined || item.symbol === null ? null : (
                            <span className="help-note-steps">
                              {item.steps.map((step) => (
                                <span key={step.label} className="help-note-step">
                                  <SymbolIcon
                                    symbol={item.symbol ?? 'triangle'}
                                    style={{ color: step.colour, opacity: step.opacity }}
                                  />
                                  {step.label}
                                </span>
                              ))}
                            </span>
                          )}
                          {item.figure === undefined ? null : (
                            <div className="help-note-figure">{item.figure}</div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>,
            document.body,
          )}
    </>
  );
}
