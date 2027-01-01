/**
 * CRVIEW, Finding a run: the Rating duel runs that the folder holds. Only the command `npm run rating:duels` makes them.
 */
import { RATING_DUEL_RUNS } from '../../simulators/rating-duels/rating-duel-files.ts';
import { keptInFolder } from '../recordings/kept-in-folder.ts';

export const { useKept: useRatingDuelRuns, ask: askForRatingDuelsFolder } = keptInFolder(RATING_DUEL_RUNS);
