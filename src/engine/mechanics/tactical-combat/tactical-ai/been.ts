/**
 * TAI, Decisions: what a Combatant has done in a Simultaneous Tactical combat since something new happened, i.e. since they
 * shot or were shot at, or their side came to know of another opponent, but for no longer than a Phase. By it nobody gets
 * down and up or turns to and fro on one Tile, or comes to one Tile, again and again.
 */
import { FACINGS, type Facing } from '../geometry.ts';
import { POSTURES, postureIndex } from '../ground.ts';
import { UPRIGHT } from './moves.ts';
import { postureOf, type Sim, type Unit } from '../tactical-sim.ts';

/**
 * How often somebody at the most has the same body or the same Facing on a Tile, or is on the same Tile, until something
 * new happens.
 */
const AT_MOST = 2;

/** Notes on which Tile, with which body and Facing a Combatant has been until now, as they come to have another of them. */
export function noteBeen({ turnBased, rules }: Sim, unit: Unit, at: number): void {
  if (!turnBased) {
    const { ai, facing } = unit.c;
    const been = ai.been.filter(({ until }) => until > at - rules.phaseTime);
    unit.c.ai = {
      ...ai,
      been: [...been, { tile: unit.at, body: postureIndex(postureOf(unit)), facing, until: at }],
    };
  }
}

/** What a Combatant has been like on the Tile on which they are, the latest first, now among it. */
function hereOf({ time, rules }: Sim, unit: Unit): { readonly body: number; readonly facing: Facing }[] {
  const { been } = unit.c.ai;
  const here = [{ body: postureIndex(postureOf(unit)), facing: unit.c.facing }];
  for (let place = been.length - 1; place >= 0; place -= 1) {
    const each = been[place] as (typeof been)[number];
    if (each.tile !== unit.at || each.until <= time - rules.phaseTime) {
      break;
    }
    here.push(each);
  }
  return here;
}

/** Whether nothing of what comes next, one after the other, comes too often after what has been, the latest first. */
function isSeldom<T>(been: readonly T[], next: readonly T[]): boolean {
  const often = new Map<T, number>();
  been.forEach((each, place) => {
    if (place === 0 || each !== been[place - 1]) {
      often.set(each, (often.get(each) ?? 0) + 1);
    }
  });
  return next.every((each) => {
    const count = (often.get(each) ?? 0) + 1;
    often.set(each, count);
    return count <= AT_MOST;
  });
}

/** Something new happened for a Combatant, so what they did before no longer counts. */
export function beginAnew(unit: Unit): void {
  if (unit.c.ai.been.length > 0) {
    unit.c.ai = { ...unit.c.ai, been: [] };
  }
}

/** The bodies that a Combatant comes to have, one after the other, as they go from one to another. */
function bodiesTo(from: number, to: number): number[] {
  const { kneeling: knelt } = POSTURES[from] as (typeof POSTURES)[number];
  const { kneeling } = POSTURES[to] as (typeof POSTURES)[number];
  return [knelt, kneeling]
    .map((each) => postureIndex({ kneeling: each, lean: null }))
    .concat(to)
    .filter((each, place, all) => each !== (place === 0 ? from : all[place - 1]));
}

/**
 * Whether a Combatant may take another body on the Tile on which they are: not where they would have the same one too
 * often, be it now or once they stand up again to go.
 */
export const mayTake = (sim: Sim, unit: Unit, body: number): boolean =>
  isSeldom(
    hereOf(sim, unit).map((each) => each.body),
    [...bodiesTo(postureIndex(postureOf(unit)), body), ...bodiesTo(body, UPRIGHT)],
  );

/** Whether a Combatant may turn to another Facing: not where they would have the same one too often on their Tile. */
export function mayFace(sim: Sim, unit: Unit, facing: Facing): boolean {
  const from = FACINGS.indexOf(unit.c.facing);
  const off = (FACINGS.indexOf(facing) - from + 8) % 8;
  const by = off <= 4 ? 1 : -1;
  return isSeldom(
    hereOf(sim, unit).map((each) => each.facing),
    Array.from(
      { length: Math.min(off, 8 - off) },
      (_, turn) => FACINGS[(from + by * (turn + 1) + 8) % 8] as Facing,
    ),
  );
}

/** The Tiles to which a Combatant does not go, since they have been on them too often. */
export function hadEnoughOf({ time, rules }: Sim, unit: Unit): number[] {
  const { been } = unit.c.ai;
  const often = new Map<number, number>();
  let last = unit.at;
  for (let place = been.length - 1; place >= 0; place -= 1) {
    const { tile, until } = been[place] as (typeof been)[number];
    if (until <= time - rules.phaseTime) {
      break;
    }
    if (tile !== last) {
      often.set(tile, (often.get(tile) ?? 0) + 1);
      last = tile;
    }
  }
  return [...often].flatMap(([tile, count]) => (tile !== unit.at && count >= AT_MOST ? [tile] : []));
}
