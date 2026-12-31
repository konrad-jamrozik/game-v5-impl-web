/**
 * ASIM, Summary of a Launch: what the runs of a Launch came to, all together, and beside it what those of another one
 * did. What the tables and the charts hold is worked out by `summary-lines.ts`; a run or a Combat that one of them
 * names opens when it is pressed.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { basisOfRuns, type ResultBasis } from '../../simulators/result-basis.ts';
import type { Named } from '../../simulators/runs/addresses.ts';
import { playedWith, shortRunId, type LaunchHead } from '../../simulators/runs/run.ts';
import { digestOf, type RunDigest } from '../../simulators/runs/summary.ts';
import { isRead } from '../autopilot-runs/kept-launch.ts';
import { keptRun, type KeptLaunch } from '../autopilot-runs/kept-runs.ts';
import type { Launch } from '../autopilot-runs/launching.ts';
import { several } from '../autopilot-runs/run-lines.ts';
import {
  GAP_KEY,
  chartKey,
  gapMark,
  leftOutText,
  summaryTables,
  timeCharts,
  type Side,
  type SummaryCell,
  type SummaryTable,
} from '../autopilot-runs/summary-lines.ts';
import { groupDigits } from '../format.ts';
import { useCalm } from '../calm.ts';
import { ChartGrid } from './AutopilotCharts.tsx';
import { SeriesChart } from './SeriesChart.tsx';

/** The same list as before where it holds the same, so that nothing is worked out anew for it. */
function useSame<T>(list: readonly T[]): readonly T[] {
  const held = useRef(list);
  const { current } = held;
  if (current.length !== list.length || current.some((each, place) => each !== list[place])) {
    held.current = list;
  }
  return held.current;
}

/** What has been read of the runs of a kept launch: `digests` once all of them were. */
interface Reading {
  readonly launch: string;
  readonly read: number;
  readonly digests: readonly RunDigest[] | null;
}

/** How often it shows how many runs were read, in milliseconds. */
const SHOWN_EVERY = 200;

/** The digests of the runs of a kept launch, which are read one after the other, so that no run has to be held whole. */
function useDigests(launch: KeptLaunch | null): Reading | null {
  const [reading, setReading] = useState<Reading | null>(null);
  const latest = useRef(launch);
  latest.current = launch;
  const [id, count] = [launch?.id ?? null, launch?.runs.length ?? 0];
  useEffect(() => {
    let goesOn = id !== null;
    void (async () => {
      const digests: RunDigest[] = [];
      let shownAt = -Infinity;
      for (const { id: run } of latest.current?.runs ?? []) {
        if (goesOn && id !== null && performance.now() - shownAt > SHOWN_EVERY) {
          shownAt = performance.now();
          setReading({ launch: id, read: digests.length, digests: null });
        }
        const held = await keptRun(run);
        if (!goesOn) {
          return;
        }
        if (held !== null) {
          digests.push(digestOf(held));
        }
      }
      if (goesOn && id !== null) {
        setReading({ launch: id, read: digests.length, digests });
      }
    })();
    return () => {
      goesOn = false;
    };
  }, [id, count]);
  return reading?.launch === id ? reading : null;
}

const NOTHING_BESIDE = '';

/** ASIM, Summary of a Launch: the kept launch beside which the shown one is laid. */
export function BesideChoice(props: {
  /** The launches that it can be laid beside, the newest first. */
  launches: readonly KeptLaunch[];
  beside: string | null;
  onBeside: (launch: string | null) => void;
}) {
  return (
    <label className="auto-beside" title={`Another launch beside this one. ${GAP_KEY}`}>
      Beside
      <select
        data-testid="auto-beside"
        value={props.beside ?? NOTHING_BESIDE}
        onChange={(event) => {
          const { value } = event.target;
          props.onBeside(value === NOTHING_BESIDE ? null : value);
        }}
      >
        <option value={NOTHING_BESIDE}>Nothing</option>
        {props.launches.map(({ id, head, runs }) => (
          <option key={id} value={id}>
            {[
              shortRunId(id),
              several(runs.length, 'run'),
              ...(head?.variant === undefined ? [] : [head.variant.name]),
              ...(head?.why === undefined ? [] : [head.why]),
            ].join(' · ')}
          </option>
        ))}
      </select>
    </label>
  );
}

function CellContent({ cell, onNamed }: { cell: SummaryCell; onNamed: (named: Named) => void }) {
  const { text, gap, names } = cell;
  const content =
    gap === undefined ? (
      text
    ) : (
      <>
        {text}{' '}
        <span className="auto-gap" title={GAP_KEY}>
          {gapMark(gap)}
        </span>
      </>
    );
  return names === undefined ? (
    content
  ) : (
    <button
      type="button"
      className="link"
      onClick={() => {
        onNamed(names);
      }}
    >
      {content}
    </button>
  );
}

/** The launches above the columns that each of them has, with how many columns it spans; nobody is named for the others. */
function sidesAbove(
  columns: SummaryTable['columns'],
): readonly { readonly name: string; readonly span: number }[] {
  const above: { name: string; span: number }[] = [];
  for (const { side = '' } of columns) {
    const last = above.at(-1);
    if (last !== undefined && last.name === side) {
      last.span += 1;
    } else {
      above.push({ name: side, span: 1 });
    }
  }
  return above;
}

