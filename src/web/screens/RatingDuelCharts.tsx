/**
 * CRVIEW, Charts: the charts of the Combat rating viewer, each of which answers one question about the fights that are not
 * left out. Pressing a dot or a number chooses the Rating pair that it is.
 */
import { useMemo, useState } from 'react';
import { attributesChecked, type JudgedBy } from '../../simulators/rating-duels/comparing.ts';
import type { SeenFight, SeenMeeting, Share } from '../../simulators/rating-duels/counting.ts';
import { dimensionsOf, type Dimension } from '../../simulators/rating-duels/dimensions.ts';
import { duelText } from '../../simulators/rating-duels/grounds.ts';
import type { ItemKind } from '../../simulators/rating-duels/rating-duel-run.ts';
import type { RatingPair } from '../../simulators/rating-duels/rating-pairs.ts';
import { worthOfDifferences, type DifferenceWorth } from '../../simulators/rating-duels/worth.ts';
import { several, shareText } from '../autopilot-runs/run-lines.ts';
import { wonColor } from '../condition-scale.ts';
import { groupDigits } from '../format.ts';
import {
  WON_TICKS,
  attributesWorth,
  eachAgainstEach,
  moreScale,
  ratioScale,
  ratioText,
  stripsOf,
  whereGood,
  wonScale,
  wonTable,
  worthLines,
  type AttributeWorth,
  type PairDot,
  type StripDot,
} from '../rating-duels/charts.ts';
import {
  AXES,
  againstLegend,
  differencesLegend,
  helpsLegend,
  twoLevelsLegend,
  whereGoodLegend,
  wholeRunLegend,
  worthLegend,
  type LegendOf,
} from '../rating-duels/legends.ts';
import {
  JUDGED_NAMES,
  differenceText,
  luckText,
  moreText,
  pairText,
  timesText,
  wonText,
} from '../rating-duels/lines.ts';
import type { AskedOf } from '../rating-duels/options.ts';
import { DetailedLegend } from './DetailedLegend.tsx';
import {
  ChartFrame,
  HalfLine,
  LineKeys,
  Plot,
  RowAxis,
  RowPlot,
  WonMatrix,
  lineColor,
  pct,
  type Place,
} from './RatingDuelPlots.tsx';

/** What every chart of a kind of things is drawn from. */
export interface ChartsOf {
  readonly asked: AskedOf;
  /** The fights that are not left out, as seen from the one whose wins are counted. */
  readonly fights: readonly SeenFight[];
  /** The same as seen from each of the two, one after the other. */
  readonly each: readonly SeenFight[];
  /** All Rating pairs of the kind. */
  readonly pairs: readonly RatingPair[];
  readonly judged: JudgedBy;
  readonly chosen: number | null;
  /** The Rating pairs of the row of the table that is pointed at; null for none. */
  readonly marked: ReadonlySet<number> | null;
  readonly onPair: (pair: number) => void;
  readonly legend: LegendOf;
}

const fightsText = ({ fought }: Share): string => several(fought, 'fight');
const middleLuck = (shares: readonly Share[]): number =>
  shares.reduce((sum, { luck }) => sum + luck, 0) / Math.max(1, shares.length);

/* A dot */

/** VIS, Charts: a dot with a ring in the colour of the ground, so that two that overlap are told apart. */
const Dot = ({
  x,
  y,
  color,
  isChosen = false,
  isPointed = false,
  isDim = false,
}: Place & { color: string; isChosen?: boolean; isPointed?: boolean; isDim?: boolean }) => (
  <circle
    className={[
      'crv-dot',
      ...(isChosen ? ['crv-dot-chosen'] : []),
      ...(isPointed ? ['crv-dot-pointed'] : []),
      ...(isDim ? ['crv-dot-dim'] : []),
    ].join(' ')}
    cx={pct(x)}
    cy={pct(1 - y)}
    r={isChosen || isPointed ? 6 : 4}
    style={{ fill: color }}
  />
);

/* What a higher Combat rating is worth */

/** Of more lines than these the dots would no longer be told apart by their colours. */
const MOST_WITH_DOTS = 3;
/** The colour of dots that do not belong to one of several lines, so that the lines stand out from them. */
const DOTS_OF_ALL = 'var(--text-muted)';

interface WorthPlace extends Place {
  readonly dot: PairDot;
  readonly name: string;
  readonly color: string;
}

