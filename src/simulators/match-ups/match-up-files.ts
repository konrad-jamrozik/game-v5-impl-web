/**
 * VALUES, Match-up run: the files in which the folder keeps the Match-up runs. The command `npm run match-ups:fight` writes
 * them, and the game and the other commands read them; see `kept-files.ts`. This loads nothing of the game, since
 * `vite.config.ts` reads it.
 *
 * What the Combatants did in the Tactical combats of a run, where it was asked for, is in files of their own, one for each
 * number of a Combat, since only the command `npm run quick:fit` reads it.
 */
import { idInFileName, keptName, type KeptKind } from '../kept-files.ts';
import type { MatchUpRun } from './match-up.ts';

export const MATCH_UPS: KeptKind<MatchUpRun> = {
  what: 'Match-up run',
  madeBy: 'npm run match-ups:fight',
  folder: 'match_ups',
  file: 'match-ups',
  letter: 'm',
  format: 1,
  lists: ['matchUps', 'leftOut'],
};

const COURSES = /^courses_[\w-]+\.json\.gz$/;

/** The file of the courses of the Tactical combats that have a number in a run. */
export const coursesFileName = (id: string, n: number): string => `courses_${id}-${n}.json.gz`;

/** Whether a file of the folder is one of these, by its name. */
export const isMatchUpsFile = (name: string): boolean =>
  idInFileName(MATCH_UPS, name) !== null || COURSES.test(name);

/** What a Match-up run is called, e.g. "m-k3f9". */
export const matchUpRunName = (id: string): string => keptName(MATCH_UPS, id);
