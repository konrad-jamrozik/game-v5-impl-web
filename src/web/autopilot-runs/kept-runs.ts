/**
 * ASIM, Keeping: keeps the files of `run-files.ts` in two places: in the browser's IndexedDB, and, where the browser lets
 * the game write there, in the folder that was chosen for the Tactical recordings. Each place takes from the other what
 * it lacks, so that a run is also found by another browser, or after this one has lost its storage.
 */
import { useSyncExternalStore } from 'react';
import { BrowserDatabase } from '../browser-database.ts';
import { filesIn, readFrom, removeFrom, writeInto, type Folder } from '../recordings/folder.ts';
import { askForFolder, folderToWrite } from '../recordings/recordings.ts';
import { packed, unpacked } from '../../simulators/recordings/seen.ts';
import type { LaunchHead, Run, RunHead } from '../../simulators/runs/run.ts';
import {
  RUNS_FOLDER,
  fileNameOf,
  fileTextOf,
  heldIn,
  keptInFile,
  type Kept,
  type KeptHead,
  type KeptKind,
} from '../../simulators/runs/run-files.ts';
import type { WhatIf, WhatIfHead } from '../../simulators/runs/what-if.ts';

/** What the list knows of a file: its size in bytes beside its head. */
type Listed = KeptHead & { readonly bytes: number };

/** A launch that is kept, with those of its runs that are. */
export interface KeptLaunch {
  readonly id: string;
  /** Null where only runs of it are kept. */
  readonly head: LaunchHead | null;
  /** In the order of their numbers. */
  readonly runs: readonly RunHead[];
  readonly bytes: number;
}

interface KeptShown {
  /** Whether the browser's storage has been read. */
  readonly read: boolean;
  /** The newest first. */
  readonly launches: readonly KeptLaunch[];
  readonly whatIfs: readonly { readonly head: WhatIfHead; readonly bytes: number }[];
  /** What went wrong as something should have been kept; null where nothing did. */
  readonly failure: string | null;
}

/** `dropped` has the names of files that were deleted here and still have to be deleted in the folder. */
const database = new BrowserDatabase(indexedDB, 'game-v5-autopilot-runs', ['files', 'heads', 'dropped']);

let listed: ReadonlyMap<string, Listed> = new Map();
let shown: KeptShown = { read: false, launches: [], whatIfs: [], failure: null };
const listeners = new Set<() => void>();

const newestFirst = (a: { readonly id: string }, b: { readonly id: string }): number =>
  b.id.localeCompare(a.id);

function show(next: ReadonlyMap<string, Listed>, failure = shown.failure): void {
  listed = next;
  const launches = new Map<string, { head: LaunchHead | null; runs: RunHead[]; bytes: number }>();
  const launch = (id: string) => {
    const own = launches.get(id) ?? { head: null, runs: [], bytes: 0 };
    launches.set(id, own);
    return own;
  };
  const whatIfs: { head: WhatIfHead; bytes: number }[] = [];
  for (const each of next.values()) {
    if (each.kind === 'whatIf') {
      whatIfs.push({ head: each.head, bytes: each.bytes });
    } else {
      const own = launch(each.kind === 'launch' ? each.head.id : each.head.launch);
      own.bytes += each.bytes;
      if (each.kind === 'launch') {
        own.head = each.head;
      } else {
        own.runs.push(each.head);
      }
    }
  }
  shown = {
    read: true,
    // One without a run is a launch that was given up before its first run had ended.
    launches: [...launches]
      .filter(([, { runs }]) => runs.length > 0)
      .map(([id, own]) => ({ id, ...own, runs: own.runs.sort((a, b) => a.place - b.place) }))
      .sort(newestFirst),
    whatIfs: whatIfs.sort((a, b) => newestFirst(a.head, b.head)),
    failure,
  };
  for (const listener of listeners) {
    listener();
  }
}

const tellFailure = (failure: string | null): void => {
  if (failure !== shown.failure) {
    show(listed, failure);
  }
};

