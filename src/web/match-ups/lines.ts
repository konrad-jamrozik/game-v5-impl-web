/**
 * VALUES, How well the winner is foretold: the tables and the lines that tell what the Combats of a Match-up run came to,
 * for the Values screen and for `npm run rating:compare` alike. Nothing here reads a browser.
 */
import { ATTRIBUTE_NAMES, ATTRIBUTES, deepEqual, type GdrCatalog } from '../../engine/index.ts';
import { measureOf } from '../../simulators/match-ups/building.ts';
import {
  foretoldOf,
  type Comparison,
  type Foretold,
  type PairCompared,
  type SharesBetween,
  type TeamCompared,
  type ThingCompared,
  type ThingsCompared,
} from '../../simulators/match-ups/comparing.ts';
import type {
  Change,
  ChangedKind,
  HeldBy,
  LeftOut,
  MatchUp,
  MatchUpRun,
} from '../../simulators/match-ups/match-up.ts';
import {
  MOMENTS,
  WAYS,
  boughtBy,
  momentOf,
  wayOf,
  type ForSale,
  type Kit,
  type Moment,
} from '../../simulators/match-ups/moments.ts';
import { oddsOfAlike, sizeOf, type AlikeAgent, type AlikeAgents } from '../../simulators/teams.ts';
import { variantLines } from '../../simulators/variants/variant.ts';
import { several, shareText } from '../autopilot-runs/run-lines.ts';
import { groupDigits } from '../format.ts';
import { whenText } from '../recordings/recording-lines.ts';

/** What the things of a kind are called, and one of them. */
export const KIND_NAMES: Readonly<Record<ChangedKind, string>> = {
  weapons: 'Weapons',
  armors: 'Armors',
  explosives: 'Explosives',
  attributes: 'Attributes',
  exhaustion: 'Exhaustion',
  numbers: 'Number of Agents',
};
const HELD_BY: Readonly<Record<HeldBy, string>> = {
  all: 'everybody in the team',
  third: 'a third of the team, the best first',
};

export interface Cell {
  readonly text: string;
  /** Whether a number is off by more than chance explains. */
  readonly isOff?: boolean;
}

export interface MatchUpTable {
  readonly id: string;
  readonly title: string;
  /** What the table tells, where its title does not say it all. */
  readonly help?: string;
  /** Each column holds numbers, but for those that `isText` marks. */
  readonly heads: readonly { readonly name: string; readonly help?: string; readonly isText?: true }[];
  /** The first cell of a row names it. */
  readonly rows: readonly (readonly Cell[])[];
}

const points = (share: number): string => String(Math.round(100 * share));

/** The shares of the Combat rating of the Enemies between which that of a team is, e.g. "100% to 120%". */
export const sharesText = ({ from, to }: SharesBetween): string =>
  from === 0
    ? `Below ${shareText(to)}`
    : to === Infinity
      ? `From ${shareText(from)} on`
      : `${shareText(from)} to ${shareText(to)}`;

/** The thing that somebody had, e.g. "Rifle", or how many Agents went. */
export function thingText(kind: ChangedKind, what: string, gdrs: GdrCatalog): string {
  switch (kind) {
    case 'weapons':
      return gdrs.weapons.get(what)?.name ?? what;
    case 'armors':
      return gdrs.armors.get(what)?.name ?? what;
    case 'explosives':
      return what === '' ? 'No Explosive' : (gdrs.explosives.find(({ id }) => id === what)?.name ?? what);
    case 'attributes': {
      const attribute = ATTRIBUTES.find((each) => each === what);
      return attribute === undefined ? 'As they are' : `${ATTRIBUTE_NAMES[attribute]}, 2 levels more`;
    }
    case 'exhaustion':
      return what === '0' ? 'Rested' : `${what} points`;
    case 'numbers':
      return what === '100' ? 'The usual number' : `${what}% as many Agents`;
  }
}

/** What each column tells, and what its marks mean. */
const HEADS = {
  fought: { name: 'Fought', help: 'Tactical combats' },
  won: { name: 'Won', help: 'How many of them were Won, and how far chance alone may move that' },
  rating: { name: 'By the Combat rating', help: 'How many should have been Won by the Combat ratings' },
} as const;

