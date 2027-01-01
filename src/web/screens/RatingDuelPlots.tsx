/**
 * CRVIEW, Charts: what the charts of the Combat rating viewer have in common: a plot with two axes, a line with an axis of
 * its own in each row of a table, a table of shares of wins, and the line below each that tells of what is pointed at.
 */
import { useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import type { Share } from '../../simulators/rating-duels/counting.ts';
import { wonColor } from '../condition-scale.ts';
import type { Scale, WonTable } from '../rating-duels/charts.ts';

/** A place on an axis, from 0 to 1, as SVG takes it. */
export const pct = (place: number): string => `${Math.round(10_000 * place) / 100}%`;

/** VIS, Colours, Shares of wins: the colour of a line by its place among all that there could be. */
export const lineColor = (slot: number | null): string =>
  slot === null ? 'var(--text)' : `var(--wins-${slot + 1})`;

/** CRVIEW, Charts: the colour of a share of wins, behind its number and weaker the closer it is to a half. */
export function wonStyle(won: number): CSSProperties {
  const color = wonColor(won);
  const strength = Math.round(6 + 44 * Math.abs(won - 0.5));
  return { color, background: `color-mix(in srgb, ${color} ${strength}%, transparent)` };
}

/** A chart with its title, and below it a line that tells of what is pointed at, whose place stays while it is empty. */
export const ChartFrame = ({
  title,
  aside,
  told,
  isHalf = false,
  testId,
  children,
}: {
  title: string;
  aside?: ReactNode;
  told: string | null;
  /** Whether it stands beside another chart. */
  isHalf?: boolean;
  testId: string;
  children: ReactNode;
}) => (
  <figure
    className={isHalf ? 'chart crv-chart crv-chart-half' : 'chart crv-chart'}
    aria-label={title}
    data-testid={testId}
  >
    <figcaption>
      <h4>{title}</h4>
      {aside}
    </figcaption>
    {children}
    <p className="chart-details secondary" data-testid={`${testId}-told`}>
      {told}
    </p>
  </figure>
);

/** The colours of the lines, each with its name. */
export const LineKeys = ({
  lines,
}: {
  lines: readonly { readonly name: string; readonly slot: number | null }[];
}) =>
  lines.length < 2 ? null : (
    <ul className="chart-legend">
      {lines.map(({ name, slot }) => (
        <li key={name}>
          <span className="chart-key crv-key" style={{ background: lineColor(slot) }} />
          {name}
        </li>
      ))}
    </ul>
  );

/* A plot with two axes */

/** Something that is drawn at a place of a plot, from 0 to 1 on both axes, and the Rating pair that it is. */
export interface Place {
  readonly x: number;
  readonly y: number;
}

/** What lies no further than this many pixels from the pointer is pointed at. */
const NEAR = 14;

function nearestTo<P extends Place>(event: MouseEvent, places: readonly P[]): P | null {
  const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
  let [nearest, least]: [P | null, number] = [null, NEAR];
  for (const place of places) {
    const away = Math.hypot(
      left + place.x * width - event.clientX,
      top + (1 - place.y) * height - event.clientY,
    );
    if (away < least) {
      [nearest, least] = [place, away];
    }
  }
  return nearest;
}

interface Axis {
  readonly name: string;
  readonly ticks: Scale['ticks'];
}

/** A plot that fills the room it has. Whoever points near one of the places, or presses there, means it. */
export function Plot<P extends Place>({
  x,
  y,
  places,
  onPointed,
  onPress,
  children,
}: {
  x: Axis;
  y: Axis;
  places: readonly P[];
  onPointed: (place: P | null) => void;
  onPress: (place: P) => void;
  children: ReactNode;
}) {
  const [isNear, setNear] = useState(false);
  return (
    <div className="crv-plot">
      <span className="chart-tick-name">{y.name}</span>
      <div className="crv-plot-box">
        <svg
          className={isNear ? 'crv-near' : undefined}
          onPointerMove={(event) => {
            const place = nearestTo(event, places);
            setNear(place !== null);
            onPointed(place);
          }}
          onPointerLeave={() => {
            setNear(false);
            onPointed(null);
          }}
          onClick={(event) => {
            const place = nearestTo(event, places);
            if (place !== null) {
              onPress(place);
            }
          }}
        >
          <rect width="100%" height="100%" fill="transparent" />
          {y.ticks.map(({ at, text }) => (
            <g key={text}>
              <line className="chart-grid" x2="100%" y1={pct(1 - at)} y2={pct(1 - at)} />
              <text className="chart-tick" x="-8" y={pct(1 - at)} dy="0.35em" textAnchor="end">
                {text}
              </text>
            </g>
          ))}
          {x.ticks.map(({ at, text }) => (
            <g key={text}>
              <line className="chart-grid" x1={pct(at)} x2={pct(at)} y2="100%" />
              <text className="chart-tick" x={pct(at)} y="100%" dy="16" textAnchor="middle">
                {text}
              </text>
            </g>
          ))}
          {children}
        </svg>
      </div>
      <span className="chart-tick-name crv-axis-x">{x.name}</span>
    </div>
  );
}

/** The line at which both win equally often: across a plot, or down a row, `at` its place on the axis. */
export const HalfLine = ({ isAcross = false, at = 0.5 }: { isAcross?: boolean; at?: number }) => (
  <line
    className="crv-half"
    {...(isAcross
      ? { x2: '100%', y1: pct(1 - at), y2: pct(1 - at) }
      : { x1: pct(at), x2: pct(at), y2: '100%' })}
  />
);

/* A line with an axis of its own in each row of a table */

export const RowAxis = ({ name, ticks }: Axis) => (
  <div className="crv-row-axis">
    <svg>
      {ticks.map(({ at, text }) => (
        <text key={text} className="chart-tick" x={pct(at)} y="11" textAnchor="middle">
          {text}
        </text>
      ))}
    </svg>
    <span className="chart-tick-name">{name}</span>
  </div>
);

export const RowPlot = ({ ticks, children }: { ticks: Scale['ticks']; children: ReactNode }) => (
  <svg className="crv-row-plot">
    {ticks.map(({ at, text }) => (
      <line key={text} className="chart-grid" x1={pct(at)} x2={pct(at)} y2="100%" />
    ))}
    {children}
  </svg>
);

/* A table of shares of wins */

/** The number of a share, without its sign, since each cell of such a table is one. */
const numberOf = ({ won }: Pick<Share, 'won'>): string => String(Math.round(100 * won));

export function WonMatrix({
  table: { rows, columns, cellOf },
  isStrong,
  chosen,
  onPointed,
  onPair,
  testId,
}: {
  table: WonTable;
  /** Whether a number stands out. */
  isStrong?: (row: string, column: string) => boolean;
  chosen: number | null;
  onPointed: (at: { readonly row: string; readonly column: string } | null) => void;
  onPair: (pair: number) => void;
  testId: string;
}) {
  return (
    <table
      className="crv-matrix"
      data-testid={testId}
      onPointerLeave={() => {
        onPointed(null);
      }}
    >
      <thead>
        <tr>
          <th />
          {columns.map(({ id, name }) => (
            <th key={id} scope="col">
              <span>{name}</span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id}>
            <th scope="row">{row.name}</th>
            {columns.map((column) => {
              const cell = cellOf(row.id, column.id);
              if (cell === undefined) {
                return <td key={column.id} />;
              }
              const { share, pair } = cell;
              const isChosen = pair !== null && pair === chosen;
              return (
                <td
                  key={column.id}
                  className={[
                    ...(isStrong?.(row.id, column.id) === true ? ['crv-strong'] : []),
                    ...(pair === null ? [] : ['crv-press']),
                    ...(isChosen ? ['crv-chosen'] : []),
                  ].join(' ')}
                  style={wonStyle(share.won)}
                  data-testid={`${testId}-${row.id}-${column.id}`}
                  onPointerEnter={() => {
                    onPointed({ row: row.id, column: column.id });
                  }}
                  onClick={() => {
                    if (pair !== null) {
                      onPair(pair);
                    }
                  }}
                >
                  {numberOf(share)}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
