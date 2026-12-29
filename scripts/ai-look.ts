/**
 * TAITEST, Working on the Tactical AI: plays one fight of the Tactical AI tests and shows each decision in it as the
 * Combatant made it, i.e. what they knew, what they weighed, and what they foresaw, between the lines of the Tactical log.
 * So one gets from a failure in a Test run to its cause: what did they believe, and what was really so?
 *
 * Usage: npm run ai:look -- --mode simultaneous --test two_rooms --seed 7 [options]
 *        npm run ai:look -- "<link>" [options]
 *
 * - `"<link>"`: the fight of a link that was copied on the Test suite screen, or that a Test run gives; of a kept Test run
 *   it has the Variant of that run, and where the link names no fight, one that went wrong is taken.
 * - `--recording k3f9`: in place of a test, the Tactical recording whose identifier ends so, or that of a link; see
 *   `ai-flag.ts`, which also says what `--folder` is.
 * - `--from 20 --to 60`: only what happens between these times, in Time Units. Without them it is told from the start to the
 *   end, or, where a link names a time, from 30 TU before it to 20 TU after it.
 * - `--who agents-1,enemies-2`: only these Combatants, by their ids, which stand behind their names.
 * - `--best 5`: how many of the plays that were weighed are shown, the best first.
 * - `--variant shorter-ways`: plays the test with a Variant in place of the game, as `npm run ai:test` does. A Tactical
 *   recording and a kept Test run always have the values with which they were fought.
 *
 * Each play stands with its worth, as a share of one Combatant put out of the fight, and where it was foreseen, with how
 * likely the Combatant is still in the fight at the end of the Forecast.
 */
import { parseArgs } from 'node:util';
import {
  COMBAT_MODES,
  COMBAT_MODE_NAMES,
  SHOT_TYPE_NAMES,
  TIME_UNIT,
  type RulesVariant,
  type TacticalCombatState,
} from '../src/engine/index.ts';
import { POSTURES } from '../src/engine/mechanics/tactical-combat/ground.ts';
import { foresee, type Doing } from '../src/engine/mechanics/tactical-combat/tactical-ai/forecast.ts';
import {
  watching,
  type Decided,
  type Play,
} from '../src/engine/mechanics/tactical-combat/tactical-ai/play.ts';
import { suiteAskedBy } from '../src/simulators/tactics/test-address.ts';
import {
  answered,
  begunFight,
  openArena,
  suiteTestOf,
  type TestFight,
} from '../src/simulators/tactics/test-fights.ts';
import { TEST_RUNS } from '../src/simulators/tactics/test-run-files.ts';
import { tellingFight } from '../src/simulators/tactics/test-run.ts';
import { jobText } from '../src/web/tactical-combat/commands.ts';
import { logLines, nameOf, timeUnitsText } from '../src/web/tactical-combat/combat-model.ts';
import { keptRunNamed } from './kept-files.ts';
import { fightOfRecording } from './recorded-moment.ts';
import { recordingNamed, recordingsFolder } from './recordings-folder.ts';
import { fightRulesOf, fightVariantNamed } from './variant-file.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    mode: { type: 'string', default: 'simultaneous' },
    test: { type: 'string' },
    seed: { type: 'string', default: '1' },
    recording: { type: 'string' },
    folder: { type: 'string' },
    from: { type: 'string' },
    to: { type: 'string' },
    who: { type: 'string' },
    best: { type: 'string', default: '4' },
    variant: { type: 'string' },
  },
});

/** Round the time that a link names it is told from so many Time Units before to so many after it. */
const BEFORE = 30;
const AFTER = 20;

/** The fight that a link names, the values of the kept Test run that it is of, and the time in it. */
function askedByLink(link: string): {
  readonly fight: TestFight;
  readonly variant: RulesVariant | undefined;
  readonly time: number | null;
} {
  const asked = suiteAskedBy(link);
  if (asked === null) {
    throw new Error(
      'Only the link of a fight of the Tactical AI tests is read here; --recording takes others.',
    );
  }
  const run = asked.run === null ? null : keptRunNamed(recordingsFolder(values.folder), TEST_RUNS, asked.run);
  const fight = asked.fight ?? (run === null ? null : tellingFight(run));
  if (fight === null) {
    throw new Error(`Every test of ${asked.run} is passed, so give the link of one of its fights.`);
  }
  const variant = run?.head.variant;
  return { fight, variant: variant === undefined ? undefined : fightRulesOf(variant), time: asked.time };
}

function fightByOptions(id: string): TestFight {
  const mode = COMBAT_MODES.find((each) => each === values.mode);
  if (mode === undefined) {
    throw new Error(`Name a Combat mode of ${COMBAT_MODES.join(', ')}.`);
  }
  return { id, mode, seed: values.seed };
}

const asked = positionals[0] === undefined ? null : askedByLink(positionals[0]);
const fight = asked?.fight ?? (values.test === undefined ? null : fightByOptions(values.test));
if (fight === null && values.recording === undefined) {
  throw new Error('Name a test, e.g. --test two_rooms, a Tactical recording, or a link.');
}
if ((fight === null || asked?.variant !== undefined) && values.variant !== undefined) {
  throw new Error('A recorded fight has the values with which it was fought, so name no Variant beside one.');
}
const from =
  values.from === undefined ? (asked?.time ?? 0) - BEFORE * TIME_UNIT : Number(values.from) * TIME_UNIT;
