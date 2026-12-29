/**
 * TAITEST, A mistake that no test shows: reads the Tactical recordings that the game wrote into a folder of this
 * computer, tells in text what happened round a Flag of one, and writes that moment as a Drill with the draft of a
 * Tactical AI test.
 *
 * Usage:
 *   npm run ai:flag                   the Tactical recordings of the folder with their Flags, the newest first
 *   npm run ai:flag -- 1              the moment of the first Flag of that list
 *   npm run ai:flag -- k3f9@57.5      any other moment, in Time Units, of the one whose identifier ends with k3f9
 *   npm run ai:flag -- k3f9           the whole of it: its Flags, who fell, and the Nonsense that the game found, by time
 *   npm run ai:flag -- k3f9-7/12@57.5 a moment of a Tactical combat of the Autopilot simulator, or without a time the
 *                                     whole of it, by the name that the simulator gives it; see `autopilot-read.ts`
 *   npm run ai:flag -- "<link>"       the moment of a link that was copied in the game
 *   npm run ai:flag -- 1 --cut-out    the moment as the draft of a Tactical AI test
 *
 * - `--folder <folder>`: where the Tactical recordings are; `recordings-folder.ts` says where they are looked for without it.
 * - `--who agents-1,enemies-2`: whom the moment is about, by their ids; without it, those who were selected at the Flag,
 *   else those in the middle of what the Map view showed.
 * - `--tiles 6`: how many Tiles of ground are told, and cut out, round them and their nearest known opponents.
 * - `--at 99`: another time than that of the Flag, with whoever was selected at it, e.g. the start of the Phase in which
 *   it was decided what the Flag is about.
 * - `--before 30 --after 20`: from when to when, in Time Units from the moment, it is told what happened. Without it, that
 *   starts with the last Phase of each side, or 30 TU before the moment of a Simultaneous Tactical combat.
 * - `--link`: only the end of the address at which the game shows the moment.
 * - with `--cut-out`: `--name nearest_corner` is the `id` of the draft, `--out <file>` writes it into a file, and `--fight`
 *   also fights it on the seeds of the test suite and says what came of it.
 *
 * The code of this checkout fights the Tactical combat again. Where that goes otherwise than it was recorded, the command
 * says from when on, and tells the moment as it was seen. `npm run ai:look -- --recording k3f9` tells more of why somebody
 * decided as they did.
 */
import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs, promisify } from 'node:util';
import {
  COMBAT_MODE_NAMES,
  SIDES,
  SIDE_NAMES,
  TIME_UNIT,
  otherSide,
  type Side,
  type TacticalCombatant,
} from '../src/engine/index.ts';
import {
  recordingAddress,
  type Flag,
  type TacticalRecording,
} from '../src/simulators/recordings/recording.ts';
import { setupOf } from '../src/simulators/runs/run.ts';
import { TEST_SEEDS } from '../src/simulators/tactics/tactical-ai-tests.ts';
import {
  answered,
  openArena,
  playFight,
  resultOf,
  verdictOf,
  type Arena,
} from '../src/simulators/tactics/test-fights.ts';
import { nameOf, phaseLine, stanceLine, timeUnitsText } from '../src/web/tactical-combat/combat-model.ts';
import {
  endText,
  eventsFound,
  foughtText,
  kindsText,
  momentText,
  nonsenseText,
  sidesText,
  whenText,
} from '../src/web/recordings/recording-lines.ts';
import { workedOut } from '../src/web/recordings/work-out.ts';
import { cutOutOf, groundAbout, lookedAt, type CutOut } from '../src/web/tactics/cut-out.ts';
import { buildHere } from './build-here.ts';
import {
  TO_BE_SAID,
  draftedTest,
  shootsSoon,
  staysInTheFight,
  type DraftExpectation,
} from './cut-out-code.ts';
import { combatantLines, drawnGround, happenedIn } from './moment-text.ts';
import { lastPhaseOf, toldMoment, type ToldMoment } from './recorded-moment.ts';
import {
  flagsOf,
  momentNamed,
  nameOfRead,
  newestFlags,
  recordingsFolder,
  recordingsIn,
  shortId,
  type NamedMoment,
  type RecordingRead,
} from './recordings-folder.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    folder: { type: 'string' },
    who: { type: 'string' },
    tiles: { type: 'string' },
    at: { type: 'string' },
    before: { type: 'string' },
    after: { type: 'string', default: '20' },
    link: { type: 'boolean', default: false },
    'cut-out': { type: 'boolean', default: false },
    name: { type: 'string' },
    out: { type: 'string' },
    fight: { type: 'boolean', default: false },
  },
});
const say = (...lines: readonly string[]): void => {
  console.log(lines.join('\n'));
};
/** The time column of what is told. */
const timeText = (time: number): string => (time / TIME_UNIT).toFixed(1).padStart(8);
/** How a moment is named for a command, that of a Flag at another time as well. */
const nameOfMoment = (read: RecordingRead, time: number, flag: Pick<Flag, 'time'> | null = null): string =>
  flag === null || flag.time === time
    ? `${nameOfRead(read)}@${time / TIME_UNIT}`
    : `${nameOfRead(read)}@${flag.time / TIME_UNIT} --at ${time / TIME_UNIT}`;
