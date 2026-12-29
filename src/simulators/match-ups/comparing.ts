/**
 * VALUES, How well the winner is foretold: lays how often the teams of a Match-up run should have won, by each number that
 * foretells who wins, beside how often they won their Tactical combats, and works out which Combat rating each Weapon, or
 * any other thing that was changed, would need for what came of them. The Combat ratings are those of the values that are
 * given, so a changed formula is judged by the same Combats. The screen and `npm run rating:compare` show what this tells.
 * Nothing here reads a browser.
 */
import {
  archetypeEnemiesCombatRating,
  ratingOfArmor,
  ratingRulesOf,
  type GdrCatalog,
} from '../../engine/index.ts';
import { ratingOfTeam, sizeOf, type AlikeAgents } from '../teams.ts';
import { levelOfSite } from '../values/combat.ts';
import { measureOf, thirdOf } from './building.ts';
import {
  CHANGED_KINDS,
  teamThatShows,
  type Change,
  type ChangedKind,
  type HeldBy,
  type MatchUp,
  type MatchUpRun,
  type MatchUpTeam,
} from './match-up.ts';
import { MOMENTS, WAYS } from './moments.ts';

/** The numbers that foretell who wins. */
const FORECASTS = ['rating', 'odds'] as const;
export type Forecast = (typeof FORECASTS)[number];

/** By which power of the share that one Combat rating is of the other the odds to win grow. */
const SHARE_POWER = 4;

/**
 * COMBAT, What a higher Combat rating is worth: how often a side should win on average whose Combat rating is such a share
 * of the other's, i.e. S⁴ ÷ (1 + S⁴).
 */
export const chanceByShare = (share: number): number => 1 / (1 + share ** -SHARE_POWER);

/** So many standard deviations hold 95 of 100 results. */
const MOST_LUCK = 1.96;

/** Beyond how many standard deviations to one side such a share of all results lies (Abramowitz and Stegun, 26.2.23). */
function deviationsFor(beyond: number): number {
  const t = Math.sqrt(-2 * Math.log(beyond));
  return (
    t -
    (2.515517 + 0.802853 * t + 0.010328 * t ** 2) / (1 + 1.432788 * t + 0.189269 * t ** 2 + 0.001308 * t ** 3)
  );
}

/**
 * How many times as far as a single number chance may move the worst of so many. Of 45 numbers that are all right, the worst
 * nearly always lies beyond what chance explains for one of them alone.
 */
export const luckOfWorst = (count: number): number => deviationsFor(0.025 / count) / deviationsFor(0.025);

/** The Combat ratings of a team, as shares of that of the Enemies, by which the Combats are sorted. */
const SHARES = [0, 0.5, 0.8, 1, 1.2, 1.5, 2, Infinity] as const;
/** BALANCE, Balance targets: for teams from half to twice the Combat rating of the Enemies it has to be right. */
const JUDGED = { from: 0.5, to: 2 } as const;

/** From which share of the Combat rating of the Enemies on, and up to which, that of a team is. */
export interface SharesBetween {
  readonly from: number;
  readonly to: number;
}

/** What lies between some shares, which grow. */
export const sharesBetween = (bounds: readonly number[]): readonly SharesBetween[] =>
  bounds.slice(0, -1).map((from, at) => ({ from, to: bounds[at + 1] ?? Infinity }));

export const isBetween = ({ from, to }: SharesBetween, share: number): boolean => share >= from && share < to;

const isJudged = ({ from, to }: SharesBetween): boolean => from >= JUDGED.from && to <= JUDGED.to;
/** How many of the lines of `byShare` are among those for which the Combat rating has to be right. */
export const JUDGED_SHARES = sharesBetween(SHARES).filter(isJudged).length;

/** Whether the Tactical combats of a team still tell of the game with the given values, and its Quick combats. */
export interface StillCounts {
  readonly combats: boolean;
  readonly odds: boolean;
}

/** Some Tactical combats that have something in common, and what was foretold of them. All of these are shares. */
export interface Foretold {
  readonly fought: number;
  /** How many of them were Won, and how far chance alone may move that, up or down, in 95 of 100 cases. */
  readonly won: number;
  readonly luck: number;
  /** How many of them should have been Won by each number; null where it is not known. */
  readonly by: Readonly<Record<Forecast, number | null>>;
}

/** Those of Match-ups that have something in common. */
interface ForetoldOf<T> extends Foretold {
  readonly of: T;
}

