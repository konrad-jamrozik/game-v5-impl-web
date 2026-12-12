/**
 * CSIM2, Combatant menu: the menu that a click of the secondary mouse button on a Combatant opens at the pointer. It
 * stands over the screen, with no Scrim, and closes when an entry of it is pressed, on the Escape key, and on a press
 * anywhere else.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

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
  onClose: () => void;
}) {
  const { at, name, entries } = props;
  const menu = useRef<HTMLDivElement>(null);
  const close = useRef(props.onClose);
  close.current = props.onClose;
  /** Where the menu stands, so that it ends inside the window: at the pointer until its size is known. */
  const [place, setPlace] = useState(at);
  useLayoutEffect(() => {
    const box = menu.current?.getBoundingClientRect();
    setPlace({
      x: Math.max(MARGIN, Math.min(at.x, window.innerWidth - (box?.width ?? 0) - MARGIN)),
      y: Math.max(MARGIN, Math.min(at.y, window.innerHeight - (box?.height ?? 0) - MARGIN)),
    });
  }, [at]);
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
    </div>,
    document.body,
  );
}
