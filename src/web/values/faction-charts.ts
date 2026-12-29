/**
 * VALUES, What follows from the values, Factions: what is to be expected of them over a Campaign, as charts with a bar and
 * a point for so many Turns together as the forecast tells. Nothing here reads a browser.
 */
import type { GdrCatalog } from '../../engine/index.ts';
import {
  RATING_SHARES,
  TURNS_TOGETHER,
  type FactionForecast,
  type TurnsForecast,
} from '../../simulators/values/factions.ts';
import type { AgencyChart, LineSeries } from '../agency-charts.ts';
import { rounded } from './answer-lines.ts';

/** From the mildest Faction operation level to the one that ends the Campaign. */
const OPERATION_COLORS = ['#2f4d63', '#3f7aa6', '#72aed8', '#c6e2f5', '#ff7f78'];
/** One for each of `RATING_SHARES`. */
const RATING_COLORS = ['#3f7aa6', '#72aed8', '#c6e2f5'];
const PANIC = '#e8c547';
const LIMIT = '#a1887f';
const STRONGEST = '#ff7f78';
const TEAM = '#8bc34a';
const RESPONSE = '#a6e07a';
const INITIATIVE = '#c9a2ff';
const FUNDING = '#4c9a5e';
const LOWERED = '#d9473f';

/** The charts of the first so many Turns; the Combat rating of the Test team stands beside those of the Enemies. */
export function factionCharts(
  { factionArchetypes, factionOperationLevels }: GdrCatalog,
  forecast: FactionForecast,
  turns: number,
  teamRating: number,
): readonly AgencyChart[] {
  const shown = forecast.turns.filter(({ from }) => from <= turns);
  const bars = (of: (each: TurnsForecast) => { above: readonly number[]; below?: readonly number[] }) =>
    shown.map((each, at) => {
      const { above, below = [] } = of(each);
      return {
        turn: at + 1,
        above: above.map((value) => rounded(value, 2)),
        below: below.map((value) => rounded(value, 2)),
      };
    });
  /** A line through what is told of each group of Turns, but for those of which nothing is. */
  const line = (
    name: string,
    color: string,
    of: (each: TurnsForecast) => number | null,
    axis: 'left' | 'right' = 'left',
  ): LineSeries => ({
    name,
    color,
    axis,
    points: shown.flatMap((each, at) => {
      const value = of(each);
      return value === null ? [] : [{ turn: at + 1, value: rounded(value, 2) }];
    }),
  });
  const mark = (turn: number | null, name: string) =>
    turn === null || turn > (shown.at(-1)?.to ?? 0) ? [] : [{ turn, name }];
  const endings = [
    ...mark(forecast.existentialFrom, 'Operations that can end the Campaign begin'),
    ...mark(forecast.halfEnded, 'They have ended half of all Campaigns'),
  ];
  // Where a team for each of them goes on at once, the last Mission against several Factions comes in the same Turn.
  const ways = [...new Set(forecast.wayDone)].flatMap((turn) =>
    mark(
      turn,
      `Last Initiative Mission against ${factionArchetypes
        .filter((_, at) => forecast.wayDone[at] === turn)
        .map(({ name }) => name)
        .join(', ')}`,
    ),
  );
  const chart = (own: Pick<AgencyChart, 'key' | 'title'> & Partial<AgencyChart>): AgencyChart => ({
    barSeries: [],
    bars: [],
    lines: [],
    total: false,
    turnsEach: TURNS_TOGETHER,
    ...own,
  });
  return [
    chart({
      key: 'values-chart-operations',
      title: `Faction operations in ${TURNS_TOGETHER} Turns, and Panic`,
      barSeries: factionOperationLevels.map(({ level }, at) => ({
        name: `Level ${level}`,
        color: OPERATION_COLORS[at] ?? STRONGEST,
      })),
      bars: bars(({ operations }) => ({ above: operations })),
      lines: [
        line('Panic', PANIC, ({ panic }) => panic, 'right'),
        line('Panic limit', LIMIT, () => forecast.panicLimit, 'right'),
      ],
      total: true,
      marks: endings,
    }),
    chart({
      key: 'values-chart-ratings',
      title: 'Combat rating of the Enemies',
      lines: [
        ...RATING_SHARES.map((share, at) =>
          line(
            `${share}% of the Response Missions${at === 0 ? ', up to' : ''}`,
            RATING_COLORS[at] ?? STRONGEST,
            ({ ratings }) => ratings[at] ?? null,
          ),
        ),
        line('Strongest that can come', STRONGEST, ({ strongest }) => strongest?.rating ?? null),
        line(
          'Initiative Missions so far',
          INITIATIVE,
          ({ initiative }) => initiative.strongest?.rating ?? null,
        ),
        line('Test team', TEAM, () => teamRating),
      ],
      marks: endings,
    }),
    chart({
      key: 'values-chart-money',
      title: `Money in ${TURNS_TOGETHER} Turns, and so far`,
      barSeries: [
        { name: 'Response Missions', color: RESPONSE },
        { name: 'Initiative Missions', color: INITIATIVE },
      ],
      bars: bars(({ money, initiative }) => ({ above: [money, initiative.money] })),
      lines: [
        line(
          'All Missions so far',
          PANIC,
          ({ moneySoFar, initiative }) => moneySoFar + initiative.moneySoFar,
          'right',
        ),
        // Below 0 it would be drawn out of the chart, whose right axis begins at 0.
        line(
          'Funding received so far',
          FUNDING,
          ({ fundingReceived, initiative }) => Math.max(0, fundingReceived + initiative.fundingReceived),
          'right',
        ),
      ],
      marks: ways,
    }),
    chart({
      key: 'values-chart-funding',
      title: `Funding, and by how much ${TURNS_TOGETHER} Turns change it`,
      barSeries: [
        { name: 'By Response Missions', color: RESPONSE },
        { name: 'By Initiative Missions', color: INITIATIVE },
        { name: 'Lowered', color: LOWERED },
      ],
      bars: bars(({ fundingChange, initiative }) => ({
        above: [Math.max(0, fundingChange), Math.max(0, initiative.fundingChange)],
        below: [Math.max(0, -fundingChange) + Math.max(0, -initiative.fundingChange)],
      })),
      lines: [
        line('Funding', FUNDING, ({ funding }) => funding),
        line(
          'With the Initiative Missions',
          PANIC,
          ({ funding, initiative }) => funding + initiative.fundingSoFar,
        ),
      ],
      marks: ways,
    }),
  ];
}