/** Where a number is off the most: how many more, or fewer, were foretold to be Won, and what of that is not chance. */
interface Gap<T> extends ForetoldOf<T> {
  readonly gap: number;
  readonly beyondLuck: number;
}

/** What came of the Match-ups in which somebody had a thing. */
export interface ThingCompared extends Foretold {
  readonly what: string;
  /** How many of the Tactical combats of the same Match-ups were Won with what the kind is measured against. */
  readonly measureWon: number;
  /** The Combat rating of a Standard Agent with it. */
  readonly rating: number;
  /**
   * The one that would fit what came of the Combats, and how far chance alone may move it; null where nothing tells it.
   * What the kind is measured against keeps its own.
   */
  readonly follows: { readonly rating: number; readonly luck: number } | null;
}

export interface ThingsCompared {
  readonly kind: ChangedKind;
  readonly by: HeldBy;
  readonly things: readonly ThingCompared[];
}

/** Two Items of a kind of which one costs more. */
interface PairRated {
  readonly kind: ChangedKind;
  readonly cheaper: string;
  readonly costlier: string;
  /** Whether the Combat rating of the one that costs more is not the higher one. */
  readonly isRatedNoHigher: boolean;
}

/** The same two, each in the hands of everybody. */
export interface PairCompared extends PairRated {
  /** How many of the Tactical combats of the same Match-ups were Won with each. */
  readonly cheaperWon: number;
  readonly costlierWon: number;
  /** Whether what costs more wins less often, by more than chance explains. */
  readonly winsLess: boolean;
  /** Whether it also does by more than chance explains for the worst of all pairs of their kind. */
  readonly isSure: boolean;
}

export interface Comparison {
  readonly all: Foretold;
  readonly byShare: readonly ForetoldOf<SharesBetween>[];
  /** Those of them for which the Combat rating has to be right. */
  readonly judged: readonly ForetoldOf<SharesBetween>[];
  readonly byMoment: readonly ForetoldOf<string>[];
  readonly byWay: readonly ForetoldOf<string>[];
  readonly bySite: readonly ForetoldOf<{ readonly name: string; readonly level: number | null }>[];
  /** How many of the Tactical combats were Won by the side that each number foretold. */
  readonly named: Readonly<Record<Forecast, number | null>>;
  /** For which of the shares that are judged the Combat rating is off the most, and in which Match-up the odds are. */
  readonly largest: {
    readonly rating: Gap<SharesBetween> | null;
    readonly odds: Gap<MatchUp> | null;
  };
  readonly things: readonly ThingsCompared[];
  /** Of each kind that has a price, every two things with different prices, where both were fought. */
  readonly pairs: readonly PairCompared[];
}

const sum = <T>(all: readonly T[], of: (each: T) => number): number =>
  all.reduce((added, each) => added + of(each), 0);

/* The teams */

/** What is foretold of a team of a Match-up, and what came of its Tactical combats. */
export interface TeamCompared {
  readonly matchUp: MatchUp;
  readonly team: MatchUpTeam;
  readonly still: StillCounts;
  /** Its Combat rating as a share of that of the Enemies. */
  readonly share: number;
  readonly by: Foretold['by'];
  /** How many of its Tactical combats count, and how many of these were Won. */
  readonly fought: number;
  readonly won: number;
}

/** All teams of some Match-ups, but for those at Mission sites that the game has no more. */
export function teamsCompared(
  { matchUps }: Pick<MatchUpRun, 'matchUps'>,
  gdrs: GdrCatalog,
  counts: (matchUp: MatchUp, team: MatchUpTeam) => StillCounts = () => ({ combats: true, odds: true }),
): readonly TeamCompared[] {
  const enemies = new Map(
    gdrs.missionSiteArchetypes.map((site) => [site.id, archetypeEnemiesCombatRating(site, gdrs)]),
  );
  return matchUps.flatMap((matchUp) => {
    const rating = enemies.get(matchUp.site);
    return rating === undefined
      ? []
      : matchUp.teams.map((team): TeamCompared => {
          const still = counts(matchUp, team);
          const share = ratingOfTeam(team.team, gdrs) / rating;
          const combats = still.combats ? team.combats : [];
          return {
            matchUp,
            team,
            still,
            share,
            by: { rating: chanceByShare(share), odds: still.odds ? team.odds.won / team.odds.fought : null },
            fought: combats.length,
            won: combats.filter(({ outcome }) => outcome === 'Won').length,
          };
        });
  });
}