function Table({ table, onNamed }: { table: SummaryTable; onNamed: (named: Named) => void }) {
  const { id, title, help, columns, rows } = table;
  const above = sidesAbove(columns);
  return (
    <section aria-label={title}>
      <h3 className="label" title={help}>
        {title}
      </h3>
      <table data-testid={`auto-summary-${id}`}>
        <thead>
          {above.length < 2 ? null : (
            <tr>
              {above.map(({ name, span }, place) => (
                <th key={place} colSpan={span} className="auto-side">
                  {name}
                </th>
              ))}
            </tr>
          )}
          <tr>
            {columns.map((column, place) => (
              <th
                key={place}
                className={[
                  ...(column.words === true ? [] : ['num']),
                  ...(column.isLaunch === true ? ['auto-side'] : []),
                ].join(' ')}
                title={column.help}
              >
                {column.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, row) => (
            <tr key={row}>
              {cells.map((cell, place) => (
                <td
                  key={place}
                  className={[
                    ...(columns[place]?.words === true ? [] : ['num']),
                    ...(cell.tone === undefined ? [] : [`tone-${cell.tone}`]),
                  ].join(' ')}
                >
                  <CellContent cell={cell} onNamed={onNamed} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** On what the values of the runs of a launch rest that are counted; none where only its runs are kept. */
function basisOf(head: LaunchHead | null, digests: readonly RunDigest[]): readonly ResultBasis[] {
  const counted = digests.filter(({ leftOut }) => leftOut === null);
  return head === null
    ? []
    : [
        basisOfRuns({
          id: head.id,
          played: playedWith(head),
          gameBuild: head.gameBuild,
          runs: several(counted.length, 'Campaign'),
          combats: several(
            counted.reduce((sum, { combats }) => sum + combats.length, 0),
            'Combat',
          ),
          leastOddsPct: counted[0]?.leastOddsPct || undefined,
        }),
      ];
}

/** How often the summary of runs that still go on is worked out anew, in milliseconds. */
const CALM = 2_000;

export function LaunchSummary(props: {
  launch: Launch;
  /** The kept launch beside it, or null. */
  beside: KeptLaunch | null;
  onNamed: (named: Named) => void;
}) {
  const { launch, beside } = props;
  const { id } = launch.head;
  const unread = launch.runs.filter((run) => !isRead(run)).length;
  const own = useCalm(
    useSame(
      launch.runs.flatMap((run) =>
        run.head === null || !isRead(run) ? [] : [digestOf({ head: run.head, body: run.body })],
      ),
    ),
    `${id}/${unread === 0}`,
    CALM,
  );
  const other = useDigests(beside);
  const digestsBeside = other?.digests ?? null;
  const [besideId, isReady] = [
    beside?.id ?? null,
    unread === 0 && (beside === null || digestsBeside !== null),
  ];
  const shown = useMemo(() => {
    if (!isReady) {
      return null;
    }
    // The other one comes first, so that the marks say how this one lies apart from it.
    const sides: readonly Side[] = [
      ...(besideId === null || digestsBeside === null
        ? []
        : [{ name: shortRunId(besideId), digests: digestsBeside }]),
      { name: shortRunId(id), digests: own },
    ];
    return {
      sides,
      tables: summaryTables(sides),
      charts: timeCharts(sides),
      leftOut: sides.flatMap((side) => {
        const text = leftOutText(side);
        return text === null ? [] : [`${side.name}: ${text}`];
      }),
    };
  }, [id, own, besideId, digestsBeside, isReady]);
  if (shown === null) {
    const [read, all] =
      unread > 0
        ? [launch.runs.length - unread, launch.runs.length]
        : [other?.read ?? 0, beside?.runs.length ?? 0];
    return (
      <p className="muted" data-testid="auto-summary-reading">
        Reading the runs: {groupDigits(read)} of {groupDigits(all)}
      </p>
    );
  }
  if (own.length === 0) {
    return <p className="muted">No run is over yet.</p>;
  }
  return (
    <div className="auto-summary" data-testid="auto-summary">
      {shown.leftOut.map((text) => (
        <p key={text} className="tone-warning">
          {text}
        </p>
      ))}
      {shown.tables.map((table) =>
        table.id === 'time' ? (
          <section key={table.id} className="auto-time" aria-label={table.title}>
            <h3 className="label" title={`${table.help}, drawn paler`}>
              {table.title}
              <span className="auto-key">
                {chartKey(shown.sides).map(({ name, color }) => (
                  <span key={name}>
                    <i style={{ background: color }} />
                    {name}
                  </span>
                ))}
              </span>
            </h3>
            <ChartGrid
              testId="auto-time"
              className="auto-time-charts"
              bases={[...basisOf(beside?.head ?? null, digestsBeside ?? []), ...basisOf(launch.head, own)]}
            >
              {shown.charts.map((chart) => (
                <SeriesChart key={chart.key} chart={chart} fitted allTurns />
              ))}
            </ChartGrid>
          </section>
        ) : (
          <Table key={table.id} table={table} onNamed={props.onNamed} />
        ),
      )}
    </div>
  );
}
