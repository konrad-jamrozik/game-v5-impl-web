/**
 * TCOMBAT, Tactical inputs: how a Tactical input made in the fight is read and carried out on the working form of a
 * Tactical combat, and why the rules do not allow it where they do not. The inputs of Placement stand in
 * `tactical-combat.ts`, whose operations call these; `turn-based/inputs.ts` has what they are in a Phase.
 */
import { isRejection, malformed, reject, type Rejection } from '../../result.ts';
import { endSearch } from './tactical-ai/search.ts';
import { updateStances } from './tactical-ai/tactician.ts';
import { takeJobs } from './tactical-ai/told-where.ts';
import type { ReleaseRefusal } from './blast.ts';
import type { Explosive } from './explosives.ts';
import { tileIndex } from './ground.ts';
import { SIDE_NAMES, type Side } from './map.ts';
import { SHOT_TYPE_NAMES, mayReload, mayShoot } from './shots.ts';
import { breakOff, decideBy, giveOrder } from './tactical-orders.ts';
import { pictureOf, type Sim, type Unit } from './tactical-sim.ts';
import {
  isFlankSide,
  isSide,
  isStance,
  orderRequestOf,
  tileOf,
  type TacticalInput,
  type TacticalOrderRequest,
} from './tactical-state.ts';

export const NOT_A_STATE = 'The state is not the state of a Tactical combat.';

export const NO_SUCH_COMBATANT = 'The Tactical combat has no such Combatant.';

/** Why a Release cannot start, for whoever gives the Use explosive. */
export function refusalMessage(reason: ReleaseRefusal, unit: Unit, explosive: Explosive): string {
  const { name } = unit.c;
  const one = `${/^[aeiou]/i.test(explosive.name) ? 'An' : 'A'} ${explosive.name}`;
  switch (reason) {
    case 'releasedAlready':
      return `${name} has sent an Explosive in this Phase already.`;
    case 'notCarried':
      return `${name} carries no ${explosive.name}.`;
    case 'tileObject':
      return `${one} is sent to a Tile that holds no Tile object.`;
    case 'outOfRange':
      return `${one} is sent to a Tile at a distance of at most ${explosive.range ?? 0} from ${name}.`;
    case 'ownTile':
      return `${one} is sent to another Tile than the one ${name} stands on.`;
    case 'anotherTile':
      return `${one} is set on the Tile ${name} stands on.`;
  }
}

/** The Combatant a Tactical input names, when it is Able to fight, or why the input is not allowed. */
export function actorOf(sim: Sim, id: unknown): Unit | Rejection {
  const unit = typeof id === 'string' ? sim.byId.get(id) : undefined;
  if (unit === undefined) {
    return reject('unknown_combatant', NO_SUCH_COMBATANT);
  }
  // Combatants out of the fight: a Combatant that is not Able to fight has no Tactical order.
  return unit.able ? unit : reject('not_able_to_fight', `${unit.c.name} is not Able to fight.`);
}

/**
 * TCOMBAT, Contacts, What a side acts on: the target that a Shoot or a Strike of a Combatant names, or why it may name
 * none: it is a Combatant of the other side of which the side of the one that is to carry it out has a Contact.
 */
function targetOf(sim: Sim, unit: Unit, id: string): Unit | Rejection {
  const target = sim.byId.get(id);
  if (target === undefined) {
    return reject('unknown_combatant', NO_SUCH_COMBATANT);
  }
  const { side } = unit.c;
  if (target.c.side === side) {
    return reject('not_of_the_other_side', `${unit.c.name} fights the Combatants of the other side.`);
  }
  const known = pictureOf(sim, side).byId.get(id);
  if (known !== undefined && known.able) {
    return known;
  }
  return target.able
    ? reject('no_contact', `The ${SIDE_NAMES[side]} has no Contact of ${target.c.name}.`)
    : reject('target_not_able_to_fight', `${target.c.name} is not Able to fight.`);
}

/** What an Order input asks for: the Combatant it names, with the Tactical order it gives, or null to take one. */
interface OrderAsked {
  readonly unit: Unit;
  readonly order: TacticalOrderRequest | null;
}

