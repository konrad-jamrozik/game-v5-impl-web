/**
 * TREC: the Tactical recordings of this browser, for every screen that shows or makes them: the list, what is written
 * into the folder, and the Web Worker that fights each again to find what the list tells of it. The list is changed at
 * once; the browser's storage and the folder follow one step after the other.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { GAME_BUILD } from '../../engine/index.ts';
import { askToKeepStorage } from '../lasting-storage.ts';
import { chosenFolder, folderOf, foldersOffered, type Folder } from './folder.ts';
import { servedFolder } from './served-folder.ts';
import { fileTextOf } from '../../simulators/recordings/recording-file.ts';
import { fileNameOf } from '../../simulators/recordings/recording-name.ts';
import { RecordingStore, keptOf, newestFirst } from './recording-store.ts';
import type { RecorderAnswer, RecorderRequest } from './recorder-worker.ts';
import {
  inOrder,
  shortHash,
  type Flag,
  type TacticalRecording,
} from '../../simulators/recordings/recording.ts';
import { seenOf, unpacked, type Seen } from '../../simulators/recordings/seen.ts';
import { isAsRecorded, timesOf } from './work-out.ts';

/** TREC, Folder: how the folder stands. */
export interface FolderShown {
  /**
   * The browser writes into none; none was chosen; the game writes into it; or the browser wants the user to allow that
   * again first.
   */
  readonly state: 'notOffered' | 'notChosen' | 'open' | 'notAllowed';
  readonly name: string;
  /** Whether the game found it by itself, so that there is none to choose. */
  readonly found: boolean;
  /** How many Tactical recordings it does not hold yet as they are. */
  readonly missing: number;
}

export interface RecordingsShown {
  /** The Tactical recordings that are kept, the newest first. */
  readonly list: readonly TacticalRecording[];
  readonly folder: FolderShown;
  /** What went wrong as something should have been recorded or kept, until it is made good; null where nothing did. */
  readonly failure: string | null;
}

const NO_FOLDER: FolderShown = {
  state: foldersOffered() ? 'notChosen' : 'notOffered',
  name: '',
  found: false,
  missing: 0,
};

let shown: RecordingsShown = { list: [], folder: NO_FOLDER, failure: null };
const listeners = new Set<() => void>();

const show = (next: Partial<RecordingsShown>): void => {
  shown = { ...shown, ...next };
  for (const listener of listeners) {
    listener();
  }
};

/** Where something can go wrong: a fight that cannot be recorded, the browser's storage, and the folder. */
type FailedAt = 'fight' | 'storage' | 'folder';

const failures = new Map<FailedAt, string>();

/** Tells that something could not be recorded or kept, or, with null, that nothing is wrong there any more. */
export function tellFailure(at: FailedAt, failure: string | null): void {
  if ((failures.get(at) ?? null) === failure) {
    return;
  }
  if (failure === null) {
    failures.delete(at);
  } else {
    failures.set(at, failure);
  }
  show({ failure: failures.size === 0 ? null : [...failures.values()].join(' ') });
}

const FAILED_TEXTS = {
  storage: 'The browser could not keep a Tactical recording',
  folder: 'The folder could not be written into',
} as const;

const store = new RecordingStore(indexedDB);

/** What the browser's storage and the folder still have to do, in the order in which it was asked for. */
let queue: Promise<void> = Promise.resolve();
const queued = (at: keyof typeof FAILED_TEXTS, work: () => Promise<void>): Promise<void> => {
  queue = queue.then(work).catch((error: unknown) => {
    tellFailure(at, `${FAILED_TEXTS[at]}: ${error instanceof Error ? error.message : String(error)}`);
  });
  return queue;
};

/* Folder */

let folder: Folder | null = null;
/** The Tactical recordings that the folder holds, by their identifiers, each with the mark of what its file says. */
let written: Readonly<Record<string, string>> = {};
/** By which name the browser keeps that: the folder that the game finds by itself need not be the one that was chosen. */
const writtenSetting = (): string => (folder?.served === true ? 'writtenServed' : 'written');
/** The Tactical recording of the Tactical combat that is still fought. */
let underWay: string | null = null;

/** What the file of a Tactical recording says, made short; of one still fought only what a new Flag or an input changes. */
const fileMarkOf = (recording: TacticalRecording): string =>
  recording.id === underWay
    ? shortHash(JSON.stringify([recording.setup, recording.flags]))
    : shortHash(JSON.stringify(recording));

/** Those that the folder does not hold as they are; one still fought is written only once it has a Flag. */
const missingFiles = (): readonly TacticalRecording[] =>
  shown.list.filter(
    (recording) =>
      (recording.id !== underWay || recording.flags.length > 0) &&
      written[recording.id] !== fileMarkOf(recording),
  );

const showFolder = (state: FolderShown['state']): void => {
  const { name = '', served: found = false } = folder ?? {};
  show({ folder: { state, name, found, missing: missingFiles().length } });
};

