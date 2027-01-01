/**
 * CREVAL: has Rating duels fought and tells what they say of the Combat ratings. Two who differ in one Item, in one
 * Attribute, or in everything fight one against one on small ground that favours neither, and both follow a Fixed behaviour,
 * so that the Tactical AI has no part in it. What came of them is kept as one Rating duel run, e.g. `r-k3f9`.
 *
 * Usage: npm run rating:duels -- [name] [options]
 *
 * - `[name]`: tells of a Rating duel run that the folder holds, by default of the one that was begun last. It has nothing
 *   fought, so it needs no approval.
 * - `--judge attributes,weapons,armors,explosives,combatants`: has Rating duels fought that judge these, with commas.
 *   `attributes` is the check that every Attribute matters, which comes before `combatants`.
 * - `--why "<what for>"`: what the run is to show, in a few words, for whoever finds it. It goes with `--judge`.
 * - `--dry`: with `--judge`, only tells how many Rating duels would be fought.
 * - `--times 1`: how often two with different Items meet on each ground, with each part, side, and Combat mode.
 * - `--checks 50`: the same for two who differ in an Attribute.
 * - `--pairs 400`: how many pairs of Combatants are drawn.
 * - `--minutes 60`: how long is fought at most. What has been fought by then is kept.
 * - `--most 1000`: how many Rating duels are fought at most.
 * - `--seed <seed>`: by which the luck, and the Combatants who are drawn, differ from those of another run.
 * - `--show <meeting>/<fight>`: prints a link that shows a fight of the run in the game, e.g. `--show 12/3`.
 * - `--ground corner`: prints a link to a fight of two who are alike on this ground, in place of everything else, to look at
 *   the ground and the Fixed behaviours. It tells nothing of balance. `--mode turnBased` has it fought by turns.
 * - `--variant <name or file>`: fights with a Variant in place of the game, or judges the Combat ratings of a kept run by
 *   the formula of one; `variant-file.ts` says how one is named.
 * - `--by <name>` and `--folder <folder>`: as for `npm run autopilot:run`.
 *
 * With `--judge` and without `--dry` it is a Balancing run, which nobody starts before the Game designer has approved the
 * Balancing request for it.
 */
import './name-build.ts';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { COMBAT_MODES, allAt } from '../src/engine/index.ts';
import { FULL_AMOUNT, builtMeetings } from '../src/simulators/rating-duels/building.ts';
import {
  duelAddress,
  foughtRatingDuel,
  type DuelEnded,
  type DuelFight,
} from '../src/simulators/rating-duels/fighting.ts';
import { ratingDuelOf } from '../src/simulators/rating-duels/grounds.ts';
import { RATING_DUEL_RUNS, ratingDuelRunName } from '../src/simulators/rating-duels/rating-duel-files.ts';
import {
  JUDGED_KINDS,
  fightsOf,
  type RatingDuelRun,
} from '../src/simulators/rating-duels/rating-duel-run.ts';
import { openArena } from '../src/simulators/tactics/test-fights.ts';
import { rulesVariantOf } from '../src/simulators/variants/variant.ts';
import { durationText, several, shareText } from '../src/web/autopilot-runs/run-lines.ts';
import { groupDigits } from '../src/web/format.ts';
import { countOption } from './count-option.ts';
import { headNow } from './head-now.ts';
import { writeDown } from './journal.ts';
import { keepRun, keptRunNamed } from './kept-files.ts';
import { myTurn } from './one-at-a-time.ts';
import { ratingDuelLines } from './rating-duel-lines.ts';
import type { RatingDuelDone, RatingDuelJob } from './rating-duels-fight.ts';
import { recordingsFolder } from './recordings-folder.ts';
import { FIGHT_THREADS, openThreads } from './side-by-side.ts';
import { gdrsWith, variantNamed } from './variant-file.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    judge: { type: 'string' },
    why: { type: 'string' },
    dry: { type: 'boolean', default: false },
    times: { type: 'string', default: String(FULL_AMOUNT.items) },
    checks: { type: 'string', default: String(FULL_AMOUNT.attributes) },
    pairs: { type: 'string', default: String(FULL_AMOUNT.pairs) },
    minutes: { type: 'string', default: '60' },
    most: { type: 'string' },
    seed: { type: 'string' },
    show: { type: 'string' },
    ground: { type: 'string' },
    mode: { type: 'string', default: 'simultaneous' },
    variant: { type: 'string' },
    by: { type: 'string' },
    folder: { type: 'string' },
  },
});

const GAME = 'https://konrad-jamrozik.github.io/game-v5-impl-web/';
const say = (...lines: readonly string[]): void => {
  console.log(lines.join('\n'));
};

const folder = recordingsFolder(values.folder);

/** Fights one again and prints the link that shows it in the game. */
async function show(fight: DuelFight, variant: RatingDuelRun['head']['variant'], was?: DuelEnded | null) {
  const arena = await openArena(rulesVariantOf(variant) ?? null);
  const state = foughtRatingDuel(arena, fight);
  if (was !== undefined && was?.time !== state.time) {
    say('The rules or the values of the game have changed since, so it now goes otherwise than it did.');
  }
  const { id, begun } = headNow();
  say(
    `${ratingDuelOf(fight.duel).name}, ${fight.mode === 'turnBased' ? 'Turn-based' : 'Simultaneous'}:`,
    `${GAME}${duelAddress(fight, state, id, begun)}`,
  );
}

