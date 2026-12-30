/**
 * ODDS, Odds sample: draws the teams from whose Tactical combats the Odds model learns, and those by which it is tested, and
 * has each of them fight once at its Mission site. All of it is kept as one Odds sample, with what became of every
 * Combatant. `npm run odds:fit` and `npm run odds:compare` read it by its name.
 *
 * Usage: npm run odds:fight -- --why "<what for>" [options]
 *
 * - `--why "<what for>"`: what the sample is for, in a few words, for whoever finds it in the folder.
 * - `--fights 300`: how many Tactical combats it is to hold. All Mission sites take turns, so also its first ones tell of
 *   all of them.
 * - `--minutes 120`: how long the Tactical combats are fought at most. What has been fought by then is kept.
 * - `--seed <seed>`: from which the teams are drawn. Without it, it is the last letters of the identifier of the sample.
 * - `--go-on <name>`: goes on with a sample that the folder holds, until it has as many fights as `--fights` says. Its seed
 *   and its Variant stay as they are.
 * - `--variant <name or file>`: fights with a Variant in place of the game; `variant-file.ts` says how one is named.
 * - `--by <name>` and `--folder <folder>`: as for `npm run autopilot:run`.
 *
 * It is a Balancing run, which nobody starts before the Game designer has approved the Balancing request for it.
 */
import './name-build.ts';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import type { QuickWins } from '../src/simulators/match-ups/match-up.ts';
import { teamsDrawn } from '../src/simulators/odds-sample/drawing.ts';
import { ODDS_SAMPLES, oddsSampleName } from '../src/simulators/odds-sample/odds-sample-files.ts';
import {
  STAGES,
  type OddsSample,
  type SampleFight,
  type TimeSpent,
} from '../src/simulators/odds-sample/odds-sample.ts';
import { stageOf } from '../src/simulators/odds-sample/team-kinds.ts';
import { sizeOf } from '../src/simulators/teams.ts';
import { levelOfSite } from '../src/simulators/values/combat.ts';
import { rulesVariantOf } from '../src/simulators/variants/variant.ts';
import { durationText, several, shareText } from '../src/web/autopilot-runs/run-lines.ts';
import { groupDigits } from '../src/web/format.ts';
import { countOption } from './count-option.ts';
import { headNow } from './head-now.ts';
import { writeDown } from './journal.ts';
import { keepRun, keptRunNamed } from './kept-files.ts';
import type { MatchUpDone, RateJob, TacticalJob } from './match-ups-fight.ts';
import type { MissionFightResult } from './mission-fight-setup.ts';
import { missionFightOf } from './odds-fights.ts';
import { myTurn } from './one-at-a-time.ts';
import { recordingsFolder } from './recordings-folder.ts';
import { FIGHT_THREADS, openThreads } from './side-by-side.ts';
import { columns, indented } from './text-columns.ts';
import { gdrsWith, variantNamed } from './variant-file.ts';

const { values } = parseArgs({
  options: {
    why: { type: 'string' },
    fights: { type: 'string', default: '300' },
    minutes: { type: 'string', default: '120' },
    seed: { type: 'string' },
    'go-on': { type: 'string' },
    variant: { type: 'string' },
    by: { type: 'string' },
    folder: { type: 'string' },
  },
});

const wanted = countOption('fights', values.fights);
const minutes = countOption('minutes', values.minutes);
const folder = recordingsFolder(values.folder);
const held = values['go-on'] === undefined ? null : keptRunNamed(folder, ODDS_SAMPLES, values['go-on']);
const why = held?.head.why ?? values.why?.trim() ?? '';
if (why === '') {
  throw new Error('Say what the sample is for, e.g. --why "The first Odds model".');
}
const now = headNow(values.by);
if (held !== null && held.head.gameBuild !== now.gameBuild) {
  throw new Error(
    `The Game build ${held.head.gameBuild} fought ${oddsSampleName(held.head.id)}, and this is ${now.gameBuild}. One ` +
      'sample holds the Combats of one Game build.',
  );
}
const variant =
  held?.head.variant ?? (values.variant === undefined ? undefined : variantNamed(values.variant, folder));
const rules = rulesVariantOf(variant);
const gdrs = gdrsWith(rules);
const begun: OddsSample = held ?? {
  head: {
    ...now,
    why,
    ...(variant === undefined ? {} : { variant }),
    seed: values.seed ?? now.id.slice(now.id.lastIndexOf('-') + 1),
    spent: [],
  },
  fights: [],
  leftOut: [],
};
const { seed } = begun.head;
const name = oddsSampleName(begun.head.id);

const say = (...lines: readonly string[]): void => {
  console.log(lines.join('\n'));
};

await myTurn();
const threads = openThreads<MatchUpDone>(new URL('./match-ups-fight.ts', import.meta.url), FIGHT_THREADS);
const spent: TimeSpent[] = [...begun.head.spent];
const fights: SampleFight[] = [...begun.fights];
const leftOut = [...begun.leftOut];
const sampleNow = (): OddsSample => ({ head: { ...begun.head, spent }, fights, leftOut });

/* The teams */

