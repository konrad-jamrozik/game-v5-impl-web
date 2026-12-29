/**
 * TAI, Stances that say where: where a Combatant is to be who was told where to go, on which side to go round the
 * opponents, to hold their position, or to fall back; and what becomes of their Job and their Stance once they are told, and
 * once they did it.
 */
import { areaOf, tileAt } from '../ground.ts';
import { SIDES } from '../map.ts';
import type { Sim, Unit } from '../tactical-sim.ts';

/**
 * How far a Tile is from those where a Combatant was told to be: 0 for each of these, and more the further away. `has` says
 * that the Combatant is there or on their way there already, where more fits.
 */
export type Apart = (tile: number, has: boolean) => number;

/** How far from the middle of the opponents those are who were told to go round them, in Tiles. */
const ROUND = 20;
/** How far that is for whoever is there already. */
const STILL_ROUND = 25;
/** How far from there they go where they reach no Tile to the side of the opponents, in Tiles. */
const BESIDE = 14;

/** Whether a Combatant was told where to be, or on which side to go round. */
const isSent = ({ c }: Unit): boolean =>
  c.stanceGiven !== null && (c.stance !== 'advance' || c.stanceGiven.tile !== null);

/**
 * Where a Combatant was told to be, where `middle` is the middle of the opponents: near the Tile that the Set Stance input
 * named, or on which they stood then where they are to hold their position; in their Starting area where they are to fall
 * back; or to one side of the opponents, as seen from where they stood then. Null for whoever was told nothing of it.
 */
export function apartOf(
  sim: Sim,
  unit: Unit,
  middle: { readonly x: number; readonly y: number },
): Apart | null {
  const { c } = unit;
  const given = c.stanceGiven;
  if (given === null || !isSent(unit)) {
    return null;
  }
  const { ground } = sim;
  const { width } = ground;
  const squareFrom = (tile: number, x: number, y: number): number => {
    const dx = (tile % width) - x;
    const dy = Math.floor(tile / width) - y;
    return dx * dx + dy * dy;
  };
  const around = given.tile ?? (c.stance === 'holdPosition' ? given.from : null);
  if (around !== null) {
    const near = sim.ai.holdRadius ** 2;
    return (tile) => {
      const square = squareFrom(tile, around.x, around.y);
      return square <= near ? 0 : square;
    };
  }
  if (c.stance !== 'flank') {
    return (tile) => (areaOf(ground, tile) === c.side ? 0 : 1);
  }
  const ax = given.from.x - middle.x;
  const ay = given.from.y - middle.y;
  const length = Math.sqrt(ax * ax + ay * ay);
  if (length === 0) {
    return null;
  }
  const sign = given.flank === 'right' ? -1 : 1;
  const beside = (sign * Math.min(BESIDE, length)) / length;
  return (tile, has) => {
    const bx = (tile % width) - middle.x;
    const by = Math.floor(tile / width) - middle.y;
    const across = ax * by - ay * bx;
    const turn = given.flank === null ? Math.abs(across) : sign * across;
    const along = ax * bx + ay * by;
    const isRound = turn > 0 && turn >= (has ? 0.6 : 1) * along && turn >= -along;
    return isRound && bx * bx + by * by <= (has ? STILL_ROUND : ROUND) ** 2
      ? 0
      : 1 + squareFrom(tile, middle.x - ay * beside, middle.y + ax * beside);
  };
}

/**
 * Takes their Jobs, and what they had settled to do, from Combatants whom a Set Stance input names, so that their Fire teams
 * have another Plan at once, around what they were told, and they weigh anew in the next Tick.
 */
export function takeJobs(sim: Sim, units: readonly Unit[]): void {
  const told = new Set(units.map((unit) => unit.c.id));
  for (const { c } of units) {
    c.ai = { ...c.ai, play: null };
  }
  for (const side of SIDES) {
    const tactician = sim.tacticians[side];
    if (tactician.plans.some((plan) => plan.jobs.some((job) => told.has(job.combatant)))) {
      tactician.plans = tactician.plans.map((plan) => {
        const jobs = plan.jobs.filter((job) => !told.has(job.combatant));
        return jobs.length === plan.jobs.length ? plan : { ...plan, jobs };
      });
    }
  }
}

/**
 * Leaves their Stance to the Tactical AI again once a Combatant did what they were told: whoever was to advance to a Tile is
 * there, and whoever was to go round has no opponent left of whom their side knows.
 */
export function endStance(sim: Sim, { at, c }: Unit, searches: boolean, searched: boolean): void {
  const tile = c.stanceGiven?.tile ?? null;
  const here = tileAt(sim.ground, at);
  const isDone =
    c.stanceChoice === 'advance'
      ? tile !== null && (tile.x - here.x) ** 2 + (tile.y - here.y) ** 2 <= sim.ai.holdRadius ** 2
      : c.stanceChoice === 'flank' && searches && !searched;
  if (isDone) {
    c.stanceChoice = null;
    c.stanceGiven = null;
    c.stance = 'advance';
  }
}
