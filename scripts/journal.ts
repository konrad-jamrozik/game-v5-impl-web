/**
 * BPASS, The report: what a command writes down while it plays, so that the report of a Balance pass can tell where the time
 * went: what its threads did, and the name of whatever it kept. `balance-pass.ts` names the file in an environment variable
 * for each command that it starts. Without that variable nothing is written.
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs';

/** The environment variable that names the file. */
export const JOURNAL_VARIABLE = 'GAME_V5_JOURNAL';

/**
 * What threads do. The Game designer approves how many there may be of the first four. Quick combats cost next to nothing,
 * and what is fought again was approved when it was fought first.
 */
export type WorkKind =
  | 'tacticalCombats'
  | 'foughtCampaigns'
  | 'settledCampaigns'
  | 'diceCampaigns'
  | 'quickCombats'
  | 'foughtAgain';

/** Something that took long, by its name. */
interface Slow {
  readonly name: string;
  readonly took: number;
}

/** Jobs of one kind that threads did side by side. Every length of time is in milliseconds. */
export interface Work {
  readonly kind: WorkKind;
  /** An ISO time. */
  readonly began: string;
  /** Until the last of them was done. */
  readonly took: number;
  readonly threads: number;
  readonly jobs: number;
  /** How long the threads had a job, all of them together. */
  readonly busy: number;
  /** How long they stood idle, all of them together, since no job was left while others still had one. */
  readonly idle: number;
  readonly slowest: readonly Slow[];
}

/** What a command writes down: something that its threads did, or the name of what it kept, e.g. "k3f9" or "m-k3f9". */
type Entry = { readonly work: Work } | { readonly kept: string };

export function writeDown(entry: Entry): void {
  const path = process.env[JOURNAL_VARIABLE];
  if (path !== undefined) {
    appendFileSync(path, `${JSON.stringify(entry)}\n`);
  }
}

/** All that was written down in a file, in its order; nothing where no command wrote one. */
export const writtenDown = (path: string): readonly Entry[] =>
  existsSync(path)
    ? readFileSync(path, 'utf8')
        .split('\n')
        .filter((line) => line !== '')
        .map((line) => JSON.parse(line) as Entry)
    : [];
