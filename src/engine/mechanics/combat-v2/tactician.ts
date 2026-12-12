/**
 * TAI, Tactician of a side: what makes the Combatants of one side fight together. The Tactician of a side gives no
 * Tactical order. It settles who goes with whom, by which way, whose Bound it is, and who goes round: it divides the
 * side into small Fire teams in two halves, draws its Pathfinder, and, once the side is near an opponent, has it go
 * forward by Bounding overwatch, one half of its Fire teams making a Bound while the Combatants of the other half are
 * Overwatching. Once one half has the opponents Under fire and the cover of one of them keeps the side from it, it
 * sends the other half round toward a Flank Tile. While the side knows of no opponent, it settles where to look for
 * one (`search.ts`). It also keeps the Explosive tokens of the side. What it settles only changes which of the Tasks
 * Advancing, Bounding, Overwatching, and Flanking a Combatant has, which Candidate Tiles it has, where it is drawn,
 * and whether the Tactical AI may send an Explosive, which `tactical-ai.ts` reads. It knows what its side knows.
 */
import { seedRng } from '../../../kernel/index.ts';
import { seededRandom } from '../../random.ts';
import { shelterOnLine } from './geometry.ts';
import { hasSight, tileAt, UNREACHED, type Ground } from './ground.ts';
import { SIDES, type Side } from './map.ts';
import { keepSearch } from './search.ts';
import { tileDistance } from './shots.ts';
import {
  concealedWays,
  fieldOfFireOf,
  hasUnderFire,
  isForward,
  seesInRange,
  tilesOfUnits,
  tilesWithinReach,
  underFireOf,
} from './tactical-ai.ts';
import { decideBy, delayOf } from './tactical-orders.ts';
import { decidesFor, opponentsOf, pictureOf, type Sim, type Unit } from './tactical-sim.ts';
import {
  halfOf,
  isDucking,
  type FireTeam,
  type FireTeamHalf,
  type FlankEnd,
  type Stance,
  type Task,
  type TracedTactician,
} from './tactical-state.ts';

/**
 * TAI, Fire teams: how many Fire teams a Tactician divides Combatants into: as many as the Combatants divided by
 * fire_team_size and rounded up, and at least 2.
 */
export const fireTeamCount = (combatants: number, fireTeamSize: number): number =>
  Math.max(2, Math.ceil(combatants / fireTeamSize));

/**
 * TAI, Fire teams: the Fire team of the Combatant at a place in the order of the Combatants divided: they belong to
 * the Fire teams in turn, the first of them to the first Fire team.
 */
export const fireTeamAt = (place: number, combatants: number, fireTeamSize: number): FireTeam =>
  place % fireTeamCount(combatants, fireTeamSize);

/**
 * TAI, Stance and Task: the Stance a Combatant has, by the first of these that holds: an Agent has Fall back while the
 * Agents' side is retreating; a Combatant to which a Set Stance input gave a Stance has that Stance; every other
 * Combatant has Advance.
 */
export function stanceOf(sim: Sim, unit: Unit): Stance {
  const c = unit.c;
  if (c.side === 'agents' && sim.retreating) {
    return 'fallBack';
  }
  return c.stanceChoice ?? 'advance';
}

/**
 * TAI, Stance and Task: the Task a Combatant has, by the first of these that holds: Falling back when its Stance is
 * Fall back, or when no Set Stance input gave it its Stance, its current health is at most
 * fall_back_health_fraction × its effective max health, and another Combatant of its side Able to fight is above that
 * share of its own, so that the last of a side fight on; Holding when its Stance is Hold position; Flanking when its
 * side has a Flank Tile, and its Stance is Flank, or its Stance is Advance and its Fire team is a Flanking Fire team;
 * Bounding when its side is in Bounding overwatch and has no Flanking Fire teams, and its Fire team is among those that
 * make the Bound or it has nothing to overwatch; Overwatching when its side is in Bounding overwatch; Advancing
 * otherwise.
 */
