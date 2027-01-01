/**
 * CREVAL, Rating duel run: the files in which the folder keeps the Rating duel runs. The command `npm run rating:duels`
 * writes and reads them; see `kept-files.ts`.
 */
import { keptName, type KeptKind } from '../kept-files.ts';
import type { RatingDuelRun } from './rating-duel-run.ts';

export const RATING_DUEL_RUNS: KeptKind<RatingDuelRun> = {
  what: 'Rating duel run',
  madeBy: 'npm run rating:duels -- --judge',
  folder: 'rating_duels',
  file: 'rating-duels',
  letter: 'r',
  format: 1,
  lists: ['meetings'],
};

/** What a Rating duel run is called, e.g. "r-k3f9". */
export const ratingDuelRunName = (id: string): string => keptName(RATING_DUEL_RUNS, id);