export function WorthChart({ asked, fights, judged, chosen, marked, onPair, legend }: ChartsOf) {
  const title = 'What a higher Combat rating is worth';
  const lines = useMemo(() => worthLines(fights, asked.lines), [fights, asked.lines]);
  const places = useMemo((): {
    readonly scale: ReturnType<typeof ratioScale>;
    readonly all: readonly WorthPlace[];
  } => {
    const withDots = lines.length <= MOST_WITH_DOTS ? lines : worthLines(fights, null);
    const scale = ratioScale(withDots.flatMap(({ dots }) => dots.map(({ ratio }) => ratio)));
    return {
      scale,
      all: withDots.flatMap(({ dots, name, slot }) =>
        dots.map((dot) => ({
          x: scale.at(dot.ratio),
          y: dot.share.won,
          dot,
          name,
          color: lines.length === 1 || lines.length > MOST_WITH_DOTS ? DOTS_OF_ALL : lineColor(slot),
        })),
      ),
    };
  }, [fights, lines]);
  const { scale, all } = places;
  const [pointed, setPointed] = useState<WorthPlace | null>(null);
  const shown = pointed !== null && all.includes(pointed) ? pointed : null;
  const isMarked = ({ dot }: WorthPlace): boolean => marked === null || marked.has(dot.of.pair.n);
  // What is chosen or pointed at lies above the others.
  const rank = (place: WorthPlace): number => (place === shown ? 2 : place.dot.of.pair.n === chosen ? 1 : 0);
  return (
    <>
      <ChartFrame
        title={title}
        testId="crv-worth"
        told={
          shown === null
            ? null
            : [
                `${pairText(shown.dot.of.pair, shown.dot.of.one, judged.gdrs)}: ${ratioText(shown.dot.ratio)}`,
                `wins ${wonText(shown.dot.share)} of ${fightsText(shown.dot.share)}`,
                ...(shown.name === '' ? [] : [shown.name]),
              ].join(' · ')
        }
      >
        <LineKeys lines={lines} />
        <Plot
          x={{ name: AXES.ratio, ticks: scale.ticks }}
          y={{ name: AXES.won, ticks: WON_TICKS }}
          places={all}
          onPointed={setPointed}
          onPress={({ dot }) => {
            onPair(dot.of.pair.n);
          }}
        >
          <HalfLine isAcross />
          {[...all]
            .sort((a, b) => rank(a) - rank(b))
            .map((place) => (
              <Dot
                key={`${place.name} ${place.dot.of.pair.n} ${place.dot.of.one}`}
                {...place}
                isChosen={place.dot.of.pair.n === chosen}
                isPointed={place === shown}
                isDim={!isMarked(place)}
              />
            ))}
          {lines.map(({ name, slot, points }) =>
            points.slice(1).map((point, at) => {
              const before = points[at] as (typeof points)[number];
              return (
                <line
                  key={`${name} ${at}`}
                  className="crv-line"
                  style={{ stroke: lineColor(slot) }}
                  x1={pct(scale.at(before.ratio))}
                  x2={pct(scale.at(point.ratio))}
                  y1={pct(1 - before.won)}
                  y2={pct(1 - point.won)}
                />
              );
            }),
          )}
        </Plot>
      </ChartFrame>
      <DetailedLegend
        of={title}
        rows={worthLegend(legend, middleLuck(all.map(({ dot }) => dot.share)))}
        testId="crv-worth-legend"
      />
    </>
  );
}

/* Each against each, and where each Attribute helps */

export function AgainstChart({
  kind,
  each,
  pairs,
  judged,
  chosen,
  onPair,
  legend,
}: ChartsOf & { kind: ItemKind }) {
  const title = 'Each against each';
  const table = useMemo(() => eachAgainstEach(each, pairs, kind, judged), [each, pairs, kind, judged]);
  const [at, setAt] = useState<{ readonly row: string; readonly column: string } | null>(null);
  const cell = at === null ? undefined : table.cellOf(at.row, at.column);
  const nameIn = (all: typeof table.rows, id: string | undefined): string =>
    all.find((every) => every.id === id)?.name ?? '';
  return (
    <>
      <ChartFrame
        title={title}
        isHalf
        testId="crv-against"
        told={
          cell === undefined
            ? null
            : `${nameIn(table.rows, at?.row)} against ${nameIn(table.columns, at?.column)}: wins ${wonText(cell.share)} of ${fightsText(cell.share)}`
        }
      >
        <WonMatrix
          table={table}
          chosen={chosen}
          onPointed={setAt}
          onPair={onPair}
          testId="crv-against-table"
        />
      </ChartFrame>
      <DetailedLegend of={title} rows={againstLegend(legend)} testId="crv-against-legend" />
    </>
  );
}

