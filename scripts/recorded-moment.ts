/**
 * TREC: gets the states of a Tactical recording round one moment, for the commands that tell of it. The code of this
 * checkout fights the Tactical combat again; where that goes otherwise than it was recorded, the states are those that
 * were seen, so that a moment is always told as whoever set a Flag saw it.
 */
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import {
  SIDES,
  TIME_UNIT,
  decodeTacticalSetupSeed,
  fightAgain,
  type Engine,
  type Side,
  type TacticalCombatState,
  type TacticalSetupSeed,
} from '../src/engine/index.ts';
import { buildInfo, gameBuildId } from '../src/engine/game-build.ts';
import { playedOn } from '../src/web/tactical-combat/tactical-runner.ts';
import type { Findings, TacticalRecording } from '../src/simulators/recordings/recording.ts';
import {
  SEEN_EVERY,
  SeenReader,
  otherwiseFrom,
  seenOf,
  unpacked,
} from '../src/simulators/recordings/seen.ts';
import { inputsOfFight, statesSeen } from '../src/web/recordings/states-seen.ts';
import { workedOut } from '../src/web/recordings/work-out.ts';
import { answered, type Arena } from '../src/web/tactics/test-fights.ts';
import type { NamedMoment } from './recordings-folder.ts';

const root = resolve(import.meta.dirname, '..');
const git = (...args: string[]): string =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 }).trim();

/** The Game build that this checkout makes, and whether its code differs from the commit that names it. */
export function buildHere(): { readonly name: string; readonly changed: boolean } {
  const dates = git('log', '--format=%cI', 'HEAD').split('\n');
  return {
    name: gameBuildId(buildInfo(git('rev-parse', 'HEAD'), dates)),
    changed: git('status', '--porcelain', '--', 'src', 'content') !== '',
  };
}

/** What is told of a moment of a Tactical recording. */
export interface ToldMoment {
  readonly held: TacticalSetupSeed;
  readonly state: TacticalCombatState;
  /** Whether that state is as it was seen, i.e. without the ways of the Combatants and what they made in the last Phase. */
  readonly asSeen: boolean;
  /** From when on it is told what happened, and the states from then or shortly before to some time after the moment. */
  readonly from: number;
  readonly course: readonly TacticalCombatState[];
  /** What the game found in the whole Tactical combat, or, where it has not looked yet, up to the end of the course. */
  readonly findings: Findings | null;
  /** The time up to which the code here fought it again, and from when on that goes otherwise; null where it does not. */
  readonly fought: number;
  readonly otherwise: { readonly time: number; readonly exactly: boolean } | null;
  /** Why the code here cannot fight it again; null where it can. */
  readonly refused: string | null;
}

/** So many Ticks before a moment of a Simultaneous Tactical combat its course starts, where nobody says otherwise. */
const BEFORE = 30 * TIME_UNIT;
/** No course starts longer before its moment than this; the last Phases of both sides never last as long. */
const LONGEST_BEFORE = 300 * TIME_UNIT;

/**
 * When the last Phase of a side started, by the Tactical log at a time; 0 where there was none, and null in a Simultaneous
 * Tactical combat, which has no Phases. What a Combatant does in a Phase was mostly settled as it started.
 */
export function lastPhaseOf({ log, time, turn }: TacticalCombatState, side: Side): number | null {
  const own = log.filter((entry) => entry.kind === 'phase' && entry.side === side && entry.time <= time);
  return turn === null ? null : (own.at(-1)?.time ?? 0);
}

/**
 * What is told of a moment, with its course from `before` Ticks before it to `after` Ticks after it. Where `before` is
 * null, the course of a Turn-based Tactical combat starts with the last Phase of the side whose Phase is not under way.
 */
