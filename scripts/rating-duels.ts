/**
 * CREVAL: has Rating duels fought and tells what they say of the Combat ratings. Two who differ in one Item, in one
 * Attribute, or in everything fight one against one on small ground that favours neither, and both follow a Fixed behaviour,
 * so that the Tactical AI has no part in it. What came of them is kept as one Rating duel run, e.g. `r-k3f9`.
 *
 * Usage: npm run rating:duels -- [name] [options]
 *
 * - `[name]`: tells of a Rating duel run that the folder holds, by default of the one that was begun last. `r-k3f9/12`
 *   tells of its twelfth Rating pair, and `r-k3f9/12/3` prints a link to the third fight of that one, which shows it in the
 *   game. Nothing is fought for a result, so it needs no approval.
 * - `--judge attributes,weapons,armors,explosives,combatants`: has Rating duels fought that judge these, with commas.
 *   `attributes` is the check that every Attribute matters. It comes first, and where more of one of them helps nowhere, no
 *   Combatants fight, since they could not be judged.
 * - `--why "<what for>"`: what the run is to show, in a few words, for whoever finds it. It goes with `--judge`.
 * - `--dry`: with `--judge`, only tells how many Rating duels would be fought.
 * - `--times 1`: how often two with different Items meet on each ground, with each part, side, and Combat mode.
 * - `--checks 50`: the same for two who differ in an Attribute.
 * - `--pairs 400`: how many pairs of Combatants are drawn.
 * - `--minutes 60`: how long is fought at most. What has been fought by then is kept.
 * - `--most 1000`: how many Rating duels are fought at most.
 * - `--seed <seed>`: by which the luck, and the Combatants who are drawn, differ from those of another run.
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
import { ATTRIBUTE_NAMES, COMBAT_MODES, deepEqual, allAt } from '../src/engine/index.ts';
import { FULL_AMOUNT, builtMeetings } from '../src/simulators/rating-duels/building.ts';
import { attributesChecked, helpNowhere } from '../src/simulators/rating-duels/comparing.ts';
import {
  duelAddress,
  endedOf,
  foughtRatingDuel,
  type DuelEnded,
  type DuelFight,
} from '../src/simulators/rating-duels/fighting.ts';
import { duelText, ratingDuelOf } from '../src/simulators/rating-duels/grounds.ts';
import { RATING_DUEL_RUNS, ratingDuelRunName } from '../src/simulators/rating-duels/rating-duel-files.ts';
import {
  ITEM_KINDS,
  JUDGED_KINDS,
  fightsOf,
  type JudgedKind,
  type RatingDuelRun,
} from '../src/simulators/rating-duels/rating-duel-run.ts';
import { duelsNamed, nameOfPair, ratingPairsOf } from '../src/simulators/rating-duels/rating-pairs.ts';
import { ratingsOf } from '../src/simulators/rating-duels/ratings.ts';
import type { PassOfRuns } from '../src/simulators/runs/run.ts';
import { openArena } from '../src/simulators/tactics/test-fights.ts';
import { rulesVariantOf } from '../src/simulators/variants/variant.ts';
import { durationText, several, shareText } from '../src/web/autopilot-runs/run-lines.ts';
import { groupDigits } from '../src/web/format.ts';
import { countOption } from './count-option.ts';
import { headNow } from './head-now.ts';
import { PASS_VARIABLE, writeDown } from './journal.ts';
import { keepRun, keptRunNamed } from './kept-files.ts';
import { myTurn } from './one-at-a-time.ts';
import { GAME, ratingDuelLines, ratingPairLines } from './rating-duel-lines.ts';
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
    ground: { type: 'string' },
    mode: { type: 'string', default: 'simultaneous' },
    variant: { type: 'string' },
    by: { type: 'string' },
    folder: { type: 'string' },
  },
});

const say = (...lines: readonly string[]): void => {
  console.log(lines.join('\n'));
};

const folder = recordingsFolder(values.folder);

/** Fights one again and prints the link that shows it in the game. */
async function show(fight: DuelFight, variant: RatingDuelRun['head']['variant'], was?: DuelEnded) {
  const arena = await openArena(rulesVariantOf(variant) ?? null);
  const state = foughtRatingDuel(arena, fight);
  if (was !== undefined && !deepEqual(endedOf(fight, state), was)) {
    say('The rules or the values of the game have changed since, so it now goes otherwise than it did.');
  }
  say(
    `${duelText(fight.duel)}, ${fight.mode === 'turnBased' ? 'Turn-based' : 'Simultaneous'}:`,
    `${GAME}${duelAddress(fight, state, headNow())}`,
  );
}