const to =
  values.to === undefined ? (asked?.time ?? Infinity) + AFTER * TIME_UNIT : Number(values.to) * TIME_UNIT;
const who = values.who?.split(',') ?? null;
const isShown = (ids: readonly string[]): boolean => who === null || ids.some((id) => who.includes(id));
const timeText = (time: number): string => (time / TIME_UNIT).toFixed(1).padStart(7);

const arena = await openArena(
  values.variant === undefined ? asked?.variant : fightVariantNamed(values.variant, values.folder),
);
/** The fight as it starts, and as it stands a Tick after another state of it. */
const { begun, next } =
  fight === null
    ? fightOfRecording(arena.tools, recordingNamed(values.recording ?? '', values.folder))
    : {
        begun: begunFight(arena, fight),
        next: (before: TacticalCombatState) => answered(arena.tools.advanceTacticalCombat(before, 1)),
      };
let state: TacticalCombatState = begun;
if (asked !== null) {
  const { id, mode, seed } = asked.fight;
  console.log(`${suiteTestOf(id).name}, ${COMBAT_MODE_NAMES[mode]}, seed ${seed}`);
}
const { width } = state.map;
const at = (tile: number): string => `(${tile % width}, ${Math.floor(tile / width)})`;

function bodyText(posture: number): string {
  const { kneeling, lean } = POSTURES[posture] as (typeof POSTURES)[number];
  return `${kneeling ? 'Kneeling' : 'upright'}${lean === null ? '' : `, Lean ${lean}`}`;
}

/** What a play comes to, in words, where `doing` is what was foreseen of it. */
function playText(play: Play, stands: number, doing: Doing | null): string {
  const { tile, posture, foe, shotType, shots, order, rests = 0 } = play;
  const goes = tile === stands ? 'stays' : `goes to ${at(tile)}${play.runs ? ' at a Sprint' : ''}`;
  const last = play.cautious === true ? ', the last Step a Cautious one' : '';
  const does =
    order !== null
      ? order.kind
      : foe !== null && shotType !== null
        ? `${shots} × ${SHOT_TYPE_NAMES[shotType]} at ${nameOf(state, foe.unit.c.id)}`
        : play.reloads === true
          ? 'reloads'
          : 'rests';
  const next = doing?.then?.way.at(-1) ?? (rests > 0 ? doing?.way.at(-1) : undefined);
  const then = next === undefined ? '' : `, then goes to ${at(next)}`;
  const waits = rests > 0 ? ` for ${rests / TIME_UNIT} TU` : '';
  const along = play.along === undefined ? '' : `, along with ${nameOf(state, play.along.how.unit.c.id)}`;
  return `${goes}${last}, ${bodyText(posture)}, ${does}${waits}${then}${along}`;
}

watching.tell = ({ weighing, play, all, foreseen }: Decided): void => {
  const { unit, job, care, foes, picture } = weighing;
  const { c } = unit;
  // What a side does in a Phase is planned by a clock of its own, which tells how much Time left somebody has.
  const time = state.turn === null ? picture.time : state.time;
  if (time < from || time > to || !isShown([c.id])) {
    return;
  }
  const known = foes.map((foe) => {
    const down = foe.lies ? ', keeps their head down' : '';
    return `${foe.unit.standIn ? 'somebody' : nameOf(state, foe.unit.c.id)} at ${at(foe.at)}${down}`;
  });
  const health = Math.round(c.healthHundredths / 100);
  const pressed = Math.round(c.composureDamageHundredths / 100);
  console.log(
    `${timeText(time)} ${c.name} (${c.id}) at ${at(unit.at)}${job === null ? '' : ` ${jobText(state, job)}`}${c.timeLeft === undefined ? '' : ` · Time left ${timeUnitsText(c.timeLeft)} TU`} · Health ${health} · Composure damage ${pressed}${c.ducking ? ', Ducking' : ''} · Magazine ${c.magazine} · care ${care.toFixed(2)}`,
  );
  console.log(`          knows of ${known.length === 0 ? 'nobody' : known.join('; ')}`);
  console.log(
    `        → ${playText(play, unit.at, null)}, by ${foreseen === null ? 'estimates' : 'what they foresee'}`,
  );
  const weighed =
    foreseen === null
      ? all.map((each) => ({ play: each, worth: each.worth, doing: null }))
      : foreseen.weighed.map((each) => ({ ...each }));
  weighed.sort((a, b) => b.worth - a.worth);
  for (const { play: each, worth, doing } of weighed.slice(0, Number(values.best))) {
    const lives =
      foreseen === null || doing === null
        ? ''
        : ` · ${Math.round(100 * foresee(foreseen.forecast, doing).lives)}% in the fight`;
    console.log(`          ${worth.toFixed(3).padStart(6)}${lives} · ${playText(each, unit.at, doing)}`);
  }
};

while (state.stage === 'fight' && state.time < to) {
  const { length } = state.log;
  state = next(state);
  if (state.log.length === length) {
    continue;
  }
  for (const { time, text, combatants } of logLines(state, arena.pieces).slice(length)) {
    if (time >= from && time <= to && isShown(combatants)) {
      console.log(`${timeText(time)} · ${text.slice(text.indexOf('·') + 2)}`);
    }
  }
}
console.log(
  `${timeText(state.time)} ${state.stage === 'ended' ? `ended: ${state.outcome}` : 'still going on'}`,
);