/** What of a run no longer counts. */
export interface Gone {
  /** How many Tactical combats. */
  readonly combats: number;
  /** Of how many of the other teams the Quick combats do not, by which the odds are told. */
  readonly odds: number;
}

export const goneOf = (teams: readonly TeamCompared[]): Gone => ({
  combats: sum(teams, ({ still, team }) => (still.combats ? 0 : team.combats.length)),
  odds: teams.filter(({ still }) => still.combats && !still.odds).length,
});

/** How far chance alone may move the share of so many Combats that are Won, also where all of them were, or none. */
export function luckOf(won: number, fought: number): number {
  const share = (won + 2) / (fought + 4);
  return MOST_LUCK * Math.sqrt((share * (1 - share)) / (fought + 4));
}

export function foretoldOf(teams: readonly TeamCompared[]): Foretold {
  const fought = sum(teams, (team) => team.fought);
  const won = sum(teams, (team) => team.won);
  const by = (forecast: Forecast): number | null =>
    teams.some((team) => team.by[forecast] === null)
      ? null
      : sum(teams, (team) => team.fought * (team.by[forecast] ?? 0)) / fought;
  return {
    fought,
    won: won / fought,
    luck: luckOf(won, fought),
    by: { rating: by('rating'), odds: by('odds') },
  };
}

/** The Tactical combats of the teams that each of several things has; a thing without any is left out. */
const grouped = <T>(
  teams: readonly TeamCompared[],
  things: readonly T[],
  isOf: (team: TeamCompared, thing: T) => boolean,
): readonly ForetoldOf<T>[] =>
  things.flatMap((of) => {
    const own = teams.filter((team) => isOf(team, of));
    return own.length === 0 ? [] : [{ of, ...foretoldOf(own) }];
  });

/** Where a number is off by the most beyond what chance explains, and else where it is off by the most at all. */
function largestGap<T>(rows: readonly ForetoldOf<T>[], forecast: Forecast): Gap<T> | null {
  const worst = luckOfWorst(rows.length);
  const gaps = rows.flatMap((row): Gap<T>[] => {
    const foretold = row.by[forecast];
    const gap = foretold === null ? null : foretold - row.won;
    return gap === null ? [] : [{ ...row, gap, beyondLuck: Math.max(0, Math.abs(gap) - worst * row.luck) }];
  });
  const [largest = null] = gaps.sort(
    (a, b) => b.beyondLuck - a.beyondLuck || Math.abs(b.gap) - Math.abs(a.gap),
  );
  return largest;
}

/** The share of the Tactical combats that the side won which a number foretold; one that foretells neither is half right. */
function namedBy(teams: readonly TeamCompared[], forecast: Forecast): number | null {
  if (teams.length === 0 || teams.some(({ by }) => by[forecast] === null)) {
    return null;
  }
  const right = sum(teams, ({ by, fought, won }) => {
    const chance = by[forecast] ?? 0.5;
    return chance > 0.5 ? won : chance < 0.5 ? fought - won : fought / 2;
  });
  return right / sum(teams, ({ fought }) => fought);
}

/* What each thing is worth */

/** A Match-up in which one team had a thing and another one something else. */
interface Beside {
  readonly one: TeamCompared;
  readonly other: TeamCompared;
}

/**
 * How many times as high the odds to win are for the one teams as for the others in the same Match-ups, as its natural
 * logarithm, and the standard deviation of that. The Match-ups are laid beside each other one by one, since some are easier
 * than others for whoever fights there: this is the estimate of Mantel and Haenszel, with the variance of Robins, Breslow,
 * and Greenland. Null where the ones or the others always win, or never do, so that nothing can be told.
 */
function oddsBeside(pairs: readonly Beside[]): { readonly log: number; readonly deviation: number } | null {
  let [r, s, pr, mixed, qs] = [0, 0, 0, 0, 0];
  for (const { one, other } of pairs) {
    const all = one.fought + other.fought;
    const up = (one.won * (other.fought - other.won)) / all;
    const down = ((one.fought - one.won) * other.won) / all;
    const p = (one.won + other.fought - other.won) / all;
    r += up;
    s += down;
    pr += p * up;
    mixed += p * down + (1 - p) * up;
    qs += (1 - p) * down;
  }
  return r === 0 || s === 0
    ? null
    : {
        log: Math.log(r / s),
        deviation: Math.sqrt(pr / (2 * r * r) + mixed / (2 * r * s) + qs / (2 * s * s)),
      };
}

