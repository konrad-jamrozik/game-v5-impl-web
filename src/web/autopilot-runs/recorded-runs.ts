/**
 * ASIM, Recordings: every kept Autopilot run as a line of one table: when it was played and how long it took, how it ended,
 * by which Campaign mode and Combat mode, for which part of which Balance pass, and what was noted of it. Here it is said
 * which columns there are, and which lines are left once the user looks for something. Nothing here reads a browser.
 */
import { AUTOPILOT_AIS } from '../../ai/index.ts';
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
import { durationText, standingOf, type Tone } from './run-lines.ts';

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

interface RecordedColumn {
  readonly key: string;
  readonly name: string;
  /** What a tooltip says of it; absent where its name says everything. */
  readonly help?: string;
  /** Its width in pixels; absent for the one that takes what is left. */
  readonly width?: number;
  readonly text: (run: RecordedRun) => string;
  readonly tone?: (run: RecordedRun) => Tone | undefined;
  /** By what the lines are put in order, where that is not its text; such a column holds numbers or times. */
  readonly by?: (run: RecordedRun) => number | string;
  readonly isNumber?: true;
}

const ofPass =
  (text: (pass: PassOfRuns) => string) =>
  ({ launch }: RecordedRun): string =>
    launch?.pass === undefined ? '' : text(launch.pass);

export const RECORDED_COLUMNS: readonly RecordedColumn[] = [
  {
    key: 'run',
    name: 'Run',
    width: 92,
    text: ({ head }) => shortRunId(head.id),
    by: ({ head }) => `${head.launch} ${String(head.place).padStart(4, '0')}`,
  },
  {
    key: 'ended',
    name: 'Ended',
    width: 128,
    text: ({ head }) => whenText(head.ended),
    by: ({ head }) => head.ended,
  },
  {
    key: 'took',
    name: 'Took',
    help: 'How long the computer worked on the run, on its Turns and on its Tactical combats',
    width: 92,
    text: ({ head }) => durationText(workOf(head)),
    by: ({ head }) => workOf(head),
    isNumber: true,
  },
  {
    key: 'turns',
    name: 'Turns',
    width: 62,
    text: ({ head }) => groupDigits(turnsOf(head)),
    by: ({ head }) => turnsOf(head),
    isNumber: true,
  },
  {
    key: 'ending',
    name: 'Ending',
    help: 'The Campaign ending, or the Turn to which the run was to be played',
    width: 100,
    text: ({ head }) => standingOf(head).text,
    tone: ({ head }) => standingOf(head).tone,
  },
  {
    key: 'campaignMode',
    name: 'Campaign mode',
    help: 'Who played the Campaign: an Autopilot run, and by which Autopilot AI',
    width: 150,
    text: ({ head }) =>
      `Autopilot run, ${(AUTOPILOT_AIS.find(({ id }) => id === head.ai)?.name ?? head.ai).replace(' Autopilot AI', '')}`,
  },
  {
    key: 'combatMode',
    name: 'Combat mode',
    help: 'What decided the Missions',
    width: 262,
    text: ({ head }) => answerText(decidedAnswer(decidedBy(head), { variant: head.variant })),
  },
  {
    key: 'values',
    name: 'Values',
    help: 'The game as it is, i.e. the Baseline, or a Variant',
    width: 196,
    text: ({ head }) => head.variant?.name ?? 'Baseline',
  },
  { key: 'pass', name: 'Balance pass', width: 128, text: ofPass(passText) },
  {
    key: 'step',
    name: 'Step',
    help: 'The step of the Balance pass loop',
    width: 130,
    text: ofPass(stepText),
  },
  {
    key: 'part',
    name: 'Part',
    help: 'What was played in that step, and whether it was a small sample or the full one',
    width: 246,
    text: ofPass(({ part }) => part),
  },
  {
    key: 'why',
    name: 'Played for',
    help: 'What the runs were to show, as whoever launched them said',
    width: 230,
    text: ({ launch }) => launch?.why ?? '',
  },
  {
    key: 'notes',
    name: 'Notes',
    help: 'What a report says of this run',
    text: ({ notes }) => notes.map(noteText).join(' '),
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

/** The Balance passes of which runs are kept, the newest first. */
export function passesIn(runs: readonly RecordedRun[]): readonly PassOfRuns[] {
  const passes = new Map(
    runs.flatMap(({ launch }) => (launch?.pass === undefined ? [] : [[launch.pass.name, launch.pass]])),
  );
  return [...passes.values()].sort((a, b) => b.date.localeCompare(a.date));
}

/** What the user looks for among the kept runs, and in which order they stand. */
export interface Looking {
  /** Words that all have to stand somewhere in a line. */
  readonly words: string;
  /** The name of a Balance pass; null for all runs. */
  readonly pass: string | null;
  readonly onlyNoted: boolean;
  /** The column by which the lines are in order, and whether the largest comes first. */
  readonly by: string;
  readonly down: boolean;
}

export const LOOKING_FOR_ALL: Looking = { words: '', pass: null, onlyNoted: false, by: 'ended', down: true };

const valueIn = (column: RecordedColumn, run: RecordedRun): number | string =>
  column.by === undefined ? column.text(run) : column.by(run);

/** The runs that the user looks for, in their order. */
export function foundAmong(
  runs: readonly RecordedRun[],
  { words, pass, onlyNoted, by, down }: Looking,
): readonly RecordedRun[] {
  const wanted = words
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word !== '');
  const column = RECORDED_COLUMNS.find(({ key }) => key === by);
  const found = runs
    .filter(
      (run) =>
        (pass === null || run.launch?.pass?.name === pass) &&
        (!onlyNoted || run.notes.length > 0) &&
        (wanted.length === 0 || holdsAll(run, wanted)),
    )
    .map((run) => ({ run, value: column === undefined ? '' : valueIn(column, run) }));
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