const noteText = (note: string): string => (note === '' ? 'no note' : `"${note}"`);

function tellList(folder: string, list: readonly RecordingRead[], unread: readonly string[]): void {
  const flags = flagsOf(list);
  const counted = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;
  say(`${counted(list.length, 'Tactical recording')} with ${counted(flags.length, 'Flag')} in ${folder}`);
  let number = 0;
  for (const { recording } of list) {
    say(
      '',
      `${whenText(recording.begun)} · ${foughtText(recording)} · ${sidesText(recording)} · ${endText(recording)} · ${shortId(recording)}`,
    );
    if (recording.findings !== null && recording.findings.nonsense.length > 0) {
      say(`     Nonsense: ${nonsenseText(recording.findings)}`);
    }
    for (const { time, note, selected, set } of newestFlags(recording)) {
      number += 1;
      say(
        `${String(number).padStart(4)} ⚑ ${momentText(time)} · ${noteText(note)}${selected.length === 0 ? '' : ` · selected: ${selected.join(', ')}`} · set ${whenText(set)}`,
      );
    }
  }
  if (unread.length > 0) {
    say('', `Not read, since they are damaged or of another format: ${unread.join(', ')}`);
  }
  if (flags.length > 0) {
    say('', 'The moment of a Flag: npm run ai:flag -- 1');
  }
}

function headLines({ recording, combat }: RecordingRead): string[] {
  return [
    `${foughtText(recording)} · seed ${recording.seed} · ${sidesText(recording)} · ${endText(recording)}`,
    `Agents: ${kindsText(recording.sides.agents)} · Enemies: ${kindsText(recording.sides.enemies)}`,
    combat === undefined
      ? `Tactical recording ${recording.id}, begun ${whenText(recording.begun)}`
      : `The Tactical combat ${combat} of the Autopilot simulator`,
  ];
}

/** The whole of a Tactical recording: what in it is worth a look, and when that was. */
function tellRecording(read: RecordingRead): void {
  const { recording } = read;
  say(...headLines(read), `Fought by the Game build ${recording.gameBuild}.`);
  const { flags } = recording;
  let { findings } = recording;
  if (findings === null) {
    const worked = workedOut(recording.setup, recording.time);
    findings = worked.ok ? worked.value.findings : null;
  }
  const events = findings === null ? [] : eventsFound(findings);
  const told = [
    ...flags.map(({ time, note }) => ({ time, text: `⚑ ${noteText(note)}` })),
    ...events.map(({ time, text }) => ({ time, text })),
  ].sort((a, b) => a.time - b.time);
  say('', ...told.map(({ time, text }) => `${timeText(time)} · ${text}`));
  if (findings === null) {
    say('The game has not looked yet who fell and what Nonsense was done in it, and the code here cannot.');
  }
  say('', `A moment of it: npm run ai:flag -- ${nameOfMoment(read, told[0]?.time ?? 0)}`);
}

/** What the code here makes of a Tactical combat that another Game build may have fought. */
function foughtLine(
  { gameBuild }: TacticalRecording,
  { otherwise, refused, fought, asSeen }: ToldMoment,
): string {
  const { name, changed } = buildHere();
  const here = `The code here, ${name}${changed ? ' with changes that are not committed' : ''},`;
  const goes =
    refused !== null
      ? `cannot fight it again: ${refused}`
      : otherwise === null
        ? `fights it the same, at least up to ${momentText(fought)}.`
        : `fights it otherwise from ${momentText(otherwise.time)} on${otherwise.exactly ? '' : ' at the latest'}.`;
  const told =
    refused === null && otherwise === null
      ? ''
      : asSeen
        ? ' So the moment is told as it was seen.'
        : ' What it does before that is the same.';
  return `Fought by the Game build ${gameBuild}. ${here} ${goes}${told}`;
}