const wonShare = (teams: readonly TeamCompared[]): number =>
  sum(teams, ({ won }) => won) / sum(teams, ({ fought }) => fought);

/**
 * How many times as much somebody is worth by a thing, where a team with it is worth so many times as much, and those who
 * have it are such a part of what the team is worth without it.
 */
const ofThemselves = (times: number, part: number): number => Math.max(0, 1 + (times - 1) / part);

/** The part of the Combat rating of a team that is that of the third in it which gets another thing. */
function partOfThird(team: readonly AlikeAgents[], third: number, gdrs: GdrCatalog): number {
  let left = third;
  const those = team.map(({ agents, ...agent }) => {
    const count = Math.min(left, agents);
    left -= count;
    return { ...agent, agents: count };
  });
  return ratingOfTeam(those, gdrs) / ratingOfTeam(team, gdrs);
}

/** The Combat rating of a Standard Agent with a thing, where it makes an Agent of the Match-ups worth so many times as much. */
function ratingWith(kind: ChangedKind, what: string, times: number, gdrs: GdrCatalog): number {
  const { baseRating } = gdrs.combatRatingParameters;
  switch (kind) {
    case 'weapons':
      return gdrs.weapons.get(what)?.combatRating ?? baseRating;
    case 'armors':
      return ratingOfArmor(gdrs.armors.get(what)?.armor ?? 0, ratingRulesOf(gdrs));
    case 'explosives':
      return gdrs.explosives.find(({ id }) => id === what)?.combatRating ?? baseRating;
    default:
      return baseRating * times;
  }
}

/** The things of a kind that are Items, by their prices; none for a kind that has no price. */
const pricesOf = (kind: ChangedKind, gdrs: GdrCatalog): ReadonlyMap<string, number> =>
  new Map(
    [
      ...(kind === 'weapons' ? gdrs.weapons.values() : []),
      ...(kind === 'armors' ? gdrs.armors.values() : []),
      ...(kind === 'explosives' ? gdrs.explosives : []),
    ].flatMap(({ id, price }) => (price === null ? [] : [[id, price] as const])),
  );

/** The teams that show a change, each beside the team of the same Match-up that shows another one. */
function besideIn(teams: readonly TeamCompared[], change: Change, other: Change): readonly Beside[] {
  const counted = new Map(teams.map((team) => [team.team, team]));
  const matchUps = new Set(teams.map(({ matchUp }) => matchUp));
  return [...matchUps].flatMap((matchUp) => {
    const [a, b] = [change, other].map((each) => {
      const team = teamThatShows(matchUp, each);
      return team === undefined ? undefined : counted.get(team);
    });
    return a === undefined || b === undefined ? [] : [{ one: a, other: b }];
  });
}

function thingsCompared(
  teams: readonly TeamCompared[],
  kind: ChangedKind,
  by: HeldBy,
  gdrs: GdrCatalog,
): ThingsCompared {
  const measure = measureOf(kind, gdrs);
  const prices = pricesOf(kind, gdrs);
  /** Items stand by their prices, and what is itself a number by that. */
  const place = (what: string): number =>
    kind === 'exhaustion' || kind === 'numbers' ? Number(what) : (prices.get(what) ?? 0);
  const tried = new Set(
    teams.flatMap(({ team: { shows } }) =>
      shows.filter((change) => change.kind === kind && change.by === by).map(({ what }) => what),
    ),
  );
  const things = [...tried]
    .sort((a, b) => place(a) - place(b))
    .flatMap((what): ThingCompared[] => {
      const pairs = besideIn(teams, { kind, what, by }, { kind, what: measure, by });
      if (pairs.length === 0) {
        return [];
      }
      const ones = pairs.map(({ one }) => one);
      const part =
        by === 'all'
          ? 1
          : sum(pairs, ({ one: { matchUp }, other: { team } }) => {
              return partOfThird(team.team, thirdOf(sizeOf(matchUp.usual)), gdrs);
            }) / pairs.length;
      // What it does to the Combat rating of an Agent today, and what it should do by what came of the Combats.
      const today = ofThemselves(
        sum(pairs, ({ one, other }) => one.share / other.share) / pairs.length,
        part,
      );
      const rating = ratingWith(kind, what, today, gdrs);
      const odds = what === measure ? null : oddsBeside(pairs);
      const shown = odds === null ? 1 : Math.exp(odds.log / SHARE_POWER);
      return [
        {
          what,
          ...foretoldOf(ones),
          measureWon: wonShare(pairs.map(({ other }) => other)),
          rating,
          follows:
            what === measure
              ? { rating, luck: 0 }
              : odds === null || today === 0
                ? null
                : {
                    rating: (rating * ofThemselves(shown, part)) / today,
                    luck: (MOST_LUCK * odds.deviation * shown * rating) / (SHARE_POWER * part * today),
                  },
        },
      ];
    });
  return { kind, by, things };
}

