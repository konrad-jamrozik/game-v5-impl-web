/**
 * CSIM2, Help dialog: a "?" that looks like a Tutorial bubble and opens a dialog that covers almost the whole screen,
 * centred over a Scrim: at the left what the pointer and the keys do, and at the right each mark as the Map view draws
 * it, with what it tells. Help of one View switch: a smaller one holds what belongs to one View switch alone. While
 * either is open no key reaches the screen beneath; the close control, the Escape key, and a click on the Scrim close
 * it.
 */
import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { hundredthsText } from '../combat-v2/combat-model.ts';
import type { HelpEntry, HelpGroup, HelpPicture } from '../combat-v2/help-marks.ts';
import type { HelpSection, SumRow } from '../combat-v2/switch-help.ts';
import { SWITCH_LOOKS, type SwitchId } from '../combat-v2/view-switches.ts';
import { playSound } from '../sound-player.ts';
import { SOUND } from '../sounds.ts';
import { CloseControl } from '../ui.tsx';
import type { HelpPart } from './HelpNote.tsx';
import { HelpPov, HelpScene } from './HelpScene.tsx';
import { SideLine } from './SideLine.tsx';
import { SymbolIcon } from './SymbolIcon.tsx';

/** What of the Help dialog is open: the whole of it, or that of one View switch. */
export type HelpShown = 'all' | SwitchId;

export function HelpDialog(props: {
  shown: HelpShown | null;
  onShow: (shown: HelpShown | null) => void;
  partsTitle: string;
  parts: readonly HelpPart[];
  groupsTitle: string;
  groups: readonly HelpGroup[];
  /** Help of one View switch: what it says in words, under the entries of that View switch. */
  sectionsOf: (id: SwitchId) => readonly HelpSection[];
  testId: string;
}) {
  const { shown, onShow, testId } = props;
  return (
    <>
      <button
        type="button"
        className="tutorial-bubble tutorial-bubble-inline"
        aria-label="Help"
        aria-haspopup="dialog"
        aria-expanded={shown !== null}
        data-testid={testId}
        data-sound="select"
        onClick={(event) => {
          event.currentTarget.blur();
          onShow('all');
        }}
      >
        ?
      </button>
      {shown === null
        ? null
        : createPortal(
            <OpenHelpDialog
              of={shown}
              testId={testId}
              onClose={() => {
                onShow(null);
              }}
            >
              {shown === 'all' ? (
                <WholeHelp {...props} />
              ) : (
                <SwitchHelp
                  entries={props.groups
                    .flatMap((group) => group.entries)
                    .filter((entry) => entry.shownBy === shown)}
                  sections={props.sectionsOf(shown)}
                />
              )}
            </OpenHelpDialog>,
            document.body,
          )}
    </>
  );
}

function OpenHelpDialog(props: { of: HelpShown; testId: string; onClose: () => void; children: ReactNode }) {
  const { onClose, testId } = props;
  const look = props.of === 'all' ? null : SWITCH_LOOKS[props.of];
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
        className={look === null ? 'dialog help-dialog' : 'dialog help-dialog help-dialog-switch'}
        role="dialog"
        aria-modal="true"
        aria-label={look === null ? 'Help' : `Help: ${look.name}`}
        data-testid={`${testId}-dialog`}
      >
        <header className="help-dialog-head">
          {look === null ? (
            <>
              <span className="tutorial-eyebrow-mark" aria-hidden="true">
                ?
              </span>
              <h2>Help</h2>
            </>
          ) : (
            <>
              <span className="help-shown-by-symbol help-dialog-symbol">
                <SymbolIcon symbol={look.symbol} />
              </span>
              <h2>{look.name}</h2>
              <kbd>{look.key}</kbd>
            </>
          )}
          <CloseControl testId={`${testId}-close`} onClose={onClose} />
        </header>
        {props.children}
      </div>
    </div>
  );
}

/** The whole Help dialog: its two parts side by side. Each scrolls on its own, so that the keyboard can scroll it. */
function WholeHelp(props: {
  partsTitle: string;
  parts: readonly HelpPart[];
  groupsTitle: string;
  groups: readonly HelpGroup[];
  testId: string;
}) {
  return (
    <div className="help-dialog-columns">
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
        data-testid={`${props.testId}-marks`}
        tabIndex={0}
      >
        <h3>{props.groupsTitle}</h3>
        {props.groups.map((group) => (
          <section key={group.heading}>
            <h4>{group.heading}</h4>
            <div className="help-dialog-entries">
              {group.entries.map((entry) => (
                <Entry key={entry.heading} entry={entry} shownBy />
              ))}
            </div>
          </section>
        ))}
      </section>
    </div>
  );
}

