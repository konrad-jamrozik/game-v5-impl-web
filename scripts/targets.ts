/**
 * BALANCE, Balance targets: what the game has to reach, and whether it does by what was measured. Each measured value comes
 * with the bounds between which chance lets the true one lie, so that a Balance target is met, or missed, only where chance
 * does not explain it. Only the Game designer sets a Balance target, in BALANCE, AIEXPECT, or QCOMBAT, and it is written
 * down here after them.
 */
import { luckOf, luckOfWorst } from '../src/simulators/match-ups/comparing.ts';
import { quantile } from '../src/simulators/runs/comparing.ts';
import { lossShareOf, type RunDigest } from '../src/simulators/runs/summary.ts';

/** BALANCE: the Limit cases, which come before the Balance tiers, and the four of these. */
export type Tier = 'limits' | '1' | '2' | '3' | '4';
export const TIERS: Readonly<Record<Tier, string>> = {
  limits: 'Limit cases',
  1: '1. Weapons and Armor',
  2: '2. Single Missions',
  3: '3. The first 100 Turns',
  4: '4. Whole Campaigns',
};

/** From which value on the game reaches it, and up to which. */
export interface Target {
  readonly least?: number;
  readonly most?: number;
}

export const TARGETS = {
  /** In percent of the Missions. */
  leastWon: { most: 70 },
  /** Pairs of Items. */
  winsLess: { most: 0 },
  ratedNoHigher: { most: 0 },
  /** Of a hundred Combats. */
  ratingOff: { most: 10 },
  /** QCOMBAT, How exact they are. */
  oddsOff: { most: 5 },
  /** In percent. */
  panic: { most: 20 },
  responsesWon: { least: 50 },
  armored: { least: 50 },
  /** AIEXPECT, Expectations: in percent of the Campaigns, and at least one Victory with many Missions not Won. */
  victories: { least: 80 },
  victoryTurn: { least: 250, most: 350 },
  throughLosses: { least: 1 },
} as const satisfies Readonly<Record<string, Target>>;

/** AIEXPECT, Expectations: with such a Loss share, in percent, a Campaign still has to be won. */
export const MANY_LOSSES = 30;

/** What was measured, and between which values the true one lies in 95 of 100 cases. */
export interface Measured {
  readonly value: number;
  readonly from: number;
  readonly to: number;
}

export type Verdict = 'met' | 'missed' | 'open';

export const verdictOf = (
  { least = -Infinity, most = Infinity }: Target,
  { from, to }: Pick<Measured, 'from' | 'to'>,
): Verdict => (from >= least && to <= most ? 'met' : to < least || from > most ? 'missed' : 'open');

/** What chance has no part in. */
export const exactly = (value: number): Measured => ({ value, from: value, to: value });

/** Which part of some Combats, Missions, or Campaigns was Won, in percent; null for none at all. */
export function shareOf(won: number, all: number): Measured | null {
  if (all === 0) {
    return null;
  }
  const [share, luck] = [won / all, luckOf(won, all)];
  return { value: 100 * share, from: 100 * Math.max(0, share - luck), to: 100 * Math.min(1, share + luck) };
}

/** Beyond either end of a range the true value lies in at most so many of all cases. */
const BEYOND = 0.025;

/** What stands in the middle of some values, and between which two of them the middle of all there could be lies. */
function middleOf(values: readonly number[]): Measured | null {
  const { length } = values;
  if (length === 0) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  // How often chance puts so few values on one side of the true middle, as a coin falls: none of them, one, and so on.
  let few = 0;
  let chance = 0.5 ** length;
  for (let sum = chance; sum <= BEYOND; sum += chance) {
    few += 1;
    chance *= (length - few + 1) / few;
  }
  return {
    value: quantile(sorted, 0.5),
    from: sorted[few - 1] ?? -Infinity,
    to: sorted[length - few] ?? Infinity,
  };
}

/** How far a number is off where it is off the most, by how far it is off each time and how far chance may move that. */
export function farthestOff(
  rows: readonly { readonly gap: number; readonly luck: number }[],
): Measured | null {
  if (rows.length === 0) {
    return null;
  }
  const worst = luckOfWorst(rows.length);
  const most = (of: (row: (typeof rows)[number]) => number): number => Math.max(0, ...rows.map(of));
  return {
    value: most(({ gap }) => Math.abs(gap)),
    from: most(({ gap, luck }) => Math.abs(gap) - worst * luck),
    to: most(({ gap, luck }) => Math.abs(gap) + worst * luck),
  };
}

/* The Limit cases */

/** Some Campaigns in which dice let such a share of the Missions be Won, in percent, and how many of them were won. */
interface CampaignsByDice {
  readonly won: number;
  readonly campaigns: number;
  readonly victories: number;
}

/** A Campaign can be won in which at least so many of a hundred are. */
const POSSIBLE_FROM = 10;

/** The least share of the Missions Won with which a Campaign can still be won; infinite where none of the cases can. */
export function leastWonOf(cases: readonly CampaignsByDice[]): Measured | null {
  const shares = cases.flatMap(({ won, campaigns, victories }) => {
    const share = shareOf(victories, campaigns);
    return share === null ? [] : [{ won, share }];
  });
  const leastBy = (bound: keyof Measured): number =>
    Math.min(...shares.filter(({ share }) => share[bound] >= POSSIBLE_FROM).map(({ won }) => won));
  return shares.length === 0 ? null : { value: leastBy('value'), from: leastBy('to'), to: leastBy('from') };
}

/* The Campaigns of an Autopilot AI */

/**
 * What stands in the middle of the Campaigns for one of `TIME_MEASURES` after a Turn. One that ended earlier counts with
 * how it stood at its end.
 */
export const middleAfter = (
  campaigns: readonly Pick<RunDigest, 'overTime'>[],
  measure: string,
  turn: number,
): Measured | null =>
  middleOf(
    campaigns.flatMap(({ overTime }) => {
      const values = overTime.get(measure) ?? [];
      const value = values[Math.min(turn, values.length) - 1];
      return value === undefined || Number.isNaN(value) ? [] : [value];
    }),
  );

/** How many of the Response Mission sites of an operation level that came up to a Turn had their Mission Won. */
export function responsesWon(
  campaigns: readonly Pick<RunDigest, 'sites'>[],
  level: number,
  turn: number,
): Measured | null {
  const sites = campaigns
    .flatMap((campaign) => campaign.sites)
    .filter((site) => site.kind === 'Response' && site.level === level && site.created <= turn);
  return shareOf(sites.filter(({ result }) => result === 'Won').length, sites.length);
}

export const isVictory = ({ ending }: Pick<RunDigest, 'ending'>): boolean => ending?.ending === 'Victory';

/** The Turn of the Victory in the middle of the Campaigns that were won. */
export const victoryTurnOf = (campaigns: readonly Pick<RunDigest, 'ending'>[]): Measured | null =>
  middleOf(campaigns.flatMap((campaign) => (isVictory(campaign) ? [campaign.ending?.turn ?? 0] : [])));

/** How many Campaigns were won although many of their Missions were not. */
export const throughLosses = (campaigns: readonly Pick<RunDigest, 'ending' | 'sites'>[]): Measured =>
  exactly(
    campaigns.filter((campaign) => isVictory(campaign) && 100 * (lossShareOf(campaign) ?? 0) >= MANY_LOSSES)
      .length,
  );
