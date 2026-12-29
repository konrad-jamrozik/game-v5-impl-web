/**
 * TREC, Coming back to a fight: plays a Tactical combat out from its start and its Tactical inputs a stretch at a time, so
 * that what is played out can be watched while the rest still is.
 */
import { TICK, type TacticalCombatState, type TacticalInputRecord } from '../../engine/index.ts';
import type { TacticalRunner } from '../tactical-combat/tactical-runner.ts';

/** How many Ticks the first stretch has, which is short, so that the fight can be watched almost at once. */
const FIRST_STRETCH = 20;
/** How long a stretch should take to play out, in milliseconds: what is told of how far it is changes this often. */
const STRETCH_MILLISECONDS = 250;

/** How many Ticks the next stretch has after one of `ticks` that took so long, at most twice as many. */
export function nextStretch(ticks: number, milliseconds: number): number {
  const fitting = (ticks * STRETCH_MILLISECONDS) / Math.max(1, milliseconds);
  return Math.max(1, Math.round(Math.min(2 * ticks, fitting)));
}

/**
 * A Tactical combat played out by `runner` from right after Begin up to a time, or to its end before that, a stretch at a
 * time, after each of which `reached` is told the state. Null where the rules refuse one of its Tactical inputs, and as
 * soon as nobody watches it any more.
 */
export async function playedOut(
  runner: Pick<TacticalRunner, 'playOn'>,
  fight: {
    readonly begun: TacticalCombatState;
    readonly inputs: readonly TacticalInputRecord[];
    readonly time: number;
    readonly course: number;
  },
  isLeft: () => boolean,
  reached: (state: TacticalCombatState) => Promise<void>,
): Promise<TacticalCombatState | null> {
  const { inputs, time, course } = fight;
  let state = fight.begun;
  let ticks = FIRST_STRETCH;
  do {
    const target = Math.min(time, state.time + ticks * TICK);
    const played = await waitedFor(
      runner.playOn(state, inputs, target, course).then((result) => (result.ok ? result.value : null)),
      isLeft,
    );
    if (played === null || isLeft()) {
      return null;
    }
    ticks = nextStretch(ticks, played.milliseconds);
    ({ state } = played);
    await reached(state);
  } while (state.time < time && state.stage === 'fight' && !isLeft());
  return isLeft() ? null : state;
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
