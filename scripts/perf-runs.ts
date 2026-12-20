/**
 * PERF, Benchmark records: lists the saved runs of the benchmarks, or compares two of them.
 *
 * Usage: npm run perf:runs [-- --compare <run> <run>] [--store <folder>]
 *
 * Without `--compare` it prints each run, the oldest first: its id, what it measured, and its label. With it, it
 * prints what the second run of `perf-tactical.ts` changed against the first, e.g. `--compare 0815 0902`, where a run
 * is named by its id or by any part of it that only one has:
 *
 * - whether each fight ended in the same state, i.e. whether a rule changed;
 * - the time of a Time Unit as it was measured, and at a Machine speed of 1, which is the one to compare, since the
 *   machine is never equally fast twice. Two runs of one version differ by several hundredths even so, and the runs of
 *   a Final measurement are therefore still interleaved, as PERF says;
 * - the spans whose time changed most, where both runs were profiled.
 */
import { pathToFileURL } from 'node:url';
import { selfTimeOf, type ProbeSpan } from '../src/engine/index.ts';
import type { BrowserRecord } from './perf-browser.ts';
import { recordsOf, storeFolder, type RecordBase } from './perf-records.ts';
import type { FightNumbers, TacticalRecord } from './perf-tactical.ts';

/** How many spans a comparison prints for each fight. */
const SPANS_SHOWN = 10;

const isTactical = (record: RecordBase): record is TacticalRecord => record.kind === 'tactical';

const ms = (milliseconds: number): string => `${milliseconds.toFixed(milliseconds < 10 ? 2 : 1)} ms`;
const change = (before: number, after: number): string => {
  const percent = 100 * (after / Math.max(before, 1e-9) - 1);
  return `${percent >= 0 ? '+' : ''}${percent.toFixed(0)}%`;
};

/** What a run measured, in a line. */
function summaryOf(record: RecordBase): string {
  if (isTactical(record)) {
    const { full, aiVersion, rounds, speed, profiled } = record.benchmark;
    const fights = record.fights.map(
      (fight) =>
        `${fight.id} ${ms(fight.timeUnit.mean)} a Time Unit, slowest ${ms(fight.timeUnit.slowest)}, ` +
        `${ms(fight.timeUnitAtFullSpeed)} at full speed`,
    );
    const how = [
      full ? 'whole benchmark' : 'part of the benchmark',
      ...(aiVersion === undefined ? [] : [`Tactical AI ${aiVersion}`]),
      ...(rounds > 1 ? [`${rounds} rounds`] : []),
      ...(speed === null ? [] : [`Speed ${speed}×`]),
      ...(profiled ? ['profiled'] : []),
    ];
    return `${how.join(', ')}; ${fights.join('; ')}`;
  }
  const { play, frames, threads, functions } = record as BrowserRecord;
  const how = [
    play.replay ? 'replay' : 'fight',
    ...(functions === null ? [] : ['profiled']),
    ...(threads === null ? [] : ['traced']),
  ];
  return (
    `${play.map}, ${how.join(', ')} for ${play.seconds.toFixed(0)} s; frames ${ms(frames.median)} in the middle, ` +
    `slowest ${ms(frames.slowest)}, ${frames.over50} of ${frames.count} over 50 ms`
  );
}

/** The self time of each span of a Time Unit on average, at a Machine speed of 1, by its path. */
function partsOf(fight: FightNumbers): ReadonlyMap<string, number> {
  const parts = new Map<string, number>();
  if (fight.probes !== null) {
    const { spans, timeUnit } = fight.probes;
    const whole = timeUnit.mean * timeUnit.count;
    const visit = (span: ProbeSpan, path: string): void => {
      for (const within of span.within) {
        const name = path === '' ? within.name : `${path}/${within.name}`;
        // The probes slow what they measure, so a span counts by its share of the unprobed time.
        parts.set(name, (selfTimeOf(within) / whole) * fight.timeUnitAtFullSpeed);
        visit(within, name);
      }
    };
    visit(spans, '');
  }
  return parts;
}

