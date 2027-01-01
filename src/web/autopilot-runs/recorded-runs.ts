/**
 * ASIM, Recordings: every kept Autopilot run as a line of one table: when it was played and how long it took, how it ended,
 * by which Campaign mode and Combat mode, for which part of which Balance pass, and what was noted of it. Here it is said
 * which columns there are, and which lines are left once the user looks for something. Nothing here reads a browser.
 */
import { AUTOPILOT_AIS } from '../../ai/index.ts';
import { localDay } from '../campaign-name.ts';
import { answerText, decidedAnswer } from '../../simulators/result-basis.ts';
import {
  decidedBy,
  shortRunId,
  type LaunchHead,
  type PassOfRuns,
  type RunHead,
  type RunNote,
} from '../../simulators/runs/run.ts';
import { groupDigits } from '../format.ts';
import { whenText } from '../recordings/recording-lines.ts';
import { durationText, endOf, standingOf, type Tone } from './run-lines.ts';

/** A kept Autopilot run with what its launch knows of it. */
export interface RecordedRun {
  readonly head: RunHead;
  readonly launch: LaunchHead | null;
  readonly notes: readonly RunNote[];
}

/** BPASS, Balance pass loop: the steps in which Autopilot runs are played, as the table there names them. */
const STEPS: Readonly<Record<number, string>> = {
  4: '4. Check the limits',
  5: '5. Fight',
  6: '6. Play Campaigns',
};

/** A Balance pass as the Game designer calls it, e.g. "No. 2, 2026-12-31". */
export const passText = ({ number, date }: PassOfRuns): string => `No. ${number}, ${date}`;

export const stepText = ({ step }: PassOfRuns): string =>
  step === undefined ? '' : (STEPS[step] ?? String(step));

/** A note, with the Combat that it is about, e.g. "Combat 22: one Lieutenant dealt 247 damage". */
export const noteText = ({ combat, text }: RunNote): string =>
  combat === undefined ? text : `Combat ${combat}: ${text}`;

const workOf = ({ ms }: RunHead): number => ms.turns + ms.combats;
/** How many Turns were played: the last one of a Campaign that has ended is the one in which it did. */
const turnsOf = ({ ending, turn }: RunHead): number => ending?.turn ?? turn;

/** One of the values that the filter of a column offers. */
interface Choice {
  readonly text: string;
  /** Where it stands among the others; by its text where this is absent. */
  readonly at?: number;
}

export interface RecordedColumn {
  readonly key: string;
  readonly name: string;
  /** What a tooltip says of it; absent where its name says everything. */
  readonly help?: string;
  /** Its width in pixels until the user sets another; the last column also takes what the others leave. */
  readonly width: number;
  readonly text: (run: RecordedRun) => string;
  readonly tone?: (run: RecordedRun) => Tone | undefined;
  /** By what the lines are put in order, where that is not its text; such a column holds numbers or times. */
  readonly by?: (run: RecordedRun) => number | string;
  /** Under what its filter puts a run, where nearly every run has a text of its own, e.g. "101–150" for 143 Turns. */
  readonly choice?: (run: RecordedRun) => Choice;
  readonly isNumber?: true;
}

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
/** What the filter of Took offers: up to how long each goes, and its name. */
const TOOK: readonly (readonly [number, string])[] = [
  [5 * SECOND, 'Under 5 s'],
  [10 * SECOND, '5 to 10 s'],
  [30 * SECOND, '10 to 30 s'],
  [MINUTE, '30 s to 1 min'],
  [5 * MINUTE, '1 to 5 min'],
  [30 * MINUTE, '5 to 30 min'],
  [Infinity, 'Over 30 min'],
];

function tookChoice({ head }: RecordedRun): Choice {
  const at = TOOK.findIndex(([most]) => workOf(head) < most);
  return { text: TOOK[at]?.[1] ?? '', at };
}

/** So many Turns are one choice of the filter of Turns. */
const TURNS_TOGETHER = 50;

function turnsChoice({ head }: RecordedRun): Choice {
  const first = Math.floor((Math.max(1, turnsOf(head)) - 1) / TURNS_TOGETHER) * TURNS_TOGETHER + 1;
  return { text: `${groupDigits(first)}–${groupDigits(first + TURNS_TOGETHER - 1)}`, at: first };
}