export function taskOf(sim: Sim, unit: Unit): Task {
  const c = unit.c;
  const stance = stanceOf(sim, unit);
  // The fraction is in hundredths, and so is the current health: health ≤ fraction × max, in whole numbers.
  const woundedSo = (other: Unit): boolean =>
    other.c.healthHundredths <= sim.ai.fallBackHealthFraction * other.c.maxHealth;
  const wounded =
    c.stanceChoice === null &&
    woundedSo(unit) &&
    sim.units.some((other) => other !== unit && other.able && other.c.side === c.side && !woundedSo(other));
  if (stance === 'fallBack' || wounded) {
    return 'fallingBack';
  }
  if (stance === 'holdPosition') {
    return 'holding';
  }
  const { bounding, flanking, flankTile } = sim.tacticians[c.side];
  if (
    flankTile !== null &&
    (stance === 'flank' || (stance === 'advance' && flanking !== null && halfOf(c.fireTeam) === flanking))
  ) {
    return 'flanking';
  }
  if (bounding === null) {
    return 'advancing';
  }
  return flanking === null && (halfOf(c.fireTeam) === bounding || !overwatches(sim, unit))
    ? 'bounding'
    : 'overwatching';
}

/**
 * The Field of fire last worked out for each Combatant, with the ground and the Tiles it was worked out for, since a
 * Combatant is asked about after every Tick and its Tile and its nearest opponent seldom change between two.
 */
const fieldsOfFireKnown = new WeakMap<
  Unit,
  { readonly ground: Ground; readonly at: number; readonly nearest: number; readonly value: number }
>();

/**
 * TAI, Stance and Task: whether a Combatant has something to overwatch, i.e. whether an opponent Able to fight stands
 * at a distance of at most bounding_overwatch_distance from it, whether or not it sees it, and the Field of fire of the
 * Tile it stands on is at least shelter_field_of_fire. The Field of fire is that against the opponent at the least
 * distance from it, and of several at that distance the first in the order of their side.
 */
export function overwatches(sim: Sim, unit: Unit): boolean {
  let nearest: Unit | null = null;
  let least = Infinity;
  for (const other of pictureOf(sim, unit.c.side).units) {
    if (other.able && other.c.side !== unit.c.side) {
      const distance = tileDistance(unit.c.tile, other.c.tile);
      if (distance < least) {
        least = distance;
        nearest = other;
      }
    }
  }
  if (nearest === null || least > sim.ai.boundingOverwatchDistance) {
    return false;
  }
  if (sim.ai.shelterFieldOfFire === 0) {
    return true;
  }
  const { ground } = sim;
  let known = fieldsOfFireKnown.get(unit);
  if (
    known === undefined ||
    known.ground !== ground ||
    known.at !== unit.at ||
    known.nearest !== nearest.at
  ) {
    const value = fieldOfFireOf(ground, unit.at, nearest.at, sim.ai.approachDistance);
    known = { ground, at: unit.at, nearest: nearest.at, value };
    fieldsOfFireKnown.set(unit, known);
  }
  return known.value >= sim.ai.shelterFieldOfFire;
}

/** Whether a Task is Advancing, Bounding, or Overwatching. */
export const goesForward = (task: Task): boolean =>
  task === 'advancing' || task === 'bounding' || task === 'overwatching';

/**
 * TAI, Stance and Task: gives every Combatant Able to fight the Stance it has by `stanceOf` and the Task it has by
 * `taskOf`. One whose Task changes, other than among Advancing, Bounding, and Overwatching, comes to have it on the
 * Tile it stands on, and a decision falls due for it after its reaction delay. Such a change to or from Falling back
 * that no Set Stance input made is entered in the Tactical log.
 */
