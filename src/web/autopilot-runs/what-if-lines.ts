/**
 * ASIM, Comparison: what the Combats of a What-if came to, in sentences: how far the ends within a kind of Combat lie
 * apart, whether the two kinds end differently, and whether the Combat of the run was a usual one. And ASIM, Persist to
 * disk: the names and the addresses by which the Game designer refers to a What-if and to its Combats. Nothing here reads
 * a browser.
 */
import type { CombatOutcome } from '../../engine/index.ts';
import { addressOf, shortNameOf } from '../../simulators/runs/addresses.ts';
import {
  MEASURES,
  OUTCOMES,
  ableOf,
  chanceOfGap,
  differenceOf,
  endsOf,
  roundsOf,
  spreadOf,
  steadinessOf,
  type Difference,
  type Measure,
  type Steadiness,
} from '../../simulators/runs/comparing.ts';
import { RUNS_FOLDER, fileNameOf } from '../../simulators/runs/run-files.ts';
import { endLine, foughtAs, several, shareText, type Tone } from './run-lines.ts';
import {
  COMBAT_KINDS,
  COMBAT_KIND_NAMES,
  isFought,
  type CombatEnd,
  type CombatKind,
} from '../../simulators/runs/run.ts';
import {
  combatCalled,
  type AskedCombat,
  type WhatIf,
  type WhatIfCombat,
} from '../../simulators/runs/what-if.ts';

/** A value of a measure, e.g. "4" or "4.5" for a count, and "38%" for a share. */
export const valueText = ({ isShare }: Pick<Measure, 'isShare'>, value: number): string =>
  isShare ? shareText(value) : Number.isInteger(value) ? String(value) : value.toFixed(1);

/** Two values of a measure with `between` between them, e.g. "3–7", or the one value that both are. */
export function rangeText(
  measure: Pick<Measure, 'isShare'>,
  from: number,
  to: number,
  between = '–',
): string {
  const [first, last] = [valueText(measure, from), valueText(measure, to)];
  return first === last ? first : `${first}${between}${last}`;
}

/** How the Combat outcomes of a kind came out, e.g. "Won in 22 of 25, Retreated in 3". */
function outcomesText({ outcomes, usual, n }: Pick<Steadiness, 'outcomes' | 'usual' | 'n'>): string {
  const others = OUTCOMES.filter((outcome) => outcome !== usual && outcomes[outcome] > 0);
  return outcomes[usual] === n
    ? `${usual} every time`
    : [
        `${usual} in ${outcomes[usual]} of ${n}`,
        ...others.map((outcome) => `${outcome} in ${outcomes[outcome]}`),
      ].join(', ');
}

/** Whether chance decides how a kind of Combat ends. */
interface Verdict {
  readonly id: string;
  /** What it is about, in a few words. */
  readonly title: string;
  readonly text: string;
  readonly tone: Tone;
}

const VARY_TONES: Readonly<Record<Steadiness['lossesVary'], Tone>> = {
  hardly: 'good',
  somewhat: 'warning',
  wildly: 'bad',
};

/**
 * Whether chance decides how such a Combat ends. Equal outcomes do not prove that no other one can come: one that comes in
 * a share p of such Combats is missed by all of `n` with the chance (1 - p)^n, which is 1 in 20 where p is
 * 1 - 0.05^(1/n), e.g. 11.3% for 25 Combats.
 */
function chanceText({ n, usualShare }: Pick<Steadiness, 'n' | 'usualShare'>): string {
  if (n < 5) {
    return 'Too few to tell more.';
  }
  if (usualShare === 1) {
    const most = Math.ceil((1 - 0.05 ** (1 / n)) * 100) / 100;
    return `Another outcome most likely comes in fewer than ${shareText(most)} of such Combats.`;
  }
  return usualShare >= 0.8 ? 'Chance seldom changes the outcome.' : 'Chance decides the outcome.';
}

/** How far the Combats of one kind lie apart. */
function steadinessVerdict(kind: CombatKind, ends: readonly CombatEnd[]): Verdict | null {
  const steady = steadinessOf(ends);
  if (steady === null) {
    return null;
  }
  const { agentsOut, lossesVary } = steady;
  const agents = ends[0]?.agents.length ?? 0;
  const { least, most, lowerQuarter, upperQuarter } = agentsOut;
  const range =
    least === most
      ? `always ${least} of ${agents} Agents out of the fight`
      : `${least} to ${most} of ${agents} Agents out of the fight, and ${rangeText({ isShare: false }, lowerQuarter, upperQuarter, ' to ')} in the middle half`;
  return {
    id: kind,
    title: `${COMBAT_KIND_NAMES[kind]}s: losses vary ${lossesVary}`,
    text: `${outcomesText(steady)}. ${chanceText(steady)} Losses: ${range}.`,
    tone: VARY_TONES[lossesVary],
  };
}