const wonCell = ({ won, luck }: Pick<Foretold, 'won' | 'luck'>): Cell => ({
  text: `${shareText(won)} ±${points(luck)}`,
});
const foretoldCell = ({ won, luck, foretold }: Foretold): Cell => ({
  text: shareText(foretold),
  isOff: Math.abs(foretold - won) > luck,
});

function foretoldTable(
  id: string,
  title: string,
  rows: readonly { readonly name: string; readonly row: Foretold }[],
): MatchUpTable {
  return {
    id,
    title,
    heads: [{ name: '' }, HEADS.fought, HEADS.won, HEADS.rating],
    rows: rows.map(({ name, row }) => [
      { text: name },
      { text: groupDigits(row.fought) },
      wonCell(row),
      foretoldCell(row),
    ]),
  };
}

/** How often the winner was foretold for teams that are rated lower than the Enemies, about alike, and higher. */
export const shareTable = ({ all, byShare }: Comparison): MatchUpTable => ({
  ...foretoldTable('share', 'By the Combat rating of the team', [
    ...byShare.map((row) => ({ name: sharesText(row.of), row })),
    { name: 'All', row: all },
  ]),
  help: 'As a share of that of the Enemies',
});

/** The same for whatever else the Combats have in common. */
export const placeTables = ({ byMoment, byWay, bySite }: Comparison): readonly MatchUpTable[] => [
  foretoldTable(
    'moment',
    'By the moment',
    byMoment.map((row) => ({ name: row.of, row })),
  ),
  foretoldTable(
    'way',
    'By the kind of team',
    byWay.map((row) => ({ name: row.of, row })),
  ),
  {
    ...foretoldTable(
      'site',
      'By the kind of Mission site',
      bySite.map((row) => ({
        name: row.of.level === null ? row.of.name : `${row.of.level} ${row.of.name}`,
        row,
      })),
    ),
    help: 'Each after its level, the lowest first',
  },
];

/** What a thing costs; null for what nobody can buy. */
const priceOf = (kind: ChangedKind, what: string, gdrs: GdrCatalog): number | null =>
  ({
    weapons: () => gdrs.weapons.get(what)?.price,
    armors: () => gdrs.armors.get(what)?.price,
    explosives: () => gdrs.explosives.find(({ id }) => id === what)?.price,
    attributes: () => null,
    exhaustion: () => null,
    numbers: () => null,
  })[kind]() ?? null;

/** Over the Combat ratings that follow from the Tactical combats. */
export const FOLLOWS = {
  name: 'The one that follows',
  help: 'The Combat rating with which it would win as often as it did, and how far chance alone may move that',
} as const;
export const followsCell = ({ rating, follows }: ThingCompared): Cell =>
  follows === null
    ? { text: '–' }
    : {
        text: `${groupDigits(Math.round(follows.rating))}${follows.luck === 0 ? '' : ` ±${Math.round(follows.luck)}`}`,
        isOff: Math.abs(follows.rating - rating) > follows.luck,
      };

/** What each thing of a kind came to, where everybody had it or a third. */
export function thingTable({ kind, by, things }: ThingsCompared, gdrs: GdrCatalog): MatchUpTable {
  const measure = thingText(kind, measureOf(kind, gdrs), gdrs);
  const prices = things.map(({ what }) => priceOf(kind, what, gdrs));
  const isPriced = prices.some((price) => price !== null);
  return {
    id: `${kind}-${by}`,
    title: kind === 'numbers' ? KIND_NAMES[kind] : `${KIND_NAMES[kind]}, for ${HELD_BY[by]}`,
    heads: [
      { name: '' },
      ...(isPriced ? [{ name: 'Price' }] : []),
      HEADS.fought,
      HEADS.won,
      { name: `With: ${measure}`, help: `How many were Won in the same Match-ups with: ${measure}` },
      HEADS.rating,
      {
        name: 'Its Combat rating',
        help:
          kind === 'numbers'
            ? 'That of the whole team, where a team of the usual number has that of a Standard Agent'
            : 'That of a Standard Agent with it',
      },
      FOLLOWS,
    ],
    rows: things.map((thing, at) => [
      { text: thingText(kind, thing.what, gdrs) },
      ...(isPriced ? [{ text: prices[at] == null ? '–' : groupDigits(prices[at]) }] : []),
      { text: groupDigits(thing.fought) },
      wonCell(thing),
      { text: shareText(thing.measureWon) },
      foretoldCell(thing),
      { text: groupDigits(Math.round(thing.rating)) },
      followsCell(thing),
    ]),
  };
}

