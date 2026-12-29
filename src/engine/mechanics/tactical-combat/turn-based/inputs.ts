/**
 * TCOMBAT, Phases: what a Tactical input does in a Turn-based Tactical combat. An Order input is carried out at once, and
 * End Phase ends the Phase of a side whose Tactical AI is off.
 */
import { isRejection, malformed, reject, type Rejection } from '../../../result.ts';
import { SIDE_NAMES } from '../map.ts';
import { NOT_A_STATE, applyToFight, orderAskedOf } from '../tactical-inputs.ts';
import type { Unit } from '../tactical-sim.ts';
import type { TacticalBuild, TacticalCombatState, TacticalInput } from '../tactical-state.ts';
import { seededShotRandom } from '../tactical-ticks.ts';
import { carryOut, showEnd, type Stopped } from './actions.ts';
import { madeSince, show, showDue } from './changes.ts';
import { keepTurns, openTurns, stateOfTurns } from './turns.ts';

/** Why a Combatant did nothing at all for a Tactical order that an Order input gave it in its Phase. */
const notCarriedOut = (unit: Unit, stopped: Stopped): Rejection =>
  stopped === 'time'
    ? reject('time_left_not_enough', `${unit.c.name} has too little Time left for it.`)
    : reject('order_not_carried_out', `${unit.c.name} cannot do that from where they stand.`);

/**
 * TCOMBAT, Phases: applies a Tactical input to a Turn-based Tactical combat in the fight. The Combatant that an
 * Order input names carries out its Tactical order at once, by the state after everything the rules have made, and it is
 * then shown with whatever else is under way.
 */
export function appliedToTurns(
  state: TacticalCombatState,
  input: Record<string, unknown>,
  build: TacticalBuild,
): TacticalCombatState | Rejection {
  const turns = openTurns(state, build, seededShotRandom);
  if (turns === null) {
    return malformed(NOT_A_STATE);
  }
  const { sim, side } = turns;
  /** Nothing has changed, so the Tactical combat goes on from the same state. */
  const rejected = (rejection: Rejection): Rejection => {
    keepTurns(turns, state);
    return rejection;
  };
  if (sim.stage === 'ended') {
    return rejected(
      reject('tactical_combat_ended', 'The Tactical combat has ended, so it takes no Tactical input.'),
    );
  }
  let read: TacticalInput;
  if (input['kind'] === 'order') {
    const asked = orderAskedOf(sim, input);
    if (isRejection(asked)) {
      return rejected(asked);
    }
    const { unit, order } = asked;
    if (unit.c.side !== side || turns.ended) {
      return rejected(
        reject('not_its_phase', `${unit.c.name} acts in a Phase of the ${SIDE_NAMES[unit.c.side]}.`),
      );
    }
    if (order === null) {
      return rejected(reject('no_tactical_order', `${unit.c.name} has no Tactical order.`));
    }
    read = { kind: 'order', combatant: unit.c.id, order };
    sim.log.push({ time: turns.time, kind: 'input', input: read });
    show(turns, turns.time, madeSince(turns), [], []);
    const { acted, stopped } = carryOut(turns, unit, order, 'input');
    if (!acted && stopped !== 'done' && stopped !== 'found') {
      // The working form holds what it tried, so the Tactical combat is opened again from the state.
      return notCarriedOut(unit, stopped);
    }
    turns.done = turns.done.filter((id) => id !== unit.c.id);
  } else if (input['kind'] === 'endPhase') {
    if (sim.aiOn[side]) {
      return rejected(
        reject('tactical_ai_is_on', `The Tactical AI of the ${SIDE_NAMES[side]} ends its Phase.`),
      );
    }
    if (turns.ended) {
      return rejected(reject('phase_ended', `The Phase of the ${SIDE_NAMES[side]} has ended already.`));
    }
    turns.ended = true;
    read = { kind: 'endPhase' };
    sim.log.push({ time: turns.time, kind: 'input', input: read });
  } else {
    const applies = applyToFight(sim, input);
    if (isRejection(applies)) {
      return rejected(applies);
    }
    read = applies;
    sim.log.push({ time: turns.time, kind: 'input', input: read });
    // TAI, Phases: what its Combatants do in the rest of the Phase is settled anew.
    turns.done = [];
  }
  sim.inputs.push({ time: turns.time, input: read });
  show(turns, turns.time, madeSince(turns), [], []);
  showEnd(turns);
  showDue(turns);
  return stateOfTurns(turns, state);
}
