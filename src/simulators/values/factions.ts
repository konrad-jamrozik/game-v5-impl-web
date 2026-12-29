/**
 * VALUES, What follows from the values, Factions: from which Turn on each Faction does what, and how Panic, the money, the
 * Funding, and the strength of the Enemies are to be expected to grow over a Campaign.
 *
 * It is an estimate. Every duration and every interval that the game draws by chance has its mean here, each Response
 * Mission site of a Faction operation level is as likely as the others of it, and no Faction is Eliminated. What the
 * Player makes of it is assumed; see `FactionAssumptions`. Nothing here reads a browser.
 */
import {
  applyPendingPanicChange,
  archetypeEnemiesCombatRating,
  type FactionActivityLevelGdr,
  type GdrCatalog,
  type MissionSiteArchetypeGdr,
} from '../../engine/index.ts';
import { standardStart } from './economy.ts';
import { gainOf, turnsOfLead, victoryWay, type InvestigatingTeam } from './leads.ts';

/** As many Turns as the estimate looks ahead. */
const TURNS_AHEAD = 1_500;
/** What is to be expected is told for so many Turns together, since a Faction operation comes only every few Turns. */
export const TURNS_TOGETHER = 10;

/** What depends on the Player and is assumed for the estimate. */
export interface FactionAssumptions {
  /** How many of the Response Missions are Won, in percent; the others count as ignored or Lost. */
  readonly won: number;
  /** Whether the starting Funding counts, or only what changes it. */
  readonly withStartingFunding: boolean;
  /**
   * How many teams go from Lead to Lead of the Factions and Win each Initiative Mission in the last Turn before its
   * Mission site expires; each team takes one Faction after the other. And who is in each of them.
   */
  readonly teams: number;
  readonly team: InvestigatingTeam;
}

const mean = ([least, most]: readonly [number, number]): number => (least + most) / 2;

/** The FactionActivityLevels in the order in which a Faction goes through them. */
function levelsInOrder({ factionActivityLevels }: GdrCatalog): readonly FactionActivityLevelGdr[] {
  const order: FactionActivityLevelGdr[] = [];
  let level = [...factionActivityLevels.values()].find(({ lastsTurns }) => lastsTurns === 'per_faction');
  while (level !== undefined && !order.includes(level)) {
    order.push(level);
    level = level.next === null ? undefined : factionActivityLevels.get(level.next);
  }
  return order;
}

/** What a Faction does at a FactionActivityLevel, on average. */
interface ActivityFigures {
  readonly level: FactionActivityLevelGdr;
  /** How many Faction operations come in a Turn. */
  readonly operations: number;
  /** Which part of them is of each Faction operation level, in the order of these. */
  readonly shares: readonly number[];
  /** By how many percentage points one of them raises Panic when it is ignored or its Mission is Lost. */
  readonly panic: number;
  /** Which part of them ends the Campaign when it is ignored or its Mission is Lost. */
  readonly existential: number;
  /** The Turn from which on each Faction is at the level, in the order of the Factions; null for one that skips it. */
  readonly from: readonly (number | null)[];
}

export function activityFigures(gdrs: GdrCatalog): readonly ActivityFigures[] {
  const { factionArchetypes, factionOperationLevels } = gdrs;
  const order = levelsInOrder(gdrs);
  const from = factionArchetypes.map(({ initialLastsTurns }) => {
    let turn = 1;
    return order.map(({ lastsTurns }) => {
      const lasts = lastsTurns === 'per_faction' ? initialLastsTurns : lastsTurns;
      const entered = lasts !== null && lasts[1] === 0 ? null : turn;
      turn += lasts === null ? 0 : mean(lasts);
      return entered;
    });
  });
  return order.map((level, at) => {
    const { operationEveryTurns, operationLevelWeights } = level;
    const weights = operationLevelWeights.reduce((sum, [, weight]) => sum + weight, 0);
    const shares = factionOperationLevels.map((operation) =>
      operationEveryTurns === null || weights === 0
        ? 0
        : (operationLevelWeights.find(([key]) => key === operation.level)?.[1] ?? 0) / weights,
    );
    const over = (worth: (operation: (typeof factionOperationLevels)[number]) => number): number =>
      factionOperationLevels.reduce((sum, operation, i) => sum + (shares[i] ?? 0) * worth(operation), 0);
    return {
      level,
      operations: operationEveryTurns === null ? 0 : 1 / mean(operationEveryTurns),
      shares,
      panic: over(({ onIgnoredOrLost }) => onIgnoredOrLost.panicIncreaseHundredths / 100),
      existential: over(({ onIgnoredOrLost }) => (onIgnoredOrLost.defeat ? 1 : 0)),
      from: from.map((turns) => turns[at] ?? null),
    };
  });
}