async function judge(given: string): Promise<void> {
  const judges = given.split(',').map((each) => {
    const kind = JUDGED_KINDS.find((known) => known === each.trim());
    if (kind === undefined) {
      throw new Error(`--judge takes ${JUDGED_KINDS.join(', ')}, with commas, not ${each}.`);
    }
    return kind;
  });
  const why = values.why?.trim() ?? '';
  if (why === '' && !values.dry) {
    throw new Error('Say what the run is to show, e.g. --why "Whether every Attribute matters".');
  }
  const variant = values.variant === undefined ? undefined : variantNamed(values.variant, folder);
  const rules = rulesVariantOf(variant);
  const now = headNow(values.by);
  const seed = values.seed ?? now.id.slice(now.id.lastIndexOf('-') + 1);
  const amount = {
    attributes: countOption('checks', values.checks),
    items: countOption('times', values.times),
    pairs: countOption('pairs', values.pairs),
  };
  const meetings = builtMeetings(gdrsWith(rules), judges, amount, seed);
  // The first fight of all who meet comes before the second of any, so that a run that is cut short tells of all alike.
  const all = meetings
    .flatMap((meeting, place) => fightsOf(meeting, seed).map((fight, at) => ({ fight, place, at })))
    .sort((a, b) => a.at - b.at || a.place - b.place);
  say(
    ...judges.map((kind) => {
      const own = all.filter(({ place }) => meetings[place]?.differs.kind === kind);
      return `${kind}: ${several(own.length, 'Rating duel')}`;
    }),
    `All: ${several(all.length, 'Rating duel')}`,
  );
  if (values.dry) {
    return;
  }
  const jobs = all.slice(0, values.most === undefined ? Infinity : countOption('most', values.most));
  const minutes = countOption('minutes', values.minutes);
  await myTurn();
  const ended = meetings.map((meeting): (DuelEnded | null)[] => fightsOf(meeting, seed).map(() => null));
  const runNow = (): RatingDuelRun => ({
    head: { ...now, why, ...(variant === undefined ? {} : { variant }), judges, seed },
    meetings: meetings.map((meeting, place) => ({ ...meeting, ended: ended[place] ?? [] })),
  });
  const name = ratingDuelRunName(now.id);
  writeDown({ kept: name });
  const until = Date.now() + minutes * 60_000;
  say(
    `${name}: on ${several(FIGHT_THREADS, 'thread')} for at most ${several(minutes, 'minute')}, written into ` +
      join(folder, RATING_DUEL_RUNS.folder),
  );
  const threads = openThreads<RatingDuelDone>(
    new URL('./rating-duels-fight.ts', import.meta.url),
    FIGHT_THREADS,
  );
  const beganAt = performance.now();
  let toldAt = beganAt;
  let done = 0;
  await threads.run(
    jobs.map(({ fight }): RatingDuelJob => ({ fight, variant: rules ?? null, until })),
    (result, index) => {
      const job = jobs[index];
      const own = job === undefined ? undefined : ended[job.place];
      if (result === null || job === undefined || own === undefined) {
        return;
      }
      own[job.at] = result;
      done += 1;
      const time = performance.now();
      if (time - toldAt >= 30_000) {
        toldAt = time;
        say(`${groupDigits(done)} of ${groupDigits(jobs.length)}, ${shareText(done / jobs.length)}`);
      }
    },
    {
      kind: 'tacticalCombats',
      nameOf: (index) =>
        `${name}, Rating duel ${(jobs[index]?.place ?? 0) + 1}/${(jobs[index]?.at ?? 0) + 1}`,
    },
  );
  await threads.close();
  await keepRun(folder, RATING_DUEL_RUNS, runNow());
  say(
    `${several(done, 'Rating duel')} in ${durationText(performance.now() - beganAt)}` +
      (done < all.length ? `, of ${groupDigits(all.length)}: the rest was not fought` : ''),
    '',
  );
  tell(runNow());
}

function tell(run: RatingDuelRun): void {
  const tried = values.variant === undefined ? run.head.variant : variantNamed(values.variant, folder);
  say(...ratingDuelLines(run, gdrsWith(rulesVariantOf(tried)), tried));
}

if (values.ground !== undefined) {
  const mode = COMBAT_MODES.find((each) => each === values.mode);
  if (mode === undefined) {
    throw new Error(`--mode takes ${COMBAT_MODES.join(' or ')}, not ${values.mode}.`);
  }
  const alike = {
    attributes: allAt(500),
    weapon: 'rifle',
    armor: 'ballistic_vest',
    explosives: ratingDuelOf(values.ground).group === 'withExplosives' ? { frag_grenade: 1 } : {},
  };
  const seed = values.seed ?? '1';
  await show(
    {
      duel: values.ground,
      first: alike,
      second: alike,
      sidesExchanged: false,
      partsExchanged: false,
      mode,
      seed,
    },
    undefined,
  );
} else if (values.judge !== undefined) {
  await judge(values.judge);
} else {
  const run = keptRunNamed(folder, RATING_DUEL_RUNS, positionals[0]);
  if (values.show === undefined) {
    tell(run);
  } else {
    const [n, at] = values.show.split('/').map(Number);
    const meeting = run.meetings.find((each) => each.n === n);
    const fight = meeting === undefined ? undefined : fightsOf(meeting, run.head.seed)[(at ?? 1) - 1];
    if (meeting === undefined || fight === undefined) {
      throw new Error(`${ratingDuelRunName(run.head.id)} has no fight ${values.show}.`);
    }
    await show(fight, run.head.variant, meeting.ended[(at ?? 1) - 1] ?? null);
  }
}
