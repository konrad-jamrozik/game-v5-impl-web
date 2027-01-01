/**
 * ASIM, Recordings: every kept Autopilot run in one table, in which the user finds the one that a report names or that
 * looks interesting, loads it, has it played again, or plays another Campaign like it on another seed. Unlike in the
 * tables of the game, the user sets how wide each column is.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { LEAST_WIDTH, MOST_WIDTH, within, type Choices } from '../autopilot-runs/choices.ts';
import type { KeptLaunch } from '../autopilot-runs/kept-runs.ts';
import {
  RECORDED_COLUMNS,
  filtersOf,
  foundAmong,
  noteText,
  recordedRuns,
  type Looking,
  type RecordedRun,
} from '../autopilot-runs/recorded-runs.ts';
import { several, standingText } from '../autopilot-runs/run-lines.ts';
import { shortRunId, type RunHead } from '../../simulators/runs/run.ts';
import { groupDigits } from '../format.ts';
import { Button } from '../ui.tsx';
import { ColumnHead } from './AutopilotRecordingsHead.tsx';

/** How high a line is, in pixels; `.auto-recorded` in `styles.css` has the same. */
const LINE = 28;
/** So many lines beyond the edges are drawn as well. */
const BEYOND = 12;

export function Recordings(props: {
  launches: readonly KeptLaunch[];
  /** Whether what is kept has been read. */
  read: boolean;
  looking: Looking;
  onLooking: (looking: Looking) => void;
  widths: Choices['widths'];
  onWidths: (widths: Choices['widths']) => void;
  selected: string | null;
  onSelect: (id: string) => void;
  /** Why no run can be played now; null where one can. */
  playRefused: string | null;
  /** Loads a run, and one of its Combats if a note names it. */
  onLoad: (run: RunHead, combat: number | null) => void;
  onReplay: (run: RunHead) => void;
  onAnotherSeed: (run: RunHead) => void;
  onBack: () => void;
}) {
  const { launches, looking, onLooking } = props;
  const all = useMemo(() => recordedRuns(launches), [launches]);
  const found = useMemo(() => foundAmong(all, looking), [all, looking]);
  const filters = filtersOf(looking);
  const selected = all.find(({ head }) => head.id === props.selected) ?? null;
  return (
    <section className="pane auto-recorded" aria-label="Recordings" data-testid="auto-recordings">
      <header className="auto-run-head">
        <h2>Recordings</h2>
        <span className="secondary" data-testid="auto-recorded-count">
          {found.length === all.length
            ? several(all.length, 'run')
            : `${groupDigits(found.length)} of ${several(all.length, 'run')}`}
        </span>
        <input
          className="auto-recorded-words"
          aria-label="Search"
          placeholder="Search, e.g. 91e2-151"
          data-testid="auto-recorded-words"
          value={looking.words}
          onChange={(event) => {
            onLooking({ ...looking, words: event.target.value });
          }}
        />
        {filters.length === 0 ? null : (
          <Button
            testId="auto-recorded-clear"
            tooltip={filters.map(({ column, chosen }) => `${column.name}: ${chosen.join(', ')}`).join('\n')}
            onClick={() => {
              onLooking({ ...looking, chosen: {} });
            }}
          >
            {filters.length === 1 ? 'Clear the filter' : `Clear ${filters.length} filters`}
          </Button>
        )}
        <span className="auto-run-buttons">
          <Button testId="auto-recorded-back" onClick={props.onBack}>
            Back
          </Button>
        </span>
      </header>
      <Table {...props} all={all} found={found} />
      {found.length === 0 ? (
        <p className="muted">{props.read ? 'No run is found.' : 'Reading the kept runs.'}</p>
      ) : null}
      {selected === null ? null : <Chosen {...props} recorded={selected} />}
    </section>
  );
}