/** What a Faction does in a Turn: that of the last FactionActivityLevel which it has entered by then. */
const doneIn = (
  activity: readonly ActivityFigures[],
  faction: number,
  turn: number,
): ActivityFigures | undefined =>
  activity.findLast(({ from }) => (from[faction] ?? Number.POSITIVE_INFINITY) <= turn);

/** How many operations of all Factions come in a Turn on average, of each Faction operation level, in the order of these. */
export function operationsByTurn(gdrs: GdrCatalog): (turn: number) => readonly number[] {
  const activity = activityFigures(gdrs);
  return (turn) => {
    const does = gdrs.factionArchetypes.map((_faction, at) => doneIn(activity, at, turn));
    return gdrs.factionOperationLevels.map((_level, i) =>
      does.reduce((sum, each) => sum + (each?.operations ?? 0) * (each?.shares[i] ?? 0), 0),
    );
  };
}

/** A kind of Response Mission site, with the place of its Faction operation level among all of them. */
interface ResponseSite {
  readonly site: MissionSiteArchetypeGdr;
  readonly level: number;
  /** The Combat rating of its Enemies on their ground. */
  readonly rating: number;
}

/** The kinds of Response Mission sites, those with the weakest Enemies first. */
export const responseSites = (gdrs: GdrCatalog): readonly ResponseSite[] =>
  gdrs.missionSiteArchetypes
    .filter(({ kind }) => kind === 'response')
    .map((site) => ({
      site,
      level: gdrs.factionOperationLevels.findIndex(({ level }) => level === site.operationLevel),
      rating: archetypeEnemiesCombatRating(site, gdrs),
    }))
    .sort((a, b) => a.rating - b.rating);

/** How many of some operations lead to each of these sites: each is as likely as the others of its level. */
export const sitesOfOperations = (
  operations: readonly number[],
  sites: readonly ResponseSite[],
): readonly (ResponseSite & { readonly count: number })[] =>
  sites.flatMap((site) => {
    const count = (operations[site.level] ?? 0) / sites.filter(({ level }) => level === site.level).length;
    return count > 0 ? [{ ...site, count }] : [];
  });

/** An Initiative Mission that a team Wins on its way. */
interface InitiativeWin {
  readonly site: string;
  readonly faction: string;
  readonly created: number;
  readonly won: number;
  readonly rating: number;
}

/** The Turn in which something comes about after so many Turns, which need not be whole. */
const turnAt = (turns: number): number => Math.max(1, Math.ceil(turns - 1e-9));

/**
 * The Initiative Missions of teams that do nothing else: the Leads before those of the Factions come first, and then each
 * Faction, in their order, falls to the team that is free first. A Lead takes a team its mean Turns.
 */
function initiativeWins(gdrs: GdrCatalog, { teams, team }: FactionAssumptions): readonly InitiativeWin[] {
  const gain = gainOf(team, gdrs);
  if (gain === 0) {
    return [];
  }
  const { before, ofFactions } = victoryWay(gdrs);
  const start = before.reduce((sum, lead) => sum + (turnsOfLead(lead, gain, gdrs) ?? 0), 0);
  const free = Array.from({ length: Math.max(1, Math.min(ofFactions.length, teams)) }, () => start);
  const wins: InitiativeWin[] = [];
  ofFactions.forEach((leads, at) => {
    const own = free.indexOf(Math.min(...free));
    let now = free[own] ?? start;
    for (const lead of leads) {
      now += turnsOfLead(lead, gain, gdrs) ?? 0;
      const site = gdrs.missionSiteArchetypes.find(({ id }) => id === lead.onCompletion.createMissionSite);
      if (site !== undefined) {
        const created = turnAt(now);
        now += site.expiresInTurns;
        wins.push({
          site: site.id,
          faction: gdrs.factionArchetypes[at]?.id ?? '',
          created,
          won: turnAt(now),
          rating: archetypeEnemiesCombatRating(site, gdrs),
        });
      }
    }
    free[own] = now;
  });
  return wins;
}