/** What an Attribute and a Rating duel are in a fight, in the order in which a table shows them. */
function toldApartBy(judged: JudgedBy, id: 'attribute' | 'duel'): Dimension {
  const dimension = dimensionsOf('attributes', judged.gdrs).find((each) => each.id === id);
  if (dimension === undefined) {
    throw new Error(`The Attributes are not told apart by ${id}.`);
  }
  return dimension;
}

export function HelpsChart({ fights, pairs, judged, chosen, onPair, legend }: ChartsOf) {
  const title = 'Where each Attribute helps';
  const table = useMemo(
    () => wonTable(fights, toldApartBy(judged, 'attribute'), toldApartBy(judged, 'duel')),
    [fights, judged],
  );
  const helps = useMemo(
    () =>
      new Set(
        attributesChecked(pairs).flatMap(({ attribute, helpsIn }) =>
          helpsIn.map((duel) => `${attribute} ${duel}`),
        ),
      ),
    [pairs],
  );
  const [at, setAt] = useState<{ readonly row: string; readonly column: string } | null>(null);
  const cell = at === null ? undefined : table.cellOf(at.row, at.column);
  return (
    <>
      <ChartFrame
        title={title}
        testId="crv-helps"
        told={
          at === null || cell === undefined
            ? null
            : `Two levels more ${table.rows.find(({ id }) => id === at.row)?.name ?? ''} · ${duelText(at.column)}: wins ${wonText(cell.share)} of ${fightsText(cell.share)}`
        }
      >
        <WonMatrix
          table={table}
          isStrong={(row, column) => helps.has(`${row} ${column}`)}
          chosen={chosen}
          onPointed={setAt}
          onPair={onPair}
          testId="crv-helps-table"
        />
      </ChartFrame>
      <DetailedLegend of={title} rows={helpsLegend(legend)} testId="crv-helps-legend" />
    </>
  );
}

/* Where each one is good */

/** The dots of a row stand a little below each other, so that none hides another with the same share. */
const DOTS_APART = 0.14;

export function WhereGoodChart({ kind, asked, each, pairs, judged, legend }: ChartsOf & { kind: ItemKind }) {
  const title = 'Where each one is good';
  const rows = useMemo(
    () => whereGood(each, pairs, kind, asked.lines, judged),
    [each, pairs, kind, asked.lines, judged],
  );
  const [pointed, setPointed] = useState<string | null>(null);
  const own = rows.find(({ id }) => id === pointed);
  const keys = [...new Map(rows.flatMap(({ dots }) => dots).map((dot) => [dot.slot, dot])).values()].sort(
    (a, b) => (a.slot ?? 0) - (b.slot ?? 0),
  );
  return (
    <>
      <ChartFrame
        title={title}
        isHalf
        testId="crv-where"
        told={
          own === undefined
            ? null
            : `${own.name} · ${own.dots.map(({ name, share }) => `${name}: ${wonText(share)}`).join(' · ')}`
        }
      >
        <LineKeys lines={keys} />
        <table
          className="crv-rows"
          data-testid="crv-where-table"
          onPointerLeave={() => {
            setPointed(null);
          }}
        >
          <thead>
            <tr>
              <th />
              <th scope="col">Combat rating</th>
              <th scope="col">Price</th>
              <th className="crv-rows-plot" />
            </tr>
          </thead>
          <tbody>
            {rows.map(({ id, name, rating, price, dots }) => {
              const shares = dots.map(({ share }) => share.won);
              return (
                <tr
                  key={id}
                  onPointerEnter={() => {
                    setPointed(id);
                  }}
                >
                  <th scope="row">{name}</th>
                  <td>{groupDigits(Math.round(rating))}</td>
                  <td>{price === undefined ? '–' : groupDigits(price)}</td>
                  <td className="crv-rows-plot">
                    <RowPlot ticks={WON_TICKS}>
                      <HalfLine />
                      <line
                        className="crv-joins"
                        x1={pct(Math.min(...shares))}
                        x2={pct(Math.max(...shares))}
                        y1="50%"
                        y2="50%"
                      />
                      {dots.map((dot, at) => (
                        <Dot
                          key={dot.name}
                          x={dot.share.won}
                          y={0.5 - DOTS_APART * (at - (dots.length - 1) / 2)}
                          color={lineColor(dot.slot)}
                        />
                      ))}
                    </RowPlot>
                  </td>
                </tr>
              );
            })}
            <tr>
              <td colSpan={3} />
              <td className="crv-rows-plot">
                <RowAxis name={AXES.won} ticks={WON_TICKS} />
              </td>
            </tr>
          </tbody>
        </table>
      </ChartFrame>
      <DetailedLegend
        of={title}
        rows={whereGoodLegend(legend, middleLuck(rows.flatMap(({ dots }) => dots.map(({ share }) => share))))}
        testId="crv-where-legend"
      />
    </>
  );
}

