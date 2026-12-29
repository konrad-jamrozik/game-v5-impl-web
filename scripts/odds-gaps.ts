/**
 * ODDS, How exact the odds are: lays how often the teams of an Odds sample should have won, by each number that foretells it,
 * beside how often they won, and tells it as the tables that the commands print.
 */
import {
  archetypeEnemiesCombatRating,
  oddsOfTeam,
  oddsRulesFrom,
  type GdrCatalog,
} from '../src/engine/index.ts';
import type { OddsNumbers } from '../src/gdr/index.ts';
import { chanceByShare, luckOf } from '../src/simulators/match-ups/comparing.ts';
import { STAGES, TEAM_KINDS } from '../src/simulators/odds-sample/odds-sample.ts';
import { stageOf } from '../src/simulators/odds-sample/team-kinds.ts';
import { ratingOfTeam } from '../src/simulators/teams.ts';
import { shareText } from '../src/web/autopilot-runs/run-lines.ts';
import { groupDigits } from '../src/web/format.ts';
import type { OddsFight } from './odds-fights.ts';
import { farthestOff, type Measured } from './targets.ts';
import { columns, indented } from './text-columns.ts';

/** The numbers that foretell how likely a team is to win. */
const FORECASTS = {
  odds: 'The odds',
  rating: 'The Combat rating',
  quick: 'Quick combats',
} as const;
type Forecast = keyof typeof FORECASTS;
const forecasts = Object.keys(FORECASTS) as readonly Forecast[];

/** A fight, and how likely each number said that the team would win it. */
interface Foretold {
  readonly fight: OddsFight;
  readonly by: Readonly<Record<Forecast, number>>;
}

/** The odds that an Odds model gives to the team of a fight. */
export function oddsByModel(fights: readonly OddsFight[], model: OddsNumbers): readonly number[] {
  const rules = oddsRulesFrom(model);
  return fights.map(({ of, team }) =>
    oddsOfTeam(
      of.site,
      team.flatMap(({ count, person }) => Array.from({ length: count }, () => person)),
      rules,
    ),
  );
}

/** What each number foretold of some fights; `odds` are those of the Odds model. */
export function foretoldOf(
  fights: readonly OddsFight[],
  odds: readonly number[],
  gdrs: GdrCatalog,
): readonly Foretold[] {
  const enemies = new Map(
    gdrs.missionSiteArchetypes.map((site) => [site.id, archetypeEnemiesCombatRating(site, gdrs)]),
  );
  return fights.map((fight, index) => {
    const { site, team, quick } = fight.of;
    return {
      fight,
      by: {
        odds: odds[index] ?? 0,
        rating: chanceByShare(ratingOfTeam(team, gdrs) / (enemies.get(site) ?? 1)),
        // One win and one loss more, since no team wins or loses for certain because it did so in all of these.
        quick: (quick.won + 1) / (quick.fought + 2),
      },
    };
  });
}

const sumOf = <T>(all: readonly T[], of: (each: T) => number): number =>
  all.reduce((sum, each) => sum + of(each), 0);
const wonOf = (those: readonly Foretold[]): number => sumOf(those, ({ fight }) => Number(fight.won));
const meanBy = (those: readonly Foretold[], forecast: Forecast): number =>
  sumOf(those, ({ by }) => by[forecast]) / those.length;

/** The odds are judged range by range: a single team that loses with odds of 80% tells nothing. */
const RANGES = 5;
const inRanges = (all: readonly Foretold[], forecast: Forecast): readonly (readonly Foretold[])[] =>
  Array.from({ length: RANGES }, (_, range) =>
    all.filter(({ by }) => Math.min(RANGES - 1, Math.floor(by[forecast] * RANGES)) === range),
  );

/** The mean distance of a normal deviate from 0. */
const MEAN_DEVIATION = Math.sqrt(2 / Math.PI);

/** How well one number foretells the winners of some fights. */
interface HowExact {
  /** How far it is off on average over its ranges, and how far chance alone would have it be; both as shares. */
  readonly off: number;
  readonly byChance: number;
  /** How many of the winners it named. */
  readonly named: number;
  /** The mean log loss. */
  readonly loss: number;
}