/** Which part of the Response Missions of some Turns the told Combat ratings are not exceeded by, in percent. */
export const RATING_SHARES = [50, 70, 90] as const;

/** What is to be expected of `TURNS_TOGETHER` Turns. */
export interface TurnsForecast {
  readonly from: number;
  readonly to: number;
  /** How many Faction operations come, of each Faction operation level, in the order of these. */
  readonly operations: readonly number[];
  /** What the Won Response Missions bring, in these Turns and in all Turns so far. */
  readonly money: number;
  readonly moneySoFar: number;
  /** By how much they and the others change the Funding, the Funding after them, and all of it received so far. */
  readonly fundingChange: number;
  readonly funding: number;
  readonly fundingReceived: number;
  /** Panic at their end, in percent. */
  readonly panic: number;
  /** The Combat rating that each of `RATING_SHARES` of their Response Missions does not exceed; null without any. */
  readonly ratings: readonly (number | null)[];
  /** The strongest Mission site that they can bring, and the chance, from 0 to 1, that it comes at least once. */
  readonly strongest: { readonly site: string; readonly rating: number; readonly chance: number } | null;
  /** The same of the Initiative Missions of the teams, and the one with the highest Combat rating so far. */
  readonly initiative: {
    readonly money: number;
    readonly moneySoFar: number;
    readonly fundingChange: number;
    readonly fundingSoFar: number;
    readonly fundingReceived: number;
    readonly strongest: InitiativeWin | null;
  };
}

export interface FactionForecast {
  readonly turns: readonly TurnsForecast[];
  /** The Panic limit, in percent. */
  readonly panicLimit: number;
  /** The first Turn in which Panic is expected to be at its limit; null where it is not within `TURNS_AHEAD` Turns. */
  readonly panicAtLimit: number | null;
  /** The first Turn in which an operation can come that ends the Campaign unless its Mission is Won. */
  readonly existentialFrom: number | null;
  /** The Turn by which such an operation has ended half of all Campaigns. */
  readonly halfEnded: number | null;
  /** The Turn in which the last Initiative Mission against each Faction is Won, in the order of the Factions. */
  readonly wayDone: readonly (number | null)[];
}

/** The Combat rating that each of `RATING_SHARES` of some Missions does not exceed, the weakest first; null without any. */
export function ratingsNotExceeded(
  missions: readonly { readonly rating: number; readonly count: number }[],
): readonly (number | null)[] {
  const all = missions.reduce((sum, { count }) => sum + count, 0);
  return RATING_SHARES.map((share) => {
    let sum = 0;
    for (const { rating, count } of missions) {
      sum += count;
      if (sum >= (share / 100) * all - 1e-9) {
        return rating;
      }
    }
    return null;
  });
}