/* What two levels more are worth */

export function TwoLevelsChart({ fights, chosen, onPair, legend }: ChartsOf) {
  const title = 'What two levels more are worth';
  const rows = useMemo(() => attributesWorth(fights), [fights]);
  const scale = useMemo(
    () => wonScale(rows.flatMap(({ counted: { won, luck } }) => [won - luck, won + luck])),
    [rows],
  );
  const [pointed, setPointed] = useState<AttributeWorth | null>(null);
  return (
    <>
      <ChartFrame
        title={title}
        testId="crv-two-levels"
        told={
          pointed === null || !rows.includes(pointed)
            ? null
            : `${pointed.name}: two levels more make the Combat rating ${timesText(pointed.counted.ratio)} as high, and win ${wonText(pointed.counted)} of ${fightsText(pointed.counted)}`
        }
      >
        <table
          className="crv-rows"
          data-testid="crv-two-levels-table"
          onPointerLeave={() => {
            setPointed(null);
          }}
        >
          <thead>
            <tr>
              <th />
              <th scope="col">Combat rating</th>
              <th scope="col">Wins</th>
              <th className="crv-rows-plot" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const { attribute, name, pair, counted } = row;
              const { won, luck } = counted;
              return (
                <tr
                  key={attribute}
                  className="crv-press"
                  onPointerEnter={() => {
                    setPointed(row);
                  }}
                  onClick={() => {
                    onPair(pair);
                  }}
                >
                  <th scope="row">{name}</th>
                  <td>{timesText(counted.ratio)}</td>
                  <td>{shareText(won)}</td>
                  <td className="crv-rows-plot">
                    <RowPlot ticks={scale.ticks}>
                      <HalfLine at={scale.at(0.5)} />
                      <line
                        className="crv-whisker"
                        x1={pct(scale.at(won - luck))}
                        x2={pct(scale.at(won + luck))}
                        y1="50%"
                        y2="50%"
                      />
                      <Dot x={scale.at(won)} y={0.5} color="var(--text)" isChosen={pair === chosen} />
                    </RowPlot>
                  </td>
                </tr>
              );
            })}
            <tr>
              <td colSpan={3} />
              <td className="crv-rows-plot">
                <RowAxis name={AXES.won} ticks={scale.ticks} />
              </td>
            </tr>
          </tbody>
        </table>
      </ChartFrame>
      <DetailedLegend
        of={title}
        rows={twoLevelsLegend(legend, middleLuck(rows.map(({ counted }) => counted)))}
        testId="crv-two-levels-legend"
      />
    </>
  );
}

/* What each difference is worth */

const DIFFERENCE_NOTE = 'Too few Rating pairs are left to tell what each difference is worth.';

export function DifferencesChart({ fights, judged, legend }: ChartsOf) {
  const title = 'What each difference is worth';
  const worths = useMemo(
    () => [...worthOfDifferences(fights, judged.gdrs)].sort((a, b) => b.fought - a.fought),
    [fights, judged],
  );
  const scale = useMemo(
    () => moreScale(worths.flatMap(({ fought, luck, rated }) => [fought - luck, fought + luck, rated])),
    [worths],
  );
  const [pointed, setPointed] = useState<DifferenceWorth | null>(null);
  return (
    <>
      <ChartFrame
        title={title}
        testId="crv-differences"
        told={
          pointed === null || !worths.includes(pointed)
            ? null
            : `${differenceText(pointed.id)}: ${moreText(pointed.fought)} ${luckText(pointed.luck)} of 100 fights won, and the Combat rating counts it for ${moreText(pointed.rated)}`
        }
        aside={
          <ul className="chart-legend">
            <li>
              <span className="crv-key-dot" />
              In the fights
            </li>
            <li>
              <span className="crv-key-dot crv-key-hollow" />
              By the Combat rating
            </li>
          </ul>
        }
      >
        {worths.length === 0 ? (
          <p className="muted">{DIFFERENCE_NOTE}</p>
        ) : (
          <table
            className="crv-rows"
            data-testid="crv-differences-table"
            onPointerLeave={() => {
              setPointed(null);
            }}
          >
            <thead>
              <tr>
                <th />
                <th scope="col">Fights</th>
                <th scope="col">Rating</th>
                <th className="crv-rows-plot" />
              </tr>
            </thead>
            <tbody>
              {worths.map((worth) => {
                const { id, fought, luck, rated, isOff } = worth;
                return (
                  <tr
                    key={id}
                    onPointerEnter={() => {
                      setPointed(worth);
                    }}
                  >
                    <th scope="row">{differenceText(id)}</th>
                    <td>{moreText(fought)}</td>
                    <td className={isOff ? 'tone-bad' : undefined}>{moreText(rated)}</td>
                    <td className="crv-rows-plot">
                      <RowPlot ticks={scale.ticks}>
                        <line
                          className={isOff ? 'crv-joins crv-off' : 'crv-joins'}
                          x1={pct(scale.at(fought))}
                          x2={pct(scale.at(rated))}
                          y1="50%"
                          y2="50%"
                        />
                        <line
                          className="crv-whisker"
                          x1={pct(scale.at(fought - luck))}
                          x2={pct(scale.at(fought + luck))}
                          y1="50%"
                          y2="50%"
                        />
                        <circle className="crv-hollow" cx={pct(scale.at(rated))} cy="50%" r="4.5" />
                        <Dot x={scale.at(fought)} y={0.5} color="var(--text)" />
                      </RowPlot>
                    </td>
                  </tr>
                );
              })}
              <tr>
                <td colSpan={3} />
                <td className="crv-rows-plot">
                  <RowAxis name={AXES.more} ticks={scale.ticks} />
                </td>
              </tr>
            </tbody>
          </table>
        )}
      </ChartFrame>
      <DetailedLegend of={title} rows={differencesLegend(legend)} testId="crv-differences-legend" />
    </>
  );
}

