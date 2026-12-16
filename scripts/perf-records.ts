/**
 * PERF, Benchmark records: where the runs of the benchmarks are kept, what each says of the code and the machine it ran
 * on, and how they are read back. Every run of `perf-tactical.ts` and `perf-browser.ts` saves one, unless it is given
 * `--no-record`; `perf-runs.ts` lists and compares them, and `perf-report.ts` draws them.
 *
 * The records are kept outside the repository, since they grow with every run: in the folder that `--store` names, else
 * the one that the environment variable `GAME_V5_PERF_STORE` names, else `performance_traces` in the folder of the game
 * in the Game designer's OneDrive, which backs them up.
 *
 * A record is one folder, `records/<id>/`, whose id is its local time, its kind, and its commit, e.g.
 * `2026-12-16-0815-tactical-d0accac`, with `-changed` where the checkout held uncommitted changes. Its `run.json` holds
 * every number a report needs, and is written last, so that a folder without one is a run that did not finish and is
 * left out. The other files hold the detail, which `run.json` names with what each holds.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { availableParallelism, cpus, homedir, release, totalmem } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

const root = resolve(import.meta.dirname, '..');

/** The version of the form of `run.json`; a change that an older reader would misread raises it. */
export const RECORD_FORMAT = 1;

/** The checkout a run measured. */
export interface MeasuredCode {
  readonly commit: string;
  readonly subject: string;
  readonly committedAt: string;
  /** The Spec repo commit that the newest commit which names one follows; null where none does. */
  readonly spec: string | null;
  /** Whether files of the checkout differed from the commit; `changes.patch.gz` then holds how. */
  readonly changed: boolean;
}

/** The machine a run ran on. */
export interface Machine {
  readonly cpu: string;
  readonly threads: number;
  readonly memoryGiB: number;
  readonly system: string;
  readonly node: string;
}

/** What `run.json` holds of every kind of run. */
export interface RecordBase {
  readonly format: number;
  readonly id: string;
  readonly kind: 'tactical' | 'browser';
  readonly label: string | null;
  readonly startedAt: string;
  readonly seconds: number;
  readonly arguments: readonly string[];
  readonly code: MeasuredCode;
  readonly machine: Machine;
  /** Each file of the record but `run.json`, with what it holds. */
  readonly files: Readonly<Record<string, string>>;
}

/** The value of the option `--name` of the command line. */
export function optionOf(name: string): string | undefined {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? undefined : process.argv[at + 1];
}

/** The folder that holds the records; it is made where only it is missing, and not where the folder around it is too. */
export function storeFolder(): string {
  const named = optionOf('store') ?? process.env['GAME_V5_PERF_STORE'];
  const store = resolve(
    named ?? join(homedir(), 'OneDrive', 'personal', 'projects', 'ufo_game', 'performance_traces'),
  );
  if (!existsSync(dirname(store))) {
    throw new Error(
      `There is no folder ${dirname(store)} to keep the benchmark records in. Name one with --store <folder> or ` +
        'GAME_V5_PERF_STORE, or give --no-record to save none.',
    );
  }
  mkdirSync(join(store, 'records'), { recursive: true });
  return store;
}

const git = (...args: string[]): string =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 }).trim();

function measuredCode(): MeasuredCode {
  const [commit = '', committedAt = '', subject = ''] = git('log', '-1', '--format=%H%n%cI%n%s').split('\n');
  const spec = git('log', '-1', '--grep=^Spec: ', '--format=%(trailers:key=Spec,valueonly)');
  return {
    commit,
    subject,
    committedAt,
    spec: spec === '' ? null : spec,
    changed: git('status', '--porcelain') !== '',
  };
}

/** The differences of the checkout from its commit, with its new files, as a patch. */
function changesOfCheckout(): string {
  const added = git('ls-files', '--others', '--exclude-standard')
    .split('\n')
    .filter((file) => file !== '');
  const news = added.map((file) => `+++ new file ${file}\n${readFileSync(join(root, file), 'utf8')}`);
  return [git('diff', 'HEAD'), ...news].join('\n');
}

export const machineOf = (): Machine => ({
  cpu: cpus()[0]?.model.trim() ?? 'unknown',
  threads: availableParallelism(),
  memoryGiB: Math.round(totalmem() / 2 ** 30),
  system: `${process.platform} ${release()}`,
  node: process.version,
});

const twoDigits = (value: number): string => String(value).padStart(2, '0');

/** A local time as the id of a record has it, e.g. `2026-12-16-0815`. */
const stampOf = (at: Date): string =>
  `${at.getFullYear()}-${twoDigits(at.getMonth() + 1)}-${twoDigits(at.getDate())}-` +
  `${twoDigits(at.getHours())}${twoDigits(at.getMinutes())}`;

/** A record under way: files go into its folder as the run makes them, and `finish` writes its `run.json`. */
export interface OpenRecord {
  readonly id: string;
  readonly folder: string;
  /** Writes a file, compressed where its name ends in `.gz`, with what it holds for `run.json`. */
  readonly write: (name: string, holds: string, content: string | Buffer) => void;
  readonly finish: (numbers: Readonly<Record<string, unknown>>) => string;
}

/**
 * Opens the record of a run, before the run, so that a missing store is told at once and not after minutes of
 * benchmarking; null with `--no-record`. It reads the checkout now, so later changes to it are not taken for measured.
 */