/** What the two places still have to do, one step after the other. */
let queue: Promise<unknown> = Promise.resolve();
function queued<T>(failed: string, work: () => Promise<T>): Promise<T | null> {
  const step = queue.then(work).catch((error: unknown) => {
    tellFailure(`${failed}: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  });
  queue = step;
  return step;
}

const NOT_KEPT = 'The browser could not keep an Autopilot run';
const NOT_WRITTEN = 'The folder could not be written into';

const ownFolder = async (): Promise<Folder | null> =>
  (await folderToWrite())?.getDirectoryHandle(RUNS_FOLDER, { create: true }) ?? null;

/** Keeps a file, in place of the one with its name. */
function keep(kept: Kept): void {
  const name = fileNameOf(kept.kind, kept.head.id);
  void queued(NOT_KEPT, async () => {
    const bytes = await packed(fileTextOf(kept));
    await take(name, kept, bytes);
    return bytes;
  }).then((bytes) => {
    if (bytes !== null) {
      void queued(NOT_WRITTEN, async () => {
        const folder = await ownFolder();
        if (folder !== null) {
          await writeInto(folder, name, bytes);
        }
      });
    }
  });
}

/** Puts a file into the browser's storage, and into the list. */
async function take(name: string, { kind, head }: Kept, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
  const own = { kind, head, bytes: bytes.length } as Listed;
  await database.write(['files', 'heads', 'dropped'], (of) => {
    of('files').put(bytes, name);
    of('heads').put(own, name);
    of('dropped').delete(name);
  });
  show(new Map([...listed, [name, own]]));
}

export const keepLaunch = (head: LaunchHead): void => {
  keep({ kind: 'launch', head, body: null });
};

export const keepRun = (run: Run): void => {
  keep({ kind: 'run', ...run });
};

/** Keeps a What-if, and tells once the browser has it. */
export async function keepWhatIf(whatIf: WhatIf): Promise<boolean> {
  keep({ kind: 'whatIf', ...whatIf });
  await queue;
  return listed.has(fileNameOf('whatIf', whatIf.head.id));
}

/** Deletes in the folder what was deleted here, so that it does not come back from there. */
async function dropFrom(folder: Folder): Promise<void> {
  for (const name of (await database.all('dropped')) as readonly string[]) {
    await removeFrom(folder, name);
  }
  await database.write(['dropped'], (of) => {
    of('dropped').clear();
  });
}

/** Gives the folder what it lacks, and takes from it what the browser lacks. */
async function meetFolder(): Promise<void> {
  const folder = await ownFolder();
  if (folder === null) {
    return;
  }
  await dropFrom(folder);
  const there = new Set(await filesIn(folder));
  for (const name of listed.keys()) {
    if (!there.has(name)) {
      const bytes = await database.read('files', name);
      if (bytes instanceof Uint8Array) {
        await writeInto(folder, name, bytes as Uint8Array<ArrayBuffer>);
      }
    }
  }
  for (const name of there) {
    if (!listed.has(name) && heldIn(name) !== null) {
      const bytes = await readFrom(folder, name);
      const kept = keptInFile(await unpacked(bytes).catch(() => ''));
      if (kept !== null) {
        await take(name, kept, bytes);
      }
    }
  }
  tellFailure(null);
}

/** Reads the list of what is kept anew, and brings the folder and the browser's storage together. */
export async function openKept(): Promise<void> {
  await queued('The browser could not read the Autopilot runs', async () => {
    const heads = (await database.all('heads')) as readonly Listed[];
    show(new Map(heads.map((each) => [fileNameOf(each.kind, each.head.id), each])));
  });
  await queued(NOT_WRITTEN, meetFolder);
}

/** Has the user choose the folder, or allow the game to write into it, and brings it up to date; only a press may ask. */
export async function askForRunsFolder(another: boolean): Promise<void> {
  try {
    await askForFolder(another);
  } catch (error) {
    // E.g. the press was too long ago. What is to be kept stays in the browser, and the button still asks.
    tellFailure(error instanceof Error ? error.message : String(error));
    return;
  }
  await queued(NOT_WRITTEN, meetFolder);
}

/** What is kept with an identifier, once the steps before it are done; null where nothing is. */
async function kept(kind: KeptKind, id: string): Promise<Kept | null> {
  return queued('The browser could not read an Autopilot run', async () => {
    const bytes = await database.read('files', fileNameOf(kind, id));
    return bytes instanceof Uint8Array ? keptInFile(await unpacked(bytes as Uint8Array<ArrayBuffer>)) : null;
  });
}

export async function keptRun(id: string): Promise<Run | null> {
  const held = await kept('run', id);
  return held?.kind === 'run' ? { head: held.head, body: held.body } : null;
}

export async function keptWhatIf(id: string): Promise<WhatIf | null> {
  const held = await kept('whatIf', id);
  return held?.kind === 'whatIf' ? { head: held.head, body: held.body } : null;
}

/** The file of something that is kept, for a browser that writes into no folder. */
export async function keptFile(kind: KeptKind, id: string): Promise<Blob | null> {
  const bytes = await queued('The browser could not read an Autopilot run', () =>
    database.read('files', fileNameOf(kind, id)),
  );
  return bytes instanceof Uint8Array
    ? new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/gzip' })
    : null;
}

/** Deletes files here, and in the folder at once or as soon as the browser lets the game write there. */
function drop(names: readonly string[]): void {
  const gone = new Set(names);
  void queued(NOT_KEPT, async () => {
    await database.write(['files', 'heads', 'dropped'], (of) => {
      for (const name of names) {
        of('files').delete(name);
        of('heads').delete(name);
        of('dropped').put(name, name);
      }
    });
    show(new Map([...listed].filter(([name]) => !gone.has(name))));
  });
  void queued(NOT_WRITTEN, async () => {
    const folder = await ownFolder();
    if (folder !== null) {
      await dropFrom(folder);
    }
  });
}

/** Deletes some runs of a launch, or, with all of them, the launch as well. */
export function dropRuns(launch: string, ids: readonly string[]): void {
  const left = shown.launches.find(({ id }) => id === launch)?.runs.some(({ id }) => !ids.includes(id));
  drop([...ids.map((id) => fileNameOf('run', id)), ...(left === true ? [] : [fileNameOf('launch', launch)])]);
}

export const dropWhatIf = (id: string): void => {
  drop([fileNameOf('whatIf', id)]);
};

const listeningTo = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** What is kept, for a screen that lists it. */
export const useKept = (): KeptShown => useSyncExternalStore(listeningTo, () => shown);
