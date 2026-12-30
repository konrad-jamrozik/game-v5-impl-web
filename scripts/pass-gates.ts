/**
 * BPASS, Three gates for a Variant: whether a Variant brings the game closer to a Balance target than what it is laid
 * beside, by an estimate, by a small sample, and by the full one. Chance moves every sample, so a Variant counts as closer or
 * as farther only where chance does not explain it. Campaigns are compared in pairs, each with the one that had the same
 * seed, which takes out part of the chance.
 */
import type { GdrCatalog } from '../src/gdr/index.ts';
import { pairsRated } from '../src/simulators/match-ups/comparing.ts';
import { chanceOfSigns } from '../src/simulators/runs/comparing.ts';
import type { RunDigest } from '../src/simulators/runs/summary.ts';
import { USUAL_CAMPAIGN, campaignEstimate } from '../src/simulators/values/campaign-estimate.ts';
import { FIRST_TURNS } from './limit-cases.ts';
import type { GateDone } from './pass.ts';
import {
  CAMPAIGNS,
  ITEMS,
  numberText,
  targetText,
  type CountedCampaign,
  type TargetLine,
  type TargetsTold,
} from './target-lines.ts';
import {
  exactly,
  isVictory,
  middleAfter,
  responsesWon,
  targetOf,
  throughLosses,
  verdictOf,
  type Measured,
  type TargetId,
} from './targets.ts';

type Nearer = GateDone['nearer'];

/** How far a value is off a Balance target; 0 where it meets it. */
function offBy(id: TargetId, value: number): number {
  const { least = -Infinity, most = Infinity } = targetOf(id).target;
  return Math.max(0, least - value, value - most);
}

/** By the bounds between which chance lets the true values lie: closer or farther only where these do not meet. */
export function nearerByBounds(id: TargetId, one: Measured, other: Measured): Nearer {
  const { least = -Infinity, most = Infinity } = targetOf(id).target;
  const [own, its] = [one, other].map(({ from, to }) => {
    const ends = [offBy(id, from), offBy(id, to)];
    return { best: from <= most && to >= least ? 0 : Math.min(...ends), worst: Math.max(...ends) };
  }) as [{ best: number; worst: number }, { best: number; worst: number }];
  return own.best > its.worst ? 'farther' : own.worst < its.best ? 'closer' : 'open';
}

/** What a single Campaign has of what is measured of many; null where it tells nothing of it. */
const IN_CAMPAIGN: Readonly<Partial<Record<TargetId, (campaign: RunDigest) => number | null>>> = {
  panic: (campaign) => middleAfter([campaign], 'panic')?.value ?? null,
  'responses-won': (campaign) => responsesWon([campaign])?.value ?? null,
  armored: (campaign) => middleAfter([campaign], 'armored')?.value ?? null,
  victories: (campaign) => (isVictory(campaign) ? 100 : 0),
  'victory-turn': (campaign) => (isVictory(campaign) ? (campaign.ending?.turn ?? null) : null),
  'through-losses': (campaign) => throughLosses([campaign]).value,
};

/** Beyond what chance explains is what it brings in fewer than so many of all cases. */
const BY_CHANCE = 0.025;

/** By Campaigns in pairs, each with the one that has the same place in its launch, and so the same seed. */
export function nearerInPairs(
  id: TargetId,
  ones: readonly CountedCampaign[],
  others: readonly CountedCampaign[],
): Nearer {
  const beside = new Map(others.map(({ place, digest }) => [place, digest]));
  const gaps = ones.flatMap(({ place, digest }) => {
    const [own, its] = [digest, beside.get(place)].map((campaign) =>
      campaign === undefined ? null : (IN_CAMPAIGN[id]?.(campaign) ?? null),
    );
    return typeof own === 'number' && typeof its === 'number' ? [offBy(id, own) - offBy(id, its)] : [];
  });
  return chanceOfSigns(gaps) >= BY_CHANCE
    ? 'open'
    : gaps.reduce((sum, gap) => sum + gap, 0) > 0
      ? 'farther'
      : 'closer';
}