/** A line of what a run is, or of what its Combats came to. */
export interface MatchUpFact {
  readonly key: string;
  readonly question: string;
  readonly answer: string;
  readonly note?: string;
}

/** Some pairs of Items, each that costs more with those that cost less, e.g. "Rifle beside Combat pistol, Shotgun". */
export function pairLines(
  pairs: readonly Pick<PairCompared, 'kind' | 'cheaper' | 'costlier'>[],
  gdrs: GdrCatalog,
): readonly string[] {
  const cheaperOnes = new Map<string, string[]>();
  for (const { kind, cheaper, costlier } of pairs) {
    const name = thingText(kind, costlier, gdrs);
    cheaperOnes.set(name, [...(cheaperOnes.get(name) ?? []), thingText(kind, cheaper, gdrs)]);
  }
  return [...cheaperOnes].map(([name, others]) => `${name} beside ${others.join(', ')}`);
}

/** A Match-up by its number and its Mission site, e.g. "12. Raid safehouse". */
const siteText = ({ n, site }: MatchUp, { missionSiteArchetypes }: GdrCatalog): string =>
  `${n}. ${missionSiteArchetypes.find(({ id }) => id === site)?.name ?? site}`;

/** Where a Match-up is fought, when, and by which kind of team. */
export const matchUpText = (matchUp: MatchUp, gdrs: GdrCatalog): string =>
  `${siteText(matchUp, gdrs)}, ${momentOf(matchUp.moment).name}, ${wayOf(matchUp.way).name}`;

/** How often the Combat rating names the winner, where it is off the most, and what is wrong with the prices. */
export function comparisonFacts(
  { named, largest, pairs }: Comparison,
  gdrs: GdrCatalog,
): readonly MatchUpFact[] {
  const winsLess = pairs.filter(({ winsLess: less }) => less);
  const ratedNoHigher = pairs.filter(({ isRatedNoHigher }) => isRatedNoHigher);
  const those = (some: readonly PairCompared[]): { readonly note?: string } =>
    some.length === 0 ? {} : { note: pairLines(some, gdrs).join('\n') };
  return [
    {
      key: 'named',
      question: 'Winners foretold',
      answer: `${shareText(named)} by the Combat rating`,
      note: 'Of how many Tactical combats it foretold the side that won',
    },
    ...(largest === null
      ? []
      : [
          {
            key: 'gap-rating',
            question: 'Combat rating off the most',
            answer: `${sharesText(largest.of)}: ${shareText(largest.foretold)} foretold, ${shareText(largest.won)} Won ±${points(largest.luck)}`,
            note: 'At which share the Combat rating of the team is of that of the Enemies',
          },
        ]),
    ...(pairs.length === 0
      ? []
      : [
          {
            key: 'wins-less',
            question: 'Costs more, but wins less',
            answer: `${winsLess.length} of ${several(pairs.length, 'pair')}`,
            ...those(winsLess),
          },
          {
            key: 'rated-no-higher',
            question: 'Costs more, but its Combat rating is not higher',
            answer: `${ratedNoHigher.length} of ${several(pairs.length, 'pair')}`,
            ...those(ratedNoHigher),
          },
        ]),
  ];
}

/* What a Player is taken to have */

/** A line of a table with a column for each moment. */
interface MeansLine {
  readonly name: string;
  readonly help?: string;
  readonly cells: readonly string[];
}

/** By what the teams of each moment are put together. */
export function meansLines(gdrs: GdrCatalog): readonly MeansLine[] {
  const each = (of: (moment: Moment) => string): readonly string[] => MOMENTS.map(of);
  const survivor = ({ missions, armor, ...kit }: Kit): string =>
    `${several(missions, 'Mission')} survived, ${kitText({ ...kit, armor: armor ?? gdrs.equipment.fallbackArmor }, gdrs)}`;
  const namesOf = (items: Iterable<ForSale & { readonly name: string }>): readonly string[] => {
    const all = [...items];
    return each((moment) =>
      boughtBy(all, moment, gdrs)
        .map(({ name }) => name)
        .join(', '),
    );
  };
  return [
    { name: 'Turn', cells: each(({ turn }) => groupDigits(turn)) },
    { name: 'Mission sites of level', cells: each(({ levels }) => levels.join(' and ')) },
    {
      name: 'Money for a team',
      help: 'What the equipment of a team may cost at the most',
      cells: each(({ money }) => groupDigits(money)),
    },
    { name: 'Transport cap', cells: each(({ transportCap }) => groupDigits(transportCap)) },
    { name: 'Most of the Agents', cells: each(({ most }) => survivor(most)) },
    { name: 'The very good ones', cells: each(({ best }) => survivor(best)) },
    { name: 'Weapons by then', cells: namesOf(gdrs.weapons.values()) },
    { name: 'Armors by then', cells: namesOf(gdrs.armors.values()) },
    { name: 'Explosives by then', cells: namesOf(gdrs.explosives) },
  ];
}

