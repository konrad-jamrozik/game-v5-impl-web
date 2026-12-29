/**
 * ESTIM: the lines of the Campaign estimator as charts. Each line is that of the Player as assumed, and beside it lie those
 * of one who wins more of the Missions and of one who wins fewer. While a Variant is tried, a grey line shows the game as
 * it is. Nothing here reads a browser.
 */
import type { GdrCatalog } from '../../engine/index.ts';
import type { CampaignEstimates, EstimatedTurn } from '../../simulators/values/campaign-estimate.ts';
import { RATING_SHARES } from '../../simulators/values/factions.ts';
import type { AgencyChart, LineSeries } from '../agency-charts.ts';
import { rounded } from './answer-lines.ts';

const OWN = '#4A86D9';
/** The last two digits of a colour are its opacity. */
const EDGE = '66';
const GAME = '#8a8f98';
const TEAM = '#8bc34a';
const FUNDING = '#4c9a5e';
const LIMIT = '#a1887f';
/** One for each of `RATING_SHARES`. */
const ENEMIES = ['#5c4a4a', '#a86b67', '#ff7f78'];

type Of = (each: EstimatedTurn) => number | null;

/** `game` is the same Campaign with the values of the game itself, where others are tried. */
export function campaignCharts(
  { usual, worse, better }: CampaignEstimates,
  game: readonly EstimatedTurn[] | null,
  { endingParameters }: GdrCatalog,
): readonly AgencyChart[] {
  const line = (
    name: string,
    color: string,
    turns: readonly EstimatedTurn[],
    of: Of,
    decimals: number,
  ): LineSeries => ({
    name,
    color,
    points: turns.flatMap((each) => {
      const value = of(each);
      // Below 0 it would be drawn out of the chart, whose axis begins at 0.
      return value === null ? [] : [{ turn: each.turn, value: Math.max(0, rounded(value, decimals)) }];
    }),
  });
  /** What the Player as assumed has, with its range, and what they have in the game as it is. */
  const ranged = (name: string, of: Of, decimals = 0): readonly LineSeries[] => {
    const edges = [
      line('fewer won', `${OWN}${EDGE}`, worse, of, decimals),
      line('more won', `${OWN}${EDGE}`, better, of, decimals),
    ];
    const own = line(name, OWN, usual, of, decimals);
    const at = edges.map(({ points }) => new Map(points.map(({ turn, value }) => [turn, value])));
    return [
      ...edges.map((edge) => ({ ...edge, isEdge: true })),
      ...(game === null ? [] : [line('In the game as it is', GAME, game, of, decimals)]),
      {
        ...own,
        points: own.points.map((point) => {
          const ends = at.map((values) => values.get(point.turn) ?? point.value);
          return { ...point, range: [Math.min(...ends), Math.max(...ends)] as const };
        }),
      },
    ];
  };
  const chart = (key: string, title: string, lines: readonly LineSeries[]): AgencyChart => ({
    key: `values-campaign-${key}`,
    title,
    barSeries: [],
    bars: [],
    lines,
    total: false,
  });
  const plain = (name: string, color: string, of: Of): LineSeries => line(name, color, usual, of, 0);
  return [
    chart('agents', 'Serving Agents', [
      plain('On a Mission', TEAM, ({ team }) => team),
      ...ranged('All of them', ({ agents }) => agents),
    ]),
    chart(
      'level',
      'Average level of an Agent',
      ranged('Average level', ({ level }) => level / 100, 1),
    ),
    chart('rating', 'Combat rating of a team', [
      ...RATING_SHARES.map((share, at) =>
        plain(`Enemies, ${share}% up to`, ENEMIES[at] ?? LIMIT, ({ enemies }) => enemies[at] ?? null),
      ),
      ...ranged('The team', ({ rating }) => rating),
    ]),
    chart(
      'initiative',
      'Kinds of Initiative Missions Won',
      ranged('Kinds', ({ initiativeWon }) => initiativeWon.filter((won) => won >= 1).length),
    ),
    chart(
      'reach',
      'Response Missions on which they go, %',
      ranged('They go', ({ inReach }) => (inReach === null ? null : 100 * inReach)),
    ),
    chart('money', 'Money in a Turn, less the upkeep', [
      plain('Funding', FUNDING, ({ funding }) => funding),
      ...ranged('All of it', ({ income }) => income),
    ]),
    chart(
      'transport',
      'Transport cap',
      ranged('Transport cap', ({ transportCap }) => transportCap),
    ),
    chart(
      'training',
      'Attribute points of a Turn in Training',
      ranged('Attribute points', ({ trainingPoints }) => trainingPoints),
    ),
    chart(
      'killed',
      'Agents Killed so far',
      ranged('Killed', ({ killed }) => killed),
    ),
    chart('panic', 'Panic, %', [
      plain('Panic limit', LIMIT, () => endingParameters.defeatAtPanicPct),
      ...ranged('Panic', ({ panic }) => panic),
    ]),
  ];
}
