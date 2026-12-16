/**
 * PERF, Benchmark records: draws a saved run of `perf-tactical.ts` as one page of HTML that needs no other file, with
 * the Performance targets it met or missed, where the time of a Tick goes, each fight from its start to its end, the
 * functions that took the time, the newest runs of `perf-browser.ts`, and the earlier runs.
 *
 * Usage: npm run perf:report [-- --run <run>] [--out <file>] [--store <folder>]
 *
 * `--run` names the run by its id or a part of it, by default the newest that was profiled. The page is written to the
 * folder `reports` of the store, or to `--out`. Its form is `perf-report.html`; this script fills in the numbers.
 *
 * What whoever ran the benchmark found in it goes into a file `notes.txt` in the folder of the run, one finding a line,
 * as its heading, a colon, and its text, and the page then shows the findings at its top.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { selfTimeOf, type ProbeSpan } from '../src/engine/index.ts';
import type { BrowserRecord } from './perf-browser.ts';
import { optionOf, readDetail, recordsOf, storeFolder } from './perf-records.ts';
import type { FightNumbers, TacticalRecord, TimeUnitsDetail } from './perf-tactical.ts';

/** The kinds of work that the page draws in one colour each, in the order in which they are stacked. */
const KINDS = [
  'Choosing a Tile',
  'Other decisions of the Tactical AI',
  'Who sees and can hit whom',
  'Everything else in the rules',
  'Reading and keeping the state',
  'In no probe',
] as const;
const IN_NO_PROBE = KINDS.length - 1;

/** The kind of work of a span, by its path: the first of these that the path holds. */
const KIND_OF: readonly (readonly [span: string, kind: number])[] = [
  ['tai.scoreTiles', 0],
  ['tick.decisions', 1],
  ['tick.start', 2],
  ['tick.detection', 2],
  ['tick.sightChanges', 2],
  ['sight.lineOfFire', 2],
  ['tick', 3],
  ['state.', 4],
];

/** What each span does, in the words of the Glossaries. A span without one is drawn under its own name. */
const SPAN_TEXT: Readonly<Record<string, string>> = {
  tick: 'The rules of a Tick',
  'tick.start': 'What each side knows as the Tick starts',
  'tick.decisions': 'Decisions of the Tactical AI',
  'tick.actions': 'Starting Tactical actions',
  'tick.progress': 'Taking Tactical actions on, e.g. Steps and Aims',
  'tick.shots': 'Shots and Blows',
  'tick.blasts': 'Blasts',
  'tick.strain': 'What the Tick did to each Combatant',
  'tick.detection': 'Which Combatants become Spotted',
  'tick.afterEffects': 'What follows from the Tick for each side',
  'tick.tasks': 'Tasks',
  'tick.sightChanges': 'Which Combatants a changed Line of sight concerns',
  'tick.tactician': 'The Tacticians',
  'tai.decide': 'Full decisions',
  'tai.react': 'Reactions, the quick checks between decisions',
  'tai.scoreTiles': 'Choosing a Tile',
  'tai.opponents': 'Which opponents count',
  'tai.ways': 'Ways toward the opponents and the Task',
  'tai.drawnToward': 'Which Tile the Pathfinder is drawn toward',
  'tai.concealedWays': 'Concealed ways',
  'tai.paths': 'Paths to every Tile in reach',
  'tai.candidates': 'Picking the Candidate Tiles',
  'tai.weigh': 'Tile scores of the Candidate Tiles weighed',
  'tai.travel': 'Travel and Pull',
  'tai.offence': 'Offence',
  'tai.exposure': 'Exposure',
  'tai.openTable': 'Open Hit chances, worked out once and kept',
  'tai.coverTable': 'Cover tables, worked out once and kept',
  'tai.stayingOrder': 'What to do on the Tile chosen, e.g. Shoot',
  'tai.useExplosive': 'Whether to use an Explosive',
  'aim.chosen': 'Aim points',
  'sight.lineOfFire': 'Lines of fire',
  'ground.build': 'The ground after a Door opens or a Piece breaks',
  'state.read': 'Reading the state before the Tick',
  'state.write': 'Writing the state after the Tick',
  'state.check': 'Checking the state handed in',
  'state.detach': 'Copying what was handed in',
  'state.freeze': 'Making the state unchangeable',
};

