/**
 * TAI, Tactician of a side: what makes the Combatants of one side fight together. The Tactician of a side gives no
 * Tactical order. It settles who goes with whom, by which way, whose Bound it is, and who goes round: it divides the
 * side into small Fire teams in two halves, draws its Pathfinder, and, once the side is near an opponent, has it go
 * forward by Bounding overwatch, one half of its Fire teams making a Bound while the Combatants of the other half are
 * Overwatching. While one Fire team has an opponent Under fire, it sends another round toward a Flank Tile against that
 * opponent: one that has met no opponent, or one that is Stalled. While the side knows of no opponent, it settles where
 * to look for one (`search.ts`). It also keeps the Explosive tokens of the side. What it settles only changes which of
 * the Tasks Advancing, Bounding, Overwatching, and Flanking a Combatant has, which Candidate Tiles it has, where it is
 * drawn, and whether the Tactical AI may send an Explosive, which `tactical-ai.ts` reads. It knows what its side knows.
 */
import { seedRng } from '../../../kernel/index.ts';
import { seededRandom } from '../../random.ts';
import { shelterOnLine } from './geometry.ts';
import { hasSight, tileAt, UNREACHED, waysFrom, type Ground } from './ground.ts';
import { SIDES, type Side } from './map.ts';
import { keepSearch } from './search.ts';
import { TICK, tileDistance } from './shots.ts';
import {
  concealedWays,
  dealtFromHere,
  fieldOfFireOf,
  flankOf,
  hasUnderFire,
  isForward,
  isOpenTo,
  reachOf,
  seersOf,
  tilesWithinReach,
  underFireOf,
} from './tactical-ai.ts';
import { commandPlans } from './plan-side.ts';
import { decideBy, delayOf } from './tactical-orders.ts';
import {
  decidesFor,
  makesPlans,
  opponentsOf,
  pictureOf,
  traced,
  type Sim,
  type Unit,
} from './tactical-sim.ts';
import {
  halfOf,
  isDucking,
  type FireTeam,
  type FireTeamHalf,
  type FlankEnd,
  type Stance,
  type TacticalFlank,
  type Task,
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
 * fall_back_health_fraction × its `health`, and another Combatant of its side Able to fight is above that
 * share of its own, so that the last of a side fight on; Holding when its Stance is Hold position; Flanking when its
 * side has a flank that it takes part in; Bounding when its side is in Bounding overwatch, and its Fire team is among
 * those that make the Bound or it has nothing to overwatch; Overwatching when its side is in Bounding overwatch;
 * Advancing otherwise.
 */
export function taskOf(sim: Sim, unit: Unit): Task {
  const c = unit.c;
  const stance = stanceOf(sim, unit);
  // The fraction is in hundredths, and so is the current health: health ≤ fraction × max, in whole numbers.
  const woundedSo = (other: Unit): boolean =>
    other.c.healthHundredths <= sim.ai.fallBackHealthFraction * other.c.attributes.health;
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
  if (flankOf(sim, unit, stance) !== null) {
    return 'flanking';
  }
  const { bounding } = sim.tacticians[c.side];
  if (bounding === null) {
    return 'advancing';
  }
  return halfOf(c.fireTeam) === bounding || !overwatches(sim, unit) ? 'bounding' : 'overwatching';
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
    const value = fieldOfFireOf(ground, unit.at, nearest.at, sim.ai.approachDistance, unit.sightRange);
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
    if (makesPlans(sim, unit.c.side)) {
      // TAI, Plans: a Combatant of a side that makes Plans has the Task of its Job.
      continue;
    }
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
 * TAI, Flanking, Flank Tile: the Flank Tile against `flanked` for `leader`, the Combatant from whose Tile the way there
 * counts; -1 where there is none. A Tile is a Flank Tile where a Combatant on it would see the flanked opponent in
 * range, where the Tile of that opponent does not shelter it against a Combatant on the Tile, where the angle at the
 * Tile of that opponent between the direction to the Tile and the direction to the one of `rest` nearest to that
 * opponent is at least flank_angle, or, where `rest` is empty, to the Tile on which `leader` stands, and where the
 * Concealed way to it, or, for a Stalled Fire team, the way to it, is at most `reach`. Of these it is the one at the
 * least Concealed way, of several at that way the northernmost, and of those the westernmost.
 */
function flankTileAgainst(
  sim: Sim,
  flanked: Unit,
  leader: Unit,
  rest: readonly Unit[],
  reach: number,
  stalled = false,
): number {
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
  const foes = opponentsOf(sim, leader.c.side);
  const ways = concealedWays(ground, seersOf(ground, foes), sim.ai.seenStepWeight, [leader.at], false);
  const limited = stalled ? waysFrom(ground, [leader.at]) : ways;
  let picked = -1;
  let least = UNREACHED;
  for (const tile of tilesWithinReach(ground, flanked.at, reachOf(leader))) {
    const tx = tile % width;
    const ty = (tile - tx) / width;
    const ax = tx - fx;
    const ay = ty - fy;
    // The angle between the two directions is at least flank_angle where their dot product is at most the product
    // of their lengths × the cosine of flank_angle.
    if (
      tile === flanked.at ||
      (bb > 0 && (ax * bx + ay * by) * 1e6 > Math.sqrt((ax * ax + ay * ay) * bb) * cosine)
    ) {
      continue;
    }
    const way = ways.at(tile);
    if (
      way === UNREACHED ||
      limited.at(tile) > reach ||
      way > least ||
      (way === least && tile > picked) ||
      shelterOnLine(layout, tx, ty, fx, fy)
    ) {
      continue;
    }
    picked = tile;
    least = way;
  }
  return picked;
}

/** TAI, Flanking, Flanking Fire team: whether a Combatant is neither Ducking nor Unnerved, so that it can set off. */
const isFreeToGo = (unit: Unit): boolean => unit.c.unnerved === null && !isDucking(unit.c);

/**
 * TAI, Flanking, End: whether the Tile of a Flanking Combatant would have in sight the Tile of an opponent other than
 * the flanked opponent that lies at a distance of at most flank_halt_distance from it, and at a smaller one than the
 * Tile of the flanked opponent.
 */
function metOther(sim: Sim, side: Side, flankers: readonly Unit[], flanked: Unit | null): boolean {
  const foes = opponentsOf(sim, side).filter((unit) => unit !== flanked);
  return flankers.some((unit) => {
    const toFlanked = flanked === null ? Infinity : tileDistance(unit.c.tile, flanked.c.tile);
    return foes.some((foe) => {
      const distance = tileDistance(unit.c.tile, foe.c.tile);
      return (
        distance <= sim.ai.flankHaltDistance &&
        distance < toFlanked &&
        hasSight(sim.ground, unit.at, foe.at, unit.sightRange)
      );
    });
  });
}

/** TAI, Flanking: the flanked opponent of a flank; null once its side has no Contact of it any more. */
const flankedOf = (sim: Sim, side: Side, flank: TacticalFlank): Unit | null =>
  opponentsOf(sim, side).find((foe) => foe.c.id === flank.flanked) ?? null;

/**
 * TAI, Flanking, End: why a flank ends after this Tick, by the first of these that holds: none of its Flanking
 * Combatants is not Unnerved; an opponent is Open to each that is not, but for the Stance Flank; one of them stands on
 * the Flank Tile and no opponent is Open to it; the side has no Contact, or, for the Stance Flank, none of the flanked
 * opponent; flank_time has passed since the Tactician picked the Flank Tile; or one of them met another opponent. Null
 * where none holds.
 */
function flankEndOf(sim: Sim, side: Side, flank: TacticalFlank, flankers: readonly Unit[]): FlankEnd | null {
  const going = flankers.filter((unit) => unit.c.unnerved === null);
  if (going.length === 0) {
    return 'noneFlanking';
  }
  const foes = opponentsOf(sim, side);
  const gotRound = (unit: Unit): boolean => foes.some((foe) => isOpenTo(sim, unit, foe));
  const onFlankTile = (unit: Unit): boolean =>
    unit.c.tile.x === flank.tile.x && unit.c.tile.y === flank.tile.y;
  if (
    (flank.fireTeam !== null && going.every(gotRound)) ||
    flankers.some((unit) => onFlankTile(unit) && !gotRound(unit))
  ) {
    return 'reached';
  }
  const flanked = flankedOf(sim, side, flank);
  if (flanked === null && (flank.fireTeam === null || foes.length === 0)) {
    return 'flankedGone';
  }
  if (sim.time >= flank.since + sim.ai.flankTime) {
    return 'timeUp';
  }
  return metOther(sim, side, flankers, flanked) ? 'otherOpponent' : null;
}

/**
 * TAI, Flanking: the Tactician of one side ends its flanks, has a Fire team go round where one can, and picks a Flank
 * Tile for the Combatants with the Stance Flank.
 */
function keepFlanks(sim: Sim, side: Side, own: readonly Unit[]): void {
  const tactician = sim.tacticians[side];
  const { ground, ai } = sim;
  const foes = opponentsOf(sim, side);
  const teamOf = (team: FireTeam): Unit[] => own.filter((unit) => unit.c.fireTeam === team);
  /** The Combatants of a Fire team that can set off: those that go forward and are neither Ducking nor Unnerved. */
  const freeOf = (team: FireTeam): Unit[] =>
    teamOf(team).filter((unit) => isForward(unit) && isFreeToGo(unit) && stanceOf(sim, unit) === 'advance');
  const start = (flank: TacticalFlank): void => {
    tactician.flanks = [...tactician.flanks.filter((one) => one.fireTeam !== flank.fireTeam), flank];
    const { fireTeam, flanked, tile } = flank;
    traced(sim, { time: sim.time, side, kind: 'flank', fireTeam, flanked, tile });
  };
  /**
   * Flanking Fire team: has a Fire team go round the nearest of the opponents that another Fire team has Under fire and
   * that no other Fire team flanks, against which there is a Flank Tile for it. Returns whether there is one.
   */
  const goRound = (team: FireTeam, underFire: readonly Unit[], stalled: boolean): boolean => {
    const leader = freeOf(team)[0];
    if (leader === undefined) {
      return false;
    }
    const flanked = new Set(
      tactician.flanks.flatMap((one) =>
        one.fireTeam === null || one.fireTeam === team ? [] : [one.flanked],
      ),
    );
    const open = underFire
      .filter((foe) => !flanked.has(foe.c.id))
      .map((foe) => ({ foe, distance: tileDistance(leader.c.tile, foe.c.tile) }))
      .sort((a, b) => a.distance - b.distance);
    for (const { foe } of open) {
      const rest = own.filter(
        (unit) => unit.c.fireTeam !== team && goesForward(unit.c.task) && hasUnderFire(sim, unit, foe),
      );
      const tile = flankTileAgainst(sim, foe, leader, rest, ai.flankReach, stalled);
      if (tile >= 0) {
        start({ fireTeam: team, flanked: foe.c.id, tile: tileAt(ground, tile), since: sim.time });
        return true;
      }
    }
    return false;
  };
  /** Under fire: the opponents that each Fire team that is not Flanking has Under fire, by the Fire team. */
  const allUnderFire = (): Map<FireTeam, Unit[]> => {
    const under = new Map<FireTeam, Unit[]>();
    for (const team of new Set(own.map((unit) => unit.c.fireTeam))) {
      if (!tactician.flanks.some((one) => one.fireTeam === team)) {
        under.set(team, underFireOf(sim, teamOf(team), foes));
      }
    }
    return under;
  };
  /**
   * Stalled: whether a Fire team that has `underFire` Under fire gets nowhere: the first of its Combatants that can
   * set off has stood on its Tile for at least stalled_time, none of those opponents is Open to a Combatant of the side
   * that goes forward, and no Combatant of the Fire team would deal more than stalled_offence to one of them.
   */
  const isStalled = (team: FireTeam, underFire: readonly Unit[]): boolean => {
    const first = freeOf(team)[0];
    if (first === undefined || underFire.length === 0) {
      return false;
    }
    return (
      sim.time - (first.c.lastStep?.at ?? 0) >= ai.stalledTime &&
      underFire.every(
        (foe) =>
          !own.some((unit) => isForward(unit) && isOpenTo(sim, unit, foe)) &&
          teamOf(team).every((unit) => dealtFromHere(sim, unit, foe) <= ai.stalledOffence),
      )
    );
  };

  // End: each flank by the state after this Tick. Decisions, At once: one falls due for a Flanking Combatant whose Step
  // on its way took effect on a Tile on which an opponent is Open to it.
  const before = tactician.flanks;
  for (const flank of before) {
    const flankers = own.filter((unit) => unit.c.task === 'flanking' && flankOf(sim, unit) === flank);
    for (const unit of flankers) {
      if (
        unit.c.lastStep?.at === sim.time &&
        unit.c.order?.kind === 'goTo' &&
        foes.some((foe) => isOpenTo(sim, unit, foe))
      ) {
        decideBy(sim, unit, sim.time, 'openTo');
      }
    }
    const reason = flankEndOf(sim, side, flank, flankers);
    if (reason === null) {
      continue;
    }
    traced(sim, { time: sim.time, side, kind: 'flankEnd', fireTeam: flank.fireTeam, reason });
    tactician.flanks = tactician.flanks.filter((one) => one !== flank);
  }

  // Flanking Fire team: each Fire team in turn, one after each Tick, and each once in each flank_look_time. Flanked
  // opponent gone: one whose side has no Contact of its flanked opponent looks for another in its turn, and a decision
  // falls due for each of its Combatants, after its reaction delay, once it has one.
  const team = (sim.time % ai.flankLookTime) / TICK;
  const going = tactician.flanks.find((one) => one.fireTeam === team);
  if (
    foes.length > 0 &&
    freeOf(team).length > 0 &&
    (going === undefined || flankedOf(sim, side, going) === null)
  ) {
    const under = allUnderFire();
    const ownUnderFire = under.get(team) ?? [];
    const holding = [...under].filter(([one, list]) => one !== team && list.length > 0);
    const others = tactician.flanks.filter((one) => one.fireTeam !== null && one !== going).length;
    const stalled = isStalled(team, ownUnderFire);
    if ((going !== undefined || ownUnderFire.length === 0 || stalled) && others < holding.length) {
      const held = new Set(holding.flatMap(([, list]) => list));
      if (
        goRound(
          team,
          foes.filter((foe) => held.has(foe)),
          stalled,
        )
      ) {
        if (going !== undefined) {
          for (const unit of own.filter((one) => one.c.task === 'flanking' && one.c.fireTeam === team)) {
            decideBy(sim, unit, sim.time + delayOf(sim, unit), 'flankTile');
          }
        }
      } else {
        traced(sim, { time: sim.time, side, kind: 'noFlankTile', fireTeam: team });
      }
    }
  }

  // Stance Flank: while a Combatant with the Stance Flank is Able to fight and the side has no flank for them, the
  // Tactician picks a Flank Tile for the first such Combatant, against the opponent nearest to it and at any way, with
  // the nearest of the others of its side that has no Stance Flank in place of the nearest that has it Under fire.
  if (!tactician.flanks.some((one) => one.fireTeam === null)) {
    const first = own.find((unit) => stanceOf(sim, unit) === 'flank');
    const flanked = first === undefined ? null : nearestTo(first, foes);
    if (first !== undefined && flanked !== null) {
      const rest = own.filter((unit) => stanceOf(sim, unit) !== 'flank');
      const tile = flankTileAgainst(sim, flanked, first, rest, UNREACHED);
      if (tile >= 0) {
        start({ fireTeam: null, flanked: flanked.c.id, tile: tileAt(ground, tile), since: sim.time });
      }
    }
  }
  if (tactician.flanks !== before) {
    updateTasks(sim);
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
  if (makesPlans(sim, side)) {
    commandPlans(sim, side, own);
    return;
  }
  if (tactician.search?.tile !== searched?.tile) {
    // Whether a Combatant has something to overwatch follows from where its nearest opponent stands.
    updateTasks(sim);
  }

  // Fire teams: when no Combatant of one half is Able to fight and at least two of the other half are, or no
  // Combatant of one half goes forward and at least two of the other half do, the Tactician divides those Able to
  // fight the same way anew: into as many Fire teams as they divided by fire_team_size and rounded up, and at least 2,
  // to which they belong in turn, those that go forward first, each in the order of the side. It does so only while the
  // side has no Flanking Fire team, which the Combatants would otherwise leave on the way.
  const forward = own.filter(isForward);
  if (
    tactician.flanks.every((flank) => flank.fireTeam === null) &&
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
  const takesPartIn = (half: FireTeamHalf): boolean =>
    own.some((unit) => halfOf(unit.c.fireTeam) === half && takesPart(unit));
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

  keepFlanks(sim, side, own);

  if (tactician.bounding === null) {
    // Bounding overwatch: a side starts Bounding overwatch once one of its Combatants Able to fight stands at a
    // distance of at most bounding_overwatch_distance from an opponent, whether or not it sees it. The odd Fire teams
    // make the first Bound, or the even ones while no Combatant of the odd ones takes part.
    const foes = pictureOf(sim, side).units.filter((unit) => unit.able && unit.c.side !== side);
    const near = own.some((unit) =>
      foes.some((foe) => tileDistance(unit.c.tile, foe.c.tile) <= sim.ai.boundingOverwatchDistance),
    );
    if (near) {
      const half = takesPartIn(0) ? 0 : 1;
      startBound(sim, side, own, half, true);
    }
    return;
  }

  // Bounding overwatch, End of a Bound: the Bound ends, and the other half starts its Bound, once bound_pause has
  // passed since the Bound started and, of the Bounding Combatants for which the Tactical AI decides, each that has
  // something to overwatch has made its move of the Bound and has its weapon raised. While no Combatant of the other
  // half takes part, the same half starts its next Bound instead, so that a half of which nobody would move takes no
  // turn.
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
  traced(sim, { time: sim.time, side, kind: 'boundEnd', half: bounding });
  const other = otherHalf(bounding);
  startBound(sim, side, own, takesPartIn(other) ? other : bounding, false);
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
