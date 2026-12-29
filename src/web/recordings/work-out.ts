/**
 * TREC, What is recorded: fights the Tactical combat of a Tactical recording again and writes down what the list tells
 * of it and what is needed to watch it later. The fight under way pays nothing for it: the game does this once nobody
 * waits for a fight, in a Web Worker of its own (`recorder-worker.ts`), and `npm run ai:flag` does it too.
 */
import {
  createTacticalTools,
  decodeTacticalSetupSeed,
  fightAgain,
  recordTacticalFight,
  type FightRecord,
  type Result,
  type Side,
  type TacticalCombatState,
} from '../../engine/index.ts';
import { playedOn } from '../tactical-combat/tactical-runner.ts';
import { markOf, type Findings, type TacticalRecording } from '../../simulators/recordings/recording.ts';
import { SeenWriter } from '../../simulators/recordings/seen.ts';

/** What came of fighting a Tactical combat again up to a time. */
interface WorkedOut {
  readonly findings: Findings;
  /** The JSON of what was seen of it; see `seenOf`. */
  readonly seen: string;
  readonly state: TacticalCombatState;
  /** How everybody stood at the times asked for, in their order; see `markOf`. */
  readonly marks: readonly string[];
}

const SIDES_OF_ALL: readonly Side[] = ['agents', 'enemies'];

/** The findings from the record of a fight; the sides in `byHand` were played by hand, so their Nonsense is not told. */
const findingsFrom = (
  { rounds, won, combatants, nonsense }: FightRecord,
  byHand: ReadonlySet<Side>,
): Findings => {
  const nameOf = (by: string | null): string | null => combatants.find(({ id }) => id === by)?.name ?? null;
  return {
    rounds,
    won,
    nonsense: nonsense.filter(({ side }) => !byHand.has(side)),
    fell: combatants
      .flatMap(({ id, name, side, out }) =>
        out === null ? [] : [{ id, name, side, ...out, by: nameOf(out.by) }],
      )
      .sort((a, b) => a.time - b.time),
  };
};

/** What stops the recorder of a fight in which the rules refuse a Tactical input that the Tactical setup seed holds. */
const refusal = (message: string): Extract<Result<never>, { readonly ok: false }> => ({
  ok: false,
  error: { code: 'rejected', message, reason: null },
});

/**
 * Fights the Tactical combat of the Tactical setup seed `setup` again by the rules of the present Game build up to the
 * time `until`, or to its end where that comes sooner. `times` are those whose marks are asked for, and `each` is given
 * the states on the way, at least one for every `SEEN_EVERY` Ticks.
 */
export function workedOut(
  setup: string,
  until: number,
  times: readonly number[] = [],
  each: (state: TacticalCombatState) => void = () => undefined,
): Result<WorkedOut> {
  const held = decodeTacticalSetupSeed(setup);
  if (!held.ok) {
    return held;
  }
  const begun = fightAgain(held.value, { until: 0, trace: true });
  if (!begun.ok) {
    return begun;
  }
  const inputs = held.value.inputs.filter(({ input }) => input.kind !== 'place' && input.kind !== 'begin');
  const tools = createTacticalTools();
  const writer = new SeenWriter();
  const marks = new Map<number, string>();
  const byHand = new Set<Side>();
  const take = (state: TacticalCombatState): void => {
    writer.add(state);
    each(state);
    if (times.includes(state.time)) {
      marks.set(state.time, markOf(state));
    }
    for (const side of SIDES_OF_ALL) {
      if (!state.aiOn[side]) {
        byHand.add(side);
      }
    }
  };
  take(begun.value);
  const advanceTacticalCombat = (from: TacticalCombatState, ticks: number): Result<TacticalCombatState> => {
    const target = from.time + ticks;
    let state = from;
    while (state.stage === 'fight' && state.time < target) {
      const { time } = state;
      const stop = Math.min(target, ...times.filter((each) => each > time));
      const next = playedOn(tools, inputs, state, stop);
      if (next === null) {
        return refusal('The present Game build does not allow one of the Tactical inputs that were made.');
      }
      if (next.time === time) {
        break;
      }
      state = next;
      take(state);
    }
    return { ok: true, value: state, autosaveFailures: [] };
  };
  // A side whose Combatants were all told to hold their Tiles is not expected to go anywhere.
  const still = SIDES_OF_ALL.filter((side) =>
    begun.value.combatants.every(
      (combatant) => combatant.side !== side || combatant.stanceChoice === 'holdPosition',
    ),
  );
  const played = recordTacticalFight({ advanceTacticalCombat }, begun.value, {
    rounds: Infinity,
    still,
    until,
  });
  if (!played.ok) {
    return played;
  }
  const { record, state } = played.value;
  return {
    ok: true,
    autosaveFailures: [],
    value: {
      findings: findingsFrom(record, byHand),
      seen: writer.text() ?? '',
      state,
      marks: times.map((time) => marks.get(time) ?? ''),
    },
  };
}

/**
 * Whether the present Game build fights the Tactical combat of a Tactical recording as it was recorded, by the marks that
 * `workedOut` gives for the times of `timesOf`. A mark that the Tactical recording does not hold decides nothing.
 */
export const isAsRecorded = (
  recording: TacticalRecording,
  { time, outcome, marks }: Pick<TacticalRecording, 'time' | 'outcome'> & Pick<WorkedOut, 'marks'>,
): boolean =>
  time === recording.time &&
  outcome === recording.outcome &&
  marksOf(recording).every((mark, place) => mark === '' || mark === marks[place]);

/** The times of the marks that a Tactical recording holds: those of its Flags, and the time up to which it was fought. */
export const timesOf = ({ flags, time }: TacticalRecording): readonly number[] => [
  ...flags.map((flag) => flag.time),
  time,
];

const marksOf = ({ flags, mark }: TacticalRecording): readonly string[] => [
  ...flags.map((flag) => flag.mark),
  mark,
];