/** The threads of the browser worth a name, by how the trace calls them. */
const THREAD_TEXT: Readonly<Record<string, string>> = {
  'Renderer CrRendererMain': 'The page: React, the scene, and the controls',
  'Renderer DedicatedWorker thread': 'The Worker: the rules and the Tactical AI',
  'GPU Process CrGpuMain': 'The graphics card process',
  'GPU Process VizCompositorThread': 'Putting the page on the screen',
  'Renderer Compositor': 'Moving the layers of the page',
  'Renderer ThreadPoolForegroundWorker': 'Helpers of the browser, e.g. garbage collection',
};

/** At most how many columns the chart of a fight has; more Time Units are drawn several to a column. */
const COLUMNS = 360;
/** A span below this share of the time is left out of the breakdown. */
const LEAST_SHARE = 0.003;
const FUNCTIONS_SHOWN = 20;
const PAGE_FUNCTIONS_SHOWN = 16;

const kindOf = (path: string): number =>
  KIND_OF.find(([span]) =>
    path.split('/').some((part) => part === span || (span.endsWith('.') && part.startsWith(span))),
  )?.[1] ?? IN_NO_PROBE;
const tenths = (value: number): number => Math.round(value * 10) / 10;
const hundredths = (value: number): number => Math.round(value * 100) / 100;
const sum = (values: readonly number[]): number => values.reduce((total, each) => total + each, 0);

/** The time of each kind of work in each Time Unit of a fight, as if the probes had cost nothing. */
function kindsByTimeUnit(detail: TimeUnitsDetail): number[][] {
  const { timeUnits, probedTimeUnits, parts } = detail;
  const paths = Object.entries(parts ?? {}).map(([path, times]) => ({ kind: kindOf(path), times }));
  return timeUnits.map((time, at) => {
    const kinds = KINDS.map(() => 0);
    const probed = probedTimeUnits?.[at] ?? 0;
    for (const { kind, times } of paths) {
      kinds[kind] = (kinds[kind] ?? 0) + (times[at] ?? 0);
    }
    kinds[IN_NO_PROBE] = (kinds[IN_NO_PROBE] ?? 0) + Math.max(0, probed - sum(kinds));
    const whole = sum(kinds);
    return whole > 0
      ? kinds.map((part) => (part / whole) * time)
      : KINDS.map((_kind, kind) => (kind === IN_NO_PROBE ? time : 0));
  });
}

const meanOf = (rows: readonly (readonly number[])[]): number[] =>
  KINDS.map((_kind, kind) => hundredths(sum(rows.map((row) => row[kind] ?? 0)) / Math.max(1, rows.length)));

/** The Time Units of a fight on one seed in at most `COLUMNS` columns, each the slowest of those it stands for. */
function columnsOf(rows: readonly (readonly number[])[]): { step: number; columns: number[][] } {
  const step = Math.ceil(rows.length / COLUMNS);
  const columns: number[][] = [];
  for (let from = 0; from < rows.length; from += step) {
    const slowest = rows.slice(from, from + step).reduce((most, row) => (sum(row) > sum(most) ? row : most));
    columns.push(slowest.map(tenths));
  }
  return { step, columns };
}

/** The spans of a fight in the order in which the page lists them, each after the one it lies in. */
function breakdownOf(fight: FightNumbers) {
  const rows: object[] = [];
  if (fight.probes === null) {
    return rows;
  }
  const { spans, timeUnit } = fight.probes;
  const whole = timeUnit.mean * timeUnit.count;
  const visit = (span: ProbeSpan, path: string, depth: number): void => {
    for (const within of [...span.within].sort((a, b) => b.time - a.time)) {
      const share = within.time / whole;
      if (share < LEAST_SHARE) {
        continue;
      }
      const name = path === '' ? within.name : `${path}/${within.name}`;
      rows.push({
        depth,
        name: within.name,
        text: SPAN_TEXT[within.name] ?? within.name,
        kind: kindOf(name),
        share,
        self: selfTimeOf(within) / whole,
        count: within.count / timeUnit.count,
      });
      visit(within, name, depth + 1);
    }
  };
  visit(spans, '', 0);
  return rows;
}

