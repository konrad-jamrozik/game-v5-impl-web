/**
 * ASIM, What-if: one Combat of an Autopilot run fought again many times as a Tactical combat, each time with a seed of its
 * own, to see how far its end hangs on chance. It is plain data, as a run is. Nothing here reads a browser.
 */
import type { CombatOutcome } from '../../engine/index.ts';
import { recordingId } from '../recordings/recording.ts';
import type { Variant } from '../variants/variant.ts';
import { withSeed, type CombatEnd, type DecidedBy } from './run.ts';

/** The most Combats that a What-if has. */
export const MOST_COMBATS = 50;

/** What a What-if is fought from: with the Game build, that is all on which it depends. */
export interface WhatIfSetup {
  /** The Tactical setup seed that has the two sides and the Combat map of all its Combats. */
  readonly setupSeed: string;
  /** The seed of its Combat number n is this one, a "-", and n. */
  readonly seed: string;
  /** How many Combats it has. */
  readonly count: number;
}

/** The Combat of an Autopilot run that a What-if asks about, as it was in the run. */
export interface AskedCombat {
  readonly run: string;
  /** Its number in the run. */
  readonly n: number;
  readonly turn: number;
  /** The name of its Mission site. */
  readonly name: string;
  /** What decided it there. */
  readonly kind: DecidedBy;
  /** The Variant that the run was played with: the Combat itself does not hold the Assumed odds of one. */
  readonly variant?: Variant;
  readonly end: CombatEnd;
}

type OutcomeCounts = Readonly<Record<CombatOutcome, number>>;

/** What a list tells of a What-if. */
export interface WhatIfHead {
  /** The time it was begun at and a few random letters, e.g. "20261228-101500-p2w8". */
  readonly id: string;
  /** As an ISO time. */
  readonly begun: string;
  readonly gameBuild: string;
  readonly setup: WhatIfSetup;
  readonly asked: AskedCombat;
  /** How many of its Combats ended with which Combat outcome. */
  readonly outcomes: OutcomeCounts;
}

/** One of the Combats of a What-if, once it was fought. */
export interface WhatIfCombat {
  /** Its number, from 1 on. */
  readonly n: number;
  readonly end: CombatEnd;
  /** How long a Web Worker worked on it, in milliseconds. */
  readonly ms: number;
}

export interface WhatIfBody {
  /** In the order of their numbers. */
  readonly combats: readonly WhatIfCombat[];
}

export interface WhatIf {
  readonly head: WhatIfHead;
  readonly body: WhatIfBody;
}

/** The identifier of a What-if begun at `now`. */
export const whatIfId = recordingId;

/** What one of the Combats of a What-if is called in it, e.g. "T7" for the seventh. */
export const combatCalled = ({ n }: Pick<WhatIfCombat, 'n'>): string => `T${n}`;

/** The Tactical setup seed of one of the Combats of a What-if; null where that of the What-if is damaged. */
export const setupSeedOf = (
  { setupSeed, seed }: WhatIfSetup,
  { n }: Pick<WhatIfCombat, 'n'>,
): string | null => withSeed(setupSeed, `${seed}-${n}`);

/** How many Combats ended with which Combat outcome. */
export function outcomesOf(combats: readonly WhatIfCombat[]): OutcomeCounts {
  const counts: Record<CombatOutcome, number> = { Won: 0, Retreated: 0, Wiped: 0 };
  for (const { end } of combats) {
    counts[end.outcome] += 1;
  }
  return counts;
}