export const MOMENT_NAMES: readonly string[] = MOMENTS.map(({ name }) => name);

/** In which ways the teams are put together. */
export const wayTable = (): MatchUpTable => ({
  id: 'ways',
  title: 'The kinds of teams',
  heads: [
    { name: '' },
    { name: 'Very good ones' },
    { name: 'Agents at least' },
    { name: 'Odds of a Mission', help: 'It is the smallest such team whose odds are at least as good' },
    { name: 'Mission sites', help: 'At which of those of each moment it is tried', isText: true },
  ],
  rows: WAYS.map(({ name, best, least, odds, isRarer }) => [
    { text: name },
    { text: best === null ? 'All' : String(best) },
    { text: String(least) },
    { text: `${odds}%` },
    { text: isRarer ? 'Every other one' : 'Every one' },
  ]),
});

/* The Match-ups */

/** What somebody has, e.g. "Rifle, Ballistic vest, 1 Frag grenade". */
export const kitText = (
  { weapon, armor, explosives, exhaustion = 0 }: Omit<AlikeAgent, 'level' | 'offsets'>,
  gdrs: GdrCatalog,
): string =>
  [
    thingText('weapons', weapon, gdrs),
    thingText('armors', armor, gdrs),
    ...Object.entries(explosives).map(([id, count]) => `${count} ${thingText('explosives', id, gdrs)}`),
    ...(exhaustion === 0 ? [] : [`exhaustion ${exhaustion}`]),
  ].join(', ');

/** The Match-ups of a run, each with what all of its teams came to; `teams` are all of the run. */
export const matchUpsTable = (
  { matchUps }: Pick<MatchUpRun, 'matchUps'>,
  teams: readonly TeamCompared[],
  gdrs: GdrCatalog,
): MatchUpTable => ({
  id: 'list',
  title: 'The Match-ups',
  heads: [
    { name: '' },
    { name: 'Moment', isText: true },
    { name: 'Kind of team', isText: true },
    { name: 'Agents' },
    { name: 'Teams' },
    {
      name: 'Odds of a Mission',
      help: 'Those of the team with the worst ones, and of the one with the best',
    },
    HEADS.fought,
    HEADS.won,
    HEADS.rating,
  ],
  rows: matchUps.map((matchUp) => {
    const fought = teams.filter((team) => team.matchUp === matchUp && team.fought > 0);
    const foretold = fought.length === 0 ? null : foretoldOf(fought);
    return [
      { text: siteText(matchUp, gdrs) },
      { text: momentOf(matchUp.moment).name },
      { text: wayOf(matchUp.way).name },
      { text: String(sizeOf(matchUp.usual)) },
      { text: String(matchUp.teams.length) },
      { text: oddsRange(matchUp, gdrs) },
      ...(foretold === null
        ? [{ text: '0' }, { text: '–' }, { text: '–' }]
        : [{ text: groupDigits(foretold.fought) }, wonCell(foretold), foretoldCell(foretold)]),
    ];
  }),
});

/** Who is in a team, a line for those who are alike, e.g. "2 of level 5.2, Rifle, Battle suit". */
export const teamLines = (team: readonly AlikeAgents[], gdrs: GdrCatalog): readonly string[] =>
  team.map(({ agents, level, ...agent }) => `${agents} of level ${level / 100}, ${kitText(agent, gdrs)}`);

/** Who waits at a Mission site, e.g. "5 Initiates, 2 Soldiers". */
export function enemiesText(site: string, { missionSiteArchetypes, enemyArchetypes }: GdrCatalog): string {
  const enemies = missionSiteArchetypes.find(({ id }) => id === site)?.enemies ?? [];
  return enemies.map(([id, count]) => `${count} × ${enemyArchetypes.get(id)?.name ?? id}`).join(', ');
}

