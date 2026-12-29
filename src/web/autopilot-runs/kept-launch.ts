/**
 * ASIM, Keeping: a kept launch that is opened again. Its runs are read one after the other, and show as those of a launch
 * that is over.
 */
import { useSyncExternalStore } from 'react';
import { keptRun, type KeptLaunch } from './kept-runs.ts';
import type { Launch, PlayedRun } from './launching.ts';
import type { LaunchHead, RunBody, RunHead } from '../../simulators/runs/run.ts';

const UNREAD: RunBody = { game: null, turns: [], now: null, stats: null, combats: [] };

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
  setup: { seed: head.seed, combats: head.combats, ai: head.ai },
  state: head.state,
  failure: head.failure,
  body,
  underWay: null,
  ms: head.ms,
  replay: null,
  head,
});

/** What is known of a launch of which only runs are kept, by the first of them. */
const headOfRuns = (id: string, { combats, ai, ended, gameBuild }: RunHead, runs: number): LaunchHead => ({
  id,
  begun: ended,
  combats,
  ai,
  runs,
  gameBuild,
  times: null,
});

/** Counts how often a launch was opened: another one has the reading of the runs before it end. */
let openings = 0;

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
  for (const run of runs) {
    if ((before.get(run.id)?.body ?? UNREAD) !== UNREAD) {
      continue;
    }
    const kept = await keptRun(run.id);
    if (opening !== openings || opened === null) {
      return;
    }
    const read =
      kept === null
        ? { ...playedRun(run, { ...UNREAD }), failure: run.failure ?? 'Its file could not be read.' }
        : playedRun(kept.head, kept.body);
    show({ ...opened, runs: opened.runs.map((each) => (each.id === run.id ? read : each)) });
  }
}

export const closeKeptLaunch = (): void => {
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
