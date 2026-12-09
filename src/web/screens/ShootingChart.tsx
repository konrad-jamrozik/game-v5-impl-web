/**
 * SSIM, Charts: a chart of the Charts tab of the Shooting simulator, in SVG and styled under VIS, Charts, with Ticks or
 * Tiles on the horizontal axis in place of Turns: one line per series, each in its series colour, or one line in Text
 * colour where it has one series; dots at given points; dashed lines at given places of the horizontal axis; and a
 * legend whose entries hide and show a series. While the pointer rests on the chart, the line below it reads each
 * series' value there; the line keeps its height meanwhile.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChartDot } from './SeriesChart.tsx';

/** One series: its values at each place of the horizontal axis, from its first on; null where it has none. */
export interface ChartSeries {
  readonly key: string;
  readonly name: string;
  readonly color: string;
  readonly values: readonly (number | null)[];
}

/** The size the chart is drawn at until its plot is measured, and its height where nothing else sets one. */
const DRAWN_WIDTH = 380;
const DRAWN_HEIGHT = 170;
const PAD = { left: 56, right: 10, top: 10, bottom: 22 };

/** The smallest round number at or above `value`, so that the top label reads cleanly. */
function roundUp(value: number): number {
  if (value <= 0) {
    return 1;
  }
  const power = 10 ** Math.floor(Math.log10(value));
  const factor = [1, 2, 2.5, 5, 10].find((step) => step * power >= value) ?? 10;
  return factor * power;
}

