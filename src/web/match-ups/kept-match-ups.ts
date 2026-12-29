/**
 * VALUES, Match-up run: the Match-up runs that the folder holds. Only the command `npm run match-ups:fight` makes them.
 */
import { MATCH_UPS } from '../../simulators/match-ups/match-up-files.ts';
import { keptInFolder } from '../recordings/kept-in-folder.ts';

export const { useKept: useMatchUpRuns, ask: askForMatchUpsFolder } = keptInFolder(MATCH_UPS);