/** What chance does, so that two kinds differ as they do. */
const CHANCE_TEXTS: Readonly<Record<Difference, string>> = {
  certain: 'does not explain that',
  probable: 'hardly explains that',
  none: 'alone may explain that',
};

/** The mean of a measure for both kinds, and how often chance alone sets them as far apart. */
interface Gap {
  readonly measure: Measure;
  readonly means: Readonly<Record<CombatKind, number>>;
  readonly difference: Difference;
}

/** What the two kinds differ in; none where one of them has too few Combats to tell. */
export function gapsOf(combats: readonly WhatIfCombat[], roundTime: number): readonly Gap[] {
  return MEASURES.flatMap((measure) => {
    const values = (kind: CombatKind): number[] =>
      endsOf(combats, kind).map((end) => measure.of(end, roundTime));
    const [tactical, quick] = [values('tactical'), values('quick')];
    const chance = chanceOfGap(tactical, quick);
    const means = { tactical: spreadOf(tactical)?.mean ?? 0, quick: spreadOf(quick)?.mean ?? 0 };
    return chance === null ? [] : [{ measure, means, difference: differenceOf(chance) }];
  });
}

/** Whether the two kinds are Won as often. */
function winsGap(
  combats: readonly WhatIfCombat[],
): { readonly shares: Readonly<Record<CombatKind, number>>; readonly difference: Difference } | null {
  const won = (kind: CombatKind): number[] =>
    endsOf(combats, kind).map(({ outcome }) => (outcome === 'Won' ? 1 : 0));
  const [tactical, quick] = [won('tactical'), won('quick')];
  const chance = chanceOfGap(tactical, quick);
  return chance === null
    ? null
    : {
        shares: { tactical: spreadOf(tactical)?.mean ?? 0, quick: spreadOf(quick)?.mean ?? 0 },
        difference: differenceOf(chance),
      };
}

/** Whether the two kinds of Combat end differently. */
function betweenVerdict(combats: readonly WhatIfCombat[], roundTime: number): Verdict | null {
  const wins = winsGap(combats);
  const gaps = gapsOf(combats, roundTime);
  if (wins === null) {
    return null;
  }
  const { shares } = wins;
  const won =
    shares.tactical !== shares.quick
      ? `Quick combats were Won in ${shareText(shares.quick)}, Tactical combats in ${shareText(shares.tactical)}: chance ${CHANCE_TEXTS[wins.difference]}.`
      : shares.quick === 0
        ? 'Neither kind was Won once.'
        : `Both kinds were Won ${shares.quick === 1 ? 'every time' : `in ${shareText(shares.quick)} of the Combats`}.`;
  const told = (['certain', 'probable'] as const).flatMap((difference) => {
    const own = gaps.filter((gap) => gap.difference === difference);
    const averages = own.map(({ measure, means }) => {
      const text = (kind: CombatKind): string => valueText(measure, Math.round(means[kind] * 100) / 100);
      return `${measure.name} ${text('quick')} against ${text('tactical')}`;
    });
    return own.length === 0
      ? []
      : [
          `Quick combats against Tactical combats, on average: ${averages.join(', ')}. Chance ${CHANCE_TEXTS[difference]}.`,
        ];
  });
  const differ = told.length > 0 || wins.difference !== 'none';
  return {
    id: 'between',
    title: differ ? 'The two kinds end differently' : 'The two kinds show no difference',
    text: [
      won,
      ...told,
      ...(told.length === 0 ? ['Nothing else shows a difference between them.'] : []),
    ].join(' '),
    tone: differ ? 'warning' : 'good',
  };
}