export function ShootingChart(props: {
  title: string;
  testId: string;
  /** The first and the last place of the horizontal axis, and its unit, e.g. "Ticks". */
  from: number;
  to: number;
  unit: string;
  series: readonly ChartSeries[];
  /** The points marked by a dot, each of a series, which hides with it. */
  dots?: readonly { readonly key: string; readonly x: number; readonly y: number }[];
  /** The places of the horizontal axis marked by a dashed line. */
  markers?: readonly number[];
  /** The top of the vertical axis; by default the round number at or above the greatest value shown. */
  top?: number;
  /** How a value is written, e.g. "1.27°". */
  valueText: (value: number) => string;
  /** The series the legend hides; with `onToggle`, the legend shows each entry as a button that hides and shows it. */
  hidden?: ReadonlySet<string>;
  onToggle?: (key: string) => void;
  /** What stands under the chart, e.g. what a chart reads out of its series. */
  children?: ReactNode;
}) {
  const [hover, setHover] = useState<number | null>(null);
  // The plot is drawn at the size it has on the screen, one unit to a pixel, so that it fills its cell, its text keeps
  // its size, and the line under the pointer stands where the pointer is.
  const plot = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: DRAWN_WIDTH, height: DRAWN_HEIGHT });
  useEffect(() => {
    const element = plot.current;
    if (element === null || typeof ResizeObserver === 'undefined') {
      return undefined;
    }
    const observer = new ResizeObserver(() => {
      const width = Math.round(element.clientWidth);
      const height = Math.round(element.clientHeight);
      setSize((was) =>
        width > 0 && height > 0 && (width !== was.width || height !== was.height) ? { width, height } : was,
      );
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);
  const WIDTH = size.width;
  const HEIGHT = size.height;
  const hidden = props.hidden ?? new Set<string>();
  const shown = props.series.filter((series) => !hidden.has(series.key));
  const single = props.series.length === 1;
  const values = shown.flatMap((series) => series.values.filter((value): value is number => value !== null));
  const top = props.top ?? roundUp(Math.max(0, ...values));
  const span = Math.max(1, props.to - props.from);
  const x = (at: number) => PAD.left + ((at - props.from) / span) * (WIDTH - PAD.left - PAD.right);
  const y = (value: number) =>
    PAD.top + ((top - Math.min(top, value)) / top) * (HEIGHT - PAD.top - PAD.bottom);
  const lineOf = (series: ChartSeries): string => {
    let path = '';
    let drawing = false;
    series.values.forEach((value, place) => {
      if (value === null) {
        drawing = false;
        return;
      }
      path += `${drawing ? 'L' : 'M'}${x(props.from + place).toFixed(1)},${y(value).toFixed(1)} `;
      drawing = true;
    });
    return path.trim();
  };
  const readout =
    hover === null
      ? ' '
      : `${hover} ${props.unit}: ${shown
          .map((series) => {
            const value = series.values[hover - props.from];
            return `${single ? '' : `${series.name} `}${value === null || value === undefined ? '–' : props.valueText(value)}`;
          })
          .join(' · ')}`;

  return (
    <figure className="chart ssim-chart" data-testid={props.testId}>
      <figcaption>
        <h4>{props.title}</h4>
      </figcaption>
      {single ? null : (
        <ul className="chart-legend ssim-legend">
          {props.series.map((series) => {
            const off = hidden.has(series.key);
            const key = <span className="chart-key chart-key-line" style={{ background: series.color }} />;
            return (
              <li key={series.key} className={off ? 'ssim-legend-off' : undefined}>
                {props.onToggle === undefined ? (
                  <>
                    {key}
                    {series.name}
                  </>
                ) : (
                  <button
                    type="button"
                    aria-pressed={!off}
                    data-sound="select"
                    data-testid={`${props.testId}-legend-${series.key}`}
                    onClick={() => {
                      props.onToggle?.(series.key);
                    }}
                  >
                    {key}
                    {series.name}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <div className="chart-plot ssim-chart-plot" ref={plot}>
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          height={HEIGHT}
          role="img"
          aria-label={`${props.title}, ${props.from} to ${props.to} ${props.unit}`}
          onMouseLeave={() => {
            setHover(null);
          }}
          onMouseMove={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            const at = ((event.clientX - box.left) / box.width) * WIDTH;
            const place = Math.round(props.from + ((at - PAD.left) / (WIDTH - PAD.left - PAD.right)) * span);
            setHover(Math.min(props.to, Math.max(props.from, place)));
          }}
        >
          <line className="chart-grid" x1={PAD.left} x2={WIDTH - PAD.right} y1={y(top)} y2={y(top)} />
          <line className="chart-base" x1={PAD.left} x2={WIDTH - PAD.right} y1={y(0)} y2={y(0)} />
          <text className="chart-tick" x={PAD.left - 6} y={y(top) + 4} textAnchor="end">
            {props.valueText(top)}
          </text>
          <text className="chart-tick" x={PAD.left - 6} y={y(0) + 4} textAnchor="end">
            0
          </text>
          <text className="chart-tick" x={PAD.left} y={HEIGHT - 6} textAnchor="start">
            {props.from}
          </text>
          <text className="chart-tick" x={WIDTH - PAD.right} y={HEIGHT - 6} textAnchor="end">
            {props.to} {props.unit}
          </text>
          {(props.markers ?? []).map((marker, index) => (
            <line
              key={`m${index}`}
              className="ssim-chart-marker"
              x1={x(marker)}
              x2={x(marker)}
              y1={PAD.top}
              y2={HEIGHT - PAD.bottom}
            />
          ))}
          {hover === null ? null : (
            <line className="chart-cross" x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={HEIGHT - PAD.bottom} />
          )}
          {shown.map((series) => (
            <path
              key={series.key}
              className={single ? 'chart-line' : 'chart-series-line'}
              d={lineOf(series)}
              style={single ? undefined : { stroke: series.color }}
            />
          ))}
          {(props.dots ?? [])
            .filter((dot) => !hidden.has(dot.key))
            .map((dot, index) => (
              <ChartDot
                key={`d${index}`}
                className={single ? 'chart-dot' : 'chart-point'}
                x={x(dot.x)}
                y={y(dot.y)}
                {...(single
                  ? {}
                  : { color: props.series.find((series) => series.key === dot.key)?.color ?? '' })}
              />
            ))}
        </svg>
      </div>
      <p className="chart-details small muted" data-testid={`${props.testId}-readout`}>
        {readout}
      </p>
      {props.children}
    </figure>
  );
}