/** What is to be expected of the Factions over a Campaign. */
export function factionForecast(gdrs: GdrCatalog, assumed: FactionAssumptions): FactionForecast {
  const levels = gdrs.factionOperationLevels;
  const activity = activityFigures(gdrs);
  const won = Math.min(100, Math.max(0, assumed.won)) / 100;
  const panicLimit = gdrs.endingParameters.defeatAtPanicPct;
  const start = assumed.withStartingFunding ? standardStart(gdrs).startingFunding : 0;
  const wins = initiativeWins(gdrs, assumed);
  const sites = responseSites(gdrs);

  let panicHundredths = 0;
  let funding = start;
  let goesOn = 1;
  let panicAtLimit: number | null = null;
  let existentialFrom: number | null = null;
  let halfEnded: number | null = null;
  let moneySoFar = 0;
  let fundingReceived = 0;
  const soFar = { money: 0, funding: 0, received: 0 };
  const turns: TurnsForecast[] = [];
  for (let from = 1; from <= TURNS_AHEAD; from += TURNS_TOGETHER) {
    const to = from + TURNS_TOGETHER - 1;
    const operations = levels.map(() => 0);
    const before = funding;
    let received = 0;
    for (let turn = from; turn <= to; turn += 1) {
      const coming = levels.map(() => 0);
      let raised = 0;
      gdrs.factionArchetypes.forEach((_faction, at) => {
        const does = doneIn(activity, at, turn);
        if (does === undefined || does.operations === 0) {
          return;
        }
        raised += does.operations * does.panic * (1 - won);
        goesOn *= 1 - Math.min(1, does.operations * does.existential * (1 - won));
        if (does.existential > 0) {
          existentialFrom ??= turn;
        }
        does.shares.forEach((share, i) => {
          coming[i] = (coming[i] ?? 0) + does.operations * share;
        });
      });
      panicHundredths = applyPendingPanicChange(panicHundredths, 100 * raised);
      panicAtLimit ??= panicHundredths >= 100 * panicLimit ? turn : null;
      halfEnded ??= goesOn <= 0.5 ? turn : null;
      coming.forEach((count, i) => {
        operations[i] = (operations[i] ?? 0) + count;
        const level = levels[i];
        funding +=
          count * (won * (level?.onWin.funding ?? 0) + (1 - won) * (level?.onIgnoredOrLost.funding ?? 0));
      });
      received += funding;
    }
    const money = operations.reduce((sum, count, i) => sum + count * won * (levels[i]?.onWin.money ?? 0), 0);
    moneySoFar += money;
    fundingReceived += received;

    const possible = sitesOfOperations(operations, sites);
    const last = possible.at(-1);
    const strongest = possible.find(({ rating }) => rating === last?.rating) ?? null;

    const inThese = wins.filter(({ won: turn }) => turn >= from && turn <= to);
    const rewardOf = ({ site }: InitiativeWin) =>
      gdrs.missionSiteArchetypes.find(({ id }) => id === site)?.onWin ?? { money: 0, funding: 0 };
    const initiativeMoney = inThese.reduce((sum, win) => sum + rewardOf(win).money, 0);
    const initiativeFunding = inThese.reduce((sum, win) => sum + rewardOf(win).funding, 0);
    soFar.money += initiativeMoney;
    // The Funding of a win is received in each Turn from the one in which it is Won.
    soFar.received += soFar.funding * TURNS_TOGETHER;
    soFar.received += inThese.reduce((sum, win) => sum + (to - win.won + 1) * rewardOf(win).funding, 0);
    soFar.funding += initiativeFunding;
    const created = wins.filter((win) => win.created <= to);
    const highest = Math.max(...created.map(({ rating }) => rating));

    turns.push({
      from,
      to,
      operations,
      money,
      moneySoFar,
      fundingChange: funding - before,
      funding,
      fundingReceived,
      panic: panicHundredths / 100,
      ratings: ratingsNotExceeded(possible),
      strongest:
        strongest === null
          ? null
          : {
              site: strongest.site.id,
              rating: strongest.rating,
              // Operations that come independently of each other: none of them comes with the chance e to the power of
              // minus as many as are expected.
              chance: 1 - Math.exp(-strongest.count),
            },
      initiative: {
        money: initiativeMoney,
        moneySoFar: soFar.money,
        fundingChange: initiativeFunding,
        fundingSoFar: soFar.funding,
        fundingReceived: soFar.received,
        strongest: created.find(({ rating }) => rating === highest) ?? null,
      },
    });
  }
  return {
    turns,
    panicLimit,
    panicAtLimit,
    existentialFrom,
    halfEnded,
    wayDone: gdrs.factionArchetypes.map(
      ({ id }) => wins.findLast(({ faction }) => faction === id)?.won ?? null,
    ),
  };
}