/** How many Tiles each choice of a Tile looked at, from the counters of its spans. */
function tilesOf(fight: FightNumbers) {
  const found = { choices: 0, reached: 0, candidates: 0, weighed: 0 };
  const visit = (span: ProbeSpan): void => {
    if (span.name === 'tai.scoreTiles') {
      found.choices += span.count;
      found.reached += span.counters['tai.reachedTiles'] ?? 0;
      found.candidates += span.counters['tai.candidateTiles'] ?? 0;
    }
    if (span.name === 'tai.weigh') {
      found.weighed += span.count;
    }
    span.within.forEach(visit);
  };
  if (fight.probes !== null) {
    visit(fight.probes.spans);
  }
  const { choices, reached, candidates, weighed } = found;
  return choices === 0
    ? null
    : {
        choicesOfTimeUnit: choices / fight.timeUnit.count,
        reached: reached / choices,
        candidates: candidates / choices,
        weighed: weighed / choices,
      };
}

const titleOf = (fight: FightNumbers): string =>
  fight.id === 'depot-hq' ? 'The large fight' : fight.id === 'compound' ? 'Compound' : 'Town block';

function fightOf(fight: FightNumbers, details: readonly TimeUnitsDetail[]) {
  const seeds = details
    .filter((detail) => detail.fight === fight.id)
    .map((detail) => ({ detail, rows: kindsByTimeUnit(detail) }));
  const all = seeds.flatMap(({ rows }) => rows).sort((a, b) => sum(b) - sum(a));
  return {
    id: fight.id,
    title: titleOf(fight),
    map: fight.map,
    agents: fight.agents,
    enemies: fight.enemies,
    targets: fight.targets,
    tick: fight.tick,
    timeUnit: fight.timeUnit,
    over50: fight.over50,
    over100: fight.over100,
    machineSpeed: fight.machineSpeed,
    atFullSpeed: fight.timeUnitAtFullSpeed,
    busyThreads: fight.busyThreads,
    collected: fight.collections.time / (fight.timeUnit.mean * fight.timeUnit.count),
    longestCollection: fight.collections.longest,
    overhead: fight.probes?.overhead ?? null,
    scale: [
      { name: 'On average', parts: meanOf(all) },
      {
        name: 'The slowest 1 in 100, on average',
        parts: meanOf(all.slice(0, Math.max(1, Math.round(all.length / 100)))),
      },
      { name: 'The slowest', parts: meanOf(all.slice(0, 1)) },
    ],
    tiles: tilesOf(fight),
    breakdown: breakdownOf(fight),
    seeds: seeds.map(({ detail, rows }) => {
      const end = fight.seeds.find(({ seed }) => seed === detail.seed);
      return { seed: detail.seed, outcome: end?.outcome ?? '', timeUnits: rows.length, ...columnsOf(rows) };
    }),
    functions: (fight.functions?.times ?? []).slice(0, FUNCTIONS_SHOWN).map((each) => ({
      name: each.name,
      at: each.file === '' ? '' : `${each.file.split('/').at(-1) ?? ''}:${each.line}`,
      self: each.self / (fight.functions?.time ?? 1),
      total: each.total / (fight.functions?.time ?? 1),
    })),
  };
}

