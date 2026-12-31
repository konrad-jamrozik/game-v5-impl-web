/**
 * ASIM, Comparison: what the Combats of a What-if came to, in sentences: how far their ends lie apart, and whether the Combat
 * of the run was a usual one. And ASIM, Persist to disk: the names and the addresses by which the Game designer refers to a
 * What-if and to its Combats. Nothing here reads a browser.
 */
import type { CombatOutcome } from '../../engine/index.ts';
import { addressOf, shortNameOf } from '../../simulators/runs/addresses.ts';
import {
  OUTCOMES,
  ableOf,
  roundsOf,
  steadinessOf,
  type Measure,
  type Steadiness,
} from '../../simulators/runs/comparing.ts';
import { RUNS_FOLDER, fileNameOf } from '../../simulators/runs/run-files.ts';
import { endLine, foughtAs, several, shareText, type Tone } from './run-lines.ts';
import { isFought, type CombatEnd } from '../../simulators/runs/run.ts';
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

/** How the Combat outcomes came out, e.g. "Won in 22 of 25, Retreated in 3". */
function outcomesText({ outcomes, usual, n }: Pick<Steadiness, 'outcomes' | 'usual' | 'n'>): string {
  const others = OUTCOMES.filter((outcome) => outcome !== usual && outcomes[outcome] > 0);
  return outcomes[usual] === n
    ? `${usual} every time`
    : [
        `${usual} in ${outcomes[usual]} of ${n}`,
        ...others.map((outcome) => `${outcome} in ${outcomes[outcome]}`),
      ].join(', ');
}

/** Something that the Combats of a What-if say. */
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

/** How far the Combats lie apart. */
function steadinessVerdict(ends: readonly CombatEnd[]): Verdict | null {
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
    id: 'steadiness',
    title: `Losses vary ${lossesVary}`,
    text: `${outcomesText(steady)}. ${chanceText(steady)} Losses: ${range}.`,
    tone: VARY_TONES[lossesVary],
  };
}

/** Whether the Combat of the run came out as such a Combat usually does; nothing is said of one that nobody fought. */
function askedVerdict({ kind, end }: AskedCombat, ends: readonly CombatEnd[]): Verdict | null {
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
      ? `None of the ${ends.length} Combats here had that outcome`
      : `${same === 1 ? `All of the ${ends.length}` : `${shareText(same)} of the`} Combats here had it too`;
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
export function verdictsOf(asked: AskedCombat, combats: readonly WhatIfCombat[]): readonly Verdict[] {
  const ends = combats.map(({ end }) => end);
  return [steadinessVerdict(ends), askedVerdict(asked, ends)].filter((verdict) => verdict !== null);
}

/** What stands of one Combat of a What-if in a line, e.g. "p2w8/T7: Won in 7 Combat rounds, Agents out: 2 dead". */
export const combatLine = (id: string, combat: WhatIfCombat, roundTime: number): string =>
  `${shortNameOf({ id, combat: combatCalled(combat) })}: ${endLine(combat.end, roundsOf(combat.end, roundTime))}`;

/** How often each Combat outcome came about, e.g. "Won 22, Retreated 3, Wiped 0". */
export const countsText = (counts: Readonly<Record<CombatOutcome, number>>): string =>
  OUTCOMES.map((outcome) => `${outcome} ${counts[outcome]}`).join(', ');

/** What the Combats of a What-if are called, e.g. "p2w8/T1 to p2w8/T25". */
export function namesText({ head: { id }, body }: WhatIf): string {
  const name = (combat: WhatIfCombat): string => shortNameOf({ id, combat: combatCalled(combat) });
  const [first, last] = [body.combats[0], body.combats.at(-1)];
  return first === undefined || last === undefined
    ? ''
    : first === last
      ? name(first)
      : `${name(first)} to ${name(last)}`;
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
  return [
    `What-if ${shortNameOf({ id, combat: null })}, ID ${id}`,
    `Of Combat ${shortNameOf({ id: asked.run, combat: String(asked.n) })}: ${asked.name} in Turn ${asked.turn}${foughtAs(asked.kind)}, ${asked.end.outcome}`,
    `Fought again as ${several(setup.count, 'Tactical combat')} (${countsText(head.outcomes)})`,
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
