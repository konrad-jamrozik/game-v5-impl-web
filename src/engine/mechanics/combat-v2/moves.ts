/**
 * What a Combatant can do with their body, and how long what they do before they go somewhere or shoot takes: to turn, to get
 * down or up, to lean out, and to bring their weapon to where they need it. The Tactical AI weighs by these times what a
 * Combatant may do.
 */
import type { WeaponCarry } from './bodies.ts';
import { FACINGS, facingNearest, type Facing } from './geometry.ts';
import { POSTURES, hasCornerLean, type Ground } from './ground.ts';
import { DIRECTIONS } from './map.ts';
import { carryTime } from './shots.ts';
import { energyCapacity } from './strain.ts';
import type { Sim, Unit } from './tactical-sim.ts';

/** The places in `POSTURES` of the body that neither Kneels nor leans, and of the Kneeling one with no Lean. */
export const UPRIGHT = 0;
export const KNEELING = 5;

/** The bodies that a Combatant may have on a Tile: upright, Kneeling, and either with each Lean past a corner. */
export function posturesAt(ground: Ground, tile: number): number[] {
  const postures = [KNEELING, UPRIGHT];
  for (let direction = 0; direction < DIRECTIONS.length; direction += 1) {
    if (hasCornerLean(ground, tile, direction)) {
      postures.push(KNEELING + 1 + direction, UPRIGHT + 1 + direction);
    }
  }
  return postures;
}

/** Whether a Combatant has the Energy to run: below a third of it they walk where nobody sees them. */
export const isFresh = (sim: Sim, unit: Unit): boolean =>
  !unit.c.winded && 3 * unit.c.energyHundredths > energyCapacity(sim, unit);

/** The time in which a Combatant who stands on a Tile comes to have a body, from the one they have. */
export function bodyTime(sim: Sim, from: number, to: number): number {
  if (from === to) {
    return 0;
  }
  const { rules } = sim;
  const was = POSTURES[from] as (typeof POSTURES)[number];
  const is = POSTURES[to] as (typeof POSTURES)[number];
  return (
    (was.lean !== null && was.lean !== is.lean ? rules.leanTime : 0) +
    (was.kneeling === is.kneeling ? 0 : is.kneeling ? rules.kneelTime : rules.standUpTime) +
    (is.lean !== null && is.lean !== was.lean ? rules.leanTime : 0)
  );
}

/**
 * How long a Combatant takes in a Simultaneous Tactical combat until they set out: to lower their weapon, or to raise it
 * for a Cautious step, and to get up.
 */
export const setsOutIn = ({ rules }: Sim, { c }: Unit, carry: WeaponCarry = 'lowered'): number =>
  (c.lean === null ? 0 : rules.leanTime) +
  carryTime(rules, c.handling, c.carry, carry) +
  (c.kneeling ? rules.standUpTime : 0);

/** How many places in `FACINGS` what lies at `dx` and `dy` is off a Facing, clockwise. */
export const offFrom = (facing: Facing, dx: number, dy: number): number =>
  (FACINGS.indexOf(facingNearest(dx, dy)) - FACINGS.indexOf(facing) + 8) % 8;

/** How many Rotations bring what lies at `dx` and `dy` in front of a Combatant with a Facing. */
export function turnsToward(facing: Facing, dx: number, dy: number): number {
  const off = offFrom(facing, dx, dy);
  return Math.max(0, Math.min(off, 8 - off) - 1);
}

/** The Facing that a Combatant has once they have turned toward what lies at `dx` and `dy` as far as they must. */
export function facingToward(facing: Facing, dx: number, dy: number): Facing {
  const turns = turnsToward(facing, dx, dy);
  const turned = FACINGS.indexOf(facing) + (offFrom(facing, dx, dy) <= 4 ? turns : -turns);
  return FACINGS[(turned + 8) % 8] as Facing;
}

/** The place in `stepTo` of the Step from one Tile to the next. */
export function stepPlace(ground: Ground, from: number, to: number): number {
  for (let place = from * 8; place < from * 8 + 8; place += 1) {
    if (ground.stepTo[place] === to) {
      return place;
    }
  }
  return -1;
}
