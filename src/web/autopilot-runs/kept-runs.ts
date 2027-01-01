/**
 * ASIM, Keeping: keeps the files of `run-files.ts` in two places: in the browser's IndexedDB, and, where the browser lets
 * the game write there, in the folder of the Tactical recordings. Each place takes from the other what it lacks, so that
 * a run is also found by another browser, or after this one has lost its storage, and so is one that a command played.
 * Where the Combats of the runs lie is said in `kept-seen.ts`.
 */
import { useSyncExternalStore } from 'react';
import { BrowserDatabase } from '../browser-database.ts';
import { askToKeepStorage } from '../lasting-storage.ts';
import { oneByOne } from '../one-by-one.ts';
import type { Folder } from '../recordings/folder.ts';
import { askForFolder, folderToWrite } from '../recordings/recordings.ts';
import { packed, unpacked } from '../../simulators/recordings/seen.ts';
import { seenFileName, type SeenParts } from '../../simulators/runs/seen-file.ts';
import { dropSeen, makeRoom, meetSeen, putSeen, readSeen, seenBytes } from './kept-seen.ts';
import type { LaunchHead, Run, RunHead } from '../../simulators/runs/run.ts';
import {
  DELETED_FILE,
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

/** What the list knows of a file: its own size in bytes beside its head. */
type Listed = KeptHead & { readonly bytes: number };

/** A launch that is kept, with those of its runs that are. */
export interface KeptLaunch {
  readonly id: string;
  /** Null where only runs of it are kept. */
  readonly head: LaunchHead | null;
  /** In the order of their numbers. */
  readonly runs: readonly RunHead[];
  /** How much room they take with their Combats. */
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
      whatIfs.push({ head: each.head, bytes: each.bytes + seenBytes(each.head.id) });
    } else {
      const own = launch(each.kind === 'launch' ? each.head.id : each.head.launch);
      own.bytes += each.bytes + seenBytes(each.head.id);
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

/** What the two places still have to do. */
const queued = oneByOne(tellFailure);

const NOT_KEPT = 'The browser could not keep an Autopilot run';
const NOT_WRITTEN = 'The folder could not be written into';

const ownFolder = async (): Promise<Folder | null> => (await folderToWrite())?.within(RUNS_FOLDER) ?? null;

/** Keeps a file, in place of the one with its name. */
function keep(kept: Kept): void {
  const name = fileNameOf(kept.kind, kept.head.id);
  askToKeepStorage();
  void queued(NOT_KEPT, async () => {
    const bytes = await packed(fileTextOf(kept));
    show(new Map([...listed, await take(name, kept, bytes)]));
    return bytes;
  }).then((bytes) => {
    if (bytes !== null) {
      void queued(NOT_WRITTEN, async () => {
        await (await ownFolder())?.write(name, bytes);
      });
    }
  });
}

/** Keeps what was seen of the Combats of a run or of a What-if. */
function keepSeen(id: string, seen: SeenParts): void {
  if (seen.size > 0) {
    void queued(NOT_WRITTEN, async () => {
      await putSeen(await ownFolder(), id, seen).finally(() => {
        show(listed);
      });
    });
  }
}

/** Has the Combats of the oldest runs make room, where those of all runs take too much. */
export const makeRoomForSeen = (): void => {
  void queued(NOT_WRITTEN, async () => {
    await makeRoom(await ownFolder());
    show(listed);
  });
};

/** Puts a file into the browser's storage, and gives what the list is to know of it. */
async function take(
  name: string,
  { kind, head }: Kept,
  bytes: Uint8Array<ArrayBuffer>,
): Promise<readonly [name: string, listed: Listed]> {
  const own = { kind, head, bytes: bytes.length } as Listed;
  await database.write(['files', 'heads', 'dropped'], (of) => {
    of('files').put(bytes, name);
    of('heads').put(own, name);
    of('dropped').delete(name);
  });
  return [name, own];
}

export const keepLaunch = (head: LaunchHead): void => {
  keep({ kind: 'launch', head, body: null });
};

/** Keeps a run, with what was seen of its Combats by their numbers. */
export const keepRun = (run: Run, seen: SeenParts): void => {
  keepSeen(run.head.id, seen);
  keep({ kind: 'run', ...run });
};

/** Keeps a What-if with what was seen of its Combats, by what each is called, and tells once the browser has it. */
export async function keepWhatIf(whatIf: WhatIf, seen: SeenParts): Promise<boolean> {
  keepSeen(whatIf.head.id, seen);
  makeRoomForSeen();
  keep({ kind: 'whatIf', ...whatIf });
  await queued(NOT_KEPT, () => Promise.resolve());
  return listed.has(fileNameOf('whatIf', whatIf.head.id));
}

/** The names of the files that were deleted from the folder, by whichever browser; none where that is damaged. */
async function deletedFrom(folder: Folder): Promise<readonly string[]> {
  const bytes = await folder.read(DELETED_FILE);
  try {
    const names: unknown = bytes === null ? [] : JSON.parse(new TextDecoder().decode(bytes));
    return Array.isArray(names) ? names.filter((name) => typeof name === 'string') : [];
  } catch {
    return [];
  }
}

/** Deletes in the folder what was deleted here, and notes that there, so that it comes back from nowhere. */
async function dropFrom(folder: Folder): Promise<void> {
  const names = (await database.all('dropped')) as readonly string[];
  if (names.length === 0) {
    return;
  }
  for (const name of names) {
    await folder.remove(name);
  }
  const noted = new Set([...(await deletedFrom(folder)), ...names.filter((name) => heldIn(name) !== null)]);
  await folder.write(DELETED_FILE, JSON.stringify([...noted]));
  await database.write(['dropped'], (of) => {
    of('dropped').clear();
  });
}

/** Lets go of files that the browser holds. */
async function letGo(names: readonly string[]): Promise<void> {
  const gone = new Set(names);
  await database.write(['files', 'heads'], (of) => {
    for (const name of names) {
      of('files').delete(name);
      of('heads').delete(name);
    }
  });
  show(new Map([...listed].filter(([name]) => !gone.has(name))));
}

/** How often the list shows what has come while many files are taken from the folder, in milliseconds. */
const SHOWN_EVERY = 300;

/** In which order the kinds of files are taken from the folder. */
const KINDS_IN_ORDER: readonly KeptKind[] = ['launch', 'whatIf', 'run'];

/** The files of a folder, the newest runs first, so that the list grows at its end and nothing in it moves away. */
const inOrder = (names: Iterable<string>): readonly string[] =>
  [...names]
    .flatMap((name) => {
      const held = heldIn(name);
      return held === null ? [] : [{ name, id: held.id, kind: KINDS_IN_ORDER.indexOf(held.kind) }];
    })
    .sort((a, b) => a.kind - b.kind || newestFirst(a, b))
    .map(({ name }) => name);

/** Gives the folder what it lacks, and takes from it what the browser lacks. */
async function meetFolder(): Promise<void> {
  const folder = await ownFolder();
  if (folder !== null) {
    await dropFrom(folder);
    const deleted = (await deletedFrom(folder)).filter((name) => listed.has(name));
    if (deleted.length > 0) {
      await dropSeen(
        null,
        deleted.map((name) => seenFileName(heldIn(name)?.id ?? '')),
      );
      await letGo(deleted);
    }
  }
  await meetSeen(folder);
  if (folder === null) {
    show(listed);
    return;
  }
  const there = new Set(await folder.files());
  const isPlayed = (each: Listed | undefined): boolean =>
    each?.kind === 'launch' && each.head.by !== undefined && each.head.times === null;
  for (const name of listed.keys()) {
    if (there.has(name)) {
      // Those of the runs are only looked at once they are opened, since there are thousands.
      if (listed.get(name)?.kind === 'launch') {
        await takeChanged(name, folder);
      }
    } else {
      const bytes = await database.read('files', name);
      if (bytes instanceof Uint8Array) {
        await folder.write(name, bytes as Uint8Array<ArrayBuffer>);
      }
    }
  }
  let come: (readonly [string, Listed])[] = [];
  let shownAt = performance.now();
  for (const name of inOrder(there)) {
    if (!listed.has(name) || isPlayed(listed.get(name))) {
      const bytes = await folder.read(name);
      const kept = bytes === null ? null : keptInFile(await unpacked(bytes).catch(() => ''));
      if (bytes !== null && kept !== null) {
        come.push(await take(name, kept, bytes));
      }
      if (performance.now() - shownAt > SHOWN_EVERY) {
        show(new Map([...listed, ...come]));
        come = [];
        shownAt = performance.now();
      }
    }
  }
  show(new Map([...listed, ...come]));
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

/**
 * Takes a file from the folder again where the one there is another: a command may have added something to it since the
 * browser took it, e.g. a note to a launch, or the Player actions to a run that an earlier Game build kept without them.
 */
async function takeChanged(name: string, folder: Folder): Promise<void> {
  const own = listed.get(name);
  // That of a launch is small, and a note of the same length leaves its size as it was, so it is read in any case.
  const size = own?.kind === 'launch' ? null : await folder.bytes(name).catch(() => own?.bytes);
  if (own === undefined || size === own.bytes) {
    return;
  }
  const bytes = await folder.read(name);
  const held = bytes === null ? null : keptInFile(await unpacked(bytes).catch(() => ''));
  // A launch whose end only the browser knows stays as the browser has it.
  const isOlder =
    held?.kind === 'launch' && held.head.times === null && own.kind === 'launch' && own.head.times !== null;
  const isSame = held?.kind === 'launch' && JSON.stringify(held.head) === JSON.stringify(own.head);
  if (bytes !== null && held !== null && !isOlder && !isSame) {
    show(new Map([...listed, await take(name, held, bytes)]));
  }
}

/** What is kept with an identifier, once the steps before it are done; null where nothing is. */
async function kept(kind: KeptKind, id: string): Promise<Kept | null> {
  return queued('The browser could not read an Autopilot run', async () => {
    const name = fileNameOf(kind, id);
    const folder = await ownFolder();
    if (folder !== null) {
      await takeChanged(name, folder);
    }
    const bytes = await database.read('files', name);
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

/** What was seen of a Combat of a run or of a What-if, by what it is called there; null where that is not kept. */
export const keptSeen = (id: string, combat: string): Promise<Uint8Array<ArrayBuffer> | null> =>
  queued('A Combat could not be read', async () => readSeen(await ownFolder(), id, combat));

/** The file of something that is kept, for a browser that writes into no folder. */
export async function keptFile(kind: KeptKind, id: string): Promise<Blob | null> {
  const bytes = await queued('The browser could not read an Autopilot run', () =>
    database.read('files', fileNameOf(kind, id)),
  );
  return bytes instanceof Uint8Array
    ? new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/gzip' })
    : null;
}

/**
 * Deletes files here, and in the folder at once or as soon as the browser lets the game write there; `ids` are the runs
 * and the What-ifs among them, whose Combats go with them.
 */
function drop(names: readonly string[], ids: readonly string[]): void {
  const seen = ids.map(seenFileName);
  void queued(NOT_KEPT, async () => {
    await database.write(['dropped'], (of) => {
      for (const name of [...names, ...seen]) {
        of('dropped').put(name, name);
      }
    });
    await dropSeen(null, seen);
    await letGo(names);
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
  drop(
    [...ids.map((id) => fileNameOf('run', id)), ...(left === true ? [] : [fileNameOf('launch', launch)])],
    ids,
  );
}

export const dropWhatIf = (id: string): void => {
  drop([fileNameOf('whatIf', id)], [id]);
};

const listeningTo = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** What is kept, for a screen that lists it. */
export const useKept = (): KeptShown => useSyncExternalStore(listeningTo, () => shown);
