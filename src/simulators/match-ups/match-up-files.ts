/**
 * The files in which the folder keeps the Match-up runs. The command `npm run match-ups:fight` writes them, and the other
 * commands read them; see `kept-files.ts`.
 */
import { keptName, type KeptKind } from '../kept-files.ts';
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

/** What a Match-up run is called, e.g. "m-k3f9". */
export const matchUpRunName = (id: string): string => keptName(MATCH_UPS, id);