export function updateTasks(sim: Sim, bySetStance = false): void {
  for (const unit of sim.units) {
    if (!unit.able) {
      continue;
    }
    unit.c.stance = stanceOf(sim, unit);
    const task = taskOf(sim, unit);
    const before = unit.c.task;
    if (task === before) {
      continue;
    }
    unit.c.task = task;
    if (task !== 'bounding') {
      // TAI, Bounding overwatch: only a Bounding Combatant has a move of the Bound to make.
      unit.c.boundFrom = null;
    }
    if (goesForward(task) && goesForward(before)) {
      continue;
    }
    unit.c.taskTile = unit.c.tile;
    // With another Task it may go straight back to the Tile it last left.
    unit.c.left = null;
    decideBy(sim, unit, sim.time + delayOf(sim, unit), 'taskChanged');
    if (!bySetStance && (task === 'fallingBack' || before === 'fallingBack')) {
      sim.log.push({ time: sim.time, kind: 'task', combatant: unit.c.id, task });
    }
  }
}

/** Whether a Combatant has one of the Tasks of Bounding overwatch, i.e. it is Advancing, Bounding, or Overwatching. */
const takesPart = (unit: Unit): boolean => goesForward(unit.c.task);

/**
 * TAI, Bounding overwatch, Start of a Bound: when a half starts its Bound, each Bounding Combatant of the side, i.e. of
 * that half and each of the other half with nothing to overwatch, has not made its move of the Bound, which starts from
 * the Tile on which it then stands, and a decision falls due for it at once.
 * When a side starts Bounding overwatch, a decision falls due at once for each Overwatching Combatant of it too, so
 * that it stops where it is. A Combatant that is Holding or Falling back takes no part.
 */
function startBound(sim: Sim, side: Side, own: readonly Unit[], half: FireTeamHalf, first: boolean): void {
  if (first) {
    traced(sim, { time: sim.time, side, kind: 'boundingOverwatch' });
  }
  traced(sim, { time: sim.time, side, kind: 'bound', half });
  const tactician = sim.tacticians[side];
  tactician.bounding = half;
  tactician.boundSince = sim.time;
  updateTasks(sim);
  for (const unit of own) {
    if (unit.c.task === 'bounding') {
      unit.c.boundFrom = unit.c.tile;
      unit.c.boundStarts = [...unit.c.boundStarts.slice(-1), unit.c.tile];
      decideBy(sim, unit, sim.time, 'bound');
    } else if (first && unit.c.task === 'overwatching') {
      decideBy(sim, unit, sim.time, 'bound');
    }
  }
}

/** TAI, Tactical AI in the Session API, Decision trace: records what a Tactician settled, where the trace is kept. */
function traced(sim: Sim, entry: TracedTactician): void {
  sim.trace?.push(entry);
}

/**
 * The cosine of each whole number of degrees from 0 to 180, in millionths, so that the angle at a flanked opponent is
 * weighed with operations that every machine works out alike.
 */
const COSINES = Array.from({ length: 181 }, (_, degrees) =>
  Math.round(Math.cos((degrees * Math.PI) / 180) * 1e6),
);

/** The Combatant of `among` nearest to `to`, and of several at that distance the first in the order of its side. */
function nearestTo(to: Unit, among: readonly Unit[]): Unit | null {
  let nearest: Unit | null = null;
  let least = Infinity;
  for (const unit of among) {
    const distance = tileDistance(unit.c.tile, to.c.tile);
    if (distance < least) {
      least = distance;
      nearest = unit;
    }
  }
  return nearest;
}

/**
 * TAI, Flanking, Flank Tile: picks a Flank Tile against `flanked` for `leader`, the Combatant from whose Tile the way
 * there counts. A Tile is a Flank Tile where a Combatant on it would see the flanked opponent in range, where the Tile
 * of that opponent does not shelter it against a Combatant on the Tile, where the angle at the Tile of that opponent
 * between the direction to the Tile and the direction to the one of `rest` nearest to that opponent is at least
 * flank_angle, or, where `rest` is empty, to the Tile on which `leader` stands, and where the Concealed way to it is at
 * most `reach`. Of these it is the one at the least Concealed way, of several at that way the northernmost, and of those
 * the westernmost. Returns whether there is one.
 */
