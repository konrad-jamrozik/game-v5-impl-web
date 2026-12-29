/**
 * TREC, What is recorded: makes the Tactical recording of the Tactical combat that a screen shows. It is given the
 * Tactical combat as it stands at every frame, and writes down only what it is fought again from and how far it has
 * come, so that the fight pays nothing for it: once at Begin, then at each new Tactical input, every few seconds, and
 * at the end.
 */
import {
  encodeTacticalSetupSeed,
  tacticalSetupSeedOf,
  type TacticalCombatState,
  type TacticalSetupSeed,
} from '../../engine/index.ts';
import {
  RECORDING_FORMAT,
  inOrder,
  markOf,
  recordingId,
  toldBySetup,
  type Flag,
  type TacticalRecording,
} from '../../simulators/recordings/recording.ts';
import { keepRecording, recordingOfSetup, recordingWith, tellFailure } from './recordings.ts';

/** Every so many milliseconds it is written down how far the Tactical combat has come. */
const KEPT_EVERY = 10_000;

/** What of a Tactical recording the screen knows and the Tactical combat does not say. */
export type RecordedAbout = Pick<TacticalRecording, 'screen' | 'ground'>;

/** A Tactical combat as a screen shows it. */
export interface FightShown {
  /** The number of its course, as the screen counts them: another begins at Begin and whenever it is started again. */
  readonly course: number;
  readonly combat: TacticalCombatState;
  /** Whether it is fought no more, also where it has not ended by itself. */
  readonly over: boolean;
  /** Whether it is recorded by itself; else only once it has a Flag. */
  readonly byItself: boolean;
}

/** The Tactical combat that is followed. */
interface Followed {
  shown: FightShown;
  readonly begun: string;
  /** Its Tactical setup seed without the Tactical inputs made in the fight, and the text of the one with them. */
  readonly setup: TacticalSetupSeed;
  text: string;
  /** The Tactical recording it is kept in, null before it goes on from Begin, and when that was done last. */
  id: string | null;
  keptAt: number;
  /** How many Tactical inputs it was kept with, and whether it was over. */
  inputs: number;
  over: boolean;
  /** Whether the Tactical recording was there already, since the same Tactical combat was fought before. */
  foughtBefore: boolean;
  /** When each Flag was set that was set in this course. */
  readonly flags: Set<string>;
}

export class FightRecorder {
  private readonly about: () => RecordedAbout;
  private now: Followed | null = null;

  constructor(about: () => RecordedAbout) {
    this.about = about;
  }

  /** The identifier of the Tactical recording of the Tactical combat that is followed; null before there is one. */
  get id(): string | null {
    return this.now?.id ?? null;
  }

  /** Takes in how the Tactical combat on the screen stands, or that there is none, which ends the one before. */
  follow(shown: FightShown | null): void {
    if (this.now !== null && this.now.shown.course !== shown?.course) {
      this.end();
    }
    if (shown === null) {
      return;
    }
    const now = (this.now ??= this.started(shown));
    if (now === null) {
      return;
    }
    now.shown = shown;
    const due =
      now.id === null ||
      now.inputs !== shown.combat.inputs.length ||
      now.over !== shown.over ||
      (!shown.over && performance.now() - now.keptAt >= KEPT_EVERY);
    if (due && shown.combat.time > 0 && (shown.byItself || now.id !== null)) {
      this.keep(now);
    }
  }

  /** The Tactical combat is fought no more: how far it came is written down. */
  end(): void {
    const { now } = this;
    this.now = null;
    if (now !== null && now.id !== null) {
      this.keep(now, true);
    }
  }

  /** The Tactical recording of the Tactical combat as it stands now; null where none is followed. */
  upToDate(): TacticalRecording | null {
    return this.now === null ? null : this.keep(this.now);
  }

  /** TREC, Flags: sets a Flag at the time of the state that shows; see `flagged`. */
  flag(shown: TacticalCombatState, saw: FlagSaw): void {
    const { now } = this;
    const recording = this.upToDate();
    const flag = recording === null ? null : flagged(recording, shown, saw);
    if (now !== null && flag !== null) {
      now.flags.add(flag);
    }
  }

  private started(shown: FightShown): Followed | null {
    const { combat } = shown;
    const made = tacticalSetupSeedOf(combat);
    tellFailure('fight', made.ok ? null : `The fight could not be recorded: ${made.error.message}`);
    if (!made.ok) {
      return null;
    }
    const { inputs } = made.value;
    const text = encodeTacticalSetupSeed(made.value);
    // One that is not recorded by itself has a Tactical recording already where it was given a Flag before.
    const known = shown.byItself ? null : recordingOfSetup(text);
    return {
      shown,
      begun: new Date().toISOString(),
      setup: { ...made.value, inputs: inputs.slice(0, inputs.length - combat.inputs.length) },
      text,
      id: known?.id ?? null,
      keptAt: performance.now(),
      inputs: combat.inputs.length,
      over: shown.over,
      foughtBefore: known !== null,
      flags: new Set(),
    };
  }

  /** Writes the Tactical combat down as it stands, in the Tactical recording that it is kept in. */
  private keep(now: Followed, over = now.shown.over): TacticalRecording {
    const { begun, foughtBefore } = now;
    const { combat } = now.shown;
    const held = { ...now.setup, inputs: [...now.setup.inputs, ...combat.inputs] };
    if (now.inputs !== combat.inputs.length) {
      now.text = encodeTacticalSetupSeed(held);
    }
    const setup = now.text;
    const before = recordingWith(now.id);
    let recording = before?.setup === setup ? before : null;
    if (recording === null) {
      // The same Tactical combat fought once more is the same Tactical recording, so that no list names it twice.
      const same = recordingOfSetup(setup);
      now.foughtBefore = same !== null;
      recording =
        same !== null
          ? { ...same, begun }
          : {
              format: RECORDING_FORMAT,
              // Another Tactical input makes it another Tactical combat than one that was fought before.
              id: before === null || foughtBefore ? recordingId(new Date(), Math.random()) : before.id,
              begun,
              ...this.about(),
              setup,
              ...toldBySetup(held),
              time: 0,
              mark: '',
              outcome: null,
              flags: before?.flags.filter(({ set }) => now.flags.has(set)) ?? [],
              findings: null,
              otherwise: null,
            };
    }
    if (!now.foughtBefore || combat.time > recording.time) {
      const { time, outcome } = combat;
      recording =
        time === recording.time && outcome === recording.outcome
          ? recording
          : { ...recording, time, outcome, mark: markOf(combat), findings: null, otherwise: null };
    }
    now.id = recording.id;
    now.keptAt = performance.now();
    now.inputs = combat.inputs.length;
    now.over = over;
    keepRecording(recording, !over);
    return recording;
  }
}

/** What a Flag keeps of what the Game designer saw: who was selected, and where the camera stood. */
export type FlagSaw = Pick<Flag, 'selected' | 'camera'>;

/**
 * TREC, Flags: sets a Flag in a Tactical recording at the time of the state that shows, and gives when it was set; null
 * where there is one at that time already.
 */
export function flagged(
  recording: TacticalRecording,
  shown: TacticalCombatState,
  { selected, camera }: FlagSaw,
): string | null {
  if (recording.flags.some(({ time }) => time === shown.time)) {
    return null;
  }
  const flag: Flag = {
    set: new Date().toISOString(),
    time: shown.time,
    note: '',
    selected: [...selected],
    camera,
    mark: markOf(shown),
  };
  keepRecording({ ...recording, flags: inOrder([...recording.flags, flag]) });
  return flag.set;
}