/** Whether the Combat of the run came out as such a Combat usually does; nothing is said of one that nobody fought. */
function askedVerdict({ kind, end }: AskedCombat, combats: readonly WhatIfCombat[]): Verdict | null {
  const ends = isFought(kind) ? endsOf(combats, kind) : [];
  if (!isFought(kind) || ends.length < 5) {
    return null;
  }
  const out = ({ agents }: CombatEnd): number => agents.length - ableOf(agents);
  const own = out(end);
  const same = ends.filter(({ outcome }) => outcome === end.outcome).length / ends.length;
  const fewer = ends.filter((each) => out(each) < own).length / ends.length;
  const more = ends.filter((each) => out(each) > own).length / ends.length;
  const unusual = same < 0.1 || fewer > 0.9 || more > 0.9;
  const alike =
    same === 0
      ? `None of the ${ends.length} ${COMBAT_KIND_NAMES[kind]}s here had that outcome`
      : `${same === 1 ? `All of the ${ends.length}` : `${shareText(same)} of the`} ${COMBAT_KIND_NAMES[kind]}s here had it too`;
  const cost =
    fewer > 0.9
      ? 'It cost more Agents than nine in ten of them.'
      : more > 0.9
        ? 'It cost fewer Agents than nine in ten of them.'
        : 'It cost about as many Agents as they usually do.';
  return {
    id: 'asked',
    title: unusual ? 'The Combat of the run was unusual' : 'The Combat of the run was a usual one',
    text: `Its outcome was ${end.outcome}, with ${own} of ${end.agents.length} Agents out of the fight. ${alike}. ${cost}`,
    tone: unusual ? 'warning' : 'good',
  };
}

/** What a What-if says so far, the most important first. */
export function verdictsOf(
  asked: AskedCombat,
  combats: readonly WhatIfCombat[],
  roundTime: number,
): readonly Verdict[] {
  return [
    ...COMBAT_KINDS.map((kind) => steadinessVerdict(kind, endsOf(combats, kind))),
    betweenVerdict(combats, roundTime),
    askedVerdict(asked, combats),
  ].filter((verdict) => verdict !== null);
}

/** What stands of one Combat of a What-if in a line, e.g. "p2w8/T7: Won in 7 Combat rounds, Agents out: 2 dead". */
export const combatLine = (id: string, combat: WhatIfCombat, roundTime: number): string =>
  `${shortNameOf({ id, combat: combatCalled(combat) })}: ${endLine(combat.end, roundsOf(combat.end, roundTime))}`;

/** How often each Combat outcome came about, e.g. "Won 22, Retreated 3, Wiped 0". */
export const countsText = (counts: Readonly<Record<CombatOutcome, number>>): string =>
  OUTCOMES.map((outcome) => `${outcome} ${counts[outcome]}`).join(', ');

/** What the Combats of a What-if are called, e.g. "p2w8/T1 to p2w8/T25 and p2w8/Q1 to p2w8/Q25". */
export function namesText({ head: { id }, body }: WhatIf): string {
  const name = (combat: WhatIfCombat): string => shortNameOf({ id, combat: combatCalled(combat) });
  return COMBAT_KINDS.flatMap((kind) => {
    const own = body.combats.filter((combat) => combat.kind === kind);
    const [first, last] = [own[0], own.at(-1)];
    return first === undefined || last === undefined
      ? []
      : [first === last ? name(first) : `${name(first)} to ${name(last)}`];
  }).join(' and ');
}

/**
 * ASIM, Persist to disk: the names, the addresses, and the file of a What-if as a text to be handed on. `address` makes a
 * whole address of the end of one.
 */
export function referenceText(
  { head, body }: WhatIf,
  roundTime: number,
  address: (end: string) => string,
): string {
  const { id, asked, setup } = head;
  const kinds = COMBAT_KINDS.filter((kind) => setup.counts[kind] > 0)
    .map(
      (kind) =>
        `${several(setup.counts[kind], COMBAT_KIND_NAMES[kind])} (${countsText(head.outcomes[kind])})`,
    )
    .join(' and ');
  return [
    `What-if ${shortNameOf({ id, combat: null })}, ID ${id}`,
    `Of Combat ${shortNameOf({ id: asked.run, combat: String(asked.n) })}: ${asked.name} in Turn ${asked.turn}${foughtAs(asked.kind)}, ${asked.end.outcome}`,
    `Fought again as ${kinds}`,
    `File: ${RUNS_FOLDER}/${fileNameOf('whatIf', id)}`,
    `Address: ${address(addressOf({ kind: 'whatIf', id, combat: null }))}`,
    `The Combat of the run: ${address(addressOf({ kind: 'run', id: asked.run, combat: String(asked.n) }))}`,
    '',
    ...body.combats.map(
      (combat) =>
        `${combatLine(id, combat, roundTime)}. ${address(addressOf({ kind: 'whatIf', id, combat: combatCalled(combat) }))}`,
    ),
  ].join('\n');
}