/**
 * Brings the folder up to date where the browser lets the game write into it; with `asking`, the browser may ask. What
 * could not be written, e.g. since the folder was moved, stays missing, and each time this is done it is tried again.
 */
async function writeFolder(asking: boolean): Promise<void> {
  if (folder === null) {
    showFolder(foldersOffered() ? 'notChosen' : 'notOffered');
    return;
  }
  if (!(await folder.mayWrite(asking))) {
    showFolder('notAllowed');
    return;
  }
  const before = written;
  try {
    for (const recording of missingFiles()) {
      const seen = recording.findings === null ? null : await store.seen(recording.id).catch(() => null);
      await folder.write(fileNameOf(recording.id), fileTextOf(recording, seen));
      written = { ...written, [recording.id]: fileMarkOf(recording) };
    }
    // The folder holds what the list holds; a file that this browser did not write stays.
    const listed = new Set(shown.list.map(({ id }) => id));
    for (const id of Object.keys(written).filter((each) => !listed.has(each))) {
      await folder.remove(fileNameOf(id));
      const { [id]: _removed, ...rest } = written;
      written = rest;
    }
    tellFailure('folder', null);
  } finally {
    showFolder('open');
    if (written !== before) {
      void queued('storage', () => store.keepSetting(writtenSetting(), written));
    }
  }
}

/** Finds the folder, or reads which was chosen, and which Tactical recordings it holds, unless that is known already. */
async function knowFolder(): Promise<void> {
  if (folder === null) {
    folder = (await servedFolder()) ?? folderOf(await store.setting('folder'));
    const kept = await store.setting(writtenSetting());
    written = typeof kept === 'object' && kept !== null ? (kept as Record<string, string>) : {};
  }
}

/** The folder, for others who write into it, where the browser lets the game do so now; null otherwise. */
export async function folderToWrite(): Promise<Folder | null> {
  await queued('storage', knowFolder);
  return folder !== null && (await folder.mayWrite(false).catch(() => false)) ? folder : null;
}

/** TREC, Folder: has the user choose the folder, or allow the game to write into the one chosen; only a press may ask. */
export async function askForFolder(another: boolean): Promise<void> {
  if (folder === null || another) {
    const chosen = await chosenFolder();
    if (chosen === null) {
      return;
    }
    folder = chosen;
    await queued('storage', async () => {
      written = {};
      await store.keepSetting(writtenSetting(), written);
      await store.keepSetting('folder', chosen.handle);
    });
  }
  await queued('folder', () => writeFolder(true));
}

/* The list */

/** What the browser's storage does not hold yet as the list does, by the identifiers; null for one that was let go of. */
const unstored = new Map<string, TacticalRecording | null>();

/**
 * Shows another list, and has the browser's storage and the folder follow: `kept` is the Tactical recording that is
 * another now, `gone` are those let go of, and `seen` is what was seen of `kept`, where that is new.
 */
function change(
  list: readonly TacticalRecording[],
  {
    kept,
    gone = [],
    seen,
  }: {
    readonly kept?: TacticalRecording;
    readonly gone?: readonly string[];
    readonly seen?: Uint8Array<ArrayBuffer>;
  },
): void {
  if (kept !== undefined) {
    unstored.set(kept.id, kept);
    askToKeepStorage();
  }
  for (const id of gone) {
    unstored.set(id, null);
  }
  show({ list });
  void queued('storage', async () => {
    if (kept !== undefined && seen !== undefined) {
      await store.keepSeen(kept, seen);
    }
    // With what could not be stored before.
    for (const [id, now] of [...unstored]) {
      await (now === null ? store.drop([id]) : store.keep(now));
      if (unstored.get(id) === now) {
        unstored.delete(id);
      }
    }
    tellFailure('storage', null);
  });
  void queued('folder', () => writeFolder(false));
}

/** Shows the Tactical recordings that are kept, those that another page of the browser made since among them. */
export function openRecordings(): Promise<void> {
  void queued('storage', async () => {
    await knowFolder();
    const stored = await store.all();
    const own = [...unstored.values()].filter((recording) => recording !== null);
    show({ list: newestFirst([...stored.filter(({ id }) => !unstored.has(id)), ...own]) });
    workNext();
  });
  return queued('folder', () => writeFolder(false));
}

const listeningTo = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The Tactical recordings, for a screen that shows them; they are read anew when it opens. */
export function useRecordings(): RecordingsShown {
  useEffect(() => {
    void openRecordings();
  }, []);
  return useSyncExternalStore(listeningTo, () => shown);
}

export const recordingWith = (id: string | null): TacticalRecording | null =>
  shown.list.find((recording) => recording.id === id) ?? null;

