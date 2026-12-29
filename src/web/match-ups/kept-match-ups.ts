/**
 * VALUES, Match-up run: the Match-up runs that the folder holds. Only the command `npm run match-ups:fight` makes them, so
 * the browser keeps none by itself, and there are none where the game can reach no folder.
 */
import { useEffect, useSyncExternalStore } from 'react';
import {
  MATCH_UPS_FOLDER,
  idInFileName,
  matchUpsFileName,
  matchUpsInFile,
} from '../../simulators/match-ups/match-up-files.ts';
import type { MatchUpRun } from '../../simulators/match-ups/match-up.ts';
import { unpacked } from '../../simulators/recordings/seen.ts';
import { oneByOne } from '../one-by-one.ts';
import { askForFolder, folderToWrite } from '../recordings/recordings.ts';

export interface KeptMatchUps {
  /** Whether it is known what the folder holds. */
  readonly read: boolean;
  /** The one that was begun last first. */
  readonly runs: readonly MatchUpRun[];
  /** What went wrong as they were read; null where nothing did. */
  readonly failure: string | null;
}

/** What each file held, and how large it was then: a run that still goes on is written again and again. */
const files = new Map<string, { readonly bytes: number; readonly run: MatchUpRun | null }>();
let shown: KeptMatchUps = { read: false, runs: [], failure: null };
const listeners = new Set<() => void>();

function show(next: Partial<KeptMatchUps>): void {
  shown = { ...shown, ...next };
  for (const listener of listeners) {
    listener();
  }
}

const queued = oneByOne((failure) => {
  show({ read: true, failure });
});

async function readFolder(): Promise<void> {
  const folder = await (await folderToWrite())?.within(MATCH_UPS_FOLDER);
  const ids = ((await folder?.files()) ?? [])
    .flatMap((file) => idInFileName(file) ?? [])
    .sort((a, b) => b.localeCompare(a));
  const [runs, damaged]: [MatchUpRun[], string[]] = [[], []];
  let isChanged = ids.length !== shown.runs.length;
  for (const id of ids) {
    const name = matchUpsFileName(id);
    const bytes = (await folder?.bytes(name)) ?? 0;
    let held = files.get(name);
    if (held?.bytes !== bytes) {
      const content = await folder?.read(name);
      const text = content == null ? '' : await unpacked(content).catch(() => '');
      held = { bytes, run: matchUpsInFile(text) };
      files.set(name, held);
      isChanged = true;
    }
    if (held.run === null) {
      damaged.push(name);
    } else {
      runs.push(held.run);
    }
  }
  if (isChanged || !shown.read || shown.failure !== null) {
    const failure = `${damaged.join(', ')} cannot be read: it is damaged, or another Game build wrote it otherwise`;
    show({ read: true, runs, failure: damaged.length === 0 ? null : failure });
  }
}

async function openMatchUps(): Promise<void> {
  await queued('The Match-up runs in the folder could not be read', readFolder);
}

/** Has the user choose the folder, or allow the game to use it again; only a press may ask. */
export async function askForMatchUpsFolder(another: boolean): Promise<void> {
  try {
    await askForFolder(another);
  } catch (error) {
    // E.g. the press was too long ago, and the button still asks.
    show({ failure: error instanceof Error ? error.message : String(error) });
    return;
  }
  await openMatchUps();
}

const listeningTo = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The runs of the folder, for a screen. They are read again when the page is looked at again, since a command makes them. */
export function useMatchUpRuns(): KeptMatchUps {
  useEffect(() => {
    const read = () => {
      void openMatchUps();
    };
    read();
    window.addEventListener('focus', read);
    return () => {
      window.removeEventListener('focus', read);
    };
  }, []);
  return useSyncExternalStore(listeningTo, () => shown);
}
