/**
 * BPASS, Balance targets: what the game has to reach, and whether it does by what was measured. Each measured value comes
 * with the bounds between which chance lets the true one lie, so that a Balance target is met, or missed, only where chance
 * does not explain it. Only the Game designer sets a Balance target, in BPASS, AIEXPECT, or ODDS, and it is written down
 * here after them.
 */
import { luckOf, luckOfWorst } from '../src/simulators/match-ups/comparing.ts';
import { quantile } from '../src/simulators/runs/comparing.ts';
import { lossShareOf, type RunDigest } from '../src/simulators/runs/summary.ts';
import { FIRST_TURNS } from './limit-cases.ts';

/** BPASS: so many Turns of a Campaign are played for tier 3; Panic and Armor are read after `FIRST_TURNS` of them. */
export const EARLY_TURNS = 150;

/** BPASS: the Limit cases, which come before the Balance tiers, and the four of these. */
export type Tier = 'limits' | '1' | '2' | '3' | '4';
export const TIERS: Readonly<Record<Tier, string>> = {
  limits: 'Limit cases',
  1: '1. Weapons and Armor',
  2: '2. Single Missions',
  3: `3. The first ${EARLY_TURNS} Turns`,
  4: '4. Whole Campaigns',
};

/** The tiers that an option of a command names, with commas between them. */
export const tiersGiven = (option: string, given: string): readonly Tier[] =>
  given.split(',').map((each) => {
    const tier = (Object.keys(TIERS) as Tier[]).find((known) => known === each.trim());
    if (tier === undefined) {
      throw new Error(`--${option} takes limits, 1, 2, 3, and 4, with commas, not ${given}.`);
    }
    return tier;
  });

/** From which value on the game reaches it, and up to which. */
export interface Target {
  readonly least?: number;
  readonly most?: number;
}

interface BalanceTarget {
  readonly tier: Tier;
  readonly what: string;
  readonly target: Target;
  readonly unit?: '%';
}

/** The Faction operation level of the first Response Mission sites that cost much Panic. */
const EARLY_LEVEL = 3;
/** AIEXPECT, Expectations: with such a Loss share, in percent, a Campaign still has to be won. */
const MANY_LOSSES = 30;

/** Of the pairs of Items of a kind of which one costs more. */
const winsLess = (kind: string) =>
  ({ tier: '1', what: `${kind}: costs more, but wins less`, target: { most: 0 } }) as const;
const ratedNoHigher = (kind: string) =>
  ({
    tier: '1',
    what: `${kind}: costs more, but its Combat rating is not higher`,
    target: { most: 0 },
  }) as const;

/** Of the pairs of Items of a kind of which one has the higher Combat rating. */
const ratedWrong = (kind: string) =>
  ({ tier: '1', what: `${kind}: rated higher, but does not win more`, target: { most: 0 } }) as const;

/** Every Balance target, by the name by which a command is told of it. The last three are the Expectations of AIEXPECT. */
export const TARGETS = {
  'least-won': {
    tier: 'limits',
    what: 'Fewest Missions Won with which a Campaign can end in Victory',
    target: { most: 70 },
    unit: '%',
  },
  'weapons-win-less': winsLess('Weapons'),
  'armors-win-less': winsLess('Armors'),
  'explosives-win-less': winsLess('Explosives'),
  'weapons-rated-lower': ratedNoHigher('Weapons'),
  'armors-rated-lower': ratedNoHigher('Armors'),
  'explosives-rated-lower': ratedNoHigher('Explosives'),
  'weapons-rated-wrong': ratedWrong('Weapons'),
  'armors-rated-wrong': ratedWrong('Armors'),
  'explosives-rated-wrong': ratedWrong('Explosives'),
  'combatants-rated-wrong': {
    tier: '1',
    what: 'Groups of Combatants: rated higher, but does not win more',
    target: { most: 0 },
  },
  'odds-off': {
    tier: '2',
    what: 'Odds of a Mission off the most, in wins of 100 Combats',
    target: { most: 5 },
  },
  panic: { tier: '3', what: `Panic after Turn ${FIRST_TURNS}`, target: { most: 20 }, unit: '%' },
  'responses-won': {
    tier: '3',
    what: `Response Mission sites of operation level ${EARLY_LEVEL} whose Mission is Won`,
    target: { least: 50 },
    unit: '%',
  },
  armored: {
    tier: '3',
    what: `Agents who wear Armor after Turn ${FIRST_TURNS}`,
    target: { least: 50 },
    unit: '%',
  },
  victories: { tier: '4', what: 'Campaigns won', target: { least: 80 }, unit: '%' },
  'victory-turn': { tier: '4', what: 'Turn of the Victory', target: { least: 250, most: 350 } },
  'through-losses': {
    tier: '4',
    what: `Campaigns won with at most ${100 - MANY_LOSSES}% of the Missions Won`,
    target: { least: 1 },
  },
} as const satisfies Readonly<Record<string, BalanceTarget>>;
export type TargetId = keyof typeof TARGETS;

/** BPASS, Former Balance targets: those that are measured no more, which a kept Balance pass may still tell of. */
const FORMER: Readonly<Record<string, BalanceTarget>> = {
  'rating-off': {
    tier: '2',
    what: 'Combat rating of a team off the most, in wins of 100 Combats (no Balance target any more)',
    target: { most: 10 },
  },
};

/** A Balance target by its name, as all of them are alike. */
export const targetOf = (id: TargetId): BalanceTarget => FORMER[id] ?? TARGETS[id];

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

/** Some Campaigns with Assumed odds of so many percent, and how many of them were won. */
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
  turn: number = FIRST_TURNS,
): Measured | null =>
  middleOf(
    campaigns.flatMap(({ overTime }) => {
      const values = overTime.get(measure) ?? [];
      const value = values[Math.min(turn, values.length) - 1];
      return value === undefined || Number.isNaN(value) ? [] : [value];
    }),
  );

/** How many of the first Response Mission sites that cost much Panic had their Mission Won. */
export function responsesWon(campaigns: readonly Pick<RunDigest, 'sites'>[]): Measured | null {
  const sites = campaigns
    .flatMap((campaign) => campaign.sites)
    .filter((site) => site.kind === 'Response' && site.level === EARLY_LEVEL && site.created <= EARLY_TURNS);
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