/** CREVAL, In which order: each of these is fought once the one before it is over. */
const STAGES: readonly (readonly JudgedKind[])[] = [['attributes'], ITEM_KINDS, ['combatants']];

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
  const gdrs = gdrsWith(rules);
  const meetings = builtMeetings(gdrs, judges, amount, seed);
  const stageOf = (place: number): number =>
    STAGES.findIndex((kinds) => kinds.some((kind) => kind === meetings[place]?.differs.kind));
  // Within a stage the first fight of all who meet comes before the second of any, so that a run that is cut short tells
  // of all alike.
  const all = meetings
    .flatMap((meeting, place) => fightsOf(meeting, seed).map((fight, at) => ({ fight, place, at })))
    .sort((a, b) => stageOf(a.place) - stageOf(b.place) || a.at - b.at || a.place - b.place);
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
  const pass = process.env[PASS_VARIABLE] ?? '';
  const runNow = (): RatingDuelRun => ({
    head: {
      ...now,
      why,
      ...(variant === undefined ? {} : { variant }),
      ...(pass === '' ? {} : { pass: JSON.parse(pass) as PassOfRuns }),
      judges,
      seed,
    },
    meetings: meetings.map((meeting, place) => ({
      ...meeting,
      rated: ratingsOf(meeting, gdrs),
      ended: ended[place] ?? [],
    })),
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
  const fight = async (own: typeof jobs): Promise<void> => {
    await threads.run(
      own.map((job): RatingDuelJob => ({ fight: job.fight, variant: rules ?? null, until })),
      (result, index) => {
        const job = own[index];
        const results = job === undefined ? undefined : ended[job.place];
        if (result === null || job === undefined || results === undefined) {
          return;
        }
        results[job.at] = result;
        done += 1;
        const time = performance.now();
        if (time - toldAt >= 30_000) {
          toldAt = time;
          say(`${groupDigits(done)} of ${groupDigits(jobs.length)}, ${shareText(done / jobs.length)}`);
        }
      },
      {
        kind: 'tacticalCombats',
        nameOf: (index) => {
          const { place, at } = own[index] ?? { place: 0, at: 0 };
          // The ways in which two Items meet are numbered on within their Rating pair.
          const pair = meetings[place]?.pair ?? 0;
          const before = meetings
            .slice(0, place)
            .reduce((sum, { pair: of }, each) => sum + (of === pair ? (ended[each]?.length ?? 0) : 0), 0);
          return nameOfPair(now.id, pair, before + at + 1);
        },
      },
    );
  };
  for (const [stage, kinds] of STAGES.entries()) {
    const own = jobs.filter(({ place }) => stageOf(place) === stage);
    const nowhere = kinds.includes('combatants')
      ? helpNowhere(attributesChecked(ratingPairsOf(runNow())))
      : [];
    if (own.length > 0 && nowhere.length > 0) {
      say(
        `No Combatants fight, since more of these Attributes helps in no Rating duel: ${nowhere.map((each) => ATTRIBUTE_NAMES[each]).join(', ')}.`,
      );
    } else if (own.length > 0) {
      await fight(own);
    }
  }
  await threads.close();
  await keepRun(folder, RATING_DUEL_RUNS, runNow());
  say(
    `${several(done, 'Rating duel')} in ${durationText(performance.now() - beganAt)}` +
      (done < all.length ? `, of ${groupDigits(all.length)}: the rest was not fought` : ''),
    '',
  );
  tell(runNow());
}

/** The Variant by whose formula a kept run is judged. */
const triedWith = ({ head }: RatingDuelRun) =>
  values.variant === undefined ? head.variant : variantNamed(values.variant, folder);

function tell(run: RatingDuelRun): void {
  const tried = triedWith(run);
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
  const [given] = positionals;
  const named = given === undefined ? null : duelsNamed(given);
  if (given !== undefined && named === null) {
    throw new Error(
      `${given} names no Rating duel run, e.g. r-k3f9, and no Rating pair of one, e.g. r-k3f9/12.`,
    );
  }
  const run = keptRunNamed(folder, RATING_DUEL_RUNS, named?.run);
  if (named === null || named.pair === null) {
    tell(run);
  } else {
    const pair = ratingPairsOf(run).find(({ n }) => n === named.pair);
    const fight = pair?.fights.find(({ n }) => n === named.fight);
    if (pair === undefined || (named.fight !== null && fight === undefined)) {
      throw new Error(`${ratingDuelRunName(run.head.id)} has no ${given}.`);
    }
    if (fight === undefined) {
      say(...ratingPairLines(run, pair, gdrsWith(rulesVariantOf(triedWith(run)))));
    } else {
      await show(fight.fight, run.head.variant, fight.ended);
    }
  }
}
