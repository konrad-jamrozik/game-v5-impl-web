/**
 * TREC, Folder: all that the folder holds of one kind, e.g. the Match-up runs or the Test runs, for a screen. The browser
 * keeps none of them by itself, so there are none where the game can reach no folder.
 */
import { useEffect, useSyncExternalStore } from 'react';
import {
  idInFileName,
  keptFileName,
  keptFileText,
  keptInText,
  type KeptKind,
  type KeptRun,
} from '../../simulators/kept-files.ts';
import { packed, unpacked } from '../../simulators/recordings/seen.ts';
import { oneByOne } from '../one-by-one.ts';
import type { Folder } from './folder.ts';
import { askForFolder, folderToWrite } from './recordings.ts';

export interface KeptShown<Run> {
  /** Whether it is known what the folder holds. */
  readonly read: boolean;
  /** The one that was begun last first. */
  readonly runs: readonly Run[];
  /** What went wrong as they were read or written; null where nothing did. */
  readonly failure: string | null;
}

interface KeptInFolder<Run> {
  /** What the folder holds, read again when the page is looked at again, since commands write there too. */
  readonly useKept: () => KeptShown<Run>;
  /** Writes one into the folder; `false` where the game can reach none, or where it failed. */
  readonly keep: (run: Run) => Promise<boolean>;
  /** Has the user choose the folder, or allow the game to use it again; only a press may ask. */
  readonly ask: (another: boolean) => Promise<void>;
}

/** What the folder holds of a kind. It is made once for the whole page. */
export function keptInFolder<Run extends KeptRun>(kind: KeptKind<Run>): KeptInFolder<Run> {
  /** What each file held, and how large it was then: a run that still goes on is written again and again. */
  const files = new Map<string, { readonly bytes: number; readonly run: Run | null }>();
  let shown: KeptShown<Run> = { read: false, runs: [], failure: null };
  const listeners = new Set<() => void>();

  const show = (next: Partial<KeptShown<Run>>): void => {
    shown = { ...shown, ...next };
    for (const listener of listeners) {
      listener();
    }
  };
  const queued = oneByOne((failure) => {
    show({ read: true, failure });
  });
  const ownFolder = async (): Promise<Folder | null> => (await folderToWrite())?.within(kind.folder) ?? null;

  const readFolder = async (): Promise<void> => {
    const folder = await ownFolder();
    const ids = ((await folder?.files()) ?? [])
      .flatMap((file) => idInFileName(kind, file) ?? [])
      .sort((a, b) => b.localeCompare(a));
    const [runs, damaged]: [Run[], string[]] = [[], []];
    let isChanged = ids.length !== shown.runs.length;
    for (const id of ids) {
      const name = keptFileName(kind, id);
      const bytes = (await folder?.bytes(name)) ?? 0;
      let held = files.get(name);
      if (held?.bytes !== bytes) {
        const content = await folder?.read(name);
        const text = content == null ? '' : await unpacked(content).catch(() => '');
        held = { bytes, run: keptInText(kind, text) };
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
  };
  const open = async (): Promise<void> => {
    await queued(`The ${kind.what}s in the folder could not be read`, readFolder);
  };

  const listeningTo = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  return {
    useKept: () => {
      useEffect(() => {
        const read = () => {
          void open();
        };
        read();
        window.addEventListener('focus', read);
        return () => {
          window.removeEventListener('focus', read);
        };
      }, []);
      return useSyncExternalStore(listeningTo, () => shown);
    },
    keep: async (run) =>
      (await queued(`The ${kind.what} could not be written into the folder`, async () => {
        const folder = await ownFolder();
        await folder?.write(keptFileName(kind, run.head.id), await packed(keptFileText(kind, run)));
        await readFolder();
        return folder !== null;
      })) ?? false,
    ask: async (another) => {
      try {
        await askForFolder(another);
      } catch (error) {
        // E.g. the press was too long ago, and the button still asks.
        show({ failure: error instanceof Error ? error.message : String(error) });
        return;
      }
      await open();
    },
  };
}