export function openRecord(kind: RecordBase['kind']): OpenRecord | null {
  if (process.argv.includes('--no-record')) {
    return null;
  }
  const records = join(storeFolder(), 'records');
  const started = new Date();
  const code = measuredCode();
  const named = `${stampOf(started)}-${kind}-${code.commit.slice(0, 7)}${code.changed ? '-changed' : ''}`;
  let id = named;
  for (let next = 2; existsSync(join(records, id)); next += 1) {
    id = `${named}-${next}`;
  }
  const folder = join(records, id);
  mkdirSync(folder);
  const files: Record<string, string> = {};
  const write: OpenRecord['write'] = (name, holds, content) => {
    writeFileSync(join(folder, name), name.endsWith('.gz') ? gzipSync(content) : content);
    files[name] = holds;
  };
  if (code.changed) {
    write('changes.patch.gz', 'How the checkout differed from its commit.', changesOfCheckout());
  }
  return {
    id,
    folder,
    write,
    finish(numbers) {
      const base: RecordBase = {
        format: RECORD_FORMAT,
        id,
        kind,
        label: optionOf('label') ?? null,
        startedAt: started.toISOString(),
        seconds: Math.round((Date.now() - started.getTime()) / 1000),
        arguments: process.argv.slice(2),
        code,
        machine: machineOf(),
        files,
      };
      writeFileSync(join(folder, 'run.json'), `${JSON.stringify({ ...base, ...numbers }, null, 1)}\n`);
      return folder;
    },
  };
}

/** The records of the store that finished, the oldest first. */
export function recordsOf<R extends RecordBase = RecordBase>(store: string, kind?: RecordBase['kind']): R[] {
  const records = join(store, 'records');
  return readdirSync(records)
    .filter((id) => existsSync(join(records, id, 'run.json')))
    .map((id) => JSON.parse(readFileSync(join(records, id, 'run.json'), 'utf8')) as R)
    .filter((record) => record.format === RECORD_FORMAT && (kind === undefined || record.kind === kind))
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}

/** A file of JSON of a record, decompressed where its name ends in `.gz`. */
export function readDetail(store: string, id: string, name: string): unknown {
  const content = readFileSync(join(store, 'records', id, name));
  return JSON.parse((name.endsWith('.gz') ? gunzipSync(content) : content).toString('utf8')) as unknown;
}

/**
 * PERF, Machine speed: a fixed calculation, timed beside what is measured, says how fast the machine was at that time.
 * It is of the kind of work the rules do: whole-number and floating-point arithmetic over typed arrays, reads all over
 * 4 MB, and small values in a Map.
 */
const WALK = new Uint32Array(1 << 20);
for (let at = 0; at < WALK.length; at += 1) {
  // A full cycle over the array in steps that no cache foresees.
  WALK[at] = (Math.imul(at, 1_664_525) + 1_013_904_223) & (WALK.length - 1);
}

function fixedCalculation(): number {
  let place = 1;
  let sum = 0;
  for (let step = 0; step < 400_000; step += 1) {
    place = WALK[place] as number;
    sum += Math.sqrt(place) * 0.5 + (place % 7);
  }
  const kept = new Map<number, { readonly value: number }>();
  for (let step = 0; step < 20_000; step += 1) {
    const key = Math.imul(step, 2_654_435_761) >>> 18;
    kept.set(key, { value: (kept.get(key)?.value ?? 0) + step });
  }
  return sum + kept.size;
}

/**
 * What the fixed calculation takes on the Game designer's machine at its fastest, in milliseconds. It only sets what
 * counts as a Machine speed of 1, so it is never changed: every record would else read another speed.
 */
const FIXED_CALCULATION_MILLISECONDS = 3.95;

let warmedUp = false;
let keptResult = 0;

/** The Machine speed now: 1 where the fixed calculation takes what it does at its fastest, 0.5 where twice that. */
export function machineSpeed(): number {
  const time = (): number => {
    const began = performance.now();
    keptResult += fixedCalculation();
    return performance.now() - began;
  };
  if (!warmedUp) {
    for (let count = 0; count < 40; count += 1) {
      time();
    }
    warmedUp = keptResult !== 0;
  }
  return FIXED_CALCULATION_MILLISECONDS / medianOf(Array.from({ length: 9 }, time));
}

/** How many of the threads of the machine were busy on average since `startLoad` was called, with every program. */
export function startLoad(): () => number {
  const read = (): { busy: number; all: number } => {
    let busy = 0;
    let all = 0;
    for (const { times } of cpus()) {
      const total = times.user + times.nice + times.sys + times.idle + times.irq;
      all += total;
      busy += total - times.idle;
    }
    return { busy, all };
  };
  const from = read();
  return () => {
    const to = read();
    return ((to.busy - from.busy) / Math.max(1, to.all - from.all)) * cpus().length;
  };
}

/** The spread of some times, in milliseconds. */
export interface Spread {
  readonly count: number;
  readonly mean: number;
  readonly median: number;
  readonly p90: number;
  readonly p99: number;
  readonly slowest: number;
}

export function spreadOf(times: readonly number[]): Spread {
  const sorted = [...times].sort((a, b) => a - b);
  const at = (share: number): number =>
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0;
  return {
    count: sorted.length,
    mean: sorted.reduce((sum, time) => sum + time, 0) / Math.max(1, sorted.length),
    median: at(0.5),
    p90: at(0.9),
    p99: at(0.99),
    slowest: sorted.at(-1) ?? 0,
  };
}

/** The middle of some numbers; 0 where there are none. */
export const medianOf = (values: readonly number[]): number =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
