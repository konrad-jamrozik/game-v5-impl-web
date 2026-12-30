/**
 * BPASS, Match-ups: builds the Match-ups and has each of their teams fight. First come the Quick combats by which the Odds
 * of a Mission are told: they show how many Agents a team needs and which Match-ups are open. Then come the Tactical
 * combats, the first of every team before the second of any, so that a run that is out of time tells of all teams alike. All
 * of it is kept as one Match-up run. The Values screen of the game shows it, and `npm run rating:compare`,
 * `npm run rating:fit`, `npm run quick:compare`, and `npm run quick:fit` read it by its name.
 *
 * Usage: npm run match-ups:fight -- --why "<what for>" [options]
 *
 * - `--why "<what for>"`: what the run is to show, in a few words, for whoever finds it in the list.
 * - `--change weapons`: what is changed in the teams, with commas: `weapons`, `armors`, `explosives`, `attributes`,
 *   `exhaustion`, and `numbers`, i.e. how many Agents go.
 * - `--sites raid_safehouse,raid_hq`: only the Match-ups at these kinds of Mission sites, named by their
 *   MissionSiteArchetypes.
 * - `--fights 4`: how many Tactical combats each team fights; with 0, the Match-ups are only built.
 * - `--minutes 120`: how long the Tactical combats are fought at most. What has been fought by then is kept.
 * - `--most 1000`: how many Tactical combats are fought at most.
 * - `--seed <seed>`: by which the luck of its Tactical combats differs from that of another run. Without it, it is the last
 *   letters of the identifier of the run.
 * - `--go-on <name>`: goes on with a run that the folder holds, until each team has fought as often as `--fights` says. What
 *   is changed, the Mission sites, the seed, and the Variant stay as they are.
 * - `--take-over <name>`: takes over the Tactical combats of an earlier run that would go the same way with the values of
 *   this one, so that only the others are fought. It then has the seed of the earlier one.
 * - `--course`: also keeps what both sides did in each Tactical combat, which `npm run quick:fit` needs; see
 *   `fight-course.ts`.
 * - `--variant <name or file>`: fights with a Variant in place of the game; `variant-file.ts` says how one is named.
 * - `--by <name>` and `--folder <folder>`: as for `npm run autopilot:run`.
 *
 * It is a Balancing run, which nobody starts before the Game designer has approved the Balancing request for it.
 */
import './name-build.ts';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { builtMatchUps } from '../src/simulators/match-ups/building.ts';
import { MATCH_UPS, matchUpRunName } from '../src/simulators/match-ups/match-up-files.ts';
import {
  CHANGED_KINDS,
  seedOfCombat,
  type MatchUpCombat,
  type MatchUpRun,
  type MatchUpTeam,
  type QuickWins,
} from '../src/simulators/match-ups/match-up.ts';
import { takingOver } from '../src/simulators/match-ups/still-counts.ts';
import { rulesVariantOf } from '../src/simulators/variants/variant.ts';
import { durationText, several, shareText } from '../src/web/autopilot-runs/run-lines.ts';
import { groupDigits } from '../src/web/format.ts';
import { agentsText, leftOutLines, matchUpText, quickRange, runCounts } from '../src/web/match-ups/lines.ts';
import { countOption } from './count-option.ts';
import type { FightCourse } from './fight-course.ts';
import { isFoughtAlike } from './fought-alike.ts';
import { headNow } from './head-now.ts';
import { writeDown } from './journal.ts';
import { keepRun, keptRunNamed } from './kept-files.ts';
import { courseKey, keepCourses } from './match-up-files.ts';
import type { MatchUpDone, RateJob, TacticalJob } from './match-ups-fight.ts';
import type { MissionFightResult } from './mission-fight-setup.ts';
import { myTurn } from './one-at-a-time.ts';
import { recordingsFolder } from './recordings-folder.ts';
import { FIGHT_THREADS, openThreads } from './side-by-side.ts';
import { columns, indented } from './text-columns.ts';
import { gdrsWith, variantNamed } from './variant-file.ts';

const { values } = parseArgs({
  options: {
    why: { type: 'string' },
    change: { type: 'string', default: 'weapons' },
    sites: { type: 'string' },
    fights: { type: 'string', default: '4' },
    minutes: { type: 'string', default: '120' },
    most: { type: 'string' },
    seed: { type: 'string' },
    'go-on': { type: 'string' },
    'take-over': { type: 'string' },
    course: { type: 'boolean', default: false },
    variant: { type: 'string' },
    by: { type: 'string' },
    folder: { type: 'string' },
  },
});

