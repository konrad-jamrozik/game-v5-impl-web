/** Small presentational pieces shared by the screens. */
import { useState, type CSSProperties, type ReactNode } from 'react';
import { nearLimitColor } from './condition-scale.ts';
import { groupDigits } from './format.ts';
import { sliderFill } from './slider.ts';
import type { ButtonSound } from './sounds.ts';
import { showsSortArrow, type SortTier } from './table-sort.ts';
import { tallySquares } from './tally.ts';

/**
 * VIS, Buttons: the tooltip of a control that a key presses names that key after what it says otherwise, e.g. "Next
 * article · Shortcut: W", or names the key alone when it says nothing else.
 */
export function withShortcut(text: string | null | undefined, key: string): string {
  return text === undefined || text === null || text === ''
    ? `Shortcut: ${key}`
    : `${text} · Shortcut: ${key}`;
}

/**
 * VIS, Close controls: a square neutral 36 px button holding a ✕ that ends its view's title row, inset by the view's
 * inner padding. In a title row with no other control it sits at the upper right corner, centred on the title's
 * 36 px line; the view sets the inset through the `--close-inset-top` and `--close-inset-right` custom properties and
 * is the control's containing block. A Detail view places it in its title row's flow instead, among the row's
 * controls. Closing is a Go back, under SOUNDS, Go back.
 */
export function CloseControl(props: {
  onClose: () => void;
  title?: string;
  testId?: string;
  /** SOUNDS, Turn summary: `main` when closing shows the Turn summary again; a Go back otherwise. */
  sound?: 'main' | 'back';
  /**
   * VIS, Buttons: whether the Escape key presses this control now, so that its tooltip names the key. False e.g. while
   * a Back control takes the Escape key.
   */
  escape?: boolean;
}) {
  const name = props.title ?? 'Close';
  return (
    <button
      type="button"
      className="btn btn-plain close-control"
      aria-label="Close"
      title={props.escape === false ? name : withShortcut(name, 'Esc')}
      data-sound={props.sound ?? 'back'}
      data-testid={props.testId}
      onClick={props.onClose}
    >
      ✕
    </button>
  );
}

/**
 * VIS, Sliders: a horizontal volume slider from 0 to 100 in steps of 1, followed by its value in the Figure style.
 * `onDrag` follows every step; `onRelease` runs once when the Player lets go, by pointer, key, or leaving it.
 */
export function VolumeSlider(props: {
  label: string;
  testId: string;
  value: number;
  onDrag: (value: number) => void;
  onRelease: () => void;
}) {
  return (
    <span className="volume-slider">
      <span className="slider" style={{ '--fill': sliderFill(props.value, 0, 100) } as CSSProperties}>
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={props.value}
          aria-label={props.label}
          data-testid={props.testId}
          onChange={(event) => {
            props.onDrag(Number(event.target.value));
          }}
          onPointerUp={props.onRelease}
          onKeyUp={props.onRelease}
          onBlur={props.onRelease}
        />
      </span>
      <span className="figure volume-value">{props.value}</span>
    </span>
  );
}

/** A field that takes the keys of a screen once it is used gives them back with this when its value is chosen. */
export const letGo = (event: { readonly currentTarget: HTMLElement }): void => {
  event.currentTarget.blur();
};

