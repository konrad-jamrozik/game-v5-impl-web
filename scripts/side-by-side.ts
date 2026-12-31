/**
 * PLACE, Playing the game many times, and PERF, Benchmark script: plays fights side by side in worker threads, for a hash
 * check or for counts taken over many fights. Such runs slow each other, so nothing that runs side by side is timed. They
 * begin once it is the turn of this command, and leave the Game designer a core and the first place on all others.
 *
 * A script hands its jobs to `sideBySide` with the file of a worker, and that worker serves each job with `serveJobs`,
 * e.g. by playing a fight of `tactical-benchmark.ts` and counting what happened in it. A script that has several lots of
 * jobs, each settled by what came of the one before, opens the threads once with `openThreads`, since each takes a while
 * to start. A job and its result must be values that a worker thread can pass, i.e. that the structured clone copies,
 * e.g. plain objects of numbers and strings. The results come back in the order of the jobs, however the workers finish.
 */
import { availableParallelism, constants, setPriority } from 'node:os';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { writeDown, type WorkKind } from './journal.ts';
import { myTurn } from './one-at-a-time.ts';
import { startLoad } from './perf-records.ts';

/** The most threads that a command plays with: a core, which has two of them, is left to the Game designer. */
const MOST_THREADS = Math.max(1, availableParallelism() - 2);

/**
 * How many Tactical combats are fought at once. They wait for the same memory: 12 at once took about half as long as 4, and
 * 30 hardly less than 12.
 */
export const FIGHT_THREADS = Math.min(12, MOST_THREADS);

/** What the main thread sends a worker: one job with its place among the jobs, or the end. */
type Request = { readonly index: number; readonly job: unknown } | { readonly index: null };

/** What a worker sends back for one job. */
type Reply<R> =
  | { readonly index: number; readonly result: R }
  | { readonly index: number; readonly error: string };

/** BREP, Where the time went: what is written down of some jobs: what they are, and how each is called, where it has a name. */
interface Told {
  readonly kind: WorkKind;
  readonly nameOf?: (index: number) => string;
}

/** So many of the jobs that took longest are written down. */
const SLOWEST = 10;

/** Worker threads that serve one lot of jobs after another. */
export interface Threads<R> {
  /**
   * Runs each job and returns the results in the order of the jobs. `done` is called with each result as soon as it and
   * every result before it have come back, so that a script prints them in order while the rest still run. With `told`, a
   * Balance pass learns how long they took; a job whose result is null was not done.
   */
  readonly run: (
    jobs: readonly unknown[],
    done?: (result: R, index: number) => void,
    told?: Told,
  ) => Promise<R[]>;
  /** Lets the threads end, once nothing runs any more. */
  readonly close: () => Promise<void>;
}

/**
 * Opens worker threads of `worker` once it is the turn of this command, by default as many as it may play with. A job that
 * fails ends them all.
 */
export function openThreads<R>(worker: URL, count = MOST_THREADS): Threads<R> {
  const opened = myTurn().then(() => {
    // Whatever the Game designer does on the computer meanwhile goes first.
    setPriority(constants.priority.PRIORITY_BELOW_NORMAL);
    const threads = Array.from(
      { length: Math.max(1, Math.min(count, MOST_THREADS)) },
      () => new Worker(worker),
    );
    const ends = threads.map((thread) => new Promise<void>((ended) => thread.once('exit', () => ended())));
    return { threads, ends };
  });
  return {
    run: async (jobs, done, told) => {
      const { threads } = await opened;
      const results: (R | undefined)[] = Array.from({ length: jobs.length });
      const finished: boolean[] = jobs.map(() => false);
      const began = Date.now();
      /** How long each job took, and when each thread found none any more. */
      const times: number[] = [];
      const idleSince: number[] = [];
      const load = startLoad();
      const usedBefore = process.cpuUsage();
      let next = 0;
      let reported = 0;
      const serve = async (thread: Worker): Promise<void> => {
        while (next < jobs.length) {
          const index = next;
          next += 1;
          const from = Date.now();
          results[index] = await new Promise<R>((resolve, reject) => {
            thread.once('error', reject);
            thread.once('message', (reply: Reply<R>) => {
              thread.off('error', reject);
              if ('error' in reply) {
                reject(new Error(`Job ${reply.index} failed: ${reply.error}`));
              } else {
                resolve(reply.result);
              }
            });
            thread.postMessage({ index, job: jobs[index] } satisfies Request);
          });
          finished[index] = true;
          times[index] = Date.now() - from;
          while (reported < jobs.length && finished[reported] === true) {
            done?.(results[reported] as R, reported);
            reported += 1;
          }
        }
        idleSince.push(Date.now());
      };
      try {
        await Promise.all(threads.map(serve));
      } catch (error) {
        await Promise.all(threads.map((thread) => thread.terminate()));
        throw error;
      }
      if (told !== undefined) {
        const { kind, nameOf } = told;
        const over = Date.now();
        const all = load();
        const { user, system } = process.cpuUsage(usedBefore);
        const got = (user + system) / 1000 / Math.max(1, over - began);
        const real = times.flatMap((took, index) => (results[index] === null ? [] : [{ took, index }]));
        writeDown({
          work: {
            kind,
            began: new Date(began).toISOString(),
            took: over - began,
            threads: threads.length,
            jobs: real.length,
            busy: times.reduce((sum, took) => sum + took, 0),
            idle: idleSince.reduce((sum, since) => sum + over - since, 0),
            slowest:
              nameOf === undefined
                ? []
                : real
                    .sort((a, b) => b.took - a.took)
                    .slice(0, SLOWEST)
                    .map(({ took, index }) => ({ name: nameOf(index), took })),
            processor: {
              has: availableParallelism(),
              allowed: MOST_THREADS,
              free: Math.min(availableParallelism(), availableParallelism() - all + got),
              got,
            },
          },
        });
      }
      return results as R[];
    },
    close: async () => {
      const { threads, ends } = await opened;
      for (const thread of threads) {
        thread.postMessage({ index: null } satisfies Request);
      }
      await Promise.all(ends);
    },
  };
}

/**
 * Runs each job in a worker thread of `worker`, at most `threads` of them at once, by default as many as a command may
 * play with, as `run` of `openThreads` does, and lets the threads end.
 */
export async function sideBySide<R>(
  worker: URL,
  jobs: readonly unknown[],
  done?: (result: R, index: number) => void,
  threads = MOST_THREADS,
  told?: Told,
): Promise<R[]> {
  if (jobs.length === 0) {
    return [];
  }
  const opened = openThreads<R>(worker, Math.min(threads, jobs.length));
  const results = await opened.run(jobs, done, told);
  await opened.close();
  return results;
}

/**
 * Serves the jobs that `openThreads` sends this worker thread with `serve`, one at a time, until it is told to end. It
 * does nothing on the main thread, so a worker file may also be run by itself.
 */
export function serveJobs(serve: (job: never) => unknown): void {
  if (isMainThread || parentPort === null) {
    return;
  }
  const port = parentPort;
  port.on('message', (request: Request) => {
    if (request.index === null) {
      port.close();
      return;
    }
    const index = request.index;
    Promise.resolve()
      .then(() => serve(request.job as never))
      .then(
        (result) => port.postMessage({ index, result } satisfies Reply<unknown>),
        (error: unknown) =>
          port.postMessage({
            index,
            error: error instanceof Error ? (error.stack ?? error.message) : String(error),
          } satisfies Reply<unknown>),
      );
  });
}
