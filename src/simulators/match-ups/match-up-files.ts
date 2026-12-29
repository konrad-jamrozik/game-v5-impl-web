/**
 * VALUES, Match-up run: the files in which the folder keeps the Match-up runs, each as JSON compressed by gzip, and by
 * which name one is called. The command `npm run match-ups:fight` writes them, and the game and the other commands read
 * them. This loads nothing of the game, since `vite.config.ts` reads it.
 *
 * What the Combatants did in the Tactical combats of a run, where it was asked for, is in files of their own, one for each
 * number of a Combat, since only the command `npm run quick:fit` reads it.
 */
import type { MatchUpRun } from './match-up.ts';

/** The folder of these files, within the one that holds whatever is played for the Game designer. */
export const MATCH_UPS_FOLDER = 'match_ups';

/** Changed whenever a Game build could not read what an earlier one wrote. */
const FORMAT = 1;

const RUN = /^match-ups_([\w-]+)\.json\.gz$/;
const COURSES = /^courses_[\w-]+\.json\.gz$/;

export const matchUpsFileName = (id: string): string => `match-ups_${id}.json.gz`;

/** The file of the courses of the Tactical combats that have a number in a run. */
export const coursesFileName = (id: string, n: number): string => `courses_${id}-${n}.json.gz`;

/** The identifier of the Match-up run that a file with a name holds; null where it holds none. */
export const idInFileName = (file: string): string | null => RUN.exec(file)?.[1] ?? null;

/** Whether a file of the folder is one of these, by its name. */
export const isMatchUpsFile = (file: string): boolean => RUN.test(file) || COURSES.test(file);

/** What a Match-up run is called, e.g. "m-k3f9", which no launch of the Autopilot simulator is. */
export const matchUpRunName = (id: string): string => `m-${id.slice(id.lastIndexOf('-') + 1)}`;

/** Whether an identifier is the one that is named: by its short name, by the letters of it, or by the whole of it. */
export const isMatchUpRunNamed = (id: string, name: string): boolean =>
  id === name || matchUpRunName(id) === `m-${name.toLowerCase().replace(/^m-/, '')}`;

export const matchUpsFileText = (run: MatchUpRun): string => JSON.stringify({ format: FORMAT, ...run });

/** What the text of a file holds; null where it is damaged, or where this Game build cannot read it. */
export function matchUpsInFile(text: string): MatchUpRun | null {
  try {
    const { format, head, matchUps, leftOut } = JSON.parse(text) as { readonly format: unknown } & MatchUpRun;
    return format === FORMAT &&
      typeof head.id === 'string' &&
      Array.isArray(matchUps) &&
      Array.isArray(leftOut)
      ? { head, matchUps, leftOut }
      : null;
  } catch {
    return null;
  }
}