/** Whom the moment is about, as far as somebody said or the Flag tells. */
const aboutOf = ({ flag }: NamedMoment) => ({
  combatants: values.who?.split(',') ?? flag?.selected ?? [],
  near: lookedAt(flag?.camera ?? null),
  ...(values.tiles === undefined ? {} : { margin: Number(values.tiles) }),
});

/** The most Combatants on the ground of a moment of whom everything is told. */
const IN_FULL = 14;
/** Of so many Combatants at most it is also told what each of them weighed. */
const DECISIONS_OF = 2;

async function tellMoment(
  arena: Arena,
  named: NamedMoment,
  told: ToldMoment,
  folder: string | null,
): Promise<void> {
  const { recording, flag, time } = named;
  const { state, course, asSeen } = told;
  const { tools, content, pieces } = arena;
  const about = aboutOf(named);
  const ground = groundAbout(state, about, pieces);
  const drawn = drawnGround(state, ground, pieces);
  const selected = about.combatants;
  const isDecided = !asSeen && selected.length > 0;
  const span = [told.from, course.at(-1)?.time ?? time].map((at) => String(at / TIME_UNIT));
  // The same Tactical combat is fought once more to look into the decisions, meanwhile.
  const look = [
    '--recording',
    recordingAddress(recording, time),
    ...['--from', span[0] as string, '--to', span[1] as string],
    ...['--who', selected.slice(0, DECISIONS_OF).join(',')],
  ];
  const decisions = !isDecided
    ? null
    : promisify(execFile)(process.execPath, [resolve(import.meta.dirname, 'ai-look.ts'), ...look], {
        maxBuffer: 1 << 28,
      }).then(
        ({ stdout }) => stdout.trimEnd(),
        (error: unknown) =>
          `They could not be told: ${error instanceof Error ? error.message : String(error)}`,
      );

  const phase = phaseLine(state);
  say(
    flag === null
      ? `${momentText(time)}, without a Flag`
      : `⚑ ${momentText(flag.time)} · ${noteText(flag.note)}`,
    ...headLines(named),
    foughtLine(recording, told),
    ...(selected.length === 0
      ? []
      : [`Selected: ${selected.map((id) => `${nameOf(state, id)} (${id})`).join(', ')}`]),
    'A Tile is named as on the screen, from (1, 1) on; in the code of a Drill, in npm run ai:look, and in the words of Nonsense the first is (0, 0).',
    'In a Phase: ✓ done, ▸ under way, ○ settled and still to come.',
    '',
    `At ${momentText(time)}${phase === null ? '' : ` · ${phase}`}`,
    '',
    ...drawn.lines,
    '',
  );
  const { box, whom } = ground;
  const on = state.combatants.filter(({ id }) => drawn.signs.has(id));
  const near = new Set(whom.map(({ id }) => id));
  const inFull = new Set(
    [...on.filter(({ id }) => near.has(id)), ...on.filter(({ id }) => !near.has(id))]
      .slice(0, IN_FULL)
      .map(({ id }) => id),
  );
  say(...combatantLines(state, ground, drawn, { selected, inFull, asSeen }, { tools, content, pieces }));

  const isShown = (id: string): boolean =>
    drawn.signs.has(id) ||
    state.combatants.some(
      ({ id: other, tile }) =>
        other === id &&
        tile.x >= box.west &&
        tile.x <= box.east &&
        tile.y >= box.north &&
        tile.y <= box.south,
    );
  const happened = happenedIn(told, isShown, pieces);
  say('', `What happened there from ${span[0]} TU to ${span[1]} TU`);
  let isMarked = false;
  for (const { time: at, text } of happened) {
    if (!isMarked && at > time) {
      isMarked = true;
      say(`${timeText(time)} ⚑ the moment told above`);
    }
    say(`${timeText(at)} · ${text}`);
  }
  if (decisions !== null) {
    say(
      '',
      `What ${selected.slice(0, DECISIONS_OF).join(' and ')} weighed in that time, by npm run ai:look, where the first Tile is (0, 0)`,
    );
    say(await decisions);
  }
  const ofFolder = folder === null ? '' : ` --folder "${folder}"`;
  const more = [
    ofFolder,
    ...(values.who === undefined ? [] : [` --who ${values.who}`]),
    ...(values.tiles === undefined ? [] : [` --tiles ${values.tiles}`]),
  ].join('');
  const side = state.combatants.find(({ id }) => id === selected[0])?.side ?? state.turn?.side ?? 'agents';
  const decided = lastPhaseOf(state, side) ?? Math.max(0, time - 30 * TIME_UNIT);
  say(
    '',
    ...(asSeen
      ? [
          `Why somebody decided so can only be told by the code that fought it: check out ${recording.gameBuild.split(' ').at(-1)} in a worktree of its own.`,
        ]
      : [
          `Why somebody decided so: npm run ai:look -- --recording ${nameOfRead(named)}${ofFolder} --from ${span[0]} --to ${span[1]} --who ${selected[0] ?? on[0]?.id ?? 'agents-1'}`,
        ]),
    `The moment as the draft of a Tactical AI test: npm run ai:flag -- ${nameOfMoment(named, time, flag)}${more} --cut-out --fight`,
    ...(decided >= time
      ? []
      : [
          `The same from before it was settled, ${state.turn === null ? 'e.g. 30 TU earlier' : `i.e. from the start of the last Phase of the ${SIDE_NAMES[side]}`}: npm run ai:flag -- ${nameOfMoment(named, decided, flag ?? { time })}${more} --cut-out --fight`,
        ]),
  );
}

