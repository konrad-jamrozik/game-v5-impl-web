/**
 * BALANCE, Limit cases: the worker thread to which `balance-limits.ts` hands each Tactical combat that it has fought
 * again, as it was in its Campaign or with one side that always hits.
 */
import './name-build.ts';
import { fightTacticalCombat, type TacticalCombatResult } from '../src/engine/index.ts';
import { answered } from '../src/simulators/tactics/test-fights.ts';
import { serveJobs } from './side-by-side.ts';

export interface CombatJob {
  readonly setupSeed: string;
  /** When the time of the command is up, by `Date.now`: what has not begun by then is not fought. */
  readonly until: number;
}

/** What came of a job; null for a Combat that was not fought. */
export type CombatDone = TacticalCombatResult | null;

serveJobs(({ setupSeed, until }: CombatJob): CombatDone =>
  Date.now() >= until ? null : answered(fightTacticalCombat(setupSeed)),
);
