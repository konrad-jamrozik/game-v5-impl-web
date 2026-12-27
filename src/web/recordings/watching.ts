/**
 * TREC, Coming back to a fight: shows a Tactical recording on the Combat simulator V2. It shows at once as it was seen,
 * however long it takes to work out. Meanwhile the present Game build fights it again: where that goes the same way,
 * the screen goes on with it, since it also tells the Plans and the Jobs of each moment; where it goes otherwise, the
 * screen says so, and from when on, and still shows what was seen.
 */
import {
  decodeTacticalSetupSeed,
  fightAgain,
  type Engine,
  type PieceCatalog,
  type Result,
  type TacticalCombatState,
} from '../../engine/index.ts';
import { TacticalRunner } from '../combat-v2/tactical-runner.ts';
import { inOrder, markOf, type TacticalRecording } from './recording.ts';
import { seenOfRecording } from './recordings.ts';
import { otherwiseFrom, type Seen } from './seen.ts';
import { SeenRunner, inputsOfFight, statesSeen } from './states-seen.ts';
import { isAsRecorded } from './work-out.ts';

/** From when on the present Game build fights a Tactical combat otherwise: exactly then, or by then at the latest. */
export interface Otherwise {
  readonly time: number;
  readonly exactly: boolean;
}

/** How a Tactical recording is watched. */
export interface Watching {
  /** Nothing of it yet, as it was seen, or as the present Game build fights it. */
  readonly shows: 'nothing' | 'seen' | 'fought';
  readonly otherwise: Otherwise | null;
  /** Why the present Game build cannot fight it; null where it can, or where that is not known yet. */
  readonly refused: string | null;
}

export const NOT_WATCHED_YET: Watching = { shows: 'nothing', otherwise: null, refused: null };

/** The states that a screen shows a Tactical recording by. */
export interface WatchedBy {
  /** What answers for its states; it belongs to the screen from then on. */
  readonly runner: TacticalRunner;
  readonly begun: TacticalCombatState;
  readonly end: TacticalCombatState;
  /** The state at the time that the screen shows. */
  readonly shown: TacticalCombatState;
  /** Whether the whole of it can be watched, or only `shown` shows, while the rest is still played out. */
  readonly whole: boolean;
}

export interface WatchingScreen {
  readonly tools: Engine['session']['combatSimulator'];
  readonly pieces: PieceCatalog;
  /** The number of the course under which the Worker keeps the states. */
  readonly course: number;
  readonly timeShown: () => number;
  readonly show: (by: WatchedBy) => void;
  readonly tell: (watching: Watching) => void;
  /** Whether the screen shows something else by now. */
  readonly isLeft: () => boolean;
}

/** Where the present Game build, which took the Tactical combat to `end`, first goes otherwise than it was recorded. */
async function partedAt(
  recording: TacticalRecording,
  seen: Seen | null,
  end: TacticalCombatState,
  stateAt: (time: number) => Promise<TacticalCombatState | null>,
): Promise<Otherwise | null> {
  const from = seen === null ? null : otherwiseFrom(seen, end);
  if (from !== null) {
    return { time: from, exactly: true };
  }
  for (const { time, mark } of inOrder(recording.flags)) {
    const state = await stateAt(time);
    if (state === null || state.time !== time || markOf(state) !== mark) {
      return { time, exactly: false };
    }
  }
  const { time, outcome } = end;
  return isAsRecorded({ ...recording, flags: [] }, { time, outcome, marks: [markOf(end)] })
    ? null
    : { time: Math.min(time, recording.time), exactly: false };
}

