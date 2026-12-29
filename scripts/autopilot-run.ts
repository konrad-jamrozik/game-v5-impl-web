/**
 * ASIM, Launched by a command: plays Autopilot runs just as the Autopilot simulator of the game does, and writes them, with
 * every Combat from beginning to end, into the folder that the game reads. So they stand in the list of the simulator
 * beside its own, with who launched them and what for, and `npm run autopilot:read` tells of them.
 *
 * Usage: npm run autopilot:run -- --why "<what for>" [options]
 *
 * - `--why "<what for>"`: what the runs are to show, in a few words, for whoever finds them in the list.
 * - `--runs 10`: how many Autopilot runs are played, by default 1, and at most 500.
 * - `--combats tactical`: which kind of Combat each of their Missions is fought as, `quick` without it.
 * - `--seed <seed>`: the seed of the only run; several have it with their numbers, as in the simulator, so that two
 *   launches with one seed play the same Campaigns. Without it, it is the last letters of the identifier of the launch.
 * - `--turns 100`: each run is stopped after so many Turns; without it, each goes on until its Campaign ending.
 * - `--variant <file>`: a Variant, i.e. other values than those of the game; `variant-file.ts` says how one is written.
 * - `--minutes 60`: how long the command plays at most, by default 15. The runs that still go on then are stopped, and
 *   those that wait never begin.
 * - `--by <name>`: who launches them, where that is not to be found out by itself.
 * - `--folder <folder>`: another folder; `folder-here.ts` says which it is without it.
 *
 * More than 2 runs, runs of more than 200 Turns, and any with a Variant are a Balancing run, which nobody starts before
 * the Game designer has approved the Balancing request for it; see BALANCE.
 */