export async function toldMoment(
  { tools, pieces }: Pick<Arena, 'tools' | 'pieces'>,
  { recording, seen: bytes, time }: Pick<NamedMoment, 'recording' | 'seen' | 'time'>,
  { before, after }: { readonly before: number | null; readonly after: number },
): Promise<ToldMoment> {
  const held = answered(decodeTacticalSetupSeed(recording.setup));
  const seen = bytes === null ? null : seenOf(await unpacked(bytes));
  const [earliest, to] = [
    Math.max(0, time - (before ?? LONGEST_BEFORE)),
    Math.min(recording.time, time + after),
  ];
  // What was seen is kept every so many Ticks, so both are compared at such a time.
  const until = Math.min(recording.time, Math.ceil(to / SEEN_EVERY) * SEEN_EVERY);
  const flags = recording.flags.filter((flag) => flag.time <= until);
  const times = [...new Set([time, ...flags.map((flag) => flag.time)])];
  const fought: TacticalCombatState[] = [];
  const worked = workedOut(recording.setup, until, times, (state) => {
    const isMoment = state.time === time || state.time === to || state.time % SEEN_EVERY === 0;
    if (isMoment && state.time > earliest - SEEN_EVERY && state.time <= to) {
      fought.push(state);
    }
  });
  const end = worked.ok ? worked.value.state : null;
  const parted = seen === null || end === null ? null : otherwiseFrom(new SeenReader(seen).at(until), end);
  const marked = flags.find(
    ({ time: at, mark }) => worked.ok && worked.value.marks[times.indexOf(at)] !== mark,
  );
  const otherwise =
    parted !== null
      ? { time: parted, exactly: true }
      : marked !== undefined
        ? { time: marked.time, exactly: false }
        : null;
  const refused = worked.ok ? null : worked.error.message;
  const isAsRecorded = refused === null && otherwise === null;
  const states = isAsRecorded || seen === null ? null : statesSeen(tools, pieces, held, seen, recording.time);
  if (states === null && fought.length === 0) {
    throw new Error(
      `The code here cannot fight it again (${refused ?? 'it ends before this moment'}), and the file does not hold ` +
        `what was seen. Check out the commit that ends the name of its Game build, ${recording.gameBuild}.`,
    );
  }
  const own = fought.find((state) => state.time === time) ?? null;
  // Up to where it goes otherwise, the state of the code here is the same and tells more.
  const isSame = own !== null && (isAsRecorded || states === null || time < (otherwise?.time ?? 0));
  const state = isSame || states === null ? (own ?? (fought.at(-1) as TacticalCombatState)) : states(time);
  const phases = SIDES.map((side) => lastPhaseOf(state, side)).filter((at) => at !== null);
  const from = Math.max(
    earliest,
    before !== null ? 0 : phases.length > 0 ? Math.min(...phases) : time - BEFORE,
  );
  const course: TacticalCombatState[] = [];
  for (let at = from; states !== null && at <= to; at = Math.min(at + SEEN_EVERY, at === to ? to + 1 : to)) {
    course.push(states(at));
  }
  return {
    held,
    state,
    asSeen: !isSame,
    from,
    course: states === null ? fought.slice(fought.findLastIndex((each) => each.time <= from)) : course,
    findings: recording.findings ?? (worked.ok ? worked.value.findings : null),
    fought: end?.time ?? 0,
    otherwise,
    refused,
  };
}

/** The Tactical combat of a Tactical recording right after Begin, and what lets one Tick of it pass. */
export function fightOfRecording(
  tools: Engine['session']['combatSimulator'],
  { setup }: Pick<TacticalRecording, 'setup'>,
): {
  readonly begun: TacticalCombatState;
  readonly next: (state: TacticalCombatState) => TacticalCombatState;
} {
  const held = answered(decodeTacticalSetupSeed(setup));
  const inputs = inputsOfFight(held);
  return {
    begun: answered(fightAgain(held, { until: 0, trace: true })),
    next: (state) => {
      const next = playedOn(tools, inputs, state, state.time + 1);
      if (next === null || next.time === state.time) {
        throw new Error(
          next === null
            ? 'The code here does not allow one of the Tactical inputs that were made.'
            : 'A side that is played by hand waits for its Tactical orders here.',
        );
      }
      return next;
    },
  };
}