const fights = countOption('fights', values.fights, 0);
const minutes = countOption('minutes', values.minutes);
const most = values.most === undefined ? Infinity : countOption('most', values.most, 0);
const folder = recordingsFolder(values.folder);
const held = values['go-on'] === undefined ? null : keptRunNamed(folder, MATCH_UPS, values['go-on']);
const earlier =
  values['take-over'] === undefined ? null : keptRunNamed(folder, MATCH_UPS, values['take-over']);
if (
  earlier !== null &&
  (held !== null || values.course || (values.seed ?? earlier.head.seed) !== earlier.head.seed)
) {
  throw new Error(
    'What --take-over takes over keeps its seed and comes without its course, so it goes neither with --go-on, nor with another --seed, nor with --course.',
  );
}
const why = held?.head.why ?? values.why?.trim() ?? '';
if (why === '') {
  throw new Error(
    'Say what the run is to show, e.g. --why "How well the Combat rating foretells the winner".',
  );
}
const kinds = values.change.split(',').map((given) => {
  const kind = CHANGED_KINDS.find((each) => each === given.trim());
  if (kind === undefined) {
    throw new Error(`--change takes ${CHANGED_KINDS.join(', ')}, not ${given}.`);
  }
  return kind;
});
const now = headNow(values.by);
if (held !== null && held.head.gameBuild !== now.gameBuild) {
  throw new Error(
    `The Game build ${held.head.gameBuild} fought ${matchUpRunName(held.head.id)}, and this is ${now.gameBuild}. One run ` +
      'holds the Combats of one Game build.',
  );
}
const variant =
  held === null
    ? values.variant === undefined
      ? undefined
      : variantNamed(values.variant, folder)
    : held.head.variant;
const rules = rulesVariantOf(variant);
const gdrs = gdrsWith(rules);
const sites = values.sites?.split(',').map((id) => id.trim());
const unknown = sites?.find((id) => !gdrs.missionSiteArchetypes.some((site) => site.id === id));
if (unknown !== undefined) {
  throw new Error(`There is no MissionSiteArchetype ${unknown}.`);
}

const say = (...lines: readonly string[]): void => {
  console.log(lines.join('\n'));
};

await myTurn();
const threads = openThreads<MatchUpDone>(new URL('./match-ups-fight.ts', import.meta.url), FIGHT_THREADS);

/** The Match-ups of a run that begins now. */
async function built(): Promise<MatchUpRun> {
  const began = performance.now();
  const { matchUps, leftOut } = await builtMatchUps(
    gdrs,
    { kinds, ...(sites === undefined ? {} : { sites }) },
    async (setups) =>
      (await threads.run(
        setups.map((setup): RateJob => ({ setup, variant: rules ?? null })),
        undefined,
        { kind: 'quickCombats' },
      )) as readonly QuickWins[],
  );
  const run: MatchUpRun = {
    head: {
      ...now,
      why,
      ...(variant === undefined ? {} : { variant }),
      kinds,
      seed: earlier?.head.seed ?? values.seed ?? now.id.slice(now.id.lastIndexOf('-') + 1),
      combats: fights,
    },
    matchUps,
    leftOut,
  };
  say(
    `${several(matchUps.length, 'Match-up')}, built with Quick combats in ${durationText(performance.now() - began)}`,
    ...indented(
      columns(
        [
          ['', 'Agents', 'Teams', 'Quick combats Won'],
          ...matchUps.map((matchUp) => [
            matchUpText(matchUp, gdrs),
            agentsText(matchUp),
            String(matchUp.teams.length),
            quickRange(matchUp),
          ]),
        ],
        [2, 3],
      ),
    ),
    ...leftOutLines({ leftOut }),
  );
  return run;
}

/** A run that begins now, with whatever of an earlier one it need not fight itself. */
function withThoseOf(from: MatchUpRun, run: MatchUpRun): MatchUpRun {
  const name = matchUpRunName(from.head.id);
  if (!isFoughtAlike(from)) {
    say(
      `This Game build fights otherwise than that of ${name}, so none of its Tactical combats is taken over.`,
    );
    return run;
  }
  const all = takingOver(run, from, gdrs);
  const count = all.matchUps
    .flatMap(({ teams }) => teams)
    .reduce((sum, { combats: taken }) => sum + taken.length, 0);
  say(`${several(count, 'Tactical combat')} taken over from ${name}`);
  return all;
}

