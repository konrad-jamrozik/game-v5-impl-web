/**
 * CSIM2, Combatant menu: the menu that a click of the secondary mouse button on a Combatant opens at the pointer. It
 * stands over the screen, with no Scrim, and closes when an entry of it is pressed, on the Escape key, and on a press
 * anywhere else. Under its entries it tells what the Combatant does at the moment, what they carry, what the fight does to
 * them, and what they do in the Phase, which goes on while it is open.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  PROGRESS_MARKS,
  type CombatantEffect,
  type DoingNotes,
  type NamedLine,
  type PhaseNotes,
} from '../combat-v2/combatant-notes.ts';

/** How far the menu keeps from the window's edges, in pixels. */
const MARGIN = 8;

/** One entry of the menu. */
export interface MenuEntry {
  readonly id: string;
  readonly label: string;
  readonly tooltip: string;
  readonly press: () => void;
}

export function CombatantMenu(props: {
  /** Where the pointer was, from the left and from the top edge of the window. */
  at: { readonly x: number; readonly y: number };
  /** The name of the Combatant, which heads the menu. */
  name: string;
  entries: readonly MenuEntry[];
  /** What the Combatant does at the moment; null for one who is not Able to fight. */
  doing: DoingNotes | null;
  /** Their Job and what they carry. */
  carried: readonly NamedLine[];
  effects: readonly CombatantEffect[];
  /** What the Combatant does in the Phase; null in a Simultaneous Tactical combat. */
  phase: PhaseNotes | null;
  onClose: () => void;
}) {
  const { at, name, entries, doing, carried, effects, phase } = props;
  const menu = useRef<HTMLDivElement>(null);
  const close = useRef(props.onClose);
  close.current = props.onClose;
  /**
   * Where the menu stands, so that it ends inside the window: at the pointer until its size is known. What it tells
   * grows as the fight goes on, so it is placed anew each time.
   */
  const [place, setPlace] = useState(at);
  useLayoutEffect(() => {
    const box = menu.current?.getBoundingClientRect();
    const x = Math.max(MARGIN, Math.min(at.x, window.innerWidth - (box?.width ?? 0) - MARGIN));
    const y = Math.max(MARGIN, Math.min(at.y, window.innerHeight - (box?.height ?? 0) - MARGIN));
    setPlace((was) => (was.x === x && was.y === y ? was : { x, y }));
  });
  useEffect(() => {
    const outside = (event: Event) => {
      if (menu.current?.contains(event.target as Node) !== true) {
        close.current();
      }
    };
    // The Escape key closes the menu first, and nothing under it.
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close.current();
      }
    };
    const dismiss = () => {
      close.current();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('wheel', outside, true);
    window.addEventListener('keydown', escape, true);
    window.addEventListener('resize', dismiss);
    window.addEventListener('blur', dismiss);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('wheel', outside, true);
      window.removeEventListener('keydown', escape, true);
      window.removeEventListener('resize', dismiss);
      window.removeEventListener('blur', dismiss);
    };
  }, []);
  return createPortal(
    <div
      ref={menu}
      className="combatant-menu"
      role="menu"
      aria-label={name}
      data-testid="combatant-menu"
      style={{ left: place.x, top: place.y }}
      onContextMenu={(event) => {
        event.preventDefault();
      }}
    >
      <div className="combatant-menu-name">{name}</div>
      {entries.map((entry) => (
        <button
          key={entry.id}
          type="button"
          role="menuitem"
          className="combatant-menu-entry"
          data-testid={`combatant-menu-${entry.id}`}
          data-sound="select"
          title={entry.tooltip}
          onClick={() => {
            entry.press();
            close.current();
          }}
        >
          {entry.label}
        </button>
      ))}
      <div className="combatant-menu-part" data-testid="combatant-menu-state">
        {doing === null ? null : (
          <div className="combatant-menu-line underWay" data-testid="combatant-menu-doing">
            <span>{doing.text}</span>
            <span className="num">{doing.passed}</span>
          </div>
        )}
        {carried.map((line) => (
          <div
            key={line.key}
            className="combatant-menu-line"
            data-testid={`combatant-menu-${line.key}`}
            title={line.explain}
          >
            <span className="combatant-menu-note">{line.name}</span>
            <span className={line.warns ? 'warning' : undefined}>{line.value}</span>
          </div>
        ))}
      </div>
      {effects.length === 0 ? null : (
        <div className="combatant-menu-part" data-testid="combatant-menu-effects">
          {effects.map((effect) => (
            <div key={effect.key} className="combatant-menu-effect" title={effect.explain}>
              <span className={effect.tone === 'plain' ? undefined : effect.tone}>{effect.name}</span>
              <span className="combatant-menu-note">{effect.does}</span>
            </div>
          ))}
        </div>
      )}
      {phase === null ? null : (
        <div className="combatant-menu-part" data-testid="combatant-menu-phase">
          <div className="combatant-menu-line combatant-menu-note">
            <span>{phase.heading}</span>
            <span className="num">{phase.spent}</span>
          </div>
          {phase.none === null ? null : <div className="combatant-menu-note">{phase.none}</div>}
          {phase.lines.map((line) => (
            <div key={line.key} className={`combatant-menu-line ${line.progress}`}>
              <span
                className="combatant-menu-mark"
                role="img"
                aria-label={PROGRESS_MARKS[line.progress].name}
                title={PROGRESS_MARKS[line.progress].name}
              >
                {PROGRESS_MARKS[line.progress].mark}
              </span>
              <span className="combatant-menu-text">{line.text}</span>
              <span className="num">{line.cost}</span>
            </div>
          ))}
          {phase.timeLeft === null ? null : (
            <div className="combatant-menu-note num" data-testid="combatant-menu-time-left">
              {phase.timeLeft}
            </div>
          )}
        </div>
      )}
    </div>,
    document.body,
  );
}
