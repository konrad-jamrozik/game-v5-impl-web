/**
 * ASIM, Keeping: fights one Combat of a run or of a What-if to its end, and keeps what was seen of it. So the Combat can
 * be watched as it went also in a later Game build that fights it otherwise. The Web Workers of the game and the threads
 * of the commands all fight with this. Nothing here reads a browser.
 */
import {
  decodeTacticalSetupSeed,
  fightAgain,
  fightQuickCombat,
  fightTacticalCombat,
  type QuickCombatReport,
  type Result,
  type TacticalCombatResult,
  type TacticalCombatState,
} from '../../engine/index.ts';
import { SEEN_EVERY, SeenWriter, packed, seenOf, unpacked, type Seen } from '../recordings/seen.ts';
import type { CombatKind } from './run.ts';

export interface CombatRequest {
  readonly setupSeed: string;
  readonly kind: CombatKind;
}

export interface CombatFought {
  readonly result: TacticalCombatResult;
  /** What was seen of it, compressed; `tacticalSeen` and `quickSeen` read it. */
  readonly seen: Uint8Array<ArrayBuffer>;
  /** How long it took, in milliseconds. */
  readonly ms: number;
}

function value<T>(result: Result<T>): T {
  if (!result.ok) {
    throw new Error(result.error.message);
  }
  return result.value;
}

/* Tactical combats */

/** A state that stands only for a call, to be kept: with a copy of all that the engine changes in place. */
const held = (state: TacticalCombatState): TacticalCombatState => ({
  ...state,
  openDoors: [...state.openDoors],
  underWay: [...state.underWay],
  aiOn: { ...state.aiOn },
});

/** `each` is handed the states after each Tick, as they stand only for the call. */
async function foughtTactically(
  setupSeed: string,
  each: (state: TacticalCombatState) => void,
): Promise<Omit<CombatFought, 'ms'>> {
  const writer = new SeenWriter();
  const start = value(fightAgain(value(decodeTacticalSetupSeed(setupSeed)), { until: 0, trace: true }));
  writer.add(start);
  let last = start;
  const fought = fightTacticalCombat(
    setupSeed,
    (state) => {
      last = state;
      if (state.time % SEEN_EVERY === 0) {
        writer.add(held(state));
      }
      each(state);
    },
    { trace: true },
  );
  const result = value(fought);
  writer.add(held(last));
  return { result, seen: await packed(writer.text() ?? '') };
}

/** What was seen of a Tactical combat; null where it is damaged, or where this Game build cannot read it. */
export async function tacticalSeen(seen: Uint8Array<ArrayBuffer>): Promise<Seen | null> {
  try {
    return seenOf(await unpacked(seen));
  } catch {
    return null;
  }
}

/* Quick combats */

/** Changed whenever the Quick combat replay could not show what an earlier Game build wrote. */
const QUICK_FORMAT = 1;

/** Fights a Quick combat, and tells all of it. */
export const foughtQuickly = (setupSeed: string): QuickCombatReport => value(fightQuickCombat(setupSeed));

/** All of a Quick combat as it is kept. */
export const quickPacked = (report: QuickCombatReport): Promise<Uint8Array<ArrayBuffer>> =>
  packed(JSON.stringify({ format: QUICK_FORMAT, report }));

/** The report of a Quick combat as it was fought; null where it is damaged, or where this Game build cannot read it. */
export async function quickSeen(seen: Uint8Array<ArrayBuffer>): Promise<QuickCombatReport | null> {
  try {
    const kept = JSON.parse(await unpacked(seen)) as {
      readonly format: unknown;
      readonly report: QuickCombatReport;
    };
    return kept.format === QUICK_FORMAT ? kept.report : null;
  } catch {
    return null;
  }
}

/** What happened in a Combat round of a Quick combat, without what it counts for in a Combat rating. */
const courseOfRound = ({ record }: Pick<QuickCombatReport, 'record'>, round: number): string =>
  JSON.stringify(
    [record.attacks.filter((attack) => attack.round === round), record.rounds[round - 1] ?? null],
    (key, told: unknown) => (key === 'rating' || key === 'ratings' ? undefined : told),
  );

/**
 * From which Combat round on the present Game build fights a Quick combat otherwise than it was fought: the number of the
 * first one in which not the same happens. Null where all of it goes the same.
 */
export function quickOtherwiseFrom(was: QuickCombatReport, now: QuickCombatReport): number | null {
  const rounds = Math.max(was.record.rounds.length, now.record.rounds.length);
  for (let round = 1; round <= rounds; round += 1) {
    if (courseOfRound(was, round) !== courseOfRound(now, round)) {
      return round;
    }
  }
  return null;
}

/* Either */

/**
 * Fights a Combat; it fails with what is wrong where it cannot be fought. `each`, where given, is handed the states of a
 * Tactical combat after each Tick, as they stand only for the call.
 */
export async function foughtWhole(
  { setupSeed, kind }: CombatRequest,
  each: (state: TacticalCombatState) => void = () => undefined,
): Promise<CombatFought> {
  const begun = performance.now();
  if (kind === 'tactical') {
    const fought = await foughtTactically(setupSeed, each);
    return { ...fought, ms: performance.now() - begun };
  }
  const report = foughtQuickly(setupSeed);
  return { result: report.result, seen: await quickPacked(report), ms: performance.now() - begun };
}