export function Button(props: {
  children: ReactNode;
  onClick: () => void;
  /** When present, the button is disabled and shows this as the reason. */
  disabledReason?: string | null;
  /**
   * VIS, Buttons: plain is the neutral kind; weighty marks a reversible step with a larger reach; autopilot marks one
   * that undoes or redoes a whole Autopilot engagement at once.
   */
  kind?: 'primary' | 'danger' | 'plain' | 'weighty' | 'autopilot';
  /** VIS, Buttons: the main action of a screen is taller and set larger. */
  main?: boolean;
  /** The key that presses the button, shown on it in a keycap and named in its tooltip. */
  shortcut?: string;
  /** A key that presses the button, named in its tooltip only, e.g. Esc for a Back control. */
  keyHint?: string;
  /** A tooltip for the enabled button, before its shortcut. */
  tooltip?: string | undefined;
  testId?: string;
  className?: string | undefined;
  /** For a button that stays pressed, e.g. one that shows something until it is pressed again: whether it is. */
  pressed?: boolean;
  /** SOUNDS: a Main click unless it is a Go back or only selects, toggles, filters, sorts, or changes a tab. */
  sound?: ButtonSound;
}) {
  const disabled = props.disabledReason !== undefined && props.disabledReason !== null;
  // VIS, Buttons: the tooltip names the key that presses the button, whether it is enabled or disabled.
  const key = props.shortcut ?? props.keyHint;
  const text = disabled ? props.disabledReason : props.tooltip;
  const title = key === undefined ? text : withShortcut(text, key);
  return (
    <button
      type="button"
      className={`btn btn-${props.kind ?? 'plain'}${props.main === true ? ' btn-main' : ''}${props.className === undefined ? '' : ` ${props.className}`}`}
      disabled={disabled}
      title={title === undefined || title === null || title === '' ? undefined : title}
      onClick={props.onClick}
      data-testid={props.testId}
      data-sound={props.sound}
      aria-pressed={props.pressed}
    >
      {props.children}
      {props.shortcut === undefined ? null : <kbd>{props.shortcut}</kbd>}
    </button>
  );
}

/**
 * VIS, Meters: `value` against its limit `max` as 10 equal segments. Each full tenth fills a segment, a remaining
 * part of a tenth fills the next one dimmed, and the rest stay empty.
 */
export function Meter(props: { value: number; max: number; label?: string }) {
  const tenths = props.max <= 0 ? 0 : Math.max(0, Math.min(10, (props.value * 10) / props.max));
  const full = Math.floor(tenths);
  // VIS, Meters: the segments take the colour of how near the limit the value is.
  return (
    <span
      className="meter"
      role="img"
      aria-label={props.label ?? `${groupDigits(props.value)} of ${groupDigits(props.max)}`}
      style={{ '--meter-colour': nearLimitColor(props.value, props.max) } as CSSProperties}
    >
      {Array.from({ length: 10 }, (_, index) => (
        <span
          key={index}
          className={`meter-segment${index < full ? ' full' : index === full && tenths > full ? ' part' : ''}`}
        />
      ))}
    </span>
  );
}

/** VIS, Tallies: one Accent square per counted item, 10 per row, up to 100 squares, and none for 0. */
export function Tally(props: { count: number; label: string; testId?: string }) {
  const squares = tallySquares(props.count);
  if (squares === 0) return null;
  return (
    <span className="tally" role="img" aria-label={props.label} data-testid={props.testId}>
      {Array.from({ length: squares }, (_, index) => (
        <span key={index} className="tally-square" />
      ))}
    </span>
  );
}

/**
 * A number field that hands its text over when the player leaves it or presses Enter, not on every keystroke, so
 * that a half-typed number is never sent to the engine. An empty field hands over an empty text.
 */
export function NumberField(props: {
  label: string;
  /** The value the engine holds, or an empty text for none. */
  stored: string;
  placeholder?: string;
  testId?: string;
  /** By how much its arrows change the value, 1 without it, and the least that they lead to. */
  step?: number;
  min?: number;
  onCommit: (text: string) => void;
}) {
  const [draft, setDraft] = useState<{ from: string; text: string }>({
    from: props.stored,
    text: props.stored,
  });
  // A change of the stored value replaces what was typed.
  const text = draft.from === props.stored ? draft.text : props.stored;
  const commit = () => {
    if (text.trim() !== props.stored) {
      props.onCommit(text.trim());
    }
  };
  return (
    <input
      type="number"
      aria-label={props.label}
      data-testid={props.testId}
      placeholder={props.placeholder}
      step={props.step}
      min={props.min}
      value={text}
      onChange={(event) => {
        setDraft({ from: props.stored, text: event.target.value });
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          commit();
        }
      }}
    />
  );
}

