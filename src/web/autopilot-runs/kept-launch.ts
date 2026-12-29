/**
 * ASIM, Keeping: a kept launch that is opened again. Its runs are read one after the other, and show as those of a launch
 * that is over.
 */
import { useSyncExternalStore } from 'react';
import { keptRun, type KeptLaunch } from './kept-runs.ts';
import type { Launch, PlayedRun } from './launching.ts';
import { NOTHING_PLAYED } from '../../simulators/runs/playing.ts';
import {
  playedWith,
  setupIn,
  type LaunchHead,
  type RunBody,
  type RunHead,
} from '../../simulators/runs/run.ts';

const UNREAD: RunBody = { ...NOTHING_PLAYED };

/** Whether what a run holds beside its head has been read; that of a run which goes on always has. */
export const isRead = ({ body, head }: Pick<PlayedRun, 'body' | 'head'>): boolean =>
  head === null || body !== UNREAD;

let opened: Launch | null = null;
const listeners = new Set<() => void>();

function show(next: Launch | null): void {
  opened = next;
  for (const listener of listeners) {
    listener();
  }
}

const playedRun = (head: RunHead, body: RunBody): PlayedRun => ({
  id: head.id,
  place: head.place,
  setup: setupIn(head),
  state: head.state,
  failure: head.failure,
  body,
  underWay: null,
  ms: head.ms,
  replay: null,
  head,
});

/** What is known of a launch of which only runs are kept, by the first of them. */
const headOfRuns = (id: string, first: RunHead, runs: number): LaunchHead => ({
  ...playedWith(first),
  id,
  begun: first.ended,
  runs,
  gameBuild: first.gameBuild,
  times: null,
});

/** Counts how often a launch was opened: another one has the reading of the runs before it end. */
let openings = 0;
/** How often the runs that were read show while more of them are, in milliseconds. */
const SHOWN_EVERY = 250;

/** Shows a kept launch, and reads its runs, but for those that were read when it was opened before. */
export async function openLaunch({ id, head, runs }: KeptLaunch): Promise<void> {
  const [first] = runs;
  if (first === undefined) {
    return;
  }
  openings += 1;
  const opening = openings;
  const before = new Map(opened?.head.id === id ? opened.runs.map((run) => [run.id, run]) : []);
  show({
    head: head ?? headOfRuns(id, first, runs.length),
    replays: runs.some(({ replayOf }) => replayOf !== null),
    state: 'over',
    runs: runs.map((run) => before.get(run.id) ?? playedRun(run, UNREAD)),
    begunAt: 0,
  });
  const read = new Map<string, PlayedRun>();
  let shownAt = -Infinity;
  const showRead = () => {
    if (opened !== null && read.size > 0) {
      show({ ...opened, runs: opened.runs.map((run) => read.get(run.id) ?? run) });
      read.clear();
      shownAt = performance.now();
    }
  };
  for (const run of runs) {
    if ((before.get(run.id)?.body ?? UNREAD) !== UNREAD) {
      continue;
    }
    const kept = await keptRun(run.id);
    if (opening !== openings) {
      return;
    }
    read.set(
      run.id,
      kept === null
        ? { ...playedRun(run, { ...UNREAD }), failure: run.failure ?? 'Its file could not be read.' }
        : playedRun(kept.head, kept.body),
    );
    if (performance.now() - shownAt > SHOWN_EVERY) {
      showRead();
    }
  }
  showRead();
}

export const closeKeptLaunch = (): void => {
  openings += 1;
  if (opened !== null) {
    show(null);
  }
};

const listeningTo = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The kept launch that is open; null while none is. */
export const useOpenedLaunch = (): Launch | null => useSyncExternalStore(listeningTo, () => opened);