const fresh = held ?? (await built());
const begun = earlier === null ? fresh : withThoseOf(earlier, fresh);
const name = matchUpRunName(begun.head.id);
/** The Tactical combats of each team so far. */
const combats = new Map<MatchUpTeam, MatchUpCombat[]>(
  begun.matchUps.flatMap(({ teams }) => teams.map((team) => [team, [...team.combats]] as const)),
);
const combatsOf = (team: MatchUpTeam): MatchUpCombat[] => combats.get(team) ?? [];
const runNow = (): MatchUpRun => ({
  ...begun,
  head: { ...begun.head, combats: Math.max(begun.head.combats, fights) },
  matchUps: begun.matchUps.map((matchUp) => ({
    ...matchUp,
    teams: matchUp.teams.map((team) => ({ ...team, combats: combatsOf(team) })),
  })),
});

/* The Tactical combats */

const missing = Array.from({ length: fights }, (_, at) => at + 1).flatMap((n) =>
  begun.matchUps.flatMap(({ n: matchUp, site, teams }) =>
    teams.flatMap((team, place) => (n <= combatsOf(team).length ? [] : [{ n, matchUp, site, team, place }])),
  ),
);
const jobs = missing.slice(0, most);
const EVERY = 60_000;
const until = Date.now() + minutes * 60_000;
const beganAt = performance.now();
let toldAt = beganAt;
let done = 0;
let courses: { n: number; of: Record<string, FightCourse> } = { n: 0, of: {} };
/** One write follows the other, and whatever fails fails the command. */
let writing: Promise<void> = keepRun(folder, MATCH_UPS, runNow());

const keepCoursesNow = (): void => {
  const { n, of } = courses;
  if (Object.keys(of).length > 0) {
    writing = writing.then(() => keepCourses(folder, begun.head.id, n, of));
  }
};

function take(result: MatchUpDone, at: number): void {
  const job = jobs[at];
  if (result === null || job === undefined) {
    return;
  }
  const { course, ...combat } = result as MissionFightResult;
  combatsOf(job.team).push(combat);
  done += 1;
  if (course !== undefined) {
    if (courses.n !== job.n) {
      keepCoursesNow();
      courses = { n: job.n, of: {} };
    }
    courses.of[courseKey(job.matchUp, job.place)] = course;
  }
  const time = performance.now();
  if (time - toldAt >= EVERY) {
    toldAt = time;
    const elapsed = time - beganAt;
    const left = Math.min((elapsed / done) * (jobs.length - done), until - Date.now());
    say(
      `${groupDigits(done)} of ${several(jobs.length, 'Tactical combat')} in ${durationText(elapsed)}, ` +
        `${shareText(done / jobs.length)}, about ${durationText(Math.max(0, left))} left`,
    );
    writing = writing.then(() => keepRun(folder, MATCH_UPS, runNow()));
  }
}

writeDown({ kept: name });
say(
  `${name}: ${several(jobs.length, 'Tactical combat')} on ${several(FIGHT_THREADS, 'thread')} for at most ` +
    `${several(minutes, 'minute')}, written into ${join(folder, MATCH_UPS.folder)}`,
);
/** How a Combat of the run is told apart from the others. */
const nameOf = (at: number): string => {
  const job = jobs[at];
  return job === undefined ? name : `${name}, Match-up ${job.matchUp} at ${job.site}, Combat ${job.n}`;
};
await threads.run(
  jobs.map(({ n, site, team: { team } }): TacticalJob => ({
    fight: {
      site,
      team,
      seed: seedOfCombat(begun.head, n),
      ...(rules === undefined ? {} : { variant: rules }),
      ...(values.course ? { withCourse: true } : {}),
    },
    until,
  })),
  take,
  { kind: 'tacticalCombats', nameOf },
);
await threads.close();
keepCoursesNow();
await writing;
const run = runNow();
await keepRun(folder, MATCH_UPS, run);
say(
  ...(done < missing.length
    ? [
        `${done < jobs.length ? `The time was up after ${several(minutes, 'minute')}` : `No more than ${several(most, 'Tactical combat')} were asked for`}. npm run match-ups:fight -- --go-on ${name} goes on with it.`,
      ]
    : []),
  `Over in ${durationText(performance.now() - beganAt)}: ${runCounts(run)}. See what came of it with ` +
    `npm run rating:compare -- ${name}, or on the Values screen of the game.`,
);