export function howExact(all: readonly Foretold[], forecast: Forecast): HowExact {
  const ranges = inRanges(all, forecast).filter((those) => those.length > 0);
  return {
    off:
      sumOf(ranges, (those) => Math.abs(meanBy(those, forecast) * those.length - wonOf(those))) / all.length,
    byChance:
      sumOf(
        ranges,
        (those) => MEAN_DEVIATION * Math.sqrt(sumOf(those, ({ by }) => by[forecast] * (1 - by[forecast]))),
      ) / all.length,
    named: sumOf(all, ({ by, fight }) => Number(by[forecast] > 0.5 === fight.won)) / all.length,
    loss: -sumOf(all, ({ by, fight }) => Math.log(fight.won ? by[forecast] : 1 - by[forecast])) / all.length,
  };
}

/** How far a number is off in the range in which it is off the most, in points, and how far chance lets the true gap be. */
export const largestGap = (all: readonly Foretold[], forecast: Forecast): Measured | null =>
  farthestOff(
    inRanges(all, forecast)
      .filter((those) => those.length > 0)
      .map((those) => {
        const won = wonOf(those);
        return {
          gap: 100 * (meanBy(those, forecast) - won / those.length),
          luck: 100 * luckOf(won, those.length),
        };
      }),
  );

const points = (share: number): string => (100 * share).toFixed(1);
const table = (title: string, rows: readonly (readonly string[])[]): readonly string[] => [
  title,
  ...indented(columns(rows, (rows[0] ?? []).map((_, at) => at).slice(1))),
  '',
];

/** How many of some fights were Won, and how far chance alone may move that. */
const wonText = (those: readonly Foretold[]): string => {
  const won = wonOf(those);
  return `${shareText(won / those.length)} ±${Math.round(100 * luckOf(won, those.length))}`;
};
/** What a number foretold of some fights, with a star where it is off by more than chance explains. */
const foretoldText = (those: readonly Foretold[], forecast: Forecast): string => {
  const told = meanBy(those, forecast);
  const won = wonOf(those);
  const isOff = Math.abs(told - won / those.length) > luckOf(won, those.length);
  return `${shareText(told)}${isOff ? '*' : ' '}`;
};

/** The fights in groups that have something in common, each with what every number foretold of them. */
const groupTable = (
  title: string,
  all: readonly Foretold[],
  groups: readonly { readonly name: string; readonly has: (fight: OddsFight) => boolean }[],
): readonly string[] =>
  table(title, [
    ['', 'Fights', 'Won', ...forecasts.map((forecast) => FORECASTS[forecast])],
    ...groups.flatMap(({ name, has }) => {
      const those = all.filter(({ fight }) => has(fight));
      return those.length === 0
        ? []
        : [
            [
              name,
              groupDigits(those.length),
              wonText(those),
              ...forecasts.map((forecast) => foretoldText(those, forecast)),
            ],
          ];
    }),
  ]);

/** All that is to tell of how exact each number is. */
export const gapLines = (all: readonly Foretold[], gdrs: GdrCatalog): readonly string[] => [
  ...table('How far each number is off, in points', [
    ['', 'Off on average', 'By chance alone', 'Off the most', 'Winners named', 'Log loss'],
    ...forecasts.map((forecast) => {
      const { off, byChance, named, loss } = howExact(all, forecast);
      return [
        FORECASTS[forecast],
        points(off),
        points(byChance),
        (largestGap(all, forecast)?.value ?? 0).toFixed(1),
        shareText(named),
        loss.toFixed(3),
      ];
    }),
  ]),
  ...forecasts.flatMap((forecast) =>
    table(`${FORECASTS[forecast]}: how many teams won that should have won so many of a hundred`, [
      ['', 'Fights', 'Won', 'Foretold'],
      ...inRanges(all, forecast).flatMap((those, range) =>
        those.length === 0
          ? []
          : [
              [
                `${shareText(range / RANGES)} to ${shareText((range + 1) / RANGES)}`,
                groupDigits(those.length),
                wonText(those),
                foretoldText(those, forecast),
              ],
            ],
      ),
    ]),
  ),
  ...groupTable(
    'By the Mission site',
    all,
    gdrs.missionSiteArchetypes.map(({ id, name }) => ({ name, has: ({ of }) => of.site === id })),
  ),
  ...groupTable(
    'By what the Player could have',
    all,
    STAGES.map((id) => ({ name: stageOf(id).name, has: ({ of }) => of.stage === id })),
  ),
  ...groupTable(
    'By the kind of team',
    all,
    TEAM_KINDS.map((id) => ({ name: id, has: ({ of }) => of.kind === id })),
  ),
  ...groupTable(
    'By the Weapon, where everybody has the same',
    all,
    [...gdrs.weapons.values()].map(({ id, name }) => ({
      name,
      has: ({ of }) => of.team.every(({ weapon }) => weapon === id),
    })),
  ),
];