/** The table. Thousands of lines would take long to draw, so only those in sight are there, and space for the others. */
function Table(props: {
  all: readonly RecordedRun[];
  found: readonly RecordedRun[];
  looking: Looking;
  onLooking: (looking: Looking) => void;
  widths: Choices['widths'];
  onWidths: (widths: Choices['widths']) => void;
  selected: string | null;
  onSelect: (id: string) => void;
  onLoad: (run: RunHead, combat: number | null) => void;
}) {
  const { found, looking } = props;
  const scrolled = useRef<HTMLDivElement>(null);
  // The column whose edge is being pulled. Its width is kept once the edge is let go.
  const [pulled, setPulled] = useState<Choices['widths']>({});
  const widths = { ...props.widths, ...pulled };
  const widthOf = ({ key, width }: (typeof RECORDED_COLUMNS)[number]): number => widths[key] ?? width;
  const keepWidth = (key: string, width: number) => {
    setPulled({});
    props.onWidths({ ...props.widths, [key]: within(width, LEAST_WIDTH, MOST_WIDTH, LEAST_WIDTH) });
  };
  const [top, setTop] = useState(0);
  // Another search or order begins at its first line.
  useEffect(() => {
    scrolled.current?.scrollTo({ top: 0 });
    setTop(0);
  }, [looking]);
  const first = Math.max(0, Math.floor(top / LINE) - BEYOND);
  const drawn = found.slice(first, first + Math.ceil(window.innerHeight / LINE) + 2 * BEYOND);
  const after = found.length - first - drawn.length;
  const space = (lines: number) =>
    lines <= 0 ? null : (
      <tr aria-hidden="true">
        <td
          className="auto-recorded-space"
          colSpan={RECORDED_COLUMNS.length}
          style={{ height: lines * LINE }}
        />
      </tr>
    );
  return (
    <div
      ref={scrolled}
      className="auto-combats"
      onScroll={({ currentTarget }) => {
        // In steps, so that it is not drawn anew for every pixel.
        setTop(Math.floor(currentTarget.scrollTop / (4 * LINE)) * 4 * LINE);
      }}
    >
      <table
        data-testid="auto-recorded"
        aria-rowcount={found.length}
        style={{ minWidth: RECORDED_COLUMNS.reduce((sum, column) => sum + widthOf(column), 0) }}
      >
        <colgroup>
          {RECORDED_COLUMNS.map((column, place) => (
            // The last one also takes what the others leave, so that none of them becomes wider than it was made.
            <col
              key={column.key}
              {...(place === RECORDED_COLUMNS.length - 1 ? {} : { style: { width: widthOf(column) } })}
            />
          ))}
        </colgroup>
        <thead>
          <tr>
            {RECORDED_COLUMNS.map((column, place) => (
              <ColumnHead
                key={column.key}
                column={column}
                runs={props.all}
                looking={looking}
                onLooking={props.onLooking}
                onWidth={(width, isSet) => {
                  if (isSet) {
                    keepWidth(column.key, width);
                  } else {
                    setPulled({ [column.key]: within(width, LEAST_WIDTH, MOST_WIDTH, LEAST_WIDTH) });
                  }
                }}
                onFit={() => {
                  const [head, cell] = ['thead tr', 'tbody .auto-row'].map(
                    (row) => scrolled.current?.querySelector(row)?.children[place],
                  );
                  if (head !== undefined && cell !== undefined) {
                    const texts = new Set(found.map((run) => column.text(run)));
                    keepWidth(column.key, Math.max(widthOfHead(head), widestIn(cell, texts)));
                  }
                }}
              />
            ))}
          </tr>
        </thead>
        <tbody>
          {space(first)}
          {drawn.map((run) => {
            const { id } = run.head;
            const isSelected = id === props.selected;
            return (
              <tr
                key={id}
                className={isSelected ? 'auto-row auto-row-selected' : 'auto-row'}
                aria-selected={isSelected}
                data-testid={`auto-recorded-${shortRunId(id)}`}
                onClick={() => {
                  props.onSelect(id);
                }}
                onDoubleClick={() => {
                  props.onLoad(run.head, null);
                }}
              >
                {RECORDED_COLUMNS.map((column) => {
                  const text = column.text(run);
                  const tone = column.tone?.(run);
                  return (
                    <td
                      key={column.key}
                      className={[
                        ...(column.isNumber === true ? ['num'] : []),
                        ...(tone === undefined ? [] : [`tone-${tone}`]),
                      ].join(' ')}
                      title={text}
                    >
                      {text}
                    </td>
                  );
                })}
              </tr>
            );
          })}
          {space(after)}
        </tbody>
      </table>
    </div>
  );
}