const measuredOf = ({ lines }: Pick<TargetsTold, 'lines'>, id: TargetId): Measured | null =>
  lines.find((line) => line.id === id)?.measured ?? null;

/** Whether what was measured with a Variant is closer to a Balance target than what was measured beside it. */
export function nearer(id: TargetId, one: TargetsTold, other: TargetsTold): Nearer {
  const [own, its] = [measuredOf(one, id), measuredOf(other, id)];
  const { tier } = targetOf(id);
  return own === null || its === null
    ? 'open'
    : tier === '3' || tier === '4'
      ? nearerInPairs(id, one.campaigns[tier], other.campaigns[tier])
      : nearerByBounds(id, own, its);
}

const isLost = (id: TargetId, own: Measured, its: Measured | null | undefined): boolean =>
  its !== null &&
  its !== undefined &&
  verdictOf(targetOf(id).target, its) === 'met' &&
  verdictOf(targetOf(id).target, own) === 'missed';

/** The Balance targets that are met beside a Variant and missed with it. */
export const missedBy = (one: TargetsTold, other: TargetsTold): readonly TargetLine[] =>
  one.lines.filter(({ id, measured }) => measured !== null && isLost(id, measured, measuredOf(other, id)));

/* The estimate */

/** The shares of the Missions Won, in percent, with which it is tried whether a Campaign can still be won. */
const SHARES = Array.from({ length: 11 }, (_, at) => 50 + 5 * at);

/** What can be told of the Balance targets without a single Combat: by the Campaign estimator, and by the values alone. */
export function estimatesOf(gdrs: GdrCatalog): ReadonlyMap<TargetId, Measured> {
  const { turns } = CAMPAIGNS.full[4];
  const estimated = (won: number) => campaignEstimate(gdrs, { ...USUAL_CAMPAIGN, won }, turns);
  const usual = estimated(USUAL_CAMPAIGN.won);
  const [early, last] = [usual[Math.min(FIRST_TURNS, usual.length) - 1], usual.at(-1)];
  const isWon = last?.ending === 'victory';
  const hasArmor = early !== undefined && early.kit.armor !== gdrs.equipment.fallbackArmor;
  return new Map<TargetId, Measured>([
    ['least-won', exactly(SHARES.find((won) => estimated(won).at(-1)?.ending === 'victory') ?? Infinity)],
    ...ITEMS.map(
      (kind) =>
        [
          `${kind}-rated-lower`,
          exactly(pairsRated(kind, gdrs).filter(({ isRatedNoHigher }) => isRatedNoHigher).length),
        ] as const,
    ),
    ['panic', exactly(early?.panic ?? 0)],
    ['armored', exactly(hasArmor ? 100 : 0)],
    ['victories', exactly(isWon ? 100 : 0)],
    ...(isWon ? ([['victory-turn', exactly(last.turn)]] as const) : []),
  ]);
}

/** What an estimate says of a Balance target, for a reader. */
export const estimateText = (id: TargetId, { value }: Measured): string =>
  value === Infinity ? 'in none of the cases' : numberText(value, targetOf(id).unit);

/** The first gate: a Variant stops where an estimate alone already moves the game away from the Balance targets. */
export function byEstimate(aim: TargetId, own: GdrCatalog, beside: GdrCatalog): GateDone {
  const [ones, others] = [estimatesOf(own), estimatesOf(beside)];
  const [one, other] = [ones.get(aim), others.get(aim)];
  const lost = [...ones].flatMap(([id, measured]) =>
    id !== aim && isLost(id, measured, others.get(id))
      ? [`${targetOf(id).what} would be ${estimateText(id, measured)}, and ${targetText(id)} is wanted`]
      : [],
  );
  return {
    gate: 'estimate',
    nearer:
      lost.length > 0
        ? 'farther'
        : one === undefined || other === undefined
          ? 'open'
          : nearerByBounds(aim, one, other),
    says: [
      one === undefined || other === undefined
        ? 'no estimate tells of it'
        : `${estimateText(aim, one)}, beside ${estimateText(aim, other)}`,
      ...lost,
    ].join('; '),
  };
}
