/**
 * ASIM, Launched by a command: how a command plays Autopilot runs. They are played just as the Autopilot simulator of the
 * game plays them, and written, with every Combat from beginning to end, into the folder that the game reads. So they
 * stand in the list of the simulator beside its own, with who launched them and what for.
 */
import './name-build.ts';
import { existsSync } from 'node:fs';
import { mkdir, readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { packed } from '../src/simulators/recordings/seen.ts';
import { RUNS_FOLDER, fileNameOf, fileTextOf } from '../src/simulators/runs/run-files.ts';
import {
  decidedBy,
  playedWith,
  seedOfRun,
  shortRunId,
  type LaunchHead,
  type PassOfRuns,
  type PlayedWith,
  type RunHead,
} from '../src/simulators/runs/run.ts';
import { isSeenFile, seenToDrop } from '../src/simulators/runs/seen-file.ts';
import type { RunDone, RunJob } from './autopilot-run-thread.ts';
import { writeWhole } from './folder-here.ts';
import { headNow } from './head-now.ts';
import { PASS_VARIABLE, writeDown, type WorkKind } from './journal.ts';
import { FIGHT_THREADS, openThreads, type Threads } from './side-by-side.ts';

/** Runs that a command launches: with what, how many, and what they are to show. */
interface Wanted {
  readonly played: PlayedWith;
  readonly runs: number;
  readonly why: string;
  /** Who launches them, where that is not to be found out by itself. */
  readonly by?: string | undefined;
}

/** The head of a launch that begins now. */
export const newLaunch = ({ played, runs, why, by }: Wanted): LaunchHead => {
  const pass = process.env[PASS_VARIABLE] ?? '';
  return {
    ...played,
    ...headNow(by),
    runs,
    times: null,
    why,
    ...(pass === '' ? {} : { pass: JSON.parse(pass) as PassOfRuns }),
  };
};

/** On how many threads so many runs go on at once. */
export const threadsFor = (runs: number): number => Math.min(FIGHT_THREADS, runs);

/** The threads in which runs are played, for one launch after another. */
export const openRunThreads = (count = FIGHT_THREADS): Threads<RunDone> =>
  openThreads<RunDone>(new URL('./autopilot-run-thread.ts', import.meta.url), count);

interface Course {
  /** The folder of the game, in which that of the Autopilot simulator lies. */
  readonly folder: string;
  /** The seed of the only run; several have it with their numbers. */
  readonly seed: string;
  /** When the time is up, by `Date.now`: the runs that go on then are stopped, and no other one begins. */
  readonly until: number;
  readonly threads: Threads<RunDone>;
  /** Hears of each run once it and those before it are over. */
  readonly tell?: (head: RunHead) => void;
}

/** What came of a launch: the heads of the runs that began, in their order, and how long all took, in milliseconds. */
interface Launched {
  readonly heads: readonly RunHead[];
  readonly elapsed: number;
}

/** BREP, Where the time went: what the runs are, by what decides their Missions. */
const WORK_BY = {
  tactical: 'foughtCampaigns',
  settled: 'settledCampaigns',
  quick: 'settledCampaigns',
  dice: 'diceCampaigns',
} as const satisfies Readonly<Record<ReturnType<typeof decidedBy>, WorkKind>>;

/** Plays the runs of a launch. Its head is written before the first of them, and each run as soon as it is over. */
export async function playLaunch(
  launch: LaunchHead,
  { folder: root, seed, until, threads, tell }: Course,
): Promise<Launched> {
  const folder = join(root, RUNS_FOLDER);
  await mkdir(folder, { recursive: true });
  const keep = async (head: LaunchHead): Promise<void> => {
    const text = fileTextOf({ kind: 'launch', head, body: null });
    await writeWhole(join(folder, fileNameOf('launch', head.id)), await packed(text));
  };
  await keep(launch);
  const { runs } = launch;
  const jobs = Array.from({ length: runs }, (_, index): RunJob => ({
    folder,
    launch,
    place: index + 1,
    setup: { seed: seedOfRun(seed, index + 1, runs), ...playedWith(launch) },
    until,
  }));
  writeDown({ kept: shortRunId(launch.id) });
  const began = performance.now();
  const done = await threads.run(
    jobs,
    (head) => {
      if (head !== null) {
        tell?.(head);
      }
    },
    { kind: WORK_BY[decidedBy(launch)] },
  );
  const elapsed = performance.now() - began;
  const atOnce = threadsFor(runs);
  await keep({
    ...launch,
    times: { elapsed, alone: null, threads: atOnce, ...(atOnce < runs ? { atOnce } : {}) },
  });
  await dropOldest(folder);
  return { heads: done.filter((head) => head !== null), elapsed };
}

/** The Combats of the oldest runs make room, as they do where the game writes them. */
async function dropOldest(folder: string): Promise<void> {
  const names = existsSync(folder) ? (await readdir(folder)).filter(isSeenFile) : [];
  const sizes = await Promise.all(
    names.map(async (name) => ({ name, bytes: (await stat(join(folder, name))).size })),
  );
  for (const file of seenToDrop(sizes)) {
    await rm(join(folder, file), { force: true });
  }
}