const changeText = ({ kind, what, by }: Change, gdrs: GdrCatalog): string =>
  `${thingText(kind, what, gdrs)}${by === 'all' ? '' : ', a third'}`;

/** What was changed in a team; whatever the usual team has anyway changes nothing. */
const changesText = ({ matchUp, team: { team, shows } }: TeamCompared, gdrs: GdrCatalog): string =>
  deepEqual(team, matchUp.usual)
    ? 'The usual team'
    : shows.map((change) => changeText(change, gdrs)).join('; ');

/** What each team of a Match-up came to. */
export const teamTable = (teams: readonly TeamCompared[], gdrs: GdrCatalog): MatchUpTable => ({
  id: 'teams',
  title: 'Its teams',
  heads: [
    { name: '' },
    { name: 'Combat rating', help: 'As a share of that of the Enemies' },
    HEADS.rating,
    { name: 'Won', help: 'So many of its Tactical combats' },
  ],
  rows: teams.map((team) => {
    const { share, foretold, fought, won } = team;
    return [
      { text: changesText(team, gdrs) },
      { text: shareText(share) },
      { text: shareText(foretold) },
      { text: fought === 0 ? '–' : `${won} of ${fought}` },
    ];
  }),
});

/** Why a Match-up was left out. */
const LEFT_OUT: Readonly<Record<LeftOut['why'], string>> = {
  tooHard: 'as many Agents as a player could send win too seldom',
  settled: 'no change can decide any more who wins',
  same: 'the team would be the same as in another Match-up',
};

/** How many Match-ups were left out, for each reason that there is; nothing where none was. */
export const leftOutLines = ({ leftOut }: Pick<MatchUpRun, 'leftOut'>): readonly string[] =>
  Object.entries(LEFT_OUT).flatMap(([reason, text]) => {
    const count = leftOut.filter(({ why }) => why === reason).length;
    return count === 0 ? [] : [`${groupDigits(count)} more left out: ${text}`];
  });

/** The worst and the best Odds of a Mission of the teams of a Match-up. */
export function oddsRange({ site, teams }: Pick<MatchUp, 'site' | 'teams'>, gdrs: GdrCatalog): string {
  if (!gdrs.missionSiteArchetypes.some(({ id }) => id === site)) {
    return '–';
  }
  const odds = teams.map(({ team }) => oddsOfAlike(team, site, gdrs));
  return `${points(Math.min(...odds))}% to ${shareText(Math.max(...odds))}`;
}

export const agentsText = ({ usual }: Pick<MatchUp, 'usual'>): string => several(sizeOf(usual), 'Agent');

/** What of a run no longer counts with the values that are tried. */
export const goneLines = (combats: number): readonly string[] =>
  combats === 0
    ? []
    : [
        `${several(combats, 'Tactical combat')} no longer ${combats === 1 ? 'counts' : 'count'}, since a value is otherwise by which they were fought.`,
      ];

/** Where a run comes from, and how much was fought in it. */
export function runFacts(run: MatchUpRun): readonly MatchUpFact[] {
  const { begun, by, gameBuild, kinds, variant } = run.head;
  return [
    { key: 'begun', question: 'Begun', answer: `${whenText(begun)}, by ${by}` },
    { key: 'build', question: 'Game build', answer: gameBuild },
    ...(variant === undefined
      ? []
      : [
          {
            key: 'variant',
            question: 'Fought with the Variant',
            answer: variant.name,
            note: variantLines(variant).join('\n'),
          },
        ]),
    { key: 'kinds', question: 'What is changed', answer: kinds.map((kind) => KIND_NAMES[kind]).join(', ') },
    { key: 'counts', question: 'Holds', answer: runCounts(run) },
  ];
}

/** How many Match-ups, teams, and Tactical combats a run has. */
export function runCounts({ matchUps }: Pick<MatchUpRun, 'matchUps'>): string {
  const teams = matchUps.flatMap((matchUp) => matchUp.teams);
  const combats = teams.reduce((sum, team) => sum + team.combats.length, 0);
  return [
    several(matchUps.length, 'Match-up'),
    several(teams.length, 'team'),
    several(combats, 'Tactical combat'),
  ].join(', ');
}