function pickFlankTile(
  sim: Sim,
  side: Side,
  flanked: Unit,
  leader: Unit,
  rest: readonly Unit[],
  reach: number,
): boolean {
  const { ground } = sim;
  const { width, layout } = ground;
  const reference = nearestTo(flanked, rest) ?? leader;
  const fx = flanked.at % width;
  const fy = (flanked.at - fx) / width;
  const bx = (reference.at % width) - fx;
  const by = Math.floor(reference.at / width) - fy;
  const bb = bx * bx + by * by;
  const cosine = COSINES[sim.ai.flankAngle] as number;
  // The Flank Tile at the least Concealed way, which is measured in Standard steps as every way of these rules is.
  const foes = opponentsOf(sim, side);
  const ways = concealedWays(ground, tilesOfUnits(foes), sim.ai.seenStepWeight, [leader.at], false);
  let picked = -1;
  let least = UNREACHED;
  for (const tile of tilesWithinReach(ground, [flanked.at], leader.c.handling.range)) {
    const way = ways[tile] as number;
    if (
      tile === flanked.at ||
      way === UNREACHED ||
      way > reach ||
      way > least ||
      (way === least && tile > picked)
    ) {
      continue;
    }
    const tx = tile % width;
    const ty = (tile - tx) / width;
    const ax = tx - fx;
    const ay = ty - fy;
    // The angle between the two directions is at least flank_angle where their dot product is at most the product
    // of their lengths × the cosine of flank_angle.
    if (bb > 0 && (ax * bx + ay * by) * 1e6 > Math.sqrt((ax * ax + ay * ay) * bb) * cosine) {
      continue;
    }
    if (shelterOnLine(layout, tx, ty, fx, fy)) {
      continue;
    }
    picked = tile;
    least = way;
  }
  if (picked < 0) {
    return false;
  }
  const tactician = sim.tacticians[side];
  tactician.flankTile = tileAt(ground, picked);
  tactician.flanked = flanked.c.id;
  tactician.flankSince = sim.time;
  return true;
}

/**
 * TAI, Flanking, Flanked opponent: the opponents whose cover keeps the whole side from them: at least one Combatant of
 * the side would see each of them in range, and its Tile shelters it against every one that would.
 */
function keptByCover(sim: Sim, side: Side, own: readonly Unit[]): Unit[] {
  const { layout } = sim.ground;
  return opponentsOf(sim, side).filter((foe) => {
    const seeing = own.filter((unit) => seesInRange(sim, unit, foe));
    return (
      seeing.length > 0 &&
      seeing.every((unit) => shelterOnLine(layout, unit.c.tile.x, unit.c.tile.y, foe.c.tile.x, foe.c.tile.y))
    );
  });
}

/** TAI, Flanking, Flanking Fire teams: whether a Combatant is neither Ducking nor Unnerved, so that it can set off. */
const isFreeToGo = (unit: Unit): boolean => unit.c.unnerved === null && !isDucking(unit.c);

/**
 * TAI, Flanking, End: whether the Tile of a Flanking Combatant would have in sight the Tile of an opponent other than
 * the flanked opponent that lies at a distance of at most flank_halt_distance from it, and at a smaller one than the
 * Tile of the flanked opponent.
 */
function metOther(sim: Sim, side: Side, flankers: readonly Unit[], flanked: Unit): boolean {
  const foes = opponentsOf(sim, side).filter((unit) => unit !== flanked);
  return flankers.some((unit) => {
    const toFlanked = tileDistance(unit.c.tile, flanked.c.tile);
    return foes.some((foe) => {
      const distance = tileDistance(unit.c.tile, foe.c.tile);
      return (
        distance <= sim.ai.flankHaltDistance && distance < toFlanked && hasSight(sim.ground, unit.at, foe.at)
      );
    });
  });
}

/**
 * TAI, Flanking, End: why a side that has a Flank Tile has it no longer after this Tick, by the first of these that
 * holds: a Flanking Combatant stands on it; no Combatant is Flanking that is not Unnerved; the side has no Contact of
 * the flanked opponent; flank_time has passed since the Tactician picked it; or a Flanking Combatant met another
 * opponent. Null where none holds.
 */
