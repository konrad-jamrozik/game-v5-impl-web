/**
 * ASIM, Launched by a command: plays Autopilot runs just as the Autopilot simulator of the game does, and writes them, with
 * every Combat from beginning to end, into the folder that the game reads. So they stand in the list of the simulator
 * beside its own, with who launched them and what for, and `npm run autopilot:read` tells of them.
 *
 * Usage: npm run autopilot:run -- --why "<what for>" [options]
 *
 * - `--why "<what for>"`: what the runs are to show, in a few words, for whoever finds them in the list.
 * - `--runs 10`: how many Autopilot runs are played, by default 1, and at most 500.
 * - `--combats tactical`: the Tactical combat of each of their Missions is fought. Without it, or with `settled`, each is
 *   settled quickly, which takes no time. Where dice decide the Missions, by a Cheat of the Variant, nobody fights either.
 *   A Variant with which a fight would go otherwise, e.g. by another damage of a Weapon, needs `tactical`, since the odds
 *   know nothing of it. One that brings its own numbers of the Odds model, as `odds_model`, does not.
 * - `--seed <seed>`: the seed of the only run; several have it with their numbers, as in the simulator, so that two
 *   launches with one seed play the same Campaigns. Without it, it is the last letters of the identifier of the launch.
 * - `--turns 100`: each run is stopped after so many Turns; without it, each goes on until its Campaign ending.
 * - `--variant <name or file>`: a Variant in place of the game; `variant-file.ts` says how one is named.
 * - `--minutes 60`: how long the command plays at most, by default 15. The runs that still go on then are stopped, and
 *   those that wait never begin.
 * - `--by <name>`: who launches them, where that is not to be found out by itself.
 * - `--folder <folder>`: another folder; `folder-here.ts` says which it is without it.
 *
 * More than 2 runs, runs of more than 200 Turns, and any with a Variant are a Balancing run, which nobody starts before
 * the Game designer has approved the Balancing request for it; see BALANCE.
 */
import './name-build.ts';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { AUTOPILOT_AIS } from '../src/ai/index.ts';
import { addressOf } from '../src/simulators/runs/addresses.ts';
import { RUNS_FOLDER } from '../src/simulators/runs/run-files.ts';
import {
  DECIDED_BY_NAMES,
  RESOLVED_BY,
  decidedBy,
  isPlayedToItsLimit,
  shortRunId,
  type PlayedWith,
  type RunHead,
} from '../src/simulators/runs/run.ts';
import { diceOf } from '../src/simulators/variants/variant.ts';
import { MOST_RUNS, resolvedWith } from '../src/web/autopilot-runs/choices.ts';
import {
  durationText,
  endsText,
  playedWithFacts,
  several,
  standingText,
} from '../src/web/autopilot-runs/run-lines.ts';
import { countsText } from '../src/web/autopilot-runs/what-if-lines.ts';
import { groupDigits } from '../src/web/format.ts';
import { countOption } from './count-option.ts';
import { newLaunch, openRunThreads, playLaunch, threadsFor } from './launch-runs.ts';
import { myTurn } from './one-at-a-time.ts';
import { recordingsFolder } from './recordings-folder.ts';
import { variantNamed } from './variant-file.ts';

const { values } = parseArgs({
  options: {
    why: { type: 'string' },
    runs: { type: 'string', default: '1' },
    combats: { type: 'string', default: 'settled' },
    seed: { type: 'string' },
    turns: { type: 'string' },
    variant: { type: 'string' },
    minutes: { type: 'string', default: '15' },
    by: { type: 'string' },
    folder: { type: 'string' },
  },
});

const why = values.why?.trim() ?? '';
if (why === '') {
  throw new Error(
    'Say what the runs are to show, e.g. --why "Whether Autopilot still plays after a change".',
  );
}
const combats = RESOLVED_BY.find((each) => each === values.combats);
if (combats === undefined) {
  throw new Error(`--combats takes ${RESOLVED_BY.join(' or ')}, not ${values.combats}.`);
}
const runs = countOption('runs', values.runs);
if (runs > MOST_RUNS) {
  throw new Error(`--runs takes at most ${MOST_RUNS}, not ${runs}.`);
}
const minutes = countOption('minutes', values.minutes);
const played: PlayedWith = {
  combats,
  ai: AUTOPILOT_AIS[0]?.id ?? '',
  ...(values.turns === undefined ? {} : { turns: countOption('turns', values.turns) }),
  ...(values.variant === undefined ? {} : { variant: variantNamed(values.variant, values.folder) }),
};
const folder = recordingsFolder(values.folder);
const { variant } = played;
if (
  variant !== undefined &&
  diceOf(variant) === undefined &&
  resolvedWith({ combats }, variant) !== combats
) {
  throw new Error(
    `The odds know nothing of what the Variant ${variant.name} changes in a fight, so Missions that are settled quickly ` +
      'would not show it. Have them fought with --combats tactical, or give the Variant the numbers of an Odds model that ' +
      'has learned with it, as odds_model.',
  );
}

await myTurn();
const until = Date.now() + minutes * 60_000;
const launch = newLaunch({ played, runs, why, by: values.by });
const { id } = launch;
const count = threadsFor(runs);
console.log(
  `${shortRunId(id)}: ${[
    several(runs, 'Autopilot run'),
    DECIDED_BY_NAMES[decidedBy(played)],
    ...playedWithFacts(played).map(({ text }) => text),
    `Game build ${launch.gameBuild}`,
    `on ${several(count, 'thread')} for at most ${several(minutes, 'minute')}`,
    `written into ${join(folder, RUNS_FOLDER)}`,
  ].join(', ')}`,
);
/** Of more runs than so many, only how a tenth of them after the other came to its end is told. */
const TOLD_ONE_BY_ONE = 50;
const over: RunHead[] = [];
const tellRun = (head: RunHead): void => {
  over.push(head);
  if (runs > TOLD_ONE_BY_ONE) {
    if (over.length % Math.ceil(runs / 10) === 0) {
      console.log(`${groupDigits(over.length)} of ${several(runs, 'run')}: ${endsText(over)}`);
    }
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
const threads = openRunThreads(count);
const seed = values.seed ?? shortRunId(id);
const { heads, elapsed } = await playLaunch(launch, { folder, seed, until, threads, tell: tellRun });
await threads.close();

const [first] = heads;
const stopped = heads.filter((head) => head.state === 'stopped' && !isPlayedToItsLimit(head)).length;
if (stopped + runs - heads.length > 0) {
  console.log(
    `The time was up after ${several(minutes, 'minute')}: ${several(stopped, 'run')} had to be stopped, and ${several(runs - heads.length, 'run')} never began.`,
  );
}
console.log(
  `Over in ${durationText(elapsed)}. Read them with npm run autopilot:read -- ${shortRunId(id)}, or open the Autopilot ` +
    `simulator of the game; the address of the game ends with ${addressOf({ kind: 'run', id: first?.id ?? '', combat: null })} for the first of them.`,
);
process.exitCode = heads.some(({ state }) => state === 'failed') ? 1 : 0;
