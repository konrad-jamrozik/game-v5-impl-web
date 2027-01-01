/**
 * ASIM, Recordings: the header of a column. Its name puts the lines in order, its funnel opens the list of what stands in
 * the column, of which the user keeps what they choose, and its right edge sets how wide the column is.
 */
import { useMemo, useRef, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  choicesIn,
  type Looking,
  type RecordedColumn,
  type RecordedRun,
} from '../autopilot-runs/recorded-runs.ts';
import { groupDigits } from '../format.ts';
import { FunnelIcon } from '../ui.tsx';
import { useDropdown } from './use-dropdown.ts';

export function ColumnHead(props: {
  column: RecordedColumn;
  /** All kept runs, of which its filter offers what the others leave. */
  runs: readonly RecordedRun[];
  looking: Looking;
  onLooking: (looking: Looking) => void;
  /** Shows the column as wide as its edge was pulled; once it is let go, `isSet`. */
  onWidth: (width: number, isSet: boolean) => void;
  /** Makes the column as wide as its widest value. */
  onFit: () => void;
}) {
  const { column, looking, onLooking } = props;
  const { key, name, help, isNumber } = column;
  const isBy = looking.by === key;
  return (
    <th
      className={isNumber === true ? 'num' : undefined}
      aria-sort={isBy ? (looking.down ? 'descending' : 'ascending') : 'none'}
    >
      <div className="auto-recorded-head">
        <button
          type="button"
          className="auto-recorded-by"
          title={help}
          data-testid={`auto-recorded-by-${key}`}
          onClick={() => {
            onLooking({ ...looking, by: key, down: isBy ? !looking.down : false });
          }}
        >
          {name}
          {isBy ? (looking.down ? ' ▼' : ' ▲') : ''}
        </button>
        <ColumnFilter column={column} runs={props.runs} looking={looking} onLooking={onLooking} />
      </div>
      <Edge onWidth={props.onWidth} onFit={props.onFit} testId={`auto-recorded-edge-${key}`} />
    </th>
  );
}

/** The funnel of a column and its list, which stays open so that several values can be chosen. */
function ColumnFilter({
  column,
  runs,
  looking,
  onLooking,
}: {
  column: RecordedColumn;
  runs: readonly RecordedRun[];
  looking: Looking;
  onLooking: (looking: Looking) => void;
}) {
  const { open, root, list, placement, toggle } = useDropdown();
  const chosen = looking.chosen[column.key] ?? [];
  const choices = useMemo(
    () => (open ? choicesIn(column, runs, looking) : []),
    [open, column, runs, looking],
  );
  const choose = (next: readonly string[]) => {
    onLooking({ ...looking, chosen: { ...looking.chosen, [column.key]: next } });
  };
  const name = `Filter by ${column.name}`;
  return (
    <span ref={root}>
      <button
        type="button"
        className={chosen.length > 0 ? 'auto-filter auto-filter-on' : 'auto-filter'}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={name}
        title={chosen.length > 0 ? `${name}: ${chosen.join(', ')}` : name}
        data-testid={`auto-recorded-filter-${column.key}`}
        onClick={({ currentTarget }) => {
          toggle(currentTarget);
        }}
      >
        <FunnelIcon size={12} />
      </button>
      {open
        ? createPortal(
            <span
              ref={list}
              className="auto-filter-list"
              style={placement}
              role="dialog"
              aria-label={name}
              data-testid="auto-recorded-choices"
            >
              <label className="auto-filter-all">
                <input
                  type="checkbox"
                  checked={chosen.length === 0}
                  onChange={() => {
                    choose([]);
                  }}
                />
                All
              </label>
              {choices.map(({ text, runs: count }) => (
                <label key={text}>
                  <input
                    type="checkbox"
                    checked={chosen.includes(text)}
                    onChange={({ target }) => {
                      choose(target.checked ? [...chosen, text] : chosen.filter((each) => each !== text));
                    }}
                  />
                  <span>{text}</span>
                  <span className="figure secondary">{groupDigits(count)}</span>
                </label>
              ))}
            </span>,
            document.body,
          )
        : null}
    </span>
  );
}

/** The right edge of a column, which the user pulls to where it should be. */
function Edge(props: {
  onWidth: (width: number, isSet: boolean) => void;
  onFit: () => void;
  testId: string;
}) {
  const pulled = useRef<{ readonly from: number; readonly width: number; isMoved: boolean } | null>(null);
  const widthAt = ({ clientX }: PointerEvent): number =>
    pulled.current === null ? 0 : pulled.current.width + clientX - pulled.current.from;
  return (
    <span
      className="auto-recorded-edge"
      title="Pull to set the width, or double-click for that of the widest value"
      data-testid={props.testId}
      onPointerDown={(event) => {
        // So that no text is selected on the way.
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        const width = event.currentTarget.parentElement?.offsetWidth ?? 0;
        pulled.current = { from: event.clientX, width, isMoved: false };
      }}
      onPointerMove={(event) => {
        if (pulled.current !== null) {
          pulled.current.isMoved ||= event.clientX !== pulled.current.from;
          if (pulled.current.isMoved) {
            props.onWidth(widthAt(event), false);
          }
        }
      }}
      onPointerUp={(event) => {
        if (pulled.current?.isMoved === true) {
          props.onWidth(widthAt(event), true);
        }
        pulled.current = null;
      }}
      onDoubleClick={props.onFit}
    />
  );
}
