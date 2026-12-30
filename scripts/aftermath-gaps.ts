/**
 * ODDS, How exact the Aftermath is: lays what some Tactical combats left behind beside what the Aftermath model draws where the
 * same two sides meet and the fight ends in the same way, and tells it as the tables that the commands print.
 */
import type { AftermathNumbers, GdrCatalog } from '../src/gdr/index.ts';
import { aftermathOf } from '../src/engine/mechanics/missions/aftermath.ts';
import type { CombatantResult } from '../src/engine/mechanics/tactical-combat/combat-result.ts';
import { tacticalContentOf } from '../src/engine/mechanics/tactical-combat/tactical-combat.ts';
import type { Side } from '../src/engine/index.ts';
import { groupDigits } from '../src/web/format.ts';
import { explosivesOf, fateOf, type FightWithEnds } from './aftermath-fitting.ts';
import { columns, indented } from './text-columns.ts';

/** How often what a fight leaves behind is drawn. */
const DRAWS = 40;

/** Something of which a fight has so much, out of so much. */
type Part = readonly [amount: number, of: number];

const sumOf = <T>(all: readonly T[], of: (each: T) => number): number =>
  all.reduce((sum, each) => sum + of(each), 0);

const shareOfFate =
  (side: Side, fate: number) =>
  ({ sides, ends }: FightWithEnds): Part => [
    sides[side].filter((person, place) => fateOf(person, ends[side][place]!) === fate).length,
    sides[side].length,
  ];

const deadOf = (fight: FightWithEnds): number => shareOfFate('agents', 3)(fight)[0];

const meanOfAble =
  (side: Side, of: (fight: FightWithEnds, place: number, end: CombatantResult) => number | null) =>
  (fight: FightWithEnds): Part => {
    const those = fight.ends[side].flatMap((end, place) => {
      const amount = end.condition === 'ableToFight' ? of(fight, place, end) : null;
      return amount === null ? [] : [amount];
    });
    return [sumOf(those, (each) => each), those.length];
  };

/** What is told of the Agents of some fights, each as a percentage unless it is a mean. */
const OF_AGENTS = {
  Dead: { of: shareOfFate('agents', 3), isShare: true },
  Incapacitated: { of: shareOfFate('agents', 2), isShare: true },
  Hurt: { of: shareOfFate('agents', 1), isShare: true },
  'Nobody dead': { of: (fight: FightWithEnds): Part => [Number(deadOf(fight) === 0), 1], isShare: true },
  'More than half dead': {
    of: (fight: FightWithEnds): Part => [Number(2 * deadOf(fight) > fight.sides.agents.length), 1],
    isShare: true,
  },
  'Exhaustion gained': {
    of: meanOfAble(
      'agents',
      ({ sides }, place, { exhaustionHundredths }) =>
        (exhaustionHundredths - sides.agents[place]!.exhaustionHundredths) / 100,
    ),
    isShare: false,
  },
  'Rounds shot': {
    of: ({ sides, ends }: FightWithEnds): Part => {
      const shooters = sides.agents.flatMap(({ rounds }, place) =>
        rounds === null ? [] : [rounds - (ends.agents[place]!.rounds ?? 0)],
      );
      return [sumOf(shooters, (each) => each), shooters.length];
    },
    isShare: false,
  },
  'Explosives used': {
    of: (fight: FightWithEnds): Part => {
      const { had, used } = explosivesOf(fight, 'agents');
      return [used, had];
    },
    isShare: true,
  },
} as const;

const OF_ENEMIES = {
  Dead: { of: shareOfFate('enemies', 3), isShare: true },
  Incapacitated: { of: shareOfFate('enemies', 2), isShare: true },
  Hurt: { of: shareOfFate('enemies', 1), isShare: true },
  'Explosives used': {
    of: (fight: FightWithEnds): Part => {
      const { had, used } = explosivesOf(fight, 'enemies');
      return [used, had];
    },
    isShare: true,
  },
} as const;

/** The fights that are told of together. */
interface Group {
  readonly name: string;
  readonly has: (fight: FightWithEnds) => boolean;
}