/** The day, the newest first. */
function dayChoice({ head }: RecordedRun): Choice {
  const day = localDay(new Date(head.ended));
  return { text: day, at: -Date.parse(day) };
}

/** The launch, the newest first. */
const launchChoice = ({ head }: RecordedRun): Choice => ({
  text: shortRunId(head.launch),
  at: -Number(head.launch.split('-').slice(0, 2).join('')),
});

const ofPass =
  (text: (pass: PassOfRuns) => string) =>
  ({ launch }: RecordedRun): string =>
    launch?.pass === undefined ? '' : text(launch.pass);

export const RECORDED_COLUMNS: readonly RecordedColumn[] = [
  {
    key: 'run',
    name: 'Run',
    width: 84,
    text: ({ head }) => shortRunId(head.id),
    by: ({ head }) => `${head.launch} ${String(head.place).padStart(4, '0')}`,
    choice: launchChoice,
  },
  {
    key: 'ended',
    name: 'Ended',
    width: 122,
    text: ({ head }) => whenText(head.ended),
    by: ({ head }) => head.ended,
    choice: dayChoice,
  },
  {
    key: 'took',
    name: 'Took',
    help: 'How long the computer worked on the run, on its Turns and on its Tactical combats',
    width: 92,
    text: ({ head }) => durationText(workOf(head)),
    by: ({ head }) => workOf(head),
    choice: tookChoice,
    isNumber: true,
  },
  {
    key: 'turns',
    name: 'Turns',
    width: 88,
    text: ({ head }) => groupDigits(turnsOf(head)),
    by: ({ head }) => turnsOf(head),
    choice: turnsChoice,
    isNumber: true,
  },
  {
    key: 'ending',
    name: 'Ending',
    help: 'The Campaign ending, or the Turn to which the run was to be played',
    width: 110,
    text: ({ head }) => standingOf(head).text,
    tone: ({ head }) => standingOf(head).tone,
    choice: ({ head }) => ({ text: endOf(head) }),
  },
  {
    key: 'campaignMode',
    name: 'Campaign mode',
    help: 'Who played the Campaign: an Autopilot run, and by which Autopilot AI',
    width: 140,
    text: ({ head }) =>
      `Autopilot run, ${(AUTOPILOT_AIS.find(({ id }) => id === head.ai)?.name ?? head.ai).replace(' Autopilot AI', '')}`,
  },
  {
    key: 'combatMode',
    name: 'Combat mode',
    help: 'What decided the Missions',
    width: 254,
    text: ({ head }) => answerText(decidedAnswer(decidedBy(head), { variant: head.variant })),
  },
  {
    key: 'values',
    name: 'Values',
    help: 'The game as it is, i.e. the Baseline, or a Variant',
    width: 196,
    text: ({ head }) => head.variant?.name ?? 'Baseline',
  },
  { key: 'pass', name: 'Balance pass', width: 126, text: ofPass(passText) },
  {
    key: 'step',
    name: 'Step',
    help: 'The step of the Balance pass loop',
    width: 126,
    text: ofPass(stepText),
  },
  {
    key: 'part',
    name: 'Part',
    help: 'What was played in that step, and whether it was a small sample or the full one',
    width: 425,
    text: ofPass(({ part }) => part),
  },
  {
    key: 'why',
    name: 'Played for',
    help: 'What the runs were to show, as whoever launched them said',
    width: 430,
    text: ({ launch }) => launch?.why ?? '',
  },
  {
    key: 'notes',
    name: 'Notes',
    help: 'What a report says of this run',
    width: 300,
    text: ({ notes }) => notes.map(noteText).join(' '),
    choice: ({ notes }) =>
      notes.length > 0 ? { text: 'With notes', at: 0 } : { text: 'Without notes', at: 1 },
  },
];

/** All kept runs, each with its notes. */
export const recordedRuns = (
  launches: readonly { readonly head: LaunchHead | null; readonly runs: readonly RunHead[] }[],
): readonly RecordedRun[] =>
  launches.flatMap(({ head: launch, runs }) =>
    runs.map((head) => ({
      head,
      launch,
      notes: launch?.notes?.filter(({ place }) => place === head.place) ?? [],
    })),
  );