/** Shows a Tactical recording on a screen, which goes on as long as the screen shows it. */
export async function watchRecording(recording: TacticalRecording, screen: WatchingScreen): Promise<void> {
  const { tools, pieces, course, isLeft } = screen;
  const held = decodeTacticalSetupSeed(recording.setup);
  if (!held.ok) {
    screen.tell({ ...NOT_WATCHED_YET, refused: held.error.message });
    return;
  }
  const seen = recording.findings === null ? null : await seenOfRecording(recording.id);
  if (isLeft()) {
    return;
  }
  const states = seen === null ? null : statesSeen(tools, pieces, held.value, seen, recording.time);
  const shows = states === null ? 'nothing' : 'seen';
  if (states !== null) {
    const runner = new SeenRunner(tools, states);
    screen.show({
      runner,
      begun: states(0),
      end: states(recording.time),
      shown: states(screen.timeShown()),
      whole: true,
    });
    screen.tell({ ...NOT_WATCHED_YET, shows });
  }
  const begun = fightAgain(held.value, { until: 0, trace: true });
  if (!begun.ok) {
    screen.tell({ shows, otherwise: null, refused: begun.error.message });
    return;
  }
  const inputs = inputsOfFight(held.value);
  const runner = new TacticalRunner(tools);
  let isShown = states === null;
  if (isShown) {
    const start = begun.value;
    screen.show({ runner, begun: start, end: start, shown: start, whole: false });
  }
  try {
    const stateAt = async (time: number): Promise<TacticalCombatState | null> => {
      const played = await runner.playOn(begun.value, inputs, time, course);
      return played.ok ? played.value.state : null;
    };
    if (states === null) {
      // E.g. of a link: the moment asked for shows as soon as it is reached, and the rest is played out behind it.
      const moment = Math.min(screen.timeShown(), recording.time);
      const reached = await waitedFor(stateAt(moment), isLeft);
      if (reached !== null && !isLeft()) {
        screen.show({ runner, begun: begun.value, end: reached, shown: reached, whole: false });
      }
    }
    const end = await waitedFor(stateAt(recording.time), isLeft);
    const otherwise = end === null ? null : await partedAt(recording, seen, end, stateAt);
    if (isLeft()) {
      return;
    }
    if (end === null) {
      screen.tell({
        shows,
        otherwise: null,
        refused: 'It does not allow one of the Tactical inputs that were made.',
      });
      return;
    }
    if (states !== null && otherwise !== null) {
      screen.tell({ shows, otherwise, refused: null });
      return;
    }
    const shown = await stateAt(Math.min(screen.timeShown(), end.time));
    if (!isLeft() && shown !== null) {
      isShown = true;
      screen.show({ runner, begun: begun.value, end, shown, whole: true });
      screen.tell({ shows: 'fought', otherwise, refused: null });
    }
  } finally {
    if (!isShown) {
      runner.close();
    }
  }
}

/**
 * The state of a Tactical recording at a time: as it was seen where the browser keeps that, else as the present Game build
 * fights it. It is refused where the present Game build cannot start its Tactical combat.
 */
export async function momentOf(
  { tools, pieces }: Pick<WatchingScreen, 'tools' | 'pieces'>,
  recording: TacticalRecording,
  time: number,
): Promise<Result<TacticalCombatState>> {
  const held = decodeTacticalSetupSeed(recording.setup);
  if (!held.ok) {
    return held;
  }
  const begun = fightAgain(held.value, { until: 0, trace: true });
  if (!begun.ok) {
    return begun;
  }
  const seen = recording.findings === null ? null : await seenOfRecording(recording.id);
  const states = seen === null ? null : statesSeen(tools, pieces, held.value, seen, recording.time);
  if (states !== null) {
    return { ...begun, value: states(time) };
  }
  const runner = new TacticalRunner(tools);
  try {
    const played = await runner.playOn(begun.value, inputsOfFight(held.value), time, 1);
    return played.ok ? { ...begun, value: played.value.state } : played;
  } finally {
    runner.close();
  }
}

/** How often it is looked whether the screen still waits for an answer, in milliseconds. */
const LOOKS_EVERY = 250;

/** What a promise gives, or null as soon as nobody waits for it any more, so that its Worker can be ended. */
function waitedFor<T>(answer: Promise<T | null>, isLeft: () => boolean): Promise<T | null> {
  return new Promise((resolve) => {
    const looks = setInterval(() => {
      if (isLeft()) {
        clearInterval(looks);
        resolve(null);
      }
    }, LOOKS_EVERY);
    void answer.then((value) => {
      clearInterval(looks);
      resolve(value);
    });
  });
}
