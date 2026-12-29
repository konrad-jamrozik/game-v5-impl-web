/**
 * ODDS, Odds sample: the files in which the folder keeps the Odds samples. The command `npm run odds:fight` writes them, and
 * `npm run odds:fit` and `npm run odds:compare` read them; see `kept-files.ts`.
 */
import { keptName, type KeptKind } from '../kept-files.ts';
import type { OddsSample } from './odds-sample.ts';

export const ODDS_SAMPLES: KeptKind<OddsSample> = {
  what: 'Odds sample',
  madeBy: 'npm run odds:fight',
  folder: 'odds_samples',
  file: 'odds-sample',
  letter: 'o',
  format: 1,
  lists: ['fights', 'leftOut'],
};

/** What an Odds sample is called, e.g. "o-k3f9". */
export const oddsSampleName = (id: string): string => keptName(ODDS_SAMPLES, id);
