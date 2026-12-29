/**
 * TAI, How a Combatant does their Job: where a Combatant looks who has nothing else to do, i.e. toward the opponent who
 * may do them the most harm, or else to where the nearest one would come into their view.
 */
import { facingNearest, type Facing } from '../geometry.ts';
import { hasSight, tileAt, waysFrom, type Ground } from '../ground.ts';
import { lookouts } from './ways.ts';
import { pictureOf, type Unit } from '../tactical-sim.ts';
import type { Course } from './course.ts';
import { foesOf, isGone, nearFoesOf, squareOf } from './play.ts';
import { spanOf, threatAt, weighedFoesOf } from './weigh.ts';

/**
 * The Tile at which an opponent on their way to a Combatant comes into the view of the Combatant: of the way from the one to the
 * other, the furthest off that the Combatant has in sight all along; -1 where they see none.
 */
function comesAt(ground: Ground, unit: Unit, foe: number): number {
  const ways = waysFrom(ground, [foe]);
  let at = unit.at;
  let seen = -1;
  for (;;) {
    let next = -1;
    let least = ways.at(at);
    for (let place = at * 8; place < at * 8 + 8; place += 1) {
      const beside = ground.stepTo[place] as number;
      if (beside >= 0 && ways.at(beside) < least) {
        least = ways.at(beside);
        next = beside;
      }
    }
    if (next < 0 || !hasSight(ground, unit.at, next, unit.sightRange)) {
      return seen;
    }
    seen = next;
    at = next;
  }
}

/** The Facing in which a Combatant looks toward where the opponents are most likely to come from. */
export function facingOut(course: Course, unit: Unit): Facing {
  const { sim, side } = course;
  const { c } = unit;
  const picture = pictureOf(sim, side);
  const { ground } = picture;
  const foes = weighedFoesOf(
    picture,
    nearFoesOf(sim, unit, foesOf(picture, side)),
    isGone(course),
    course.made,
  );
  let toward: { readonly x: number; readonly y: number } | null = null;
  let most = 0;
  let nearest: { readonly x: number; readonly y: number; readonly at: number } | null = null;
  let least = Infinity;
  for (const foe of foes) {
    const harm = hasSight(ground, foe.at, unit.at, foe.range)
      ? threatAt(ground, spanOf(picture), foe, unit.at, 0) * foe.certainty
      : 0;
    if (harm > most) {
      most = harm;
      toward = foe;
    }
    const square = squareOf(unit, foe.unit);
    if (square < least) {
      least = square;
      nearest = foe;
    }
  }
  if (nearest === null) {
    return c.facing;
  }
  // Nobody has them in sight, so they look where the nearest would come into view.
  if (toward === null) {
    const comes = comesAt(ground, unit, nearest.at);
    toward = comes < 0 ? null : tileAt(ground, comes);
  }
  return toward !== null
    ? facingNearest(toward.x - c.tile.x, toward.y - c.tile.y)
    : (lookouts(ground, [unit.at], nearest.x, nearest.y)[0] ?? c.facing);
}
