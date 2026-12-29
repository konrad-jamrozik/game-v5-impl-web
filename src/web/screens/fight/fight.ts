/** CSIM and MSCR: a Tactical combat as a screen holds it, and one that is begun again. Nothing here reads a browser. */
import {
  placeInputs,
  placesOf,
  type Engine,
  type Result,
  type TacticalCombatSetup,
  type TacticalCombatState,
  type TacticalInput,
} from '../../../engine/index.ts';

/**
 * CSIM, Combat panel: a Tactical combat as the screen holds it: the state it has come to; the earlier state the replay
 * shows, in the fight as at its end, or null while the one it has come to shows; and the time shown beyond that of the
 * state shown, which is less than a Tick, so that what moves is drawn between two Ticks as well.
 */
export interface Fight {
  /** Which Tactical combat of the screen it is, counted from 1. */
  readonly number: number;
  readonly combat: TacticalCombatState;
  readonly replay: TacticalCombatState | null;
  readonly extra: number;
}

/** The state that shows. */
export const shownOf = (fight: Fight): TacticalCombatState => fight.replay ?? fight.combat;

/**
 * CSIM, Run controls, Restart combat and Restart with new seed: a Tactical combat of `setup` right after Begin, with
 * everybody where they stood in `first`, which stands right after Begin too, and with the Tactical inputs that
 * `atBegin` gives; null where the rules refuse Begin.
 */
export function begunAgain(
  tools: Engine['session']['combatSimulator'],
  setup: TacticalCombatSetup,
  first: TacticalCombatState,
  atBegin: (state: TacticalCombatState) => readonly TacticalInput[],
): Result<TacticalCombatState | null> {
  const started = tools.startTacticalCombat(setup);
  if (!started.ok) {
    return started;
  }
  let state = started.value;
  const apply = (inputs: readonly TacticalInput[]): void => {
    for (const input of inputs) {
      const next = tools.applyTacticalInput(state, input);
      if (next.ok) {
        state = next.value;
      }
    }
  };
  apply([...placeInputs(placesOf(first), state), { kind: 'begin' }]);
  apply(atBegin(state));
  return { ...started, value: state.stage === 'fight' ? state : null };
}