if (fights.length < wanted) {
  const began = new Date();
  const had = fights.length;
  const sites = gdrs.missionSiteArchetypes.length;
  while (fights.length < wanted) {
    const last = Math.max(0, ...[...fights, ...leftOut].map(({ draw }) => draw));
    const rounds = Math.max(1, Math.ceil((wanted - fights.length) / sites));
    const drawn = await teamsDrawn(
      gdrs,
      seed,
      Array.from({ length: rounds * sites }, (_, at) => last + 1 + at),
      async (setups) =>
        (await threads.run(
          setups.map((setup): RateJob => ({ setup, variant: rules ?? null })),
          undefined,
          { kind: 'quickCombats' },
        )) as readonly QuickWins[],
    );
    for (const { teams, ...of } of drawn) {
      if (fights.length >= wanted) {
        break;
      }
      if (teams.length === 0) {
        leftOut.push({ draw: of.draw, site: of.site });
      }
      fights.push(
        ...teams.map((team, at): SampleFight => ({
          n: fights.length + 1 + at,
          ...of,
          ...team,
          combat: null,
        })),
      );
    }
  }
  const took = Date.now() - began.getTime();
  spent.push({
    on: 'drawing',
    began: began.toISOString(),
    took,
    threads: FIGHT_THREADS,
    fights: fights.length - had,
  });
  say(
    `${several(fights.length - had, 'team')} drawn with Quick combats in ${durationText(took)}`,
    ...indented(
      columns(
        [
          [
            '',
            'Level',
            'Teams',
            'To test',
            'Agents',
            'Quick combats Won',
            ...STAGES.map((id) => stageOf(id).name),
          ],
          ...gdrs.missionSiteArchetypes.map((site) => {
            const own = fights.filter((fight) => fight.site === site.id);
            const sizes = own.map(({ team }) => sizeOf(team));
            const wins = own.map(({ quick }) => quick.won / quick.fought);
            return [
              site.name,
              String(levelOfSite(site, gdrs)),
              String(own.length),
              String(own.filter(({ part }) => part === 'test').length),
              `${Math.min(...sizes)} to ${Math.max(...sizes)}`,
              `${shareText(Math.min(...wins))} to ${shareText(Math.max(...wins))}`,
              ...STAGES.map((id) => String(own.filter(({ stage }) => stage === id).length)),
            ];
          }),
        ],
        [1, 2, 3, 6, 7, 8, 9, 10, 11],
      ),
    ),
    ...(leftOut.length === 0
      ? []
      : [`${several(leftOut.length, 'draw')} left out, since no team was worth a fight there`]),
  );
}

/* The Tactical combats */

const jobs = fights.flatMap((fight, at) => (fight.combat === null && at < wanted ? [{ fight, at }] : []));
const EVERY = 60_000;
const until = Date.now() + minutes * 60_000;
const beganAt = new Date();
let toldAt = Date.now();
let done = 0;
/** One write follows the other, and whatever fails fails the command. */
let writing: Promise<void> = keepRun(folder, ODDS_SAMPLES, sampleNow());

function take(result: MatchUpDone, index: number): void {
  const job = jobs[index];
  if (result === null || job === undefined) {
    return;
  }
  const { fates = { agents: [], enemies: [] }, course: _course, ...combat } = result as MissionFightResult;
  fights[job.at] = { ...job.fight, combat: { ...combat, fates } };
  done += 1;
  const time = Date.now();
  if (time - toldAt >= EVERY) {
    toldAt = time;
    const elapsed = time - beganAt.getTime();
    const left = Math.min((elapsed / done) * (jobs.length - done), until - time);
    say(
      `${groupDigits(done)} of ${several(jobs.length, 'Tactical combat')} in ${durationText(elapsed)}, ` +
        `${shareText(done / jobs.length)}, about ${durationText(Math.max(0, left))} left`,
    );
    writing = writing.then(() => keepRun(folder, ODDS_SAMPLES, sampleNow()));
  }
}

writeDown({ kept: name });
say(
  `${name}: ${several(jobs.length, 'Tactical combat')} on ${several(FIGHT_THREADS, 'thread')} for at most ` +
    `${several(minutes, 'minute')}, written into ${join(folder, ODDS_SAMPLES.folder)}`,
);
await threads.run(
  jobs.map(({ fight }): TacticalJob => ({
    fight: { ...missionFightOf(begun.head, fight), withFates: true },
    until,
  })),
  take,
  {
    kind: 'tacticalCombats',
    nameOf: (at) => `${name}, fight ${jobs[at]?.fight.n ?? 0} at ${jobs[at]?.fight.site ?? ''}`,
  },
);
await threads.close();
spent.push({
  on: 'fighting',
  began: beganAt.toISOString(),
  took: Date.now() - beganAt.getTime(),
  threads: FIGHT_THREADS,
  fights: done,
});
await writing;
await keepRun(folder, ODDS_SAMPLES, sampleNow());
const fought = fights.flatMap(({ combat }) => combat ?? []);
say(
  ...(done < jobs.length
    ? [
        `The time was up after ${several(minutes, 'minute')}. npm run odds:fight -- --go-on ${name} --fights ${wanted} goes on with it.`,
      ]
    : []),
  `Over in ${durationText(Date.now() - beganAt.getTime())}: ${name} holds ${several(fought.length, 'Tactical combat')}, ` +
    `${shareText(fought.filter(({ outcome }) => outcome === 'Won').length / fought.length)} of them Won. ` +
    `npm run odds:fit -- ${name} makes an Odds model of it.`,
);