function browserOf(record: BrowserRecord) {
  // Threads that do the same work, e.g. the helpers of the browser, count together.
  const threads = new Map<string, number>();
  for (const { process: of, thread, share } of record.threads ?? []) {
    const name = THREAD_TEXT[`${of} ${thread}`] ?? `${of}, ${thread}`;
    threads.set(name, (threads.get(name) ?? 0) + share);
  }
  return {
    id: record.id,
    map: record.play.map,
    replay: record.play.replay,
    seconds: record.play.seconds,
    from: record.play.from,
    to: record.play.to,
    machineSpeed: record.machineSpeed,
    busyThreads: record.busyThreads,
    // Profiling and tracing hold frames up, so the frames of such a run are not held against the target.
    clean: record.threads === null && record.functions === null,
    frames: record.frames,
    longTasks: record.longTasks,
    threads: [...threads]
      .map(([name, share]) => ({ name, share }))
      .filter(({ share }) => share >= 0.01)
      .sort((a, b) => b.share - a.share),
    // The functions of a minified build have no names worth showing, and one without a name says nothing either.
    functions: (record.play.plain ? (record.functions?.times ?? []) : [])
      .filter(({ name }) => name !== '(anonymous)')
      .sort((a, b) => b.total - a.total)
      .slice(0, PAGE_FUNCTIONS_SHOWN)
      .map(({ name, self, total }) => ({
        name: name === '(program)' ? 'The browser itself' : name,
        self: self / (record.functions?.time ?? 1),
        total: total / (record.functions?.time ?? 1),
      })),
  };
}

const store = storeFolder();
const runs = recordsOf<TacticalRecord>(store, 'tactical');
const named = optionOf('run');
const run = runs.findLast((each) =>
  named === undefined ? each.benchmark.profiled : each.id.includes(named),
);
if (run === undefined) {
  throw new Error(
    `There is no ${named === undefined ? 'profiled run' : `run ${named}`} of perf-tactical.ts in ${store}.`,
  );
}
const browsers = recordsOf<BrowserRecord>(store, 'browser').filter(
  (each) => each.code.commit === run.code.commit,
);
/** The newest run of a browser benchmark of the same commit that passes `test`. */
const newest = (test: (record: BrowserRecord) => boolean): BrowserRecord[] => browsers.filter(test).slice(-1);
const details = readDetail(store, run.id, 'time-units.json.gz') as TimeUnitsDetail[];
const notesFile = join(store, 'records', run.id, 'notes.txt');
const notes = (existsSync(notesFile) ? readFileSync(notesFile, 'utf8') : '')
  .split(/\r?\n/)
  .filter((line) => line.includes(':'))
  .map((line) => ({
    heading: line.slice(0, line.indexOf(':')).trim(),
    text: line.slice(line.indexOf(':') + 1).trim(),
  }));

const numbers = {
  kinds: KINDS,
  notes,
  run: {
    id: run.id,
    label: run.label,
    startedAt: run.startedAt,
    commit: run.code.commit.slice(0, 7),
    changed: run.code.changed,
    cpu: run.machine.cpu,
    threads: run.machine.threads,
    node: run.machine.node,
    ...run.benchmark,
  },
  // The large fight first, since it is the one that the targets of a Time Unit are set for.
  fights: [...run.fights].reverse().map((fight) => fightOf(fight, details)),
  browser: [
    ...newest((each) => each.threads === null && each.functions === null && !each.play.replay),
    ...newest((each) => each.threads === null && each.functions === null && each.play.replay),
    ...newest((each) => each.threads !== null && !each.play.replay),
    ...newest((each) => each.threads !== null && each.play.replay),
  ].map(browserOf),
  runs: runs.map((each) => {
    const large = each.fights.find(({ id }) => id === 'depot-hq');
    return {
      id: each.id,
      label: each.label,
      startedAt: each.startedAt,
      commit: `${each.code.commit.slice(0, 7)}${each.code.changed ? ', changed' : ''}`,
      full: each.benchmark.full,
      mean: large?.timeUnit.mean ?? null,
      atFullSpeed: large?.timeUnitAtFullSpeed ?? null,
      slowest: large?.timeUnit.slowest ?? null,
      machineSpeed: large?.machineSpeed ?? null,
    };
  }),
  files: run.files,
};

const form = readFileSync(join(import.meta.dirname, 'perf-report.html'), 'utf8');
// A `<` in the numbers would let a label end the script they are put in.
const page = form.replace('/*NUMBERS*/ null', () => JSON.stringify(numbers).replaceAll('<', '\\u003c'));
const reports = join(store, 'reports');
mkdirSync(reports, { recursive: true });
const file = resolve(optionOf('out') ?? join(reports, `${run.id}.html`));
writeFileSync(file, page);
console.log(`Report of ${run.id} written to ${file}`);
