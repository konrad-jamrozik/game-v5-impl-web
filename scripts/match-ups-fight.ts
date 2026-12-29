/**
 * VALUES, Match-up run: the worker thread to which `match-ups.ts` hands the Combats of each team: the Quick combats by which
 * the Quick win rate counts, or one Tactical combat.
 */
import { RATE_COMBATS, createCombatTools, type CombatTools, type RulesVariant } from '../src/engine/index.ts';
import type { QuickWins } from '../src/simulators/match-ups/match-up.ts';
import { foughtForRate, type RateSetup } from '../src/simulators/quick-rate.ts';
import { foughtMission } from './fight-mission.ts';
import type { MissionFightJob, MissionFightResult } from './mission-fight-setup.ts';
import { serveJobs } from './side-by-side.ts';

/** The Quick combats of one team. */
export interface RateJob {
  readonly setup: RateSetup;
  readonly variant: RulesVariant | null;
}

export interface TacticalJob {
  readonly fight: MissionFightJob;
  /** When the time of the command is up, by `Date.now`: what has not begun by then is not fought. */
  readonly until: number;
}

/** What came of a job; null for a Tactical combat that was not fought. */
export type MatchUpDone = QuickWins | MissionFightResult | null;

/** A command has all of its Combats fought with the same Variant, or with the game. */
let tools: CombatTools | null = null;
function toolsWith(variant: RulesVariant | null): CombatTools {
  if (tools === null) {
    const created = createCombatTools(variant);
    if (!created.ok) {
      throw new Error(created.error.message);
    }
    tools = created.value;
  }
  return tools;
}

serveJobs((job: RateJob | TacticalJob): MatchUpDone => {
  if ('fight' in job) {
    return Date.now() >= job.until ? null : foughtMission(job.fight);
  }
  const { fought, outcomes } = foughtForRate(toolsWith(job.variant), job.setup, {
    first: 1,
    count: RATE_COMBATS,
  });
  return { fought, won: outcomes.Won };
});
