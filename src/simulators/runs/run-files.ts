/**
 * ASIM, Keeping: the files of what the Autopilot simulator keeps: launches, Autopilot runs, and What-ifs. Each is JSON,
 * compressed by gzip, with what a list tells of it in its head and the rest in its body. The browser's storage and the
 * folder hold the same files by the same names, and `npm run autopilot:read` reads them. Nothing here reads a browser.
 *
 * The Combats of a run and of a What-if from beginning to end are in a file of their own; see `seen-file.ts`.
 */
import type { LaunchHead, RunBody, RunHead } from './run.ts';
import { isSeenFile } from './seen-file.ts';
import type { WhatIfBody, WhatIfHead } from './what-if.ts';

/** The folder of these files, within the one that was chosen for the Tactical recordings. */
export const RUNS_FOLDER = 'autopilot_runs';

interface Heads {
  readonly launch: LaunchHead;
  readonly run: RunHead;
  readonly whatIf: WhatIfHead;
}

interface Bodies {
  readonly launch: null;
  readonly run: RunBody;
  readonly whatIf: WhatIfBody;
}

export type KeptKind = keyof Heads;

/** What a file holds. */
export type Kept<Kind extends KeptKind = KeptKind> = {
  readonly [Each in Kind]: { readonly kind: Each; readonly head: Heads[Each]; readonly body: Bodies[Each] };
}[Kind];

/** What a list knows of a file: all but its body. */
export type KeptHead<Kind extends KeptKind = KeptKind> = {
  readonly [Each in Kind]: { readonly kind: Each; readonly head: Heads[Each] };
}[Kind];

const PREFIXES: Readonly<Record<KeptKind, string>> = { launch: 'launch_', run: 'run_', whatIf: 'what-if_' };
const KINDS = Object.keys(PREFIXES) as KeptKind[];
/** Each is changed whenever a Game build could not read what an earlier one wrote: a What-if once had Quick combats too. */
const FORMATS: Readonly<Record<KeptKind, number>> = { launch: 1, run: 1, whatIf: 2 };
const ENDING = '.json.gz';

export const fileNameOf = (kind: KeptKind, id: string): string => `${PREFIXES[kind]}${id}${ENDING}`;

/** What a file with a name holds by that name; null where it is not one of these files. */
export function heldIn(name: string): { readonly kind: KeptKind; readonly id: string } | null {
  const kind = KINDS.find((each) => name.startsWith(PREFIXES[each]));
  return kind === undefined || !name.endsWith(ENDING)
    ? null
    : { kind, id: name.slice(PREFIXES[kind].length, -ENDING.length) };
}

/**
 * The names of the files that were deleted from the folder, as a JSON list. Another browser that writes into the same
 * folder still holds them, and would bring them back if it did not learn of it here.
 */
export const DELETED_FILE = 'deleted.json';

/** Whether a file of the folder is one of the Autopilot simulator. */
export const isRunsFile = (name: string): boolean =>
  heldIn(name) !== null || isSeenFile(name) || name === DELETED_FILE;

export const fileTextOf = ({ kind, head, body }: Kept): string =>
  JSON.stringify({ format: FORMATS[kind], kind, head, body });

/**
 * What a file holds beside its body, by the beginning of its text; null where that ends within the head, or where this Game
 * build cannot read it. Quotes within a text of the head are escaped, so what separates it from the body is not found in it.
 */
export function headInText(text: string): KeptHead | null {
  const end = text.indexOf(',"body":');
  const kept = end < 0 ? null : keptInFile(`${text.slice(0, end)},"body":null}`);
  return kept === null ? null : ({ kind: kept.kind, head: kept.head } as KeptHead);
}

/** What the text of a file holds; null where it is damaged, or where this Game build cannot read it. */
export function keptInFile(text: string): Kept | null {
  try {
    const { format, kind, head, body } = JSON.parse(text) as { readonly format: unknown } & Kept;
    return KINDS.includes(kind) &&
      format === FORMATS[kind] &&
      typeof head.id === 'string' &&
      body !== undefined
      ? ({ kind, head, body } as Kept)
      : null;
  } catch {
    return null;
  }
}