/** Help of one View switch: its entries, and under them what it says in words. */
function SwitchHelp(props: { entries: readonly HelpEntry[]; sections: readonly HelpSection[] }) {
  return (
    <div className="help-dialog-body" tabIndex={0}>
      <div className="help-dialog-entries">
        {props.entries.map((entry) => (
          <Entry key={entry.heading} entry={entry} shownBy={false} />
        ))}
      </div>
      {props.sections.map((section) => (
        <section key={section.title}>
          <h4>{section.title}</h4>
          {(section.parts ?? []).map((part) => (
            <p key={part.heading}>
              {part.heading === null ? null : (
                <strong>{part.heading.endsWith('?') ? part.heading : `${part.heading}:`}</strong>
              )}{' '}
              {part.text}
            </p>
          ))}
          {section.sum === undefined ? null : <Sum rows={section.sum} />}
        </section>
      ))}
    </div>
  );
}

/** The rows of a sum, each with a bar that starts in its middle, as CSIM2, Tile scores, Bars has it. */
function Sum(props: { rows: readonly SumRow[] }) {
  const greatest = Math.max(...props.rows.map((row) => Math.abs(row.value)));
  return (
    <div className="help-sum">
      {props.rows.map((row, index) => {
        const width = (Math.abs(row.value) / greatest) * 50;
        return (
          <div key={row.name} className={index === props.rows.length - 1 ? 'help-sum-total' : undefined}>
            <strong>{row.name}</strong>
            <span className="score-bar-value num">{hundredthsText(row.value)}</span>
            <span className="score-bar score-bar-middle">
              <span
                className="score-bar-fill"
                style={{
                  left: `${row.value < 0 ? 50 - width : 50}%`,
                  width: `${width}%`,
                  background: row.value < 0 ? 'var(--danger)' : 'var(--positive)',
                }}
              />
            </span>
            <span>{row.text}</span>
          </div>
        );
      })}
    </div>
  );
}

/** One entry: its pictures, its name, what it tells, and, where `shownBy` says so, what shows it. */
function Entry({ entry, shownBy }: { entry: HelpEntry; shownBy: boolean }) {
  const lines = entry.pictures.every(({ shows }) => 'stance' in shows);
  return (
    <article className={entryClass(entry)}>
      <div
        className={`help-pictures${lines ? ' help-pictures-lines' : ''}${entry.marks === undefined ? '' : ' help-pictures-marks'}`}
      >
        {entry.pictures.map((picture) => (
          <figure key={picture.key}>
            <Picture shows={picture.shows} />
            {picture.caption === '' ? null : <figcaption>{picture.caption}</figcaption>}
          </figure>
        ))}
        {entry.marks === undefined ? null : (
          <ul className="help-marks">
            {entry.marks.map((mark) => (
              <li key={mark.key}>
                <HelpScene content={mark.shows} />
                <span>{mark.text}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="help-entry-text">
        <p>
          <strong>{entry.heading}:</strong> {entry.text}
        </p>
        {shownBy ? <ShownBy by={entry.shownBy} /> : null}
      </div>
    </article>
  );
}

function Picture({ shows }: { shows: HelpPicture['shows'] }) {
  if ('wide' in shows) {
    return <HelpScene content={shows} />;
  }
  return 'aiming' in shows ? (
    <HelpPov content={shows} />
  ) : (
    <span className="help-side-line">
      <SideLine command={shows} />
    </span>
  );
}

/** The most Tiles side by side in the pictures of an entry that leave room for its text beside them in half the width. */
const HALF = 2;
/** The most that leave room for its text beside them in the whole width. */
const ROW = 5;

/** How wide an entry is: half, or whole, with its text beside its pictures or, where they are wider, above them. */
function entryClass({ pictures }: HelpEntry): string {
  const wide = pictures.reduce((sum, { shows }) => sum + ('wide' in shows ? shows.wide : ROW + 1), 0);
  return wide <= HALF ? 'help-entry' : `help-entry ${wide <= ROW ? 'help-entry-row' : 'help-entry-wide'}`;
}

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
