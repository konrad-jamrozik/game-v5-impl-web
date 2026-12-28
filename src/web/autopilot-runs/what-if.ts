/**
 * ASIM, What-if: one Combat of an Autopilot run fought again many times, each time with a seed of its own, as Tactical
 * combats, as Quick combats, or as some of each, to see how far its end hangs on chance and on the kind of Combat. It is
 * plain data, as a run is. Nothing here reads a browser.
 */
import type { CombatOutcome } from '../../engine/index.ts';
import { recordingId } from '../recordings/recording.ts';
import { withSeed, type CombatEnd, type CombatKind } from './run.ts';

/** The most Combats that a What-if has, of both kinds together. */
export const MOST_COMBATS = 50;

/** What a What-if is fought from: with the Game build, that is all on which it depends. */
export interface WhatIfSetup {
  /** The Tactical setup seed that has the two sides and the Combat map of all its Combats. */
  readonly setupSeed: string;
  /** The seed of its Combat number n of either kind is this one, a "-", and n. */
  readonly seed: string;
  readonly counts: Readonly<Record<CombatKind, number>>;
}

/** The Combat of an Autopilot run that a What-if asks about, as it was in the run. */
export interface AskedCombat {
  readonly run: string;
  /** Its number in the run. */
  readonly n: number;
  readonly turn: number;
  /** The name of its Mission site. */
  readonly name: string;
  readonly kind: CombatKind;
  readonly end: CombatEnd;
}

export type OutcomeCounts = Readonly<Record<CombatOutcome, number>>;

/** What a list tells of a What-if. */
export interface WhatIfHead {
  /** The time it was begun at and a few random letters, e.g. "20261228-101500-p2w8". */
  readonly id: string;
  /** As an ISO time. */
  readonly begun: string;
  readonly gameBuild: string;
  readonly setup: WhatIfSetup;
  readonly asked: AskedCombat;
  /** How many of its Combats of each kind ended with which Combat outcome. */
  readonly outcomes: Readonly<Record<CombatKind, OutcomeCounts>>;
}

/** One of the Combats of a What-if, once it was fought. */
export interface WhatIfCombat {
  readonly kind: CombatKind;
  /** Its number among those of its kind, from 1 on. */
  readonly n: number;
  readonly end: CombatEnd;
  /** How long a Web Worker worked on it, in milliseconds. */
  readonly ms: number;
}

export interface WhatIfBody {
  /** The Tactical combats first, each kind in the order of its numbers. */
  readonly combats: readonly WhatIfCombat[];
}

export interface WhatIf {
  readonly head: WhatIfHead;
  readonly body: WhatIfBody;
}

/** The identifier of a What-if begun at `now`. */
export const whatIfId = recordingId;

const LETTERS: Readonly<Record<CombatKind, string>> = { tactical: 'T', quick: 'Q' };

/** What one of the Combats of a What-if is called in it, e.g. "T7" for the seventh Tactical combat. */
export const combatCalled = ({ kind, n }: Pick<WhatIfCombat, 'kind' | 'n'>): string => `${LETTERS[kind]}${n}`;

/** The kind and the number that a name such as "T7" means, or null. */
export function combatOfCall(called: string): Pick<WhatIfCombat, 'kind' | 'n'> | null {
  const [, letter, digits] = /^([TQ])(\d+)$/.exec(called.toUpperCase()) ?? [];
  return letter === undefined ? null : { kind: letter === 'T' ? 'tactical' : 'quick', n: Number(digits) };
}

/** The Tactical setup seed of one of the Combats of a What-if; null where that of the What-if is damaged. */
export const setupSeedOf = (
  { setupSeed, seed }: WhatIfSetup,
  { n }: Pick<WhatIfCombat, 'n'>,
): string | null => withSeed(setupSeed, `${seed}-${n}`);

/** How many Combats of each kind ended with which Combat outcome. */
export function outcomesOf(combats: readonly WhatIfCombat[]): WhatIfHead['outcomes'] {
  const none = (): Record<CombatOutcome, number> => ({ Won: 0, Retreated: 0, Wiped: 0 });
  const counts: Record<CombatKind, Record<CombatOutcome, number>> = { tactical: none(), quick: none() };
  for (const { kind, end } of combats) {
    counts[kind][end.outcome] += 1;
  }
  return counts;
}