/** How many Ticks a Combat round has: that of a Simultaneous Tactical combat is as long as one Phase. */
const roundTime = ({ state: { mode, rules } }: ToldMoment): number =>
  (mode === 'turnBased' ? 2 : 1) * rules.phaseTime;

/** So many Combat rounds after the moment it is looked what became of those it is about. */
const LOOKS_AHEAD = 2;

/** What must come of the draft, as far as what the Tactical recording shows after the moment tells what went wrong. */
function draftExpectations(
  told: ToldMoment,
  { taken }: CutOut,
  about: readonly string[],
): DraftExpectation[] {
  const { state, course, findings } = told;
  const until = state.time + LOOKS_AHEAD * roundTime(told);
  const last = course.at(-1);
  const shotBy = new Set(
    (last?.log ?? []).flatMap((entry) =>
      entry.kind === 'fire' && entry.time >= state.time ? [entry.shooter] : [],
    ),
  );
  const found = SIDES.flatMap((side) =>
    taken[side].flatMap(({ id }, place) => {
      if (!about.includes(id)) {
        return [];
      }
      const out = findings?.fell.find((each) => each.id === id);
      if (out !== undefined && out.time >= state.time && out.time <= until) {
        return [staysInTheFight(side, place, LOOKS_AHEAD)];
      }
      return (last?.time ?? 0) >= until && !shotBy.has(id) ? [shootsSoon(side, place, LOOKS_AHEAD)] : [];
    }),
  );
  return found.length === 0 ? [TO_BE_SAID] : found.slice(0, 2);
}