/** TCOMBAT, Tactical inputs, Order: what an Order input asks for, or why the rules do not allow it. */
export function orderAskedOf(sim: Sim, input: Record<string, unknown>): OrderAsked | Rejection {
  const unit = actorOf(sim, input['combatant']);
  if (isRejection(unit)) {
    return unit;
  }
  if (unit.c.unnerved !== null) {
    return reject('unnerved', `${unit.c.name} is Unnerved and takes no Tactical order.`);
  }
  if (input['order'] === null) {
    return unit.c.order === null
      ? reject('no_tactical_order', `${unit.c.name} has no Tactical order.`)
      : { unit, order: null };
  }
  const order = orderRequestOf(input['order'], sim.from.map);
  if (order === null) {
    return malformed(
      'A Tactical order is a Go to with a Tile and a Step type, a Shoot with a target and a Shot type, a Strike with a target, a Reload, a Face with a Facing, whether to be Kneeling, and a Lean or none, or a Use explosive with an Explosive and a Tile.',
    );
  }
  // The ground as it stands: a Tile whose Tile object fell holds none.
  if (order.kind === 'goTo' && sim.ground.open[tileIndex(sim.ground, order.tile)] !== 1) {
    return reject('tile_not_open', 'A Combatant goes to a Tile that holds no Tile object.');
  }
  if (order.kind === 'bomb') {
    const explosive = sim.explosives.get(order.explosive);
    if (explosive === undefined) {
      return reject('unknown_explosive', 'The Tactical combat has no such Explosive.');
    }
    // Use explosive: it names an Explosive the Combatant carries. What else its Release asks is read when the Release
    // would start, and the Use explosive fails where that does not hold.
    if ((unit.c.explosives[explosive.id] ?? 0) < 1) {
      return reject('explosive_not_carried', `${unit.c.name} carries no ${explosive.name}.`);
    }
    if (unit.c.released === true) {
      return reject('released_already', refusalMessage('releasedAlready', unit, explosive));
    }
  }
  if ((order.kind === 'shoot' || order.kind === 'reload') && unit.c.handling.shotTypes.length === 0) {
    return reject('nothing_to_shoot_with', `${unit.c.name} has no Weapon to shoot with.`);
  }
  if (order.kind === 'reload' && unit.c.magazine >= unit.c.handling.magazine) {
    return reject('magazine_full', `The Magazine of ${unit.c.name} is full.`);
  }
  if (order.kind === 'shoot' ? !mayShoot(unit.c) : order.kind === 'reload' && !mayReload(unit.c)) {
    return reject('no_rounds_left', `${unit.c.name} has no Spare rounds left.`);
  }
  if (order.kind === 'shoot' || order.kind === 'strike') {
    const target = targetOf(sim, unit, order.target);
    if (isRejection(target)) {
      return target;
    }
  }
  if (order.kind === 'shoot' && !unit.c.handling.shotTypes.includes(order.shotType)) {
    return reject(
      'shot_type_not_offered',
      `The Weapon handling of ${unit.c.name} offers no ${SHOT_TYPE_NAMES[order.shotType]}.`,
    );
  }
  return { unit, order };
}

/**
 * TCOMBAT, Tactical inputs, and TAI, Combatants the Tactical AI decides for: a Tactical input made in the fight: Order,
 * Start retreat, Cancel retreat, Set Stance, and Set Tactical AI. Returns the Tactical input as the rules read it, or
 * why they do not allow it.
 */
