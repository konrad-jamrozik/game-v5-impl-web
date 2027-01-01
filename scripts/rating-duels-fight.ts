/** CREVAL, Rating duel run: the worker thread to which `rating-duels.ts` hands each Rating duel. */
import type { RulesVariant } from '../src/engine/index.ts';
import {
  endedOf,
  foughtRatingDuel,
  type DuelEnded,
  type DuelFight,
} from '../src/simulators/rating-duels/fighting.ts';
import { openArena, type Arena } from '../src/simulators/tactics/test-fights.ts';
import { serveJobs } from './side-by-side.ts';

export interface RatingDuelJob {
  readonly fight: DuelFight;
  readonly variant: RulesVariant | null;
  /** When the time of the command is up, by `Date.now`: what has not begun by then is not fought. */
  readonly until: number;
}

/** What came of a job; null for a Rating duel that was not fought. */
export type RatingDuelDone = DuelEnded | null;

/** All Rating duels of a thread are fought with the same values, so one arena serves them. */
let arena: Promise<Arena> | null = null;

serveJobs(async ({ fight, variant, until }: RatingDuelJob): Promise<RatingDuelDone> => {
  if (Date.now() >= until) {
    return null;
  }
  arena ??= openArena(variant);
  return endedOf(fight, foughtRatingDuel(await arena, fight));
});