import './name-build.ts';
import { existsSync } from 'node:fs';
import { mkdir, readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { AUTOPILOT_AIS } from '../src/ai/index.ts';
import { packed } from '../src/simulators/recordings/seen.ts';
import { addressOf } from '../src/simulators/runs/addresses.ts';
import { RUNS_FOLDER, fileNameOf, fileTextOf } from '../src/simulators/runs/run-files.ts';
import {
  COMBAT_KINDS,
  COMBAT_KIND_NAMES,
  isPlayedToItsLimit,
  launchId,
  seedOfRun,
  shortRunId,
  type LaunchHead,
  type PlayedWith,
} from '../src/simulators/runs/run.ts';
import { isSeenFile, seenToDrop } from '../src/simulators/runs/seen-file.ts';
import { MOST_RUNS } from '../src/web/autopilot-runs/choices.ts';
import { durationText, playedWithFacts, several, standingText } from '../src/web/autopilot-runs/run-lines.ts';
import { countsText } from '../src/web/autopilot-runs/what-if-lines.ts';
import type { RunDone, RunJob } from './autopilot-run-thread.ts';
import { buildHere } from './build-here.ts';
import { writeWhole } from './folder-here.ts';
import { myTurn } from './one-at-a-time.ts';
import { recordingsFolder } from './recordings-folder.ts';
import { FIGHT_THREADS, sideBySide } from './side-by-side.ts';
import { variantInFile } from './variant-file.ts';

const { values } = parseArgs({
  options: {
    why: { type: 'string' },
    runs: { type: 'string', default: '1' },
    combats: { type: 'string', default: 'quick' },
    seed: { type: 'string' },
    turns: { type: 'string' },
    variant: { type: 'string' },
    minutes: { type: 'string', default: '15' },
    by: { type: 'string' },
    folder: { type: 'string' },
  },
});

/** A whole number above 0 that an option gives. */
function countOf(option: string, given: string): number {
  const count = Number(given);
  if (!Number.isInteger(count) || count < 1) {
    throw new Error(`--${option} takes a whole number above 0, not ${given}.`);
  }
  return count;
}

const why = values.why?.trim() ?? '';
if (why === '') {
  throw new Error(
    'Say what the runs are to show, e.g. --why "Whether Autopilot still plays after a change".',
  );
}
const combats = COMBAT_KINDS.find((kind) => kind === values.combats);
if (combats === undefined) {
  throw new Error(`--combats takes ${COMBAT_KINDS.join(' or ')}, not ${values.combats}.`);
}
const runs = countOf('runs', values.runs);
if (runs > MOST_RUNS) {
  throw new Error(`--runs takes at most ${MOST_RUNS}, not ${runs}.`);
}
const minutes = countOf('minutes', values.minutes);
const played: PlayedWith = {
  combats,
  ai: AUTOPILOT_AIS[0]?.id ?? '',
  ...(values.turns === undefined ? {} : { turns: countOf('turns', values.turns) }),
  ...(values.variant === undefined ? {} : { variant: variantInFile(values.variant) }),
};
const folder = join(recordingsFolder(values.folder), RUNS_FOLDER);

await myTurn();
await mkdir(folder, { recursive: true });
const { name, changed } = buildHere();
const now = new Date();
const id = launchId(now, Math.random());
const seed = values.seed ?? shortRunId(id);
const launch: LaunchHead = {
  ...played,
  id,
  begun: now.toISOString(),
  runs,
  // Runs that were played with changes which no commit holds yet cannot be played again by the commit alone.
  gameBuild: changed ? `${name} with changes` : name,
  times: null,
  by: values.by ?? (process.env['CLAUDECODE'] === undefined ? 'Command' : 'Claude'),
  why,
};
const keep = async (head: LaunchHead): Promise<void> => {
  const text = fileTextOf({ kind: 'launch', head, body: null });
  await writeWhole(join(folder, fileNameOf('launch', id)), await packed(text));
};
await keep(launch);

const threads = Math.min(FIGHT_THREADS, runs);
console.log(
  `${shortRunId(id)}: ${[
    `${several(runs, 'Autopilot run')} with ${COMBAT_KIND_NAMES[combats]}s`,
    ...playedWithFacts(played).map(({ text }) => text),
    `Game build ${launch.gameBuild}`,
    `on ${several(threads, 'thread')} for at most ${several(minutes, 'minute')}`,
    `written into ${folder}`,
  ].join(', ')}`,
);
const tellRun = (head: RunDone): void => {
  if (head === null) {
    return;
  }
  const facts = [
    shortRunId(head.id),
    standingText(head),
    countsText(head.outcomes),
    `seed ${head.seed}`,
    durationText(head.ms.turns + head.ms.combats),
    ...(head.failure === null ? [] : [head.failure]),
  ];
  console.log(facts.join(' · '));
};
const jobs = Array.from({ length: runs }, (_, index): RunJob => ({
  folder,
  launch,
  place: index + 1,
  setup: { seed: seedOfRun(seed, index + 1, runs), ...played },
  until: Date.now() + minutes * 60_000,
}));
const begun = performance.now();
const done = await sideBySide<RunDone>(
  new URL('./autopilot-run-thread.ts', import.meta.url),
  jobs,
  tellRun,
  threads,
);
const elapsed = performance.now() - begun;
await keep({
  ...launch,
  times: { elapsed, alone: null, threads, ...(threads < runs ? { atOnce: threads } : {}) },
});

// The Combats of the oldest runs make room, as they do where the game writes them.
const names = existsSync(folder) ? (await readdir(folder)).filter(isSeenFile) : [];
const sizes = await Promise.all(
  names.map(async (file) => ({ name: file, bytes: (await stat(join(folder, file))).size })),
);
for (const file of seenToDrop(sizes)) {
  await rm(join(folder, file), { force: true });
}

const heads = done.filter((head) => head !== null);
const [first] = heads;
const stopped = heads.filter((head) => head.state === 'stopped' && !isPlayedToItsLimit(head)).length;
if (stopped + runs - heads.length > 0) {
  console.log(
    `The ${several(minutes, 'minute')} were up: ${several(stopped, 'run')} had to be stopped, and ${several(runs - heads.length, 'run')} never began.`,
  );
}
console.log(
  `Over in ${durationText(elapsed)}. Read them with npm run autopilot:read -- ${shortRunId(id)}, or open the Autopilot ` +
    `simulator of the game; the address of the game ends with ${addressOf({ kind: 'run', id: first?.id ?? '', combat: null })} for the first of them.`,
);
process.exitCode = heads.some(({ state }) => state === 'failed') ? 1 : 0;