function draft(arena: Arena, named: NamedMoment, told: ToldMoment): void {
  const { recording, flag, time } = named;
  const { state, findings } = told;
  const about = aboutOf(named);
  const cutOut = answered(cutOutOf(state, about, arena));
  const { taken, map, from } = cutOut;
  const until = time + LOOKS_AHEAD * roundTime(told);
  const after = (findings === null ? [] : eventsFound(findings)).filter(
    (event) =>
      event.time >= time &&
      event.time <= until &&
      (event.combatant === null ||
        SIDES.some((side) => taken[side].some(({ id }) => id === event.combatant))),
  );
  const known = (side: Side): string => {
    const isKnown = ({ spotted, contact }: TacticalCombatant): boolean => spotted || contact !== null;
    return `the ${SIDE_NAMES[side]} knew of ${taken[otherSide(side)].filter(isKnown).length} of its ${taken[otherSide(side)].length} opponents here`;
  };
  const own = nameOfRead(named);
  const id = values.name ?? `flag_${own.replaceAll(/\W/g, '_')}_${Math.floor(time / TIME_UNIT)}`;
  const { test, code, names } = draftedTest(
    cutOut,
    {
      id,
      name: values.name === undefined ? `Flag ${own} at ${momentText(time)}` : id.replaceAll('_', ' '),
      shows: flag === null || flag.note === '' ? 'TODO: what the moment asks for' : flag.note,
      mode: recording.mode,
      comment: [
        `A draft, from ${flag === null ? 'the moment' : flag.time === time ? 'the Flag' : `the moment before the Flag at ${momentText(flag.time)},`} at ${momentText(time)} of the Tactical ${named.combat === undefined ? `recording ${recording.id}` : `combat ${named.combat}`}: ${recording.ground}, ${COMBAT_MODE_NAMES[recording.mode]}, seed ${recording.seed}, fought by the Game build ${recording.gameBuild}. Its Tile (0, 0) is (${from.x}, ${from.y}) there.`,
        after.length === 0
          ? `In the ${LOOKS_AHEAD} Combat rounds after it nobody here fell, and the game found no Nonsense.`
          : `What came of it there: ${after.map((event) => `${event.text} at ${timeUnitsText(event.time)} TU`).join('; ')}.`,
        `The fight begins anew here: nobody is pressed or shaken yet, ${state.turn === null ? 'and every Magazine is full' : "every Magazine is full, and the Agents' side acts first"}.${state.plainView ? '' : ` Neither side knows of the other at first; there ${known('agents')}, and ${known('enemies')}. In Plain view, which a test has without its own line, both know all.`}`,
        'To finish it: name it for what it asks, leave out whoever and whatever that does not need, put it into the Test tier of what it needs, and say what must come of it.',
      ],
      who: (side, place) => {
        const combatant = taken[side][place] as TacticalCombatant;
        return `${combatant.name}, ${combatant.id} there${about.combatants.includes(combatant.id) ? ', selected' : ''}; Stance there: ${stanceLine(combatant)}.`;
      },
      expects: draftExpectations(told, cutOut, about.combatants),
    },
    arena,
  );
  const uses = `It uses ${names.join(', ')} of drill-ground.ts.`;
  if (values.out === undefined) {
    say(code, '', uses);
  } else {
    const file = resolve(values.out);
    writeFileSync(file, `${code}\n`);
    say(
      `Written into ${file}: ${taken.agents.length} Agents and ${taken.enemies.length} Enemies on ${map.width} × ${map.height} Tiles. ${uses}`,
    );
  }
  if (!values.fight) {
    return;
  }
  const results = TEST_SEEDS.map((seed) => {
    const fight = { id, mode: recording.mode, seed };
    return resultOf(fight, playFight(arena, fight, test).record, test);
  });
  const verdict = verdictOf(test, recording.mode, results);
  say(
    '',
    `Fought ${results.length} times by the code here, ${COMBAT_MODE_NAMES[recording.mode]}: the draft ${verdict.passes ? 'passes, so it does not show what went wrong' : 'fails'}.`,
    ...verdict.expectations.map(
      ({ passes, found, condition, seeds }) =>
        `  ${passes ? '✓' : '✗'} ${found} · ${condition}${seeds.length === 0 ? '' : ` · not on seed ${seeds.join(', ')}`}`,
    ),
    ...verdict.nonsense
      .filter(({ passes }) => !passes)
      .map(
        ({ found, condition, text, seeds }) =>
          `  ✗ ${found} · ${condition}: ${text} · on seed ${seeds.join(', ')}`,
      ),
  );
}

const [name] = positionals;
const isLink = name?.includes('#') === true;
// A link says all by itself, so it needs no folder, but the folder may hold what was seen of its Tactical recording.
const folder = ((): string | null => {
  try {
    return recordingsFolder(values.folder);
  } catch (error) {
    if (isLink && values.folder === undefined) {
      return null;
    }
    throw error;
  }
})();
const { list, unread } = folder === null ? { list: [], unread: [] } : recordingsIn(folder);
if (name === undefined) {
  tellList(folder ?? '', list, unread);
} else {
  const given = momentNamed(name, list, folder);
  const named =
    given.time === null || values.at === undefined
      ? given
      : { ...given, time: Math.min(given.recording.time, Math.round(Number(values.at) * TIME_UNIT)) };
  if (named.time === null) {
    tellRecording(named);
  } else if (values.link) {
    say(recordingAddress(named.recording, named.time));
  } else {
    const arena = await openArena(setupOf(named.recording.setup)?.variant);
    const isCut = values['cut-out'];
    const round = 100 * TIME_UNIT;
    const told = await toldMoment(arena, named, {
      before: isCut ? 0 : values.before === undefined ? null : Number(values.before) * TIME_UNIT,
      after: isCut ? LOOKS_AHEAD * round : Number(values.after) * TIME_UNIT,
    });
    if (isCut) {
      draft(arena, named, told);
    } else {
      await tellMoment(arena, named, told, values.folder === undefined ? null : folder);
    }
  }
}
