/**
 * ASIM, Comparison: what many Combats of the same two sides came to: how far their ends lie apart within a kind of
 * Combat, and whether the two kinds end differently or only differ as chance has it. Nothing here reads a browser.
 */
import type { CombatOutcome } from '../../engine/index.ts';
import type { CombatEnd, CombatKind, PersonAfter } from './run.ts';
import type { WhatIfCombat } from './what-if.ts';

export const OUTCOMES: readonly CombatOutcome[] = ['Won', 'Retreated', 'Wiped'];

/* What is measured of a Combat */

const count = (side: readonly PersonAfter[], condition: PersonAfter[0]): number =>
  side.filter(([is]) => is === condition).length;

export const deadOf = (side: readonly PersonAfter[]): number => count(side, 2);
export const incapacitatedOf = (side: readonly PersonAfter[]): number => count(side, 1);
export const ableOf = (side: readonly PersonAfter[]): number => count(side, 0);

/** The share of the Health with which some Combatants started that they lost, from 0 to 1. */
export function healthLostOf(side: readonly PersonAfter[]): number {
  const left = side.reduce((sum, [, health]) => sum + health, 0);
  const lost = side.reduce((sum, [, , taken]) => sum + taken, 0);
  return left + lost === 0 ? 0 : lost / (left + lost);
}

export interface Measure {
  readonly id: 'agentsOut' | 'agentsDead' | 'agentsHealthLost' | 'enemiesAble' | 'rounds';
  readonly name: string;
  readonly tooltip: string;
  /** A share is told as a percentage; everything else is a whole number. */
  readonly isShare: boolean;
  /** Whether a higher value is worse for the Agency; null where it is neither. */
  readonly worseHigher: boolean | null;
  readonly of: (end: CombatEnd, roundTime: number) => number;
}

/** How many Combat rounds a Combat took, the one in which it ended included. */
export const roundsOf = ({ time }: Pick<CombatEnd, 'time'>, roundTime: number): number =>
  Math.ceil(time / roundTime);

export const MEASURES: readonly Measure[] = [
  {
    id: 'agentsOut',
    name: 'Agents out of the fight',
    tooltip: 'Agents who were dead or Incapacitated at the end',
    isShare: false,
    worseHigher: true,
    of: ({ agents }) => agents.length - ableOf(agents),
  },
  {
    id: 'agentsDead',
    name: 'Agents dead',
    tooltip: 'Agents who were dead at the end',
    isShare: false,
    worseHigher: true,
    of: ({ agents }) => deadOf(agents),
  },
  {
    id: 'agentsHealthLost',
    name: 'Health lost by the Agents',
    tooltip: 'The share of the Health with which the Agents started that they lost, all of them together',
    isShare: true,
    worseHigher: true,
    of: ({ agents }) => healthLostOf(agents),
  },
  {
    id: 'enemiesAble',
    name: 'Enemies still Able to fight',
    tooltip: 'Enemies who were neither dead nor Incapacitated at the end',
    isShare: false,
    worseHigher: true,
    of: ({ enemies }) => ableOf(enemies),
  },
  {
    id: 'rounds',
    name: 'Combat rounds',
    tooltip: 'How many Combat rounds the Combat took',
    isShare: false,
    worseHigher: null,
    of: (end, roundTime) => roundsOf(end, roundTime),
  },
];

/* How far values lie apart */

export interface Spread {
  readonly n: number;
  readonly least: number;
  readonly lowerQuarter: number;
  readonly median: number;
  readonly upperQuarter: number;
  readonly most: number;
  readonly mean: number;
}

/** The value below which a share of some sorted values lies, between two of them where it falls there. */
export function quantile(sorted: ArrayLike<number>, share: number): number {
  const at = share * (sorted.length - 1);
  const [below, above] = [sorted[Math.floor(at)] ?? 0, sorted[Math.ceil(at)] ?? 0];
  return below + (above - below) * (at - Math.floor(at));
}

/** How some values lie; null for none. */
export function spreadOf(values: readonly number[]): Spread | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  return {
    n: sorted.length,
    least: sorted[0] ?? 0,
    lowerQuarter: quantile(sorted, 0.25),
    median: quantile(sorted, 0.5),
    upperQuarter: quantile(sorted, 0.75),
    most: sorted.at(-1) ?? 0,
    mean: sorted.reduce((sum, value) => sum + value, 0) / sorted.length,
  };
}

/* Whether two kinds differ */

/** Numbers from 0 to 1 as if by chance, but always the same ones. */
function dealer(): () => number {
  let state = 0x9e3779b9;
  return () => {
    // xorshift32
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 2 ** 32;
  };
}

/**
 * How often chance alone sets the means of two groups as far apart as they are, from 0 to 1: the values of both are dealt
 * out anew many times, `shuffles`, into two groups as large as they were. Null where a group is too small to tell. The
 * same values always give the same answer.
 */
