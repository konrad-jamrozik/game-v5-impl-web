/** VALUES, Match-up run: the worker thread to which `match-ups.ts` and `odds-sample.ts` hand each Tactical combat. */
import { foughtMission } from './fight-mission.ts';
import type { MissionFightJob, MissionFightResult } from './mission-fight-setup.ts';
import { serveJobs } from './side-by-side.ts';

export interface TacticalJob {
  readonly fight: MissionFightJob;
  /** When the time of the command is up, by `Date.now`: what has not begun by then is not fought. */
  readonly until: number;
}

/** What came of a job; null for a Tactical combat that was not fought. */
export type MatchUpDone = MissionFightResult | null;

serveJobs(({ fight, until }: TacticalJob): MatchUpDone =>
  Date.now() >= until ? null : foughtMission(fight),
);