/** How wide a header has to be for its name, for the arrow that stands there once the lines are in its order, and its funnel. */
const widthOfHead = (head: Element): number =>
  [...head.querySelectorAll('button')].reduce((sum, { scrollWidth }) => sum + scrollWidth, 32);

/** How wide a cell has to be for the widest of some texts. Most of them stand in lines that are not drawn. */
function widestIn(cell: Element, texts: ReadonlySet<string>): number {
  const { font, letterSpacing, wordSpacing, paddingLeft, paddingRight } = getComputedStyle(cell);
  const pen = document.createElement('canvas').getContext('2d');
  if (pen === null) {
    return cell.scrollWidth;
  }
  Object.assign(pen, { font, letterSpacing, wordSpacing });
  const widest = [...texts].reduce((most, text) => Math.max(most, pen.measureText(text).width), 0);
  // One more pixel, since a text that is cut short by a part of one ends in "…" as well.
  return Math.ceil(widest + Number.parseFloat(paddingLeft) + Number.parseFloat(paddingRight)) + 1;
}

/** The run that is selected: all that was noted of it, and what can be done with it. */
function Chosen({
  recorded: { head, launch, notes },
  playRefused,
  onLoad,
  onReplay,
  onAnotherSeed,
}: {
  recorded: RecordedRun;
  playRefused: string | null;
  onLoad: (run: RunHead, combat: number | null) => void;
  onReplay: (run: RunHead) => void;
  onAnotherSeed: (run: RunHead) => void;
}) {
  return (
    <div className="auto-recorded-chosen" data-testid="auto-recorded-chosen">
      <div className="auto-run-head">
        <h2>
          Run <span className="auto-id">{shortRunId(head.id)}</span>
        </h2>
        <span>{standingText(head)}</span>
        <span className="secondary">
          Seed <code>{head.seed}</code>
        </span>
        <span className="secondary">Game build {head.gameBuild}</span>
        <span className="auto-run-buttons">
          <Button
            testId="auto-recorded-load"
            kind="primary"
            tooltip="Show the run as it was played, Turn by Turn; nothing is played again"
            onClick={() => {
              onLoad(head, null);
            }}
          >
            Load
          </Button>
          <PlayAgain
            testId="auto-recorded"
            refused={playRefused}
            onReplay={() => {
              onReplay(head);
            }}
            onAnotherSeed={() => {
              onAnotherSeed(head);
            }}
          />
        </span>
      </div>
      {launch?.why === undefined ? null : <p className="secondary">{launch.why}</p>}
      <Notes
        notes={notes}
        onCombat={(combat) => {
          onLoad(head, combat);
        }}
      />
    </div>
  );
}

/** What was noted of a run; the Combat that a note is about opens by a press. */
export function Notes({
  notes,
  onCombat,
}: {
  notes: RecordedRun['notes'];
  onCombat: (combat: number) => void;
}) {
  return notes.length === 0 ? null : (
    <ul className="auto-notes" data-testid="auto-notes">
      {notes.map((note) => {
        const { combat, text } = note;
        return (
          <li key={noteText(note)}>
            {combat === undefined ? null : (
              <>
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    onCombat(combat);
                  }}
                >
                  Combat {combat}
                </button>{' '}
              </>
            )}
            {text}
          </li>
        );
      })}
    </ul>
  );
}

/** ASIM, Replay: the two ways to play a run once more, on its own seed and on another one. */
export const PlayAgain = ({
  testId,
  refused,
  onReplay,
  onAnotherSeed,
}: {
  testId: string;
  refused: string | null;
  onReplay: () => void;
  onAnotherSeed: () => void;
}) => (
  <>
    <Button
      testId={`${testId}-replay`}
      tooltip="Play the run again from its seed, and compare each Turn and each Combat with what they were"
      disabledReason={refused}
      onClick={onReplay}
    >
      Replay
    </Button>
    <Button
      testId={`${testId}-another-seed`}
      tooltip="Play one more run with the same values, the same Combat mode, and as many Turns, on another Campaign seed. For many at once, press Copy to Launch in the run"
      disabledReason={refused}
      onClick={onAnotherSeed}
    >
      Another seed
    </Button>
  </>
);
