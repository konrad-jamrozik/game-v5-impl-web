/**
 * CSIM2, Help dialog: a "?" that looks like a Tutorial bubble and opens a dialog that covers almost the whole screen,
 * centred over a Scrim: at the left what the pointer and the keys do, and at the right each mark as the Map view draws
 * it, with what it tells. While it is open no key reaches the screen beneath; the close control, the Escape key, and a
 * click on the Scrim close it.
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { HelpEntry, HelpGroup } from '../combat-v2/help-marks.ts';
import { SWITCH_LOOKS } from '../combat-v2/view-switches.ts';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import { CloseControl } from '../ui.tsx';
import type { HelpPart } from './HelpNote.tsx';
import { HelpScene } from './HelpScene.tsx';
import { SideLine } from './SideLine.tsx';
import { SymbolIcon } from './SymbolIcon.tsx';

interface HelpDialogProps {
  readonly partsTitle: string;
  readonly parts: readonly HelpPart[];
  readonly groupsTitle: string;
  readonly groups: readonly HelpGroup[];
  readonly testId: string;
}

export function HelpDialog(props: HelpDialogProps & { readonly onOpen: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="tutorial-bubble tutorial-bubble-inline"
        aria-label="Help"
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid={props.testId}
        data-sound="select"
        onClick={(event) => {
          event.currentTarget.blur();
          props.onOpen();
          setOpen(true);
        }}
      >
        ?
      </button>
      {open
        ? createPortal(
            <OpenHelpDialog
              {...props}
              onClose={() => {
                setOpen(false);
              }}
            />,
            document.body,
          )
        : null}
    </>
  );
}

function OpenHelpDialog(props: HelpDialogProps & { readonly onClose: () => void }) {
  const { onClose, testId } = props;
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
      data-testid={`${testId}-scrim`}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          playSound(SOUND.back);
          onClose();
        }
      }}
    >
      <div
        className="dialog help-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Help"
        data-testid={`${testId}-dialog`}
      >
        <header className="help-dialog-head">
          <span className="tutorial-eyebrow-mark" aria-hidden="true">
            ?
          </span>
          <h2>Help</h2>
          <CloseControl testId={`${testId}-close`} onClose={onClose} />
        </header>
        <div className="help-dialog-columns">
          {/* Each part scrolls on its own, so it can be reached and scrolled by the keyboard. */}
          <section className="help-dialog-parts" aria-label={props.partsTitle} tabIndex={0}>
            <h3>{props.partsTitle}</h3>
            {props.parts.map((part) => (
              <p key={part.heading}>
                <strong>{part.heading}:</strong> {part.text}
              </p>
            ))}
          </section>
          <section
            className="help-dialog-marks"
            aria-label={props.groupsTitle}
            data-testid={`${testId}-marks`}
            tabIndex={0}
          >
            <h3>{props.groupsTitle}</h3>
            {props.groups.map((group) => (
              <section key={group.heading}>
                <h4>{group.heading}</h4>
                <div className="help-dialog-entries">
                  {group.entries.map((entry) => (
                    <article
                      key={entry.heading}
                      className={needsWidth(entry) ? 'help-entry help-entry-wide' : 'help-entry'}
                    >
                      <div
                        className={`help-pictures${entry.pictures.some((picture) => 'wide' in picture.shows) ? '' : ' help-pictures-lines'}`}
                      >
                        {entry.pictures.map((picture) => (
                          <figure key={picture.key}>
                            {'wide' in picture.shows ? (
                              <HelpScene content={picture.shows} />
                            ) : (
                              <span className="help-side-line">
                                <SideLine command={picture.shows} />
                              </span>
                            )}
                            {picture.caption === '' ? null : <figcaption>{picture.caption}</figcaption>}
                          </figure>
                        ))}
                      </div>
                      <div className="help-entry-text">
                        <p>
                          <strong>{entry.heading}:</strong> {entry.text}
                        </p>
                        <ShownBy by={entry.shownBy} />
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}

/** The most Tiles side by side in a picture that leaves room for the text beside it in half of the width. */
const NARROW = 5;

/** Whether the pictures of an entry take the whole width, with its text above them. */
const needsWidth = ({ pictures }: HelpEntry): boolean =>
  pictures.length > 2 || pictures.some(({ shows }) => 'wide' in shows && shows.wide > NARROW);

/** CSIM2, Help dialog: what shows a mark: the View switch as its button looks, with its name and its key. */
function ShownBy(props: { by: HelpEntry['shownBy'] }) {
  if (typeof props.by !== 'string') {
    return <p className="help-shown-by">{props.by.text}</p>;
  }
  const { symbol, name, key } = SWITCH_LOOKS[props.by];
  return (
    <p className="help-shown-by">
      Shown by the button
      <span className="help-shown-by-symbol">
        <SymbolIcon symbol={symbol} />
      </span>
      <strong>{name}</strong> above the Map view, or the <strong>{key}</strong> key.
    </p>
  );
}