function flankEndOf(sim: Sim, side: Side, flankers: readonly Unit[]): FlankEnd | null {
  const { flankTile, flanked: id, flankSince } = sim.tacticians[side];
  if (flankers.some((unit) => unit.c.tile.x === flankTile?.x && unit.c.tile.y === flankTile.y)) {
    return 'reached';
  }
  if (flankers.every((unit) => unit.c.unnerved !== null)) {
    return 'noneFlanking';
  }
  const flanked = id === null ? undefined : pictureOf(sim, side).byId.get(id);
  if (flanked === undefined || !flanked.able) {
    return 'flankedDown';
  }
  if (sim.time >= flankSince + sim.ai.flankTime) {
    return 'timeUp';
  }
  return metOther(sim, side, flankers, flanked) ? 'otherOpponent' : null;
}

/** TAI, Decision trace: records the Flank Tile the Tactician of a side picked, with its flanked opponent. */
function traceFlank(sim: Sim, side: Side, half: FireTeamHalf | null): void {
  const { flankTile, flanked } = sim.tacticians[side];
  if (flankTile !== null && flanked !== null) {
    traced(sim, { time: sim.time, side, kind: 'flank', half, flanked, tile: flankTile });
  }
}

/** What the Tactician of one side settles, by the state as it stands. */
function commandSide(sim: Sim, side: Side): void {
  const own = sim.units.filter((unit) => unit.able && unit.c.side === side);
  if (own.length === 0) {
    return;
  }
  const tactician = sim.tacticians[side];
  const inHalf = (half: FireTeamHalf): boolean => own.some((unit) => halfOf(unit.c.fireTeam) === half);
  const forwardIn = (half: FireTeamHalf): boolean =>
    own.some((unit) => halfOf(unit.c.fireTeam) === half && isForward(unit));
  const otherHalf = (half: FireTeamHalf): FireTeamHalf => (half === 0 ? 1 : 0);

  // Explosive tokens: one that has come back is held again, so the state keeps only those still to come back.
  if (tactician.tokensBack.some((at) => at <= sim.time)) {
    tactician.tokensBack = tactician.tokensBack.filter((at) => at > sim.time);
  }

  const searched = tactician.search;
  keepSearch(sim, side, own);
  if (tactician.search?.tile !== searched?.tile) {
    // Whether a Combatant has something to overwatch follows from where its nearest opponent stands.
    updateTasks(sim);
  }

  // Fire teams: when no Combatant of one half is Able to fight and at least two of the other half are, or no
  // Combatant of one half goes forward and at least two of the other half do, the Tactician divides those Able to
  // fight the same way anew: into as many Fire teams as they divided by fire_team_size and rounded up, and at least 2,
  // to which they belong in turn, those that go forward first, each in the order of the side. It does so only while the
  // side has no Flanking Fire teams, since the halves are then others.
  const forward = own.filter(isForward);
  if (
    tactician.flanking === null &&
    ((own.length >= 2 && (!inHalf(0) || !inHalf(1))) ||
      (forward.length >= 2 && (!forwardIn(0) || !forwardIn(1))))
  ) {
    const rest = own.filter((unit) => !forward.includes(unit));
    [...forward, ...rest].forEach((unit, place) => {
      unit.c.fireTeam = fireTeamAt(place, own.length, sim.ai.fireTeamSize);
    });
    traced(sim, {
      time: sim.time,
      side,
      kind: 'fireTeams',
      teams: fireTeamCount(own.length, sim.ai.fireTeamSize),
    });
    updateTasks(sim);
  }

  // Pathfinder: a random outcome whose possible values are the Combatants of the side that are Able to fight and have
  // the Task Advancing, Bounding, or Overwatching, each with the same Probability. It is drawn whenever the side has
  // no Pathfinder or its Pathfinder is no longer one of those Combatants, and a side with no such Combatant has none.
  const eligible = own.filter(takesPart);
  if (!eligible.some((unit) => unit.c.id === tactician.pathfinder)) {
    const roll = seededRandom(seedRng(`${sim.from.seed}#pathfinder#${side}#${sim.time}`), []);
    tactician.pathfinder =
      eligible.length === 0
        ? null
        : (eligible[roll.uniform('tai.pathfinder', 0, eligible.length - 1)]?.c.id ?? null);
    if (tactician.pathfinder !== null || eligible.length > 0) {
      traced(sim, { time: sim.time, side, kind: 'pathfinder', combatant: tactician.pathfinder });
    }
  }

  // Flanking, Flanking Fire teams: the Combatants of one half that can set off to go round: those that go forward and
  // are neither Ducking nor Unnerved.
  const freeIn = (half: FireTeamHalf): Unit[] =>
    own.filter((unit) => halfOf(unit.c.fireTeam) === half && isForward(unit) && isFreeToGo(unit));
  /**
   * Flanking, Flank Tile: picks a Flank Tile for one half. The way counts from the first of the Combatants that can set
   * off, in the order of the side, in the first Fire team of the half that has one, and the angle is weighed against
   * the Combatants of the other half that are Overwatching meanwhile. Returns the flanked opponent, which is the nearest
   * to that first one of those that keptByCover lists, and whether there is a Flank Tile against it.
   */
  const pickFor = (half: FireTeamHalf): { readonly flanked: Unit | null; readonly found: boolean } => {
    let leader: Unit | null = null;
    for (const unit of freeIn(half)) {
      if (leader === null || unit.c.fireTeam < leader.c.fireTeam) {
        leader = unit;
      }
    }
    const flanked = leader === null ? null : nearestTo(leader, keptByCover(sim, side, own));
    if (leader === null || flanked === null) {
      return { flanked, found: false };
    }
    const overwatching = own.filter(
      (unit) =>
        halfOf(unit.c.fireTeam) !== half && goesForward(unit.c.task) && stanceOf(sim, unit) === 'advance',
    );
    return { flanked, found: pickFlankTile(sim, side, flanked, leader, overwatching, sim.ai.flankReach) };
  };

  if (tactician.flankTile !== null) {
    const { flanking } = tactician;
    const flankers = own.filter((unit) => unit.c.task === 'flanking');
    const reason = flankEndOf(sim, side, flankers);
    if (reason === 'flankedDown' && flanking !== null && pickFor(flanking).found) {
      // Flanking, End: the Flanking Fire teams go on against the next opponent, and a decision falls due for each of
      // their Combatants after its reaction delay.
      traceFlank(sim, side, flanking);
      for (const unit of flankers) {
        decideBy(sim, unit, sim.time + delayOf(sim, unit), 'flankTile');
      }
    } else if (reason !== null) {
      // Flanking, End: the Flanking Fire teams cease to be, and the side has no Flank Tile. Where one of them stands on
      // it, they start a Bound, so that the rest of them come round too, and otherwise the other half does.
      traced(sim, { time: sim.time, side, kind: 'flankEnd', reason });
      tactician.flanking = null;
      tactician.flanked = null;
      tactician.flankTile = null;
      tactician.flankSince = 0;
      if (flanking !== null && tactician.bounding !== null) {
        const next = reason === 'reached' ? flanking : otherHalf(flanking);
        startBound(sim, side, own, forwardIn(next) ? next : otherHalf(next), false);
      } else {
        updateTasks(sim);
      }
    }
  }

  // Flanking, Stance Flank: while a Combatant with the Stance Flank is Able to fight and the side has no Flank Tile,
  // the Tactician picks one for the first such Combatant, against the opponent nearest to it and at any way, with the
  // nearest of the others of its side that has no Stance Flank in place of the nearest Overwatching Combatant.
  if (tactician.flankTile === null) {
    const first = own.find((unit) => stanceOf(sim, unit) === 'flank');
    const flanked = first === undefined ? null : nearestTo(first, opponentsOf(sim, side));
    if (first !== undefined && flanked !== null) {
      const rest = own.filter((unit) => stanceOf(sim, unit) !== 'flank');
      if (pickFlankTile(sim, side, flanked, first, rest, UNREACHED)) {
        traceFlank(sim, side, null);
        updateTasks(sim);
      }
    }
  }

  /**
   * Flanking, Flanking Fire teams: one half goes round where a Combatant of it can set off, where the other half has the
   * opponents Under fire, and where the Tactician finds a Flank Tile for it. Where that holds for both halves but for
   * the Flank Tile, it is the one with more Combatants that can set off, and `next` where both have as many. Returns
   * whether one goes round.
   */
  const goRound = (next: FireTeamHalf): boolean => {
    const foes = opponentsOf(sim, side);
    const [first, second] = [next, otherHalf(next)].filter(
      (half) => freeIn(half).length > 0 && hasUnderFire(underFireOf(sim, own, foes, otherHalf(half))),
    );
    if (first === undefined) {
      return false;
    }
    const half = second !== undefined && freeIn(second).length > freeIn(first).length ? second : first;
    const { flanked, found } = pickFor(half);
    if (!found) {
      traced(sim, {
        time: sim.time,
        side,
        kind: 'noFlankTile',
        half,
        flanked: flanked === null ? null : flanked.c.id,
      });
      return false;
    }
    tactician.flanking = half;
    traceFlank(sim, side, half);
    updateTasks(sim);
    return true;
  };

  if (tactician.bounding === null) {
    // Bounding overwatch: a side starts Bounding overwatch once one of its Combatants Able to fight stands at a
    // distance of at most bounding_overwatch_distance from an opponent, whether or not it sees it. The odd Fire teams
    // make the first Bound, or the even ones while no Combatant of the odd ones goes forward.
    const foes = pictureOf(sim, side).units.filter((unit) => unit.able && unit.c.side !== side);
    const near = own.some((unit) =>
      foes.some((foe) => tileDistance(unit.c.tile, foe.c.tile) <= sim.ai.boundingOverwatchDistance),
    );
    if (near) {
      const half = forwardIn(0) ? 0 : 1;
      startBound(sim, side, own, half, true);
      goRound(otherHalf(half));
    }
    return;
  }
  // Flanking Fire teams: while a side has them, no Fire team of it makes a Bound.
  if (tactician.flanking !== null) {
    return;
  }

  // Bounding overwatch, End of a Bound: the Bound ends, and the other half starts its Bound, once bound_pause has
  // passed since the Bound started and, of the Bounding Combatants for which the Tactical AI decides, each that has
  // something to overwatch has made its move of the Bound and has its weapon raised. While no Combatant of the other
  // half goes forward, the same half starts its next Bound instead, so that a half of which nobody would move takes no
  // turn. Where one half then goes round, no half starts a Bound.
  const bounding = tactician.bounding;
  const made = own.every(
    (unit) =>
      unit.c.task !== 'bounding' ||
      !decidesFor(sim, unit) ||
      (unit.c.boundFrom === null && unit.c.raised) ||
      !overwatches(sim, unit),
  );
  if (!made || sim.time < tactician.boundSince + sim.ai.boundPause) {
    return;
  }
  if (sim.trace !== null) {
    const foes = opponentsOf(sim, side);
    traced(sim, {
      time: sim.time,
      side,
      kind: 'boundEnd',
      half: bounding,
      underFire: [underFireOf(sim, own, foes, 0), underFireOf(sim, own, foes, 1)],
    });
  }
  const other = otherHalf(bounding);
  const next = forwardIn(other) ? other : bounding;
  if (!goRound(next)) {
    startBound(sim, side, own, next, false);
  }
}

/**
 * TAI, Tactician of a side: the Tactician of each side acts while the Tactical AI of its side is on: at Begin, after
 * every Tick, and after every Tactical input made in the fight, each time by the state as it then stands.
 */
export function command(sim: Sim): void {
  if (sim.stage !== 'fight') {
    return;
  }
  for (const side of SIDES) {
    if (sim.aiOn[side]) {
      commandSide(sim, side);
    }
  }
}