export function chanceOfGap(a: readonly number[], b: readonly number[], shuffles = 4_000): number | null {
  if (a.length < 3 || b.length < 3) {
    return null;
  }
  const all = [...a, ...b];
  const total = all.reduce((sum, value) => sum + value, 0);
  const gapOf = (sumOfFirst: number): number =>
    Math.abs(sumOfFirst / a.length - (total - sumOfFirst) / b.length);
  // A little less than the gap itself, so that no rounding loses one that is as large.
  const gap = gapOf(a.reduce((sum, value) => sum + value, 0)) * (1 - 1e-9);
  const next = dealer();
  let asFar = 0;
  for (let shuffle = 0; shuffle < shuffles; shuffle += 1) {
    let sum = 0;
    for (let place = 0; place < a.length; place += 1) {
      const other = place + Math.floor(next() * (all.length - place));
      const taken = all[other] ?? 0;
      all[other] = all[place] ?? 0;
      all[place] = taken;
      sum += taken;
    }
    if (gapOf(sum) >= gap) {
      asFar += 1;
    }
  }
  return asFar / shuffles;
}

/**
 * The same for two groups whose values belong together in pairs, by the gap within each pair: how often chance alone brings
 * the gaps together as far to that side as they are, when a coin decides the sign of each. It is 1 where all gaps are 0.
 */
export function chanceOfSigns(gaps: readonly number[], flips = 4_000): number {
  const far = Math.abs(gaps.reduce((sum, gap) => sum + gap, 0)) * (1 - 1e-9);
  const next = dealer();
  let asFar = 0;
  for (let flip = 0; flip < flips; flip += 1) {
    if (gaps.reduce((sum, gap) => sum + (next() < 0.5 ? gap : -gap), 0) >= far) {
      asFar += 1;
    }
  }
  return asFar / flips;
}

/** What `chanceOfGap` means for the two kinds: they differ, they probably do, or nothing shows that they do. */
export type Difference = 'certain' | 'probable' | 'none';

export const differenceOf = (chance: number): Difference =>
  chance < 0.01 ? 'certain' : chance < 0.05 ? 'probable' : 'none';

/* What the Combats of one kind have in common */

/** How far the Combats of one kind hang on chance. */
export interface Steadiness {
  readonly n: number;
  readonly outcomes: Readonly<Record<CombatOutcome, number>>;
  /** The most frequent Combat outcome, and its share. */
  readonly usual: CombatOutcome;
  readonly usualShare: number;
  /** How many Agents were out of the fight at the end. */
  readonly agentsOut: Spread;
  /** How far the half of the Combats in the middle lie apart by the Agents out of the fight. */
  readonly lossesVary: 'hardly' | 'somewhat' | 'wildly';
}

/**
 * Up to which share of the Agents the losses hardly vary, and up to which they do so somewhat. One Agent more or less is
 * never more than somewhat, though they are a third of a team of three.
 */
const HARDLY = 0.1;
const SOMEWHAT = 0.25;

export function steadinessOf(ends: readonly CombatEnd[]): Steadiness | null {
  const agentsOut = spreadOf(ends.map(({ agents }) => agents.length - ableOf(agents)));
  const first = ends[0];
  if (agentsOut === null || first === undefined) {
    return null;
  }
  const outcomes: Record<CombatOutcome, number> = { Won: 0, Retreated: 0, Wiped: 0 };
  for (const { outcome } of ends) {
    outcomes[outcome] += 1;
  }
  const usual = OUTCOMES.reduce((most, each) => (outcomes[each] > outcomes[most] ? each : most));
  const apart = agentsOut.upperQuarter - agentsOut.lowerQuarter;
  const { length: agents } = first.agents;
  return {
    n: ends.length,
    outcomes,
    usual,
    usualShare: outcomes[usual] / ends.length,
    agentsOut,
    lossesVary:
      apart <= HARDLY * agents ? 'hardly' : apart <= Math.max(1, SOMEWHAT * agents) ? 'somewhat' : 'wildly',
  };
}

/** The ends of the Combats of one kind. */
export const endsOf = (combats: readonly WhatIfCombat[], kind: CombatKind): readonly CombatEnd[] =>
  combats.filter((combat) => combat.kind === kind).map(({ end }) => end);

/* What becomes of each Agent */

/** What some Combats came to for one Agent. */
export interface AgentFate {
  readonly n: number;
  /** In which shares of the Combats they were dead, and Incapacitated, at the end. */
  readonly dead: number;
  readonly incapacitated: number;
  /** The mean share of their Health that they lost. */
  readonly healthLost: number;
}

export function fateOf(ends: readonly CombatEnd[], agent: number): AgentFate | null {
  const persons = ends.flatMap(({ agents }) => {
    const person = agents[agent];
    return person === undefined ? [] : [person];
  });
  return persons.length === 0
    ? null
    : {
        n: persons.length,
        dead: deadOf(persons) / persons.length,
        incapacitated: incapacitatedOf(persons) / persons.length,
        healthLost: persons.reduce((sum, person) => sum + healthLostOf([person]), 0) / persons.length,
      };
}