const between = (least: number, most: number, amount: number): boolean => amount >= least && amount < most;
const ENDS: readonly Group[] = (['Won', 'Retreated', 'Wiped'] as const).map((outcome) => ({
  name: outcome,
  has: (fight) => fight.outcome === outcome,
}));
const GROUPS: readonly Group[] = [
  ...ENDS,
  ...(
    [
      [0, 0.6],
      [0.6, 0.8],
      [0.8, 0.95],
      [0.95, 1.1],
    ] as const
  ).map(([least, most]): Group => ({
    name: `Won with odds of ${least === 0 ? 'less than 60%' : most > 1 ? '95% or more' : `${100 * least}% to ${100 * most}%`}`,
    has: ({ outcome, odds }) => outcome === 'Won' && between(least, most, odds),
  })),
  ...(
    [
      [1, 4],
      [4, 9],
      [9, 21],
      [21, Infinity],
    ] as const
  ).map(([least, most]): Group => ({
    name: `Won by ${most === Infinity ? `${least} Agents or more` : `${least} to ${most - 1} Agents`}`,
    has: ({ outcome, sides }) => outcome === 'Won' && between(least, most, sides.agents.length),
  })),
];

/** The same fights as the Aftermath model has them end, so many times over. */
const drawnOf = (
  fights: readonly FightWithEnds[],
  model: AftermathNumbers,
  gdrs: GdrCatalog,
): readonly (readonly FightWithEnds[])[] => {
  const content = tacticalContentOf(gdrs);
  const aftermathModel = { ...gdrs.aftermathModel, ...model };
  return Array.from({ length: DRAWS }, (_, draw) =>
    fights.map((fight) => ({
      ...fight,
      ends: aftermathOf({ ...fight, seed: `${fight.seed}-${draw}` }, { aftermathModel }, content),
    })),
  );
};

/** A table of what came of the fights of each group, with what the Aftermath model draws in brackets. */
function tableOf(
  title: string,
  came: readonly FightWithEnds[],
  drawn: readonly (readonly FightWithEnds[])[],
  groups: readonly Group[],
  told: Readonly<Record<string, { readonly of: (fight: FightWithEnds) => Part; readonly isShare: boolean }>>,
): readonly string[] {
  const rows = groups.flatMap(({ name, has }) => {
    const places = came.flatMap((fight, place) => (has(fight) ? [place] : []));
    if (places.length === 0) {
      return [];
    }
    const cells = Object.values(told).map(({ of, isShare }) => {
      const valueOf = (all: readonly FightWithEnds[]): number => {
        const parts = places.map((place) => of(all[place]!));
        return (
          sumOf(parts, ([amount]) => amount) /
          Math.max(
            1,
            sumOf(parts, ([, whole]) => whole),
          )
        );
      };
      const own = valueOf(came);
      const values = drawn.map(valueOf);
      const mean = sumOf(values, (each) => each) / values.length;
      const luck = Math.sqrt(sumOf(values, (each) => (each - mean) ** 2) / values.length);
      const text = (value: number): string => (isShare ? `${Math.round(100 * value)}%` : value.toFixed(1));
      return `${text(own)} (${text(mean)})${Math.abs(own - mean) > 2 * luck + 1e-9 ? '*' : ' '}`;
    });
    return [[name, groupDigits(places.length), ...cells]];
  });
  return [
    title,
    ...indented(
      columns(
        [['', 'Fights', ...Object.keys(told).map((name) => `${name} `)], ...rows],
        ['', ...Object.keys(told)].map((_, at) => at + 1),
      ),
    ),
    '',
  ];
}

/** All that is to tell of how exact the Aftermath is. */
export function aftermathLines(
  fights: readonly FightWithEnds[],
  model: AftermathNumbers,
  gdrs: GdrCatalog,
): readonly string[] {
  const drawn = drawnOf(fights, model, gdrs);
  return [
    ...tableOf(
      'How the Agents came out of the fights, with what the Aftermath model draws in brackets',
      fights,
      drawn,
      GROUPS,
      OF_AGENTS,
    ),
    ...tableOf('And how the Enemies did', fights, drawn, ENDS, OF_ENEMIES),
  ];
}