export function applyToFight(sim: Sim, input: Record<string, unknown>): TacticalInput | Rejection {
  const time = sim.time;
  switch (input['kind']) {
    case 'order': {
      const asked = orderAskedOf(sim, input);
      if (isRejection(asked)) {
        return asked;
      }
      const { unit, order } = asked;
      if (order === null) {
        // Order: takes from the Combatant the Tactical order it has, so a decision falls due for it at once.
        unit.c.order = null;
        decideBy(unit, time);
        breakOff(unit);
        return { kind: 'order', combatant: unit.c.id, order: null };
      }
      giveOrder(sim, unit, order, 'input');
      return { kind: 'order', combatant: unit.c.id, order };
    }
    case 'endPhase':
      return reject('no_phases', 'A Simultaneous Tactical combat has no Phases.');
    case 'setStance': {
      const stance = input['stance'];
      if (stance !== null && !isStance(stance)) {
        return malformed(
          'A Stance is Advance, Flank, Hold position, or Fall back, or null to leave it to the Tactical AI.',
        );
      }
      const tile = input['tile'] === undefined ? null : tileOf(input['tile'], sim.from.map);
      const { flank = null } = input;
      if (
        (input['tile'] !== undefined && (tile === null || stance === null || stance === 'flank')) ||
        (flank !== null && (stance !== 'flank' || !isFlankSide(flank)))
      ) {
        return malformed(
          'Advance, Hold position, and Fall back may name a Tile of the Combat map, and Flank the left or the right.',
        );
      }
      let units: readonly Unit[];
      let named:
        | { readonly combatant: string }
        | { readonly combatants: readonly string[] }
        | { readonly side: Side };
      if (isSide(input['side']) && input['combatant'] === undefined) {
        const side = input['side'];
        units = sim.units.filter((unit) => unit.c.side === side);
        named = { side };
      } else if (Array.isArray(input['combatants']) && input['combatant'] === undefined) {
        const several: Unit[] = [];
        for (const id of new Set<unknown>(input['combatants'])) {
          const unit = actorOf(sim, id);
          if (isRejection(unit)) {
            return unit;
          }
          several.push(unit);
        }
        units = several;
        named = { combatants: units.map((unit) => unit.c.id) };
      } else {
        const unit = actorOf(sim, input['combatant']);
        if (isRejection(unit)) {
          return unit;
        }
        units = [unit];
        named = { combatant: unit.c.id };
      }
      for (const unit of units) {
        unit.c.stanceChoice = stance;
        unit.c.stanceGiven = stance === null ? null : { from: unit.c.tile, tile, flank };
      }
      updateStances(sim);
      takeJobs(sim, units);
      return {
        kind: 'setStance',
        ...named,
        stance,
        ...(tile === null ? {} : { tile }),
        ...(flank === null ? {} : { flank }),
      };
    }
    case 'setTacticalAi': {
      const { side, on } = input;
      if (!isSide(side) || typeof on !== 'boolean') {
        return malformed('The Tactical AI is turned on or off for a side.');
      }
      if (sim.aiOn[side] === on) {
        return reject(
          'already_set',
          `The Tactical AI of the ${SIDE_NAMES[side]} is ${on ? 'on' : 'off'} already.`,
        );
      }
      sim.aiOn[side] = on;
      // TAI, Search: the search of a side ends when its Tactical AI is turned off.
      if (!on) {
        endSearch(sim, side);
      }
      for (const unit of sim.units) {
        if (unit.c.side !== side || !unit.able) {
          continue;
        }
        if (on) {
          // Decisions: a decision falls due at once when the Tactical AI of its side is turned on.
          decideBy(unit, time);
        } else if (unit.c.order !== null && unit.c.order.by === 'ai') {
          // Turning it off takes from each Combatant of the side the Tactical order that the Tactical AI gave it.
          unit.c.order = null;
          breakOff(unit);
        }
      }
      return { kind: 'setTacticalAi', side, on };
    }
    case 'startRetreat':
      if (sim.retreating) {
        return reject('already_retreating', `The ${SIDE_NAMES.agents} is retreating already.`);
      }
      sim.retreating = true;
      updateStances(sim);
      return { kind: 'startRetreat' };
    case 'cancelRetreat':
      if (!sim.retreating) {
        return reject('not_retreating', `The ${SIDE_NAMES.agents} is not retreating.`);
      }
      sim.retreating = false;
      // Retreat of the Agents' side: after a Cancel retreat input the Tactical AI starts no retreat.
      sim.aiMayRetreat = false;
      updateStances(sim);
      return { kind: 'cancelRetreat' };
    case 'place':
    case 'begin':
      return reject('placement_ended', 'Placement has ended.');
    default:
      return malformed('There is no such Tactical input.');
  }
}
