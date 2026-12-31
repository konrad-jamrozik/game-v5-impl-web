/**
 * ASIM, Keeping: fights one Combat of a run or of a What-if to its end, and keeps what was seen of it. So the Combat can
 * be watched as it went also in a later Game build that fights it otherwise. The Web Workers of the game and the threads
 * of the commands all fight with this. Nothing here reads a browser.
 */
import {
  decodeTacticalSetupSeed,
  fightAgain,
  fightTacticalCombat,
  type Result,
  type TacticalCombatResult,
  type TacticalCombatState,
} from '../../engine/index.ts';
import { SEEN_EVERY, SeenWriter, packed, seenOf, unpacked, type Seen } from '../recordings/seen.ts';

export interface CombatRequest {
  readonly setupSeed: string;
}

export interface CombatFought {
  readonly result: TacticalCombatResult;
  /** What was seen of it, compressed; `tacticalSeen` reads it. */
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

/** A state that stands only for a call, to be kept: with a copy of all that the engine changes in place. */
const held = (state: TacticalCombatState): TacticalCombatState => ({
  ...state,
  openDoors: [...state.openDoors],
  underWay: [...state.underWay],
  aiOn: { ...state.aiOn },
});

/**
 * Fights a Combat; it fails with what is wrong where it cannot be fought. `each` is handed the states after each Tick, as
 * they stand only for the call.
 */
export async function foughtWhole(
  { setupSeed }: CombatRequest,
  each: (state: TacticalCombatState) => void = () => undefined,
): Promise<CombatFought> {
  const begun = performance.now();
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
  return { result, seen: await packed(writer.text() ?? ''), ms: performance.now() - begun };
}

/** What was seen of a Tactical combat; null where it is damaged, or where this Game build cannot read it. */
export async function tacticalSeen(seen: Uint8Array<ArrayBuffer>): Promise<Seen | null> {
  try {
    return seenOf(await unpacked(seen));
  } catch {
    return null;
  }
}