/** Every two Items of a kind with different prices, whether they were fought with or not. */
export function pairsRated(kind: ChangedKind, gdrs: GdrCatalog): readonly PairRated[] {
  const items = [...pricesOf(kind, gdrs)].sort(([, a], [, b]) => a - b);
  return items.flatMap(([costlier, price], at) =>
    items
      .slice(0, at)
      .filter(([, less]) => less < price)
      .map(([cheaper]) => ({
        kind,
        cheaper,
        costlier,
        isRatedNoHigher: ratingWith(kind, costlier, 1, gdrs) <= ratingWith(kind, cheaper, 1, gdrs),
      })),
  );
}

const pairsCompared = (
  teams: readonly TeamCompared[],
  kind: ChangedKind,
  gdrs: GdrCatalog,
): readonly PairCompared[] => {
  const of = (what: string): Change => ({ kind, what, by: 'all' });
  const fought = pairsRated(kind, gdrs)
    .map((pair) => ({ pair, beside: besideIn(teams, of(pair.costlier), of(pair.cheaper)) }))
    .filter(({ beside }) => beside.length > 0);
  return fought.map(({ pair, beside }) => {
    const odds = oddsBeside(beside);
    const isLess = (luck: number): boolean => odds !== null && odds.log + luck * odds.deviation < 0;
    return {
      ...pair,
      cheaperWon: wonShare(beside.map(({ other }) => other)),
      costlierWon: wonShare(beside.map(({ one }) => one)),
      winsLess: isLess(MOST_LUCK),
      isSure: isLess(MOST_LUCK * luckOfWorst(fought.length)),
    };
  });
};

/** What the Tactical combats of all teams of a run tell, as far as they count; null where none does. */
export function comparisonOf(all: readonly TeamCompared[], gdrs: GdrCatalog): Comparison | null {
  const teams = all.filter(({ fought }) => fought > 0);
  if (teams.length === 0) {
    return null;
  }
  const byShare = grouped(teams, sharesBetween(SHARES), ({ share }, between) => isBetween(between, share));
  const judged = byShare.filter(({ of }) => isJudged(of));
  const sites = gdrs.missionSiteArchetypes.map((site) => ({
    id: site.id,
    name: site.name,
    level: levelOfSite(site, gdrs),
  }));
  const kinds = CHANGED_KINDS.filter((each) =>
    teams.some(({ team: { shows } }) => shows.some(({ kind }) => kind === each)),
  );
  const byName = <T extends { readonly name: string }>({ of, ...row }: ForetoldOf<T>) => ({
    ...row,
    of: of.name,
  });
  return {
    all: foretoldOf(teams),
    byShare,
    judged,
    byMoment: grouped(teams, MOMENTS, ({ matchUp }, { id }) => matchUp.moment === id).map(byName),
    byWay: grouped(teams, WAYS, ({ matchUp }, { id }) => matchUp.way === id).map(byName),
    bySite: grouped(
      teams,
      sites.sort((a, b) => (a.level ?? 0) - (b.level ?? 0)),
      ({ matchUp }, { id }) => matchUp.site === id,
    ),
    named: { rating: namedBy(teams, 'rating'), odds: namedBy(teams, 'odds') },
    largest: {
      rating: largestGap(judged, 'rating'),
      odds: largestGap(
        grouped(
          teams,
          [...new Set(teams.map(({ matchUp }) => matchUp))],
          ({ matchUp }, of) => matchUp === of,
        ),
        'odds',
      ),
    },
    things: kinds
      .flatMap((kind) => (['all', 'third'] as const).map((by) => thingsCompared(teams, kind, by, gdrs)))
      .filter(({ things }) => things.length > 0),
    pairs: kinds.flatMap((kind) => pairsCompared(teams, kind, gdrs)),
  };
}