function compare(before: TacticalRecord, after: TacticalRecord): void {
  console.log(`from ${before.id}${before.label === null ? '' : ` (${before.label})`}`);
  console.log(`to   ${after.id}${after.label === null ? '' : ` (${after.label})`}`);
  if (before.machine.cpu !== after.machine.cpu || before.machine.node !== after.machine.node) {
    console.log('The two ran on different machines or versions of Node, so their times do not compare.');
  }
  for (const fight of after.fights) {
    const old = before.fights.find(({ id }) => id === fight.id);
    if (old === undefined) {
      continue;
    }
    const shared = fight.seeds.flatMap((seed) => {
      const same = old.seeds.find((each) => each.seed === seed.seed);
      return same === undefined ? [] : [same.hash === seed.hash];
    });
    console.log(`\n${fight.id}`);
    console.log(
      `  end states: ${shared.filter((same) => same).length} of ${shared.length} equal` +
        (shared.every((same) => same) ? '' : ', so a rule changed and the fights are not the same') +
        (shared.length === fight.seeds.length && shared.length === old.seeds.length
          ? ''
          : '; the runs played different seeds, so their times do not compare'),
    );
    const rows: readonly (readonly [string, number, number])[] = [
      ['Time Unit at full speed', old.timeUnitAtFullSpeed, fight.timeUnitAtFullSpeed],
      ['Time Unit', old.timeUnit.mean, fight.timeUnit.mean],
      ['99th percentile', old.timeUnit.p99, fight.timeUnit.p99],
      ['slowest', old.timeUnit.slowest, fight.timeUnit.slowest],
      ['slowest Tick', old.tick.slowest, fight.tick.slowest],
    ];
    for (const [name, from, to] of rows) {
      console.log(
        `  ${name.padEnd(24)} ${ms(from).padStart(9)} → ${ms(to).padStart(9)}  ${change(from, to)}`,
      );
    }
    console.log(
      `  Machine speed ${old.machineSpeed.toFixed(2)} → ${fight.machineSpeed.toFixed(2)}, busy threads ` +
        `${old.busyThreads.toFixed(1)} → ${fight.busyThreads.toFixed(1)}`,
    );
    if (old.probes === null || fight.probes === null) {
      continue;
    }
    const [from, to] = [partsOf(old), partsOf(fight)];
    const parts = [...new Set([...from.keys(), ...to.keys()])]
      .map((name) => ({ name, from: from.get(name) ?? 0, to: to.get(name) ?? 0 }))
      .sort((a, b) => Math.abs(b.to - b.from) - Math.abs(a.to - a.from));
    console.log('  the spans that changed most, by self time in a Time Unit at full speed:');
    for (const part of parts.slice(0, SPANS_SHOWN)) {
      const by = part.to - part.from;
      console.log(
        `    ${`${by >= 0 ? '+' : ''}${by.toFixed(2)} ms`.padStart(10)}  ${ms(part.from)} → ${ms(part.to)}  ` +
          part.name.split('/').slice(-2).join(' / '),
      );
    }
  }
}

function runOf(records: readonly RecordBase[], named: string | undefined): TacticalRecord {
  const found = records.filter(isTactical).filter(({ id }) => id === named || id.includes(named ?? ' '));
  const [only] = found.filter(({ id }) => id === named).concat(found);
  if (only === undefined || (only.id !== named && found.length > 1)) {
    throw new Error(
      `${found.length === 0 ? 'No run' : `${found.length} runs`} of perf-tactical.ts named ${named ?? 'nothing'}; ` +
        'run npm run perf:runs to list them.',
    );
  }
  return only;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const store = storeFolder();
  const records = recordsOf(store);
  const at = process.argv.indexOf('--compare');
  if (at >= 0) {
    compare(runOf(records, process.argv[at + 1]), runOf(records, process.argv[at + 2]));
  } else {
    console.log(`${records.length} runs in ${store}`);
    for (const record of records) {
      console.log(
        `\n${record.id}${record.label === null ? '' : `  ${record.label}`}\n  ${summaryOf(record)}`,
      );
    }
  }
}