/* The whole run */

/** How far apart the dots stand that lie one above the other, in pixels, and how high a line is at least. */
const STACKED = { step: 7, least: 34, most: 150 } as const;

export function WholeRunChart({
  pairs,
  judged,
  chosen,
  onPair,
  legend,
}: Pick<ChartsOf, 'pairs' | 'judged' | 'chosen' | 'legend'> & { onPair: (of: SeenMeeting) => void }) {
  const title = 'Every Rating pair';
  const strips = useMemo(() => stripsOf(pairs, judged), [pairs, judged]);
  const [pointed, setPointed] = useState<StripDot | null>(null);
  const all = strips.flatMap(({ dots }) => dots);
  const shown = pointed !== null && all.includes(pointed) ? pointed : null;
  return (
    <>
      <ChartFrame
        title={title}
        testId="crv-strips"
        told={
          shown === null
            ? null
            : `${pairText(shown.of.pair, shown.of.one, judged.gdrs)}: ${ratioText(shown.of.ratings[0] / shown.of.ratings[1])} · wins ${wonText(shown.share)} of ${fightsText(shown.share)}`
        }
      >
        <table className="crv-rows crv-strips">
          <tbody>
            {strips.map(({ kind, dots, atMostHalf }) => {
              const most = Math.max(...dots.map(({ away }) => Math.abs(away)));
              const height = Math.min(STACKED.most, Math.max(STACKED.least, (2 * most + 2) * STACKED.step));
              const step = Math.min(STACKED.step, height / (2 * most + 2));
              return (
                <tr key={kind}>
                  <th scope="row">
                    {JUDGED_NAMES[kind]}
                    <small>
                      {atMostHalf} of {several(dots.length, 'Rating pair')} at most a half
                    </small>
                  </th>
                  <td className="crv-rows-plot" style={{ height }}>
                    <RowPlot ticks={WON_TICKS}>
                      <HalfLine />
                      {dots.map((dot) => (
                        <circle
                          key={dot.of.pair.n}
                          className={[
                            'crv-dot',
                            'crv-press',
                            ...(dot.of.pair.n === chosen ? ['crv-dot-chosen'] : []),
                            ...(dot === shown ? ['crv-dot-pointed'] : []),
                          ].join(' ')}
                          cx={pct(dot.share.won)}
                          cy={pct(0.5 - (dot.away * step) / height)}
                          r={dot === shown || dot.of.pair.n === chosen ? 6 : 4}
                          style={{ fill: wonColor(dot.share.won) }}
                          onPointerEnter={() => {
                            setPointed(dot);
                          }}
                          onPointerLeave={() => {
                            setPointed(null);
                          }}
                          onClick={() => {
                            onPair(dot.of);
                          }}
                        />
                      ))}
                    </RowPlot>
                  </td>
                </tr>
              );
            })}
            <tr>
              <td />
              <td className="crv-rows-plot">
                <RowAxis name={AXES.won} ticks={WON_TICKS} />
              </td>
            </tr>
          </tbody>
        </table>
      </ChartFrame>
      <DetailedLegend
        of={title}
        rows={wholeRunLegend(legend, middleLuck(all.map(({ share }) => share)))}
        testId="crv-strips-legend"
      />
    </>
  );
}