export function Fact(props: { label: string; children: ReactNode; testId?: string }) {
  return (
    <div className="fact">
      <span className="fact-label">{props.label}</span>
      <span className="fact-value" data-testid={props.testId}>
        {props.children}
      </span>
    </div>
  );
}

export function Section(props: { title: string; children: ReactNode; aside?: ReactNode; testId?: string }) {
  return (
    <section className="section" data-testid={props.testId}>
      <header className="section-head">
        <h3>{props.title}</h3>
        {props.aside}
      </header>
      {props.children}
    </section>
  );
}

/** Whether a keyboard event comes from a control that takes typed text. */
export function typingIn(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLTextAreaElement
  );
}

/**
 * VIS, Tables: every column has a fixed width set by the table's design, and the columns sit side by side from the
 * table's left edge, so the table is exactly as wide as its columns and spare width lies after the last one.
 */
function Cols(props: { widths: readonly string[] }) {
  return (
    <colgroup>
      {props.widths.map((width, index) => (
        <col key={index} style={{ width }} />
      ))}
    </colgroup>
  );
}

/**
 * VIS, Tables: a table with fixed column widths. Unless `scroll` is false, because the table already sits in a
 * scrolling panel, a table narrower than its columns scrolls sideways within its own frame.
 */
export function Grid(props: {
  widths: readonly string[];
  className?: string;
  testId?: string;
  scroll?: boolean;
  children: ReactNode;
}) {
  const table = (
    <table
      className={props.className === undefined ? 'grid' : `grid ${props.className}`}
      data-testid={props.testId}
    >
      <Cols widths={props.widths} />
      {props.children}
    </table>
  );
  return props.scroll === false ? table : <div className="grid-scroll">{table}</div>;
}

/**
 * VIS, Tables: the direction of the first sort tier after its column's header label, ▲ for ascending or ▼ for
 * descending, in the header's own colour; nothing for any other column, lower tiers included. `tiers` are the column
 * tiers, without a locked tier that is no column.
 */
export function SortMark<K extends string>(props: { tiers: readonly SortTier<K>[]; column: K }) {
  const first = props.tiers[0];
  if (first === undefined || !showsSortArrow(props.tiers, props.column)) {
    return null;
  }
  return (
    <span className="sort-mark" aria-hidden="true">
      {first.desc ? '▼' : '▲'}
    </span>
  );
}

/** VIS, Tables: what stands on the control that filters a table by a column. */
export const FunnelIcon = ({ size = 14 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
    <path
      d="M2 3h12l-4.5 5.5V13l-3 1.5V8.5z"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
  </svg>
);

/** The value of `aria-sort` for a column: only the first tier is announced as the table's sort. */
export function ariaSort<K extends string>(
  tiers: readonly SortTier<K>[],
  column: K,
): 'ascending' | 'descending' | 'none' {
  const first = tiers[0];
  return first?.key === column ? (first.desc ? 'descending' : 'ascending') : 'none';
}

/**
 * VIS, Tables: a value of free text too long for its column is cut short with "…" and shown in full while the pointer
 * rests on it. One listener serves every table: entering a cell whose text is cut short gives it its full text as a
 * title.
 */
export function installTableOverflowTitles(root: Document = document): void {
  root.addEventListener('mouseover', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const cell = target.closest('.grid td, .grid tbody th');
    if (!(cell instanceof HTMLElement)) {
      return;
    }
    if (cell.scrollWidth > cell.clientWidth) {
      if (!cell.hasAttribute('title')) {
        cell.setAttribute('title', (cell.textContent ?? '').trim());
        cell.dataset['overflowTitle'] = '';
      }
    } else if (cell.dataset['overflowTitle'] !== undefined) {
      cell.removeAttribute('title');
      delete cell.dataset['overflowTitle'];
    }
  });
}