/** The Tactical recording of the same Tactical combat, i.e. with the same Tactical setup seed; null where there is none. */
export const recordingOfSetup = (setup: string): TacticalRecording | null =>
  shown.list.find((recording) => recording.setup === setup) ?? null;

/**
 * Keeps a Tactical recording in place of the one with its identifier, and lets go of those that are no longer kept.
 * `fought` says that its Tactical combat is still fought, so that nothing is found in it yet.
 */
export function keepRecording(recording: TacticalRecording, fought = recording.id === underWay): void {
  if (fought) {
    underWay = recording.id;
  } else if (underWay === recording.id) {
    underWay = null;
  }
  const others = shown.list.filter(({ id }) => id !== recording.id);
  const list = keptOf([recording, ...others]);
  const gone = [recording, ...others].filter((each) => !list.includes(each)).map(({ id }) => id);
  change(list, { ...(list.includes(recording) ? { kept: recording } : {}), gone });
  workNext();
}

/** TREC, Coming back to a fight: deletes a Tactical recording with its Flags. */
export function deleteRecording(id: string): void {
  change(
    shown.list.filter((recording) => recording.id !== id),
    { gone: [id] },
  );
}

/** Changes the Flags of a Tactical recording. */
function changeFlags(id: string, changed: (flags: readonly Flag[]) => readonly Flag[]): void {
  const recording = recordingWith(id);
  if (recording !== null) {
    keepRecording({ ...recording, flags: inOrder(changed(recording.flags)) });
  }
}

/** TREC, Flags: writes the note of a Flag, by when it was set. */
export const writeNote = (id: string, set: string, note: string): void => {
  changeFlags(id, (flags) => flags.map((flag) => (flag.set === set ? { ...flag, note } : flag)));
};

export const deleteFlag = (id: string, set: string): void => {
  changeFlags(id, (flags) => flags.filter((flag) => flag.set !== set));
};

/** What was seen of a Tactical recording; null where the browser keeps nothing of it. */
export async function seenOfRecording(id: string): Promise<Seen | null> {
  try {
    await queue;
    const bytes = await store.seen(id);
    return bytes === null ? null : seenOf(await unpacked(bytes));
  } catch {
    return null;
  }
}

/** The text of the file of a Tactical recording, for a browser that writes into no folder. */
export async function fileOfRecording(recording: TacticalRecording): Promise<string> {
  await queue;
  return fileTextOf(recording, recording.findings === null ? null : await store.seen(recording.id));
}

/* Findings: one Tactical recording after the other is fought again, while no Tactical combat runs on the screen. */

let fightRuns = false;
let worker: Worker | null = null;
let worked: { readonly id: string; readonly setup: string } | null = null;
/** Those that the Worker failed on, which are tried again once the page is opened again. */
const failed = new Set<string>();

/** Fights the newest Tactical recording again of which nothing was found yet, once the Worker has nothing else to do. */
function workNext(): void {
  if (fightRuns || worked !== null || typeof Worker === 'undefined') {
    return;
  }
  const next = shown.list.find(
    ({ id, findings, otherwise }) =>
      id !== underWay && findings === null && otherwise !== GAME_BUILD && !failed.has(id),
  );
  if (next === undefined) {
    worker?.terminate();
    worker = null;
    return;
  }
  worked = { id: next.id, setup: next.setup };
  const own = (worker ??= new Worker(new URL('./recorder-worker.ts', import.meta.url), { type: 'module' }));
  own.onmessage = (event: MessageEvent<RecorderAnswer>) => {
    worked = null;
    take(next, event.data);
    workNext();
  };
  own.onerror = () => {
    // E.g. its file is gone from the server, since a newer Game build is out.
    failed.add(next.id);
    worked = null;
    own.terminate();
    worker = null;
  };
  own.postMessage({
    setup: next.setup,
    until: next.time,
    times: timesOf(next),
  } satisfies RecorderRequest);
}

/** Takes what the Worker found in `asked`, unless that was fought on or deleted since. */
function take(asked: TacticalRecording, answer: RecorderAnswer): void {
  const recording = recordingWith(asked.id);
  if (recording === null || recording.setup !== asked.setup || recording.time !== asked.time) {
    return;
  }
  if (!answer.ok || !isAsRecorded(asked, answer)) {
    keepRecording({ ...recording, otherwise: GAME_BUILD });
    return;
  }
  const next = { ...recording, findings: answer.findings, otherwise: null };
  change(
    shown.list.map((each) => (each.id === next.id ? next : each)),
    { kept: next, seen: answer.seen },
  );
}

/**
 * Says whether a Tactical combat runs on the screen. While one does, the Worker rests: what it was at is started anew
 * later, so that the fight has the computer for itself.
 */
export function restWhileFighting(runs: boolean): void {
  if (runs === fightRuns) {
    return;
  }
  fightRuns = runs;
  if (runs) {
    worker?.terminate();
    worker = null;
    worked = null;
  } else {
    workNext();
  }
}