/** What the user looks for among the kept runs, and in which order they stand. */
export interface Looking {
  /** Words that all have to stand somewhere in a line. */
  readonly words: string;
  /**
   * By the key of a column, which of the choices of its filter a run may have: a run needs one of them in each column. A
   * column that is absent or has none lets every run through.
   */
  readonly chosen: Readonly<Record<string, readonly string[]>>;
  /** The column by which the lines are in order, and whether the largest comes first. */
  readonly by: string;
  readonly down: boolean;
}

export const LOOKING_FOR_ALL: Looking = { words: '', chosen: {}, by: 'ended', down: true };

/** What the filter of a column says of the runs that have nothing in it. */
const NOTHING = 'None';

function choiceIn(column: RecordedColumn, run: RecordedRun): Choice {
  const choice = column.choice?.(run) ?? { text: column.text(run) };
  return choice.text === '' ? { text: NOTHING, at: Infinity } : choice;
}

/** The columns whose filters are set, each with what was chosen in it. */
export const filtersOf = ({
  chosen,
}: Looking): readonly { readonly column: RecordedColumn; readonly chosen: readonly string[] }[] =>
  RECORDED_COLUMNS.map((column) => ({ column, chosen: chosen[column.key] ?? [] })).filter(
    (filter) => filter.chosen.length > 0,
  );

const valueIn = (column: RecordedColumn, run: RecordedRun): number | string =>
  column.by === undefined ? column.text(run) : column.by(run);

/** The runs that hold the words and pass every filter, in no order. */
function passing(runs: readonly RecordedRun[], looking: Looking): readonly RecordedRun[] {
  const wanted = looking.words
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word !== '');
  const filters = filtersOf(looking);
  return runs.filter(
    (run) =>
      filters.every(({ column, chosen }) => chosen.includes(choiceIn(column, run).text)) &&
      (wanted.length === 0 || holdsAll(run, wanted)),
  );
}

/**
 * What the filter of a column offers, and how many runs each choice would show. It offers only what the words and the
 * filters of the other columns leave, and whatever is chosen already, so that it can be taken back.
 */
export function choicesIn(
  column: RecordedColumn,
  runs: readonly RecordedRun[],
  looking: Looking,
): readonly { readonly text: string; readonly runs: number }[] {
  const chosen = looking.chosen[column.key] ?? [];
  const others = { ...looking, chosen: { ...looking.chosen, [column.key]: [] } };
  const left = passing(runs, others).map((run) => choiceIn(column, run));
  const counts = new Map<string, number>();
  for (const { text } of left) {
    counts.set(text, (counts.get(text) ?? 0) + 1);
  }
  const gone = runs
    .map((run) => choiceIn(column, run))
    .filter(({ text }) => chosen.includes(text) && !counts.has(text));
  return [...new Map([...left, ...gone].map((choice) => [choice.text, choice])).values()]
    .sort(({ text: a, at: first = 0 }, { text: b, at: second = 0 }) =>
      first === second ? a.localeCompare(b, undefined, { numeric: true }) : first - second,
    )
    .map(({ text }) => ({ text, runs: counts.get(text) ?? 0 }));
}

/** The runs that the user looks for, in their order. */
export function foundAmong(runs: readonly RecordedRun[], looking: Looking): readonly RecordedRun[] {
  const { by, down } = looking;
  const column = RECORDED_COLUMNS.find(({ key }) => key === by);
  const found = passing(runs, looking).map((run) => ({
    run,
    value: column === undefined ? '' : valueIn(column, run),
  }));
  return found
    .sort(({ value: a }, { value: b }) => {
      // A line with nothing in the column stands last, whichever way the others stand.
      if (a === '' || b === '') {
        return Number(a === '') - Number(b === '');
      }
      const order =
        typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b));
      return down ? -order : order;
    })
    .map(({ run }) => run);
}

function holdsAll(run: RecordedRun, wanted: readonly string[]): boolean {
  const { head, launch } = run;
  const text = [
    ...RECORDED_COLUMNS.map((column) => column.text(run)),
    head.seed,
    head.gameBuild,
    launch?.pass?.name,
  ]
    .join(' ')
    .toLowerCase();
  return wanted.every((word) => text.includes(word));
}
