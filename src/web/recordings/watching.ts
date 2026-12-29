/**
 * TREC, Coming back to a fight: shows a Tactical recording on the Combat simulator. It shows at once as it was seen,
 * however long it takes to work out. Meanwhile the present Game build fights it again: where that goes the same way,
 * the screen goes on with it, since it also tells the Plans and the Jobs of each moment; where it goes otherwise, the
 * screen says so, and from when on, and still shows what was seen.
 *
 * Of some Tactical recordings, e.g. one that a link brings, only the Tactical setup seed and the Tactical inputs are
 * held, so nothing shows until it is fought again. It is played out a stretch at a time in one Worker, and what is played
 * out can be watched at once, by another Worker, so that the replay never waits for a stretch.
 */
import {
  decodeTacticalSetupSeed,
  fightAgain,
  type Result,
  type TacticalCombatState,
} from '../../engine/index.ts';
import { seenOfCombat } from '../autopilot-runs/combats-seen.ts';
import { fightContentOf } from '../tactical-combat/fight-content.ts';
import { TacticalRunner } from '../tactical-combat/tactical-runner.ts';
import { playedOut } from './play-out.ts';
import { inOrder, markOf, type TacticalRecording } from '../../simulators/recordings/recording.ts';
import { seenOfRecording } from './recordings.ts';
import { otherwiseFrom, type Seen } from '../../simulators/recordings/seen.ts';
import { tacticalSeen } from '../../simulators/runs/fighting.ts';
import { SeenRunner, inputsOfFight, statesSeen } from './states-seen.ts';
import { isAsRecorded } from './work-out.ts';

/** From when on the present Game build fights a Tactical combat otherwise: exactly then, or by then at the latest. */
interface Otherwise {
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
  /** The time up to which it is played out, while the rest still is and it does not show as it was seen; null else. */
  readonly playedTo: number | null;
}

export const NOT_WATCHED_YET: Watching = { shows: 'nothing', otherwise: null, refused: null, playedTo: null };

/** The states that a screen shows a Tactical recording by. */
export interface WatchedBy {
  /** What answers for its states; it belongs to the screen from then on. */
  readonly runner: TacticalRunner;
  readonly begun: TacticalCombatState;
  readonly end: TacticalCombatState;
  /** The state at the time that the screen shows. */
  readonly shown: TacticalCombatState;
  /** Whether it can be watched up to `end`, or only `shown` shows, while the moment asked for is not reached yet. */
  readonly watchable: boolean;
  /** Whether `end` is its end, or only as far as it is played out. */
  readonly whole: boolean;
}

export interface WatchingScreen {
  /** The number of the course under which the Worker keeps the states. */
  readonly course: number;
  readonly timeShown: () => number;
  readonly show: (by: WatchedBy) => void;
  /**
   * What shows is played out further, up to `end`, with everything else as it is, also a replay that runs; at its end,
   * with the Worker that played it out and keeps all of its states, which belongs to the screen from then on.
   */
  readonly grow: (end: TacticalCombatState, whole: TacticalRunner | null) => void;
  readonly tell: (watching: Watching) => void;
  /** Whether the screen shows something else by now. */
  readonly isLeft: () => boolean;
}

/** What was seen of a Tactical recording: with the run or the What-if whose Combat it is, or else beside it. */
async function seenKept({ id, combat, findings }: TacticalRecording): Promise<Seen | null> {
  const bytes = combat === undefined ? null : await seenOfCombat(combat);
  const seen = bytes === null ? null : await tacticalSeen(bytes);
  return seen ?? (findings === null ? null : await seenOfRecording(id));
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
  const { course, isLeft } = screen;
  const held = decodeTacticalSetupSeed(recording.setup);
  if (!held.ok) {
    screen.tell({ ...NOT_WATCHED_YET, refused: held.error.message });
    return;
  }
  const { tools, pieces } = fightContentOf(held.value.variant ?? null);
  const seen = await seenKept(recording);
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
      watchable: true,
      whole: true,
    });
    screen.tell({ ...NOT_WATCHED_YET, shows });
  }
  const begun = fightAgain(held.value, { until: 0, trace: true });
  if (!begun.ok) {
    screen.tell({ ...NOT_WATCHED_YET, shows, refused: begun.error.message });
    return;
  }
  const inputs = inputsOfFight(held.value);
  const runner = new TacticalRunner(tools);
  /** Whether `runner` belongs to the screen. */
  let isGiven = false;
  let isWatchable = false;
  const stateAt = async (time: number): Promise<TacticalCombatState | null> => {
    const played = await runner.playOn(begun.value, inputs, time, course);
    return played.ok ? played.value.state : null;
  };
  /** Shows what is played out up to `end`: from the moment asked for on, once that is reached. */
  const showUpTo = async (end: TacticalCombatState, watcher: TacticalRunner): Promise<void> => {
    const playedTo = end.time;
    if (isWatchable) {
      screen.grow(end, null);
      screen.tell({ ...NOT_WATCHED_YET, shows: 'fought', playedTo });
      return;
    }
    const moment = Math.min(screen.timeShown(), recording.time);
    const shown = moment > end.time ? null : await stateAt(moment);
    if (isLeft()) {
      return;
    }
    isWatchable = shown !== null;
    screen.tell({ ...NOT_WATCHED_YET, shows: isWatchable ? 'fought' : 'nothing', playedTo });
    if (shown !== null) {
      screen.show({ runner: watcher, begun: begun.value, end, shown, watchable: true, whole: false });
    }
  };
  let watcher: TacticalRunner | null = null;
  if (states === null) {
    const start = begun.value;
    watcher = new TacticalRunner(tools);
    screen.tell({ ...NOT_WATCHED_YET, playedTo: 0 });
    screen.show({
      runner: watcher,
      begun: start,
      end: start,
      shown: start,
      watchable: false,
      whole: false,
    });
  }
  try {
    const end = await playedOut(
      runner,
      { begun: begun.value, inputs, time: recording.time, course },
      isLeft,
      async (reached) => {
        if (watcher !== null) {
          await showUpTo(reached, watcher);
        }
      },
    );
    const otherwise = end === null ? null : await partedAt(recording, seen, end, stateAt);
    if (isLeft()) {
      return;
    }
    const showsNow = isWatchable ? 'fought' : shows;
    if (end === null) {
      screen.tell({
        shows: showsNow,
        otherwise: null,
        refused: 'It does not allow one of the Tactical inputs that were made.',
        playedTo: null,
      });
      return;
    }
    if (states !== null && otherwise !== null) {
      screen.tell({ shows, otherwise, refused: null, playedTo: null });
      return;
    }
    if (isWatchable) {
      isGiven = true;
      screen.tell({ shows: 'fought', otherwise, refused: null, playedTo: null });
      screen.grow(end, runner);
      return;
    }
    const shown = await stateAt(Math.min(screen.timeShown(), end.time));
    if (!isLeft() && shown !== null) {
      isGiven = true;
      screen.tell({ shows: 'fought', otherwise, refused: null, playedTo: null });
      screen.show({ runner, begun: begun.value, end, shown, watchable: true, whole: true });
    }
  } finally {
    if (!isGiven) {
      runner.close();
    }
  }
}

/**
 * The state of a Tactical recording at a time: as it was seen where that is kept, else as the present Game build fights
 * it. It is refused where the present Game build cannot start its Tactical combat.
 */
export async function momentOf(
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
  const { tools, pieces } = fightContentOf(held.value.variant ?? null);
  const seen = await seenKept(recording);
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
