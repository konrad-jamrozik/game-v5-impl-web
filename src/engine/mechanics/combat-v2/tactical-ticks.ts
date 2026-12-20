/**
 * TCOMBAT, Time: how a Tactical combat goes on by one Tick. No side acts before the other: every decision of a Tick
 * is made on the state as the Tick found it, and everything that takes effect in the Tick takes effect together,
 * e.g. two Combatants shoot each other down in the same Tick, and both shots count.
 *
 * What a side or a Combatant of it decides, aims at, and starts is read from the picture of that side (`pictureOf`),
 * and what then happens from the Tactical combat itself.
 *
 * A Tick that finds the time T leaves the time T + 1. A Tactical action that starts in it and lasts d is under way in
 * the Ticks that find the times from T to just before T + d, and it has taken effect at the time T + d, which the
 * last of those Ticks leaves. Times are in Ticks.
 */
import { ratio, seedRng } from '../../../kernel/index.ts';
import { seededRandom, type Random } from '../../random.ts';
import type { CombatOutcome } from '../../state/types.ts';
import {
  rateSide,
  damageBounds,
  damageEffects,
  resolveHit,
  retreatedCheckHolds,
  type HitResolution,
} from '../combat/combat.ts';
import {
  blastHarm,
  blastPlaceOf,
  breakingOf,
  burnedTiles,
  harms,
  landingOf,
  middleOf,
  throwScatterOf,
  timeToBlast,
  type BlastPlace,
} from './blast.ts';
import { TILE_VOXELS, type Body, type VoxelPoint } from './bodies.ts';
import {
  blowNoise,
  detect,
  fallFromSight,
  hiddenOn,
  shotNoise,
  showInPlainView,
  stepNoise,
  stoodOf,
  type Noise,
} from './detection.ts';
import {
  brokenColumnsOf,
  type BrokenPiece,
  type BurningTile,
  type Explosive,
  type ExplosiveUnderWay,
} from './explosives.ts';
import { hitChanceOf, shotLine, strayOf, traceShot, type Seen } from './fire.ts';
import { angleBetween, facingNearest, type Facing } from './geometry.ts';
import { areaOf, hasSight, tileAt, tileIndex, type Ground } from './ground.ts';
import {
  DIRECTIONS,
  SIDES,
  edgeOf,
  edgePieceOn,
  type EdgePosition,
  type Side,
  type TilePosition,
} from './map.ts';
import {
  TICK,
  stepCrossing,
  aimPace,
  aimStart,
  aimTime,
  bestSpread,
  kicked,
  narrowed,
  shotSpread,
  startSpread,
  unsteadinessOf,
} from './shots.ts';
import { actOnNerve, checkNerve, dropOrder, rally } from './nerve.ts';
import { probeCount, probeEnd, probeStart, probing } from './probes.ts';
import {
  blastSuppression,
  changeMorale,
  endsTimeUnit,
  exertBlow,
  exertStep,
  exertThrow,
  isKnockedOut,
  isWaking,
  moraleLostByFall,
  moraleLostByTerror,
  moraleLostByWound,
  moraleWonByFall,
  settleDucking,
  shotSuppression,
  spreadFactor,
  strainOfTimeUnit,
  stun,
  suppress,
} from './strain.ts';
import { strikeChance, strikeReaches } from './strikes.ts';
import {
  facesMasked,
  hasClearedWay,
  holdsFire,
  inTheWayOf,
  reactionOf,
  think,
  type Decision,
  type InTheWay,
  type Thought,
} from './tactical-ai.ts';
import { orderOfJob, type JobOrder } from './plan-side.ts';
import { command, overwatches, updateTasks } from './tactician.ts';
import {
  breakOff,
  decideBy,
  delayOf,
  giveOrder,
  loseOrder,
  nextOf,
  reactBy,
  type Next,
} from './tactical-orders.ts';
import {
  bodiesChanged,
  struckBodyOf,
  decidesFor,
  inFrontOf,
  isInSight,
  isSpotted,
  lineOfFire,
  hasGoTo,
  makesPlans,
  neverBrokenOff,
  pictureOf,
  refresh,
  regrounded,
  setBurning,
  tilesInUse,
  wasInFrontOf,
  weaponOfUnit,
  wounded,
  type Sim,
  type Unit,
} from './tactical-sim.ts';
import {
  isDucking,
  type TacticalOrderRequest,
  type TacticalAction,
  type TacticalBlastPiece,
  type TacticalHarmRecord,
  type TacticalShotRecord,
} from './tactical-state.ts';

/** The source of the random outcomes of the shots of the Fire that is made after `firesBefore` others. */
export type ShotRandom = (seed: string, firesBefore: number) => Random;

/**
 * TCOMBAT, Tactical log, Seed: every random outcome of the shots of a Fire derives from the seed and from the number
 * of Fires made before it, and from nothing else.
 */
export const seededShotRandom: ShotRandom = (seed, firesBefore) =>
  seededRandom(seedRng(`${seed}#${firesBefore}`), []);

const sameEdge = (a: EdgePosition, b: EdgePosition): boolean =>
  a.line === b.line && a.x === b.x && a.y === b.y;

type FireAction = TacticalAction & { readonly kind: 'fire' };

/** Where a Combatant stood, how it looked, what it was making, and how it fared, as a Tick found it. */
interface Standing {
  readonly at: number;
  readonly able: boolean;
  /** Whether the other side saw it, so that it knew what the Combatant was making. */
  readonly spotted: boolean;
  readonly facing: Facing;
  readonly kneeling: boolean;
  readonly action: TacticalAction | null;
  /** Its current health, in hundredths, and its exhaustion in whole points, rounded up, as a Combat rating reads it. */
  readonly health: number;
  readonly exhaustion: number;
}

const standingOf = (sim: Sim, unit: Unit): Standing => ({
  at: unit.at,
  able: unit.able,
  spotted: isSpotted(sim, unit),
  facing: unit.c.facing,
  kneeling: unit.c.kneeling,
  action: unit.c.action,
  health: unit.c.healthHundredths,
  exhaustion: Math.ceil(unit.c.exhaustionHundredths / 100),
});

/** What a shot of a Tick is made with: what its shooter sees of its target, and how far it may stray. */
interface Sighted {
  readonly seen: Seen;
  /** The middle of the Weapon voxel that the shot leaves. */
  readonly muzzle: VoxelPoint;
  /** TCOMBAT, Spread, Spread of a shot, in degrees. */
  readonly spread: number;
  /** TCOMBAT, What a shot hits: the Hit chance of the shot, in thousandths. */
  readonly hitChance: number;
  /** The bodies that stop the shot, and whose each is: of every Combatant Able to fight but the shooter. */
  readonly bodies: readonly Body[];
  readonly owners: readonly Unit[];
}

/** A Fire that takes effect in a Tick, read from the state as the Tick found it. */
interface FireOfTick {
  readonly shooter: Unit;
  readonly target: Unit;
  readonly action: FireAction;
  readonly from: TilePosition;
  /** The Tile on which the side of the shooter took the target to stand. */
  readonly to: TilePosition;
  /** What its shots are made with; null for a Fire with nothing to shoot at and for one that its shooter holds. */
  readonly sighted: Sighted | null;
  /** TAI, Held Fire: whether its shooter holds it, so that nobody notices a Fire. */
  readonly held: boolean;
}

/**
 * TCOMBAT, Spread, Spread of a shot: the Spread that a Fire of `shooter` at `target` gives its shot in the Tick that
 * starts at the time of the state: the Spread of the weapon where it is settled on that target, and `start` otherwise,
 * times the Unsteadiness of the shooter after the Tick, its Spread factor, the Unseen attacker factor where the Tile of
 * the shooter does not lie in front of the target, and `unspotted_spread` where the target is not Spotted. `target` is
 * the one its side knows, and `found` what that one was as the Tick found it. Both the Fires of a Tick and
 * `getTacticalBodies` read it.
 */
export function fireSpreadOf(
  sim: Sim,
  shooter: Unit,
  target: Unit,
  found: Pick<Standing, 'facing' | 'action'> | undefined,
): number {
  return spreadWithWeapon(sim, shooter, target, found, weaponSpreadAt(shooter, target), sim.time);
}

/**
 * TCOMBAT, Spread, Spread of a shot: the Spread that the first Fire of the Aim which `shooter` makes at `target` will
 * give its shot: the rest of the Aim narrows the Spread of the weapon as at a target that makes no Step, the
 * Unsteadiness is that after the Tick of the Fire, and all else is as it is at the time of the state, by which
 * `fireSpreadOf` forms the Spread of a shot in this Tick. `ends` is when the Aim ends.
 */
export function firstFireSpreadOf(
  sim: Sim,
  shooter: Unit,
  target: Unit,
  found: Pick<Standing, 'facing' | 'action'> | undefined,
  ends: number,
): number {
  const { handling, kneeling } = shooter.c;
  const accuracy = shooter.factors.shootingAccuracy;
  const pace = aimPace(sim.rules, handling, accuracy, kneeling, 0);
  const best = bestSpread(handling, accuracy);
  let spread = weaponSpreadAt(shooter, target);
  for (let time = sim.time; time < ends; time += TICK) {
    spread = narrowed(spread, best, pace, handling);
  }
  return spreadWithWeapon(sim, shooter, target, found, spread, ends);
}

/** TCOMBAT, Spread: the Spread of the weapon where it is settled on `target`, and `start` otherwise. */
function weaponSpreadAt(shooter: Unit, target: Unit): number {
  const { handling, settled } = shooter.c;
  return settled !== null && settled.target === target.c.id
    ? settled.spread
    : startSpread(handling, shooter.factors.shootingAccuracy);
}

/**
 * TCOMBAT, Spread, Spread of a shot: the Spread of the shot of a Fire in the Tick that starts at `time`, made with a
 * weapon of the Spread `weaponSpread`.
 */
function spreadWithWeapon(
  sim: Sim,
  shooter: Unit,
  target: Unit,
  found: Pick<Standing, 'facing' | 'action'> | undefined,
  weaponSpread: number,
  time: number,
): number {
  const c = shooter.c;
  // Unsteadiness: the time is counted from the Tick in which the last Step took effect.
  const last = c.lastStep;
  const unsteadiness = last === null ? 1 : unsteadinessOf(sim.rules, last.stepType, time + TICK - last.at);
  return shotSpread(sim.rules, c.handling, weaponSpread, unsteadiness, {
    spreadFactor: spreadFactor(sim, shooter),
    // Unseen attacker: the shot is made from a Tile that does not lie in front of the Combatant it is made at.
    unseenAttacker: found !== undefined && !wasInFrontOf(sim, target, found, c.tile),
    unspotted: !isSpotted(sim, target),
  });
}

/**
 * TCOMBAT, What a shot hits: the Fires that take effect in this Tick, in the fixed order of their shooters, the
 * Agents' side first, each read from the state as the Tick found it: where every Combatant stands and how it holds its
 * body, the Spread of the weapon, and the Unsteadiness of the shooter. A Fire makes no shot when the side of its
 * shooter has no Contact of its target or its shooter has no Line of fire to it (Shot types, A Fire with nothing to
 * shoot at). What the shot is aimed at, and its Hit chance, follow from what that side knows, and what it hits from
 * the bodies that truly stand in its way.
 *
 * It is called once the Tactical actions of the Tick have started and before any takes effect, so that it also finds
 * the Fire of an Aim that lasts no time.
 */
function firesOf(sim: Sim, found: readonly Standing[]): FireOfTick[] {
  const fires: FireOfTick[] = [];
  const after = sim.time + TICK;
  for (const shooter of sim.units) {
    const action = shooter.c.action;
    if (!shooter.able || action === null || action.kind !== 'fire' || action.ends !== after) {
      continue;
    }
    const target = sim.byId.get(action.target);
    const picture = pictureOf(sim, shooter.c.side);
    const known = picture.byId.get(action.target);
    if (target === undefined || known === undefined) {
      continue;
    }
    const seen = known.able ? lineOfFire(picture, shooter, known) : null;
    let sighted: Sighted | null = null;
    let held = false;
    if (seen !== null && seen.visible) {
      const standing = found[target.place];
      const spread = fireSpreadOf(picture, shooter, known, standing?.spotted === true ? standing : known.c);
      held = decidesFor(sim, shooter) && holdsFire(picture, shooter, known, seen, spread);
      const owners = sim.units.filter((unit) => unit.able && unit !== shooter);
      sighted = held
        ? null
        : {
            seen,
            muzzle: weaponOfUnit(sim, shooter, known.c.tile),
            spread,
            hitChance: hitChanceOf(seen, spread),
            bodies: owners.map((unit) => struckBodyOf(sim, unit)),
            owners,
          };
    }
    const to = known.able ? known.c.tile : target.c.tile;
    fires.push({ shooter, target, action, from: shooter.c.tile, to, sighted, held });
  }
  return fires;
}

/** A Release that takes effect in a Tick, read from the state as the Tick found it. */
interface ReleaseOfTick {
  readonly unit: Unit;
  readonly explosive: Explosive;
  /** TCOMBAT, Release, Throw scatter: the Tile on which a `thrown` Explosive comes down; null for any other. */
  readonly landing: TilePosition | null;
  /** Where the Explosive leaves the Combatant, and its Blast point. */
  readonly place: BlastPlace;
}

/**
 * TCOMBAT, Release: the Releases that take effect in this Tick, in the order of their Combatants, each with its Blast
 * point, which is settled by the state the Tick found: where every Combatant stands and how it holds its body. The Tile
 * on which a `thrown` Explosive comes down is a random outcome, which derives from the seed. Like `firesOf`, it is
 * called once the Tactical actions of the Tick have started and before any takes effect.
 */
function releasesOf(sim: Sim): ReleaseOfTick[] {
  const releases: ReleaseOfTick[] = [];
  const after = sim.time + TICK;
  for (const unit of sim.units) {
    const action = unit.c.action;
    if (!unit.able || action === null || action.kind !== 'release' || action.ends !== after) {
      continue;
    }
    const explosive = sim.explosives.get(action.explosive);
    if (explosive !== undefined) {
      let landing: TilePosition | null = null;
      if (explosive.delivery === 'thrown') {
        const roll = seededRandom(seedRng(`${sim.from.seed}#throw#${sim.time}#${unit.c.id}`), []);
        const turn = roll.uniform('tcombat.throw.bearing', 0, 359_999) / 360_000;
        const share = roll.uniform('tcombat.throw.distance', 0, 999_999) / 1_000_000;
        landing = landingOf(
          sim.ground,
          sim.rules.sightRange,
          action.tile,
          throwScatterOf(sim, unit, action.tile),
          turn,
          share,
        );
      }
      const place = blastPlaceOf(sim, unit, explosive, landing ?? action.tile, unit.c.facing);
      releases.push({ unit, explosive, landing, place });
    }
  }
  return releases;
}

/** TCOMBAT, Strikes: a Blow that takes effect in a Tick, read from the state as the Tick found it. */
interface BlowOfTick {
  readonly striker: Unit;
  readonly target: Unit;
  readonly from: TilePosition;
  /** The Tile on which the side of the striker took the target to stand. */
  readonly to: TilePosition;
  /** Its Strike chance, in thousandths; null where the target is no longer there, so that it hits nobody. */
  readonly chance: number | null;
}

/** TCOMBAT, Strikes: the Blows that take effect in this Tick, in the order of their strikers; see `firesOf`. */
function blowsOf(sim: Sim, found: readonly Standing[]): BlowOfTick[] {
  const blows: BlowOfTick[] = [];
  for (const striker of sim.units) {
    const action = striker.c.action;
    if (!striker.able || action === null || action.kind !== 'blow' || action.ends !== sim.time + TICK) {
      continue;
    }
    const target = sim.byId.get(action.target);
    const standing = target === undefined ? undefined : found[target.place];
    if (target === undefined || standing === undefined) {
      continue;
    }
    const known = pictureOf(sim, striker.c.side).byId.get(action.target);
    const there = target.able && strikeReaches(sim, striker, target.at);
    blows.push({
      striker,
      target,
      from: striker.c.tile,
      to: known !== undefined && known.able ? known.c.tile : target.c.tile,
      chance: there
        ? strikeChance(sim, striker, target, wasInFrontOf(sim, target, standing, striker.c.tile))
        : null,
    });
  }
  return blows;
}

/**
 * TDETECT, Given away: the Combatants that show themselves in this Tick, whatever the Detection chance: those that make a
 * Fire which makes a shot, or whose Release of a `launched` Explosive takes effect, while an opponent has them in
 * sight; those that make a Blow, and those at which one is made; and those into which an opponent would walk.
 */
function givenAway(
  sim: Sim,
  fires: readonly FireOfTick[],
  releases: readonly ReleaseOfTick[],
  blows: readonly BlowOfTick[],
  bumped: readonly Unit[],
): Set<Unit> {
  const shown = new Set(bumped);
  const loud = [
    ...fires.filter((fire) => fire.sighted !== null).map((fire) => fire.shooter),
    ...releases.filter((release) => release.explosive.delivery === 'launched').map((release) => release.unit),
  ];
  for (const unit of loud) {
    if (!isSpotted(sim, unit) && isInSight(sim, unit)) {
      shown.add(unit);
    }
  }
  for (const { striker, target, chance } of blows) {
    shown.add(striker);
    if (chance !== null) {
      shown.add(target);
    }
  }
  return shown;
}

/**
 * TAI, Retreat of the Agents' side: the Combat rating (COMBAT, Combat rating) of a side of a Tactical combat as it
 * stands, i.e. of its Combatants Able to fight: the effective skill of each is
 * Round down(`shooting_accuracy` × current health / `health`), and its effective max health its `health`.
 */
export function ratingOf(sim: Sim, side: Side): number {
  return rateSide(
    sim.units
      .filter((unit) => unit.able && !unit.standIn && unit.c.side === side)
      .map(({ c }) => {
        const { health, shootingAccuracy } = c.attributes;
        return {
          effectiveSkill: Math.floor((shootingAccuracy * c.healthHundredths) / (100 * health)),
          state: {
            skillHundredths: 100 * shootingAccuracy,
            currentHealthHundredths: c.healthHundredths,
            maxHealth: health,
            exactExhaustionHundredths: c.exhaustionHundredths,
            weaponDamage: c.weaponDamage,
            armor: c.effectiveArmor,
          },
        };
      }),
    sim.build.combatParameters,
    side,
  );
}

function end(sim: Sim, outcome: CombatOutcome): void {
  sim.stage = 'ended';
  sim.outcome = outcome;
  sim.log.push({ time: sim.time, kind: 'end', outcome });
}

/**
 * TCOMBAT, End of a Tactical combat: the checks made after each Tick, in their order. Won: no Enemy is Able to fight.
 * Wiped: no Agent is. Retreated: the Agents' side is retreating, and every Agent Able to fight stands on a Tile of the
 * Starting area of the Agents' side and makes no Step. Out of time: the time is `time_limit`, and the Combat outcome
 * is Retreated.
 */
export function checkEnd(sim: Sim): void {
  const anyAble = (side: Side): boolean => sim.units.some((unit) => unit.able && unit.c.side === side);
  if (!anyAble('enemies')) {
    end(sim, 'Won');
  } else if (!anyAble('agents')) {
    end(sim, 'Wiped');
  } else if (
    (sim.retreating &&
      sim.units.every(
        (unit) =>
          unit.c.side !== 'agents' ||
          !unit.able ||
          (areaOf(sim.ground, unit.at) === 'agents' && unit.c.action?.kind !== 'step'),
      )) ||
    sim.time >= sim.rules.timeLimit
  ) {
    end(sim, 'Retreated');
  }
}

/**
 * TCOMBAT, Shots, Aim: in every Tick of an Aim, and of the Fires that follow it, the shooter has the Facing nearest to
 * the direction from its Tile to the Tile of the target. An Aim is broken off in the Tick in which the side of the
 * shooter has no Contact of the target or the shooter has no Line of fire to it, and the Shoot fails with it, so that a
 * Reaction falls due for the shooter after its reaction delay. Both are read from the state as the Tick found it.
 */
function followTargets(sim: Sim): void {
  const facings: (readonly [Unit, Facing])[] = [];
  for (const unit of sim.units) {
    const action = unit.c.action;
    if (!unit.able || action === null || (action.kind !== 'aim' && action.kind !== 'fire')) {
      continue;
    }
    const picture = pictureOf(sim, unit.c.side);
    const target = picture.byId.get(action.target);
    const known = target !== undefined && target.able;
    if (action.kind === 'aim' && (!known || !lineOfFire(picture, unit, target).visible)) {
      unit.c.action = null;
      if (unit.c.order !== null && unit.c.order.kind === 'shoot') {
        loseOrder(sim, unit, sim.time, true);
      }
      continue;
    }
    if (known) {
      facings.push([unit, facingNearest(target.c.tile.x - unit.c.tile.x, target.c.tile.y - unit.c.tile.y)]);
    }
  }
  // Bodies: a body is that of its Facing, so the Facings change once every Line of fire has been read.
  turn(sim, facings);
}

/** Gives Combatants their Facings, and tells that a body changed when one of them has another Facing by it. */
function turn(sim: Sim, facings: readonly (readonly [Unit, Facing])[]): void {
  let turned = false;
  for (const [unit, facing] of facings) {
    if (unit.c.facing !== facing) {
      unit.c.facing = facing;
      turned = true;
    }
  }
  if (turned) {
    bodiesChanged(sim);
  }
}

/**
 * TAI, Tactical AI in the Session API, Decision trace: a decision of this Tick, as the trace records it, by the state
 * the Tick found: why it fell due, i.e. what set the time kept for it where that came no later than
 * rethink_time after its last decision, and rethink_time otherwise; what it weighed; and the Tactical order it gave.
 */
function traceDecision(sim: Sim, unit: Unit, { weighed, decision }: Thought): void {
  if (sim.trace === null || weighed === null) {
    return;
  }
  const { ai } = unit.c;
  const byEvent = ai.decideAt !== null && ai.decideAt <= ai.decided + sim.ai.rethinkTime;
  const due = byEvent ? (sim.traceDue?.[unit.c.id] ?? 'rethink') : 'rethink';
  sim.trace.push({
    kind: 'decision',
    time: sim.time,
    combatant: unit.c.id,
    side: unit.c.side,
    task: unit.c.task,
    due,
    standing: unit.c.tile,
    ...weighed,
    order: decision.order,
  });
}

/**
 * TAI, Decisions: each side makes at most one decision in a Tick, and none in a Tick less than decision_interval after
 * the Tick of its last one: of the decisions that its Combatants are due, the one that fell due first, and among those
 * that fell due in the same Tick, the one of the first Combatant in the order of the Combatants; the others stay due.
 * The decisions of both sides are made by the state the Tick found, and then each Combatant is given its Tactical order;
 * so each decision counts the Tactical orders that the earlier decisions of its side gave. A decision falls due at the time kept for the Combatant, and in any case
 * rethink_time after its last decision; one that falls due while the Combatant makes a Step, a Rotation, a Release, a
 * Fire, a Recover, or a Blow waits until that has taken effect. Once a decision is made, every delay that was running
 * ends.
 */
function decideAll(sim: Sim): void {
  const decisions: (readonly [Unit, Decision])[] = [];
  // TAI, Explosive tokens: a Use explosive that a decision or a Reaction of this Tick comes to spends an Explosive
  // token of its side before it is given, so that two of one Tick do not spend the last one twice. One that a Combatant
  // comes to while it has a Use explosive that spent one takes that one.
  sim.tokensSpent.agents = 0;
  sim.tokensSpent.enemies = 0;
  const spend = (unit: Unit, request: TacticalOrderRequest | null): void => {
    const order = unit.c.order;
    if (
      request !== null &&
      request.kind === 'bomb' &&
      !(order !== null && order.token === true && !order.fired)
    ) {
      sim.tokensSpent[unit.c.side] += 1;
    }
  };
  // TAI, Plans: each Combatant of a side that makes Plans does what its Job asks for as soon as something has it think
  // of that again: its Plan is made, so there is nothing to weigh that would have to wait for its turn.
  const jobOrders: (readonly [Unit, JobOrder])[] = [];
  for (const side of SIDES) {
    if (!sim.aiOn[side] || !makesPlans(sim, side)) {
      continue;
    }
    const picture = pictureOf(sim, side);
    for (const unit of sim.units) {
      const { action, ai } = unit.c;
      if (
        unit.c.side !== side ||
        !decidesFor(sim, unit) ||
        (action !== null && (neverBrokenOff(action) || action.kind === 'release')) ||
        Math.min(ai.decideAt ?? Infinity, ai.reactAt ?? Infinity, ai.decided + sim.ai.rethinkTime) > sim.time
      ) {
        continue;
      }
      const doing = probing.on ? probeStart('tai.job') : 0;
      const given = orderOfJob(picture, unit);
      if (probing.on) {
        probeEnd('tai.job', doing);
      }
      jobOrders.push([unit, given]);
      spend(unit, given.order);
    }
  }
  for (const side of SIDES) {
    const last = sim.lastDecision[side];
    if (
      !sim.aiOn[side] ||
      makesPlans(sim, side) ||
      (last !== null && sim.time < last + sim.ai.decisionInterval)
    ) {
      continue;
    }
    let first: Unit | null = null;
    let firstDue = Infinity;
    for (const unit of sim.units) {
      const { action, ai } = unit.c;
      if (
        unit.c.side !== side ||
        !decidesFor(sim, unit) ||
        (action !== null && (neverBrokenOff(action) || action.kind === 'release'))
      ) {
        continue;
      }
      const dueAt = Math.min(ai.decideAt ?? Infinity, ai.decided + sim.ai.rethinkTime);
      if (dueAt <= sim.time && dueAt < firstDue) {
        first = unit;
        firstDue = dueAt;
      }
    }
    if (first !== null) {
      const deciding = probing.on ? probeStart('tai.decide') : 0;
      const picture = pictureOf(sim, side);
      const thought = think(picture, first);
      if (probing.on) {
        probeEnd('tai.decide', deciding);
      }
      sim.lastDecision[side] = sim.time;
      traceDecision(picture, first, thought);
      decisions.push([first, thought.decision]);
      spend(first, thought.decision.order);
    }
  }
  // TAI, Reactions: a Reaction is made, in the Tick it falls due and whatever decision_interval says, for a Combatant
  // that the Tactical AI decides for and that has no Go to. It waits while a Step, a Rotation, a Release, a Fire, a
  // Recover, or a Blow of the Combatant is under way, and a decision made before it ends it.
  const reactions: (readonly [Unit, TacticalOrderRequest | null])[] = [];
  const decided = new Set(decisions.map(([unit]) => unit));
  for (const unit of sim.units) {
    const { order, action, ai } = unit.c;
    if (ai.reactAt === null || ai.reactAt > sim.time || makesPlans(sim, unit.c.side)) {
      continue;
    }
    const side = unit.c.side;
    if (!decidesFor(sim, unit) || (order !== null && order.kind === 'goTo') || decided.has(unit)) {
      unit.c.ai = { ...ai, reactAt: null };
      continue;
    }
    if (action !== null && (neverBrokenOff(action) || action.kind === 'release')) {
      continue;
    }
    const reacting = probing.on ? probeStart('tai.react') : 0;
    const picture = pictureOf(sim, side);
    const reaction = reactionOf(picture, unit);
    reactions.push([unit, reaction]);
    if ((reaction === null || reaction.kind === 'face') && facesMasked(picture, unit)) {
      // Masked: a Reaction that finds nothing to shoot, strike, or throw at while an opponent is Masked brings a
      // decision after a further reaction_delay, unless the one in its way only passes by meanwhile.
      decideBy(sim, unit, sim.time + delayOf(sim, unit), 'masked');
    }
    spend(unit, reaction);
    if (probing.on) {
      probeEnd('tai.react', reacting);
    }
  }
  /** Once a decision is made, every delay that was running ends, and with it what set its time. */
  const isDecided = (unit: Unit): void => {
    unit.c.ai = { decided: sim.time, decideAt: null, reactAt: null };
    if (sim.traceDue !== null) {
      const done = unit.c.id;
      sim.traceDue = Object.fromEntries(Object.entries(sim.traceDue).filter(([id]) => id !== done));
    }
  };
  for (const [unit, { order, way }] of jobOrders) {
    isDecided(unit);
    if (order !== null) {
      giveOrder(sim, unit, order, 'ai', way);
      markUseExplosive(unit, true);
    } else if (unit.c.order !== null) {
      unit.c.order = null;
      breakOff(unit);
    }
  }
  for (const [unit, request] of reactions) {
    unit.c.ai = { ...unit.c.ai, reactAt: null };
    // A Reaction that gives the Tactical order the Combatant already has changes nothing, and one that gives none
    // leaves it to the Tactical order it has. A Face toward the Facing, with the Kneeling and the Lean, that the
    // Combatant already has would change nothing either, and would end at once and so bring another Reaction.
    const { c } = unit;
    if (
      request !== null &&
      !(
        request.kind === 'face' &&
        c.order === null &&
        request.facing === c.facing &&
        request.kneeling === c.kneeling &&
        request.lean === c.lean
      )
    ) {
      giveOrder(sim, unit, request, 'ai');
      markUseExplosive(unit, false);
    }
  }
  for (const [unit, { order: request, keepsTile }] of decisions) {
    isDecided(unit);
    if (keepsTile) {
      // TAI, Bounding overwatch, Move of the Bound: a Bounding Combatant has made its move of the Bound once a decision has it keep the Tile it
      // stands on.
      unit.c.boundFrom = null;
    }
    if (request !== null) {
      giveOrder(sim, unit, request, 'ai');
      markUseExplosive(unit, true);
    } else {
      // Tactical order of a decision: a Combatant that is given no Tactical order waits.
      unit.c.order = null;
      breakOff(unit);
    }
  }
}

/**
 * Marks the Use explosive that the Tactical AI gave a Combatant: TAI, Explosive tokens: as one that spent an Explosive
 * token of its side; and, where a decision gave it, TAI, Decisions: as one once which ends or fails the next decision
 * falls due.
 */
function markUseExplosive(unit: Unit, byDecision: boolean): void {
  const given = unit.c.order;
  if (
    given !== null &&
    given.kind === 'bomb' &&
    given.by === 'ai' &&
    (given.token !== true || (byDecision && given.decision !== true))
  ) {
    unit.c.order = {
      ...given,
      token: true,
      ...(byDecision || given.decision === true ? { decision: true } : {}),
    };
  }
}

/**
 * TCOMBAT, Spread: what the start of a Tactical action does to the weapon of a Combatant. A weapon is settled no more
 * once its Combatant starts a Step, a Kneel, a Stand up, a Lean out, a Lean back, or a Lower. An Aim at the target on
 * which the weapon is settled starts from the Spread the weapon has, and at most from `start`; every other Aim
 * settles the weapon on its target with a Spread of `start`. The Fire of an Aim that lasts no time starts as that Aim
 * does.
 */
function settleAtStart(unit: Unit, action: TacticalAction): void {
  const c = unit.c;
  switch (action.kind) {
    case 'step':
    case 'kneel':
    case 'standUp':
    case 'leanOut':
    case 'leanBack':
    case 'lower':
      c.settled = null;
      break;
    case 'aim':
    case 'fire': {
      const start = startSpread(c.handling, unit.factors.shootingAccuracy);
      const settled = c.settled !== null && c.settled.target === action.target ? c.settled.spread : null;
      c.settled = { target: action.target, spread: aimStart(settled, start) };
      break;
    }
    default:
      break;
  }
}

/** What the Tactical actions that start in a Tick bring with them. */
interface Started {
  /**
   * The Facings that they give their Combatants, e.g. that of the direction a Step goes. The Tick gives them once it
   * has read its Fires, its Releases, and its Blows, which are made by the state it found.
   */
  readonly facings: (readonly [Unit, Facing])[];
  /** The Combatants, not Spotted, that keep an opponent from a Step, since they stand on its Tile or go to it. */
  readonly bumped: Unit[];
}

/**
 * TCOMBAT, Tactical orders: each Combatant that makes no Tactical action does what its Tactical order asks next, all
 * by the state the Tick found. Time, One Tile, several Steps: where several Combatants would start a Step to the same
 * Tile, the Step winner, a random outcome that derives from the seed, starts it, and the others start no Tactical
 * action in that Tick. Its Path goes by what its side knows, and a Step starts only to a Tile that is truly free.
 */
function startActions(sim: Sim, found: readonly Standing[]): Started {
  const { held } = tilesInUse(sim, null);
  const closed = {
    agents: tilesInUse(pictureOf(sim, 'agents'), null).closed,
    enemies: tilesInUse(pictureOf(sim, 'enemies'), null).closed,
  };
  const starts: { readonly unit: Unit; readonly next: Next & { readonly kind: 'start' } }[] = [];
  const bumped: Unit[] = [];
  for (const unit of sim.units) {
    const { order, side } = unit.c;
    if (!unit.able || unit.c.action !== null || (order === null && !isDucking(unit.c))) {
      continue;
    }
    const next = nextOf(pictureOf(sim, side), unit, held, closed[side]);
    if (next.kind === 'start') {
      starts.push({ unit, next });
    } else if (next.kind === 'wait') {
      const hidden = next.for === undefined ? undefined : hiddenOn(sim, side, next.for);
      if (hidden !== undefined) {
        bumped.push(hidden);
      }
    } else if (order !== null) {
      if (next.kind === 'done' && order.kind === 'goTo') {
        // TAI, Bounding overwatch, Move of the Bound: its Go to ends on the Tile it names.
        unit.c.boundFrom = null;
        // TAI, Decisions: a decision falls due at once when a Go to that a decision gave it ends.
        if (order.by === 'ai') {
          decideBy(sim, unit, sim.time, 'goToEnded');
        }
      }
      loseOrder(sim, unit, sim.time, next.kind === 'failed');
    }
  }
  const contested = new Map<number, Unit[]>();
  for (const { unit, next } of starts) {
    if (next.action.kind === 'step') {
      const to = tileIndex(sim.ground, next.action.to);
      contested.set(to, [...(contested.get(to) ?? []), unit]);
    }
  }
  const stopped = new Set<Unit>();
  for (const [to, units] of contested) {
    if (units.length > 1) {
      const roll = seededRandom(seedRng(`${sim.from.seed}#step#${sim.time}#${to}`), []);
      const goes = units[roll.uniform('tcombat.step', 0, units.length - 1)];
      for (const unit of units) {
        if (unit !== goes) {
          stopped.add(unit);
        }
      }
    }
  }
  const facings: (readonly [Unit, Facing])[] = [];
  for (const { unit, next } of starts) {
    if (stopped.has(unit)) {
      continue;
    }
    const c = unit.c;
    c.action = next.action;
    if (next.facing !== null) {
      facings.push([unit, next.facing]);
    }
    settleAtStart(unit, next.action);
  }
  // Course of a Tactical combat: an Aim is held with the Spread of a shot in the Tick in which it started.
  for (const unit of sim.units) {
    const { action, side } = unit.c;
    if (action === null || action.kind !== 'aim' || action.started !== sim.time) {
      continue;
    }
    const picture = pictureOf(sim, side);
    const known = picture.byId.get(action.target);
    if (known !== undefined) {
      const standing = found[known.place];
      const startSpread = fireSpreadOf(picture, unit, known, standing?.spotted === true ? standing : known.c);
      unit.c.action = { ...action, startSpread };
    }
  }
  return { facings, bumped };
}

/** What the Tactical actions of a Tick came to, beyond what each did to its own Combatant. */
interface Progress {
  /** Whether a Combatant ended a Step, so that it stands on another Tile. */
  moved: boolean;
  doorOpened: boolean;
  /** The Combatants whose Go to that a decision gave them ended on the Tile it names. */
  readonly arrived: Unit[];
  /** TDETECT, Hearing: what took effect that is heard. */
  readonly noises: Noise[];
}

/** Ends the Tactical order of a Combatant when the Tactical action that just ended completed it. */
function settleOrder(sim: Sim, unit: Unit, recovered: boolean, result: Progress): void {
  const c = unit.c;
  const order = c.order;
  if (order === null) {
    return;
  }
  const done =
    order.kind === 'goTo'
      ? unit.at === tileIndex(sim.ground, order.tile)
      : order.kind === 'face'
        ? c.facing === order.facing && c.kneeling === order.kneeling && c.lean === order.lean && c.raised
        : order.kind === 'bomb' || order.kind === 'strike'
          ? // Use explosive ends when its Release has taken effect, and Strike after its Blow.
            order.fired
          : order.fired && recovered;
  if (done) {
    if (order.kind === 'goTo') {
      // TAI, Bounding overwatch, Move of the Bound: a Bounding Combatant has made its move of the Bound once its Go
      // to ends on the Tile it names.
      unit.c.boundFrom = null;
      if (order.by === 'ai') {
        result.arrived.push(unit);
      }
    }
    loseOrder(sim, unit, sim.time + TICK, false);
  }
}

/**
 * TCOMBAT, Spread, Crossing: how fast a target crosses the view of a shooter, in degrees for each Time Unit: 0 while
 * the target makes no Step, and otherwise the angle, seen from the centre of the Tile of the shooter, between the
 * centres of the Tile that the target leaves and the Tile it goes to, divided by the time of the Step in Time Units.
 * `found` is the target as the Tick found it, and one that was not Spotted then makes no Step that its side knows of.
 */
function crossingOf(sim: Sim, shooter: Unit, found: Standing): number {
  const step = found.action;
  if (!found.spotted || step === null || step.kind !== 'step') {
    return 0;
  }
  const from = shooter.c.tile;
  const leaves = tileAt(sim.ground, found.at);
  const angle = angleBetween(from.x, from.y, leaves.x, leaves.y, step.to.x, step.to.y);
  return stepCrossing(angle, step.ends - step.started);
}

/**
 * TCOMBAT, Tactical orders: whether a Fire is one of the Fires of the Shoot its Combatant has, i.e. whether that Shoot
 * was given before the Aim of the Fire completed. A Shoot that is given while a Fire is under way would have the
 * Combatant start an Aim, so the Fire is none of its own: it takes effect, its Recover follows it, and no further Fire
 * does. The first Fire of a Shot type starts when its Aim has completed; one that follows an Aim which lasts no time
 * starts in the Tick in which its Shoot has it start, and every other one a Tick after the last Tick in which its
 * Shoot could have been given.
 */
function ownsFire(sim: Sim, unit: Unit, action: FireAction): boolean {
  const order = unit.c.order;
  if (
    order === null ||
    order.kind !== 'shoot' ||
    order.fired ||
    order.target !== action.target ||
    order.shotType !== action.shotType
  ) {
    return false;
  }
  const first = action.started - (action.fire === 0 ? 0 : TICK + (action.fire - 1) * sim.rules.burstInterval);
  return aimTime(sim.rules, unit.c.handling, action.shotType) === 0
    ? order.given <= first
    : order.given < first;
}

/**
 * TCOMBAT, Tactical actions: every Tactical action under way goes on by one Tick, and those that end take effect.
 * Each Tick of an Aim narrows the Spread of the weapon. `found` is each Combatant as the Tick found it, `fires` the
 * Fires that take effect in the Tick, and `releases` the Releases that do.
 */
function progress(
  sim: Sim,
  found: readonly Standing[],
  fires: readonly FireOfTick[],
  releases: readonly ReleaseOfTick[],
): Progress {
  const result: Progress = { moved: false, doorOpened: false, arrived: [], noises: [] };
  const after = sim.time + TICK;
  const rules = sim.rules;
  let bodies = false;
  for (const unit of sim.units) {
    const c = unit.c;
    const action = c.action;
    if (action === null) {
      continue;
    }
    // Doors: the Door is an Open Door once door_opening_time of its Step has passed.
    if (action.kind === 'step' && action.door !== null && action.doorOpensAt !== null) {
      const door = action.door;
      if (after >= action.doorOpensAt && !sim.openDoors.some((open) => sameEdge(open, door))) {
        sim.openDoors.push(door);
        result.doorOpened = true;
      }
    }
    if (action.kind === 'aim' && c.settled !== null) {
      // Spread, Narrowing: each Tick of an Aim gives the weapon the Spread of the rule, at the pace of the Tick.
      const target = sim.byId.get(action.target);
      const targetFound = target === undefined ? undefined : found[target.place];
      const crossing = targetFound === undefined ? 0 : crossingOf(sim, unit, targetFound);
      const accuracy = unit.factors.shootingAccuracy;
      const pace = aimPace(rules, c.handling, accuracy, c.kneeling, crossing);
      const best = bestSpread(c.handling, accuracy);
      c.settled = { target: c.settled.target, spread: narrowed(c.settled.spread, best, pace, c.handling) };
    }
    if (after < action.ends) {
      continue;
    }
    c.action = null;
    switch (action.kind) {
      case 'step':
        exertStep(sim, unit, action.stepType, c.tile.x !== action.to.x && c.tile.y !== action.to.y);
        result.noises.push(stepNoise(sim, unit, action.stepType, action.door !== null));
        c.left = { tile: c.tile, at: after };
        c.lastStep = { stepType: action.stepType, at: after };
        c.tile = action.to;
        unit.at = tileIndex(sim.ground, action.to);
        result.moved = true;
        bodies = true;
        break;
      case 'rotation':
        c.facing = action.to;
        bodies = true;
        break;
      case 'kneel':
        c.kneeling = true;
        bodies = true;
        break;
      case 'standUp':
        c.kneeling = false;
        bodies = true;
        break;
      case 'leanOut':
        c.lean = action.to;
        bodies = true;
        break;
      case 'leanBack':
        c.lean = null;
        bodies = true;
        break;
      case 'raise':
        c.raised = true;
        bodies = true;
        break;
      case 'lower':
        c.raised = false;
        bodies = true;
        break;
      case 'aim':
        // Fire: the first Fire follows a completed Aim at once, and lasts one Tick.
        c.action = {
          kind: 'fire',
          started: after,
          ends: after + TICK,
          target: action.target,
          shotType: action.shotType,
          fire: 0,
        };
        break;
      case 'fire': {
        const made = fires.some((fire) => fire.shooter === unit && fire.sighted !== null);
        const owned = ownsFire(sim, unit, action);
        if (made) {
          result.noises.push(shotNoise(sim, unit));
        }
        if (made && c.settled !== null) {
          // Spread, Kick: each Fire, once its shot is made, widens the Spread of the weapon.
          const start = startSpread(c.handling, unit.factors.shootingAccuracy);
          c.settled = {
            target: c.settled.target,
            spread: kicked(rules, c.handling, c.settled.spread, start, c.kneeling),
          };
        }
        if (made && owned && action.fire + 1 < rules.shotTypes[action.shotType].fires) {
          // Each further Fire of the Shot type follows the one before it, and lasts `burst_interval`.
          c.action = {
            kind: 'fire',
            started: after,
            ends: after + rules.burstInterval,
            target: action.target,
            shotType: action.shotType,
            fire: action.fire + 1,
          };
          break;
        }
        // Recover follows the last Fire, and a Fire that made no shot is the last.
        c.action = { kind: 'recover', started: after, ends: after + c.handling.recover };
        if (owned && c.order !== null) {
          c.order = { ...c.order, fired: true };
        }
        break;
      }
      case 'recover':
        break;
      case 'blow':
        exertBlow(sim, unit);
        result.noises.push(blowNoise(sim, unit));
        if (c.order !== null && c.order.kind === 'strike' && c.order.target === action.target) {
          c.order = { ...c.order, fired: true };
        }
        break;
      case 'release': {
        const release = releases.find((entry) => entry.unit === unit);
        if (release === undefined) {
          break;
        }
        // Release: the Combatant carries one fewer of the Explosive, and the Explosive is under way: nothing moves
        // it, stops it, or sets it off sooner, whatever becomes of the Combatant that sent it.
        const { explosive, landing, place } = release;
        if (explosive.delivery === 'thrown') {
          exertThrow(sim, unit);
        } else if (explosive.delivery === 'launched') {
          result.noises.push(shotNoise(sim, unit));
        }
        c.explosives = Object.fromEntries(
          Object.entries(c.explosives)
            .map(([id, count]) => [id, id === explosive.id ? count - 1 : count] as const)
            .filter(([, count]) => count > 0),
        );
        const bursts = after + timeToBlast(explosive, place.from, place.point);
        sim.underWay.push({
          explosive: explosive.id,
          by: c.id,
          tile: action.tile,
          from: place.from,
          point: place.point,
          over: place.over,
          released: after,
          bursts,
        });
        sim.log.push({
          time: after,
          kind: 'release',
          combatant: c.id,
          explosive: explosive.id,
          tile: action.tile,
          landing,
          from: place.from,
          point: place.point,
          bursts,
        });
        const order = c.order;
        if (
          order !== null &&
          order.kind === 'bomb' &&
          order.explosive === explosive.id &&
          order.tile.x === action.tile.x &&
          order.tile.y === action.tile.y
        ) {
          c.order = { ...order, fired: true };
          // TAI, Explosive tokens: the Explosive token it spent comes back explosive_token_time after the Release takes
          // effect.
          if (order.token === true) {
            const tactician = sim.tacticians[c.side];
            tactician.tokensBack = [...tactician.tokensBack, after + sim.ai.explosiveTokenTime];
          }
        }
        break;
      }
    }
    if (action.kind !== 'aim' && action.kind !== 'fire') {
      settleOrder(sim, unit, action.kind === 'recover', result);
    }
  }
  if (bodies) {
    bodiesChanged(sim);
  }
  return result;
}

const HALF = ratio(1, 2);

/**
 * TCOMBAT, Combatants, Invincible: what a hit, a Blast, or a burn takes from a Combatant: for an invincible one, no
 * Armor removed and no Health removed, with the damage outcome as it was; for any other, what the effects say.
 */
const spared = (unit: Unit, effects: HitResolution): HitResolution =>
  unit.c.invincible === true
    ? { damage: effects.damage, armorRemoved: 0, healthRemovedHundredths: 0 }
    : effects;

/**
 * TCOMBAT, Effects of a shot, Armor and health and Evaluation: what a hit takes from a Combatant, and the Stun that a
 * Blow or a Blast adds to it. It says what the Combatant is then.
 */
function take(sim: Sim, unit: Unit, hit: HitResolution, stunAdded: number): TacticalHarmRecord {
  const effects = spared(unit, hit);
  const wasAble = unit.able;
  unit.c.currentArmor -= effects.armorRemoved;
  stun(unit, stunAdded);
  if (effects.healthRemovedHundredths > 0) {
    unit.c.healthHundredths -= effects.healthRemovedHundredths;
    wounded(sim, unit);
  }
  return {
    combatant: unit.c.id,
    damage: effects.damage,
    stun: unit.c.invincible === true ? 0 : stunAdded,
    armorRemoved: effects.armorRemoved,
    healthRemovedHundredths: effects.healthRemovedHundredths,
    left: unit.c.condition,
    fell: wasAble && !unit.able,
  };
}

/**
 * TSTRAIN, Suppression of a shot: what a shot that went from one point to another adds to each opponent of its shooter
 * that was Able to fight as the Tick found it, by how near the way of the shot passes the middle of the Tile on which
 * that opponent then stood. The distance to the Combatant the shot hit is 0.
 */
function suppressAlong(
  sim: Sim,
  found: readonly Standing[],
  shooter: Unit,
  from: VoxelPoint,
  to: VoxelPoint,
  struck: Unit | null,
): void {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const square = dx * dx + dy * dy;
  for (const unit of sim.units) {
    const standing = found[unit.place];
    if (unit.c.side === shooter.c.side || standing === undefined || !standing.able) {
      continue;
    }
    let distance = 0;
    if (unit !== struck) {
      const middle = middleOf(tileAt(sim.ground, standing.at));
      const x = middle.x - from.x;
      const y = middle.y - from.y;
      const along = square === 0 ? 0 : Math.max(0, Math.min(1, (x * dx + y * dy) / square));
      distance = Math.sqrt((x - along * dx) ** 2 + (y - along * dy) ** 2) / TILE_VOXELS;
    }
    suppress(unit, shotSuppression(sim, shooter, unit, distance));
  }
}

/**
 * TCOMBAT, Strikes: the Blows of a Tick, in the order of their strikers. Each hits with its Strike chance, a random
 * outcome that derives from the seed, and one that hits has the effects of a shot with an effective weapon damage of
 * `blow_damage` and stuns its target. Like the shots of the Tick, they take effect together.
 */
function resolveBlows(sim: Sim, blows: readonly BlowOfTick[]): void {
  for (const { striker, target, from, to, chance } of blows) {
    let harm: TacticalHarmRecord | null = null;
    if (chance !== null) {
      const random = seededRandom(seedRng(`${sim.from.seed}#blow#${sim.time}#${striker.c.id}`), []);
      if (random.chance('tcombat.blow', ratio(chance, 1000))) {
        const hit = resolveHit(
          {
            attacker: striker.c.id,
            damageBounds: damageBounds(sim.rules.blowDamage, sim.build.combatParameters),
            currentArmor: target.c.currentArmor,
            currentHealthHundredths: target.c.healthHundredths,
          },
          random,
        );
        harm = take(sim, target, hit, sim.strain.blowStun);
      }
    }
    sim.log.push({
      time: sim.time + TICK,
      kind: 'blow',
      striker: striker.c.id,
      target: target.c.id,
      from,
      to,
      strikeChance: chance,
      harm,
    });
  }
}

/**
 * TCOMBAT, What a shot hits: makes the shots of the Fires of a Tick, in the fixed order of their shooters. Each shot
 * leaves the middle of the Weapon voxel along the line to the Aim point, turned aside by a random outcome: with a
 * Probability of 1/2 it lies at most half the Spread of the shot away from that line, and otherwise more than half of
 * it and at most the whole, and within either every direction is as likely as any other. It ends at the first thing
 * that stops its line, and a Combatant it hits takes the effects of a shot (Effects of a shot), by the one resolution
 * of a hit that an attack of a Combat has. Every shot of the Tick is stopped by the bodies as the Tick found them, so
 * a shooter that another shot of the same Tick fells still shoots.
 */
function resolveShots(
  sim: Sim,
  found: readonly Standing[],
  fires: readonly FireOfTick[],
  groundFound: Ground,
  randomOf: ShotRandom,
): void {
  const after = sim.time + TICK;
  for (const fire of fires) {
    const { shooter, target, action, sighted } = fire;
    if (fire.held) {
      continue;
    }
    const shots: TacticalShotRecord[] = [];
    if (sighted !== null) {
      const random = randomOf(sim.from.seed, sim.shots);
      // A Weapon handling with `pellets` makes that many shots at the one Aim point, each with its own direction.
      const count = shooter.c.handling.pellets ?? 1;
      for (let shot = 0; shot < count; shot += 1) {
        const inner = random.chance('tcombat.shot.half', HALF);
        const part = random.uniform('tcombat.shot.distance', 0, 999_999) / 1_000_000;
        const bearing = (random.uniform('tcombat.shot.bearing', 0, 359_999) / 180_000) * Math.PI;
        const line = shotLine(sighted.seen, sighted.spread, strayOf(inner, part), bearing);
        const end = traceShot(groundFound.fire, sighted.muzzle, line, sighted.bodies);
        const stop = end.stop;
        const struck = stop.kind === 'body' ? (sighted.owners[stop.body] as Unit) : null;
        suppressAlong(sim, found, shooter, sighted.muzzle, end.at, struck);
        if (stop.kind !== 'body' || struck === null) {
          shots.push({
            at: end.at,
            hit: stop.kind === 'rim' ? 'nothing' : stop.kind === 'ground' ? 'ground' : 'piece',
            combatant: null,
            piece: stop.kind === 'edge' || stop.kind === 'tile' ? stop.piece : null,
            damage: null,
            armorRemoved: 0,
            healthRemovedHundredths: 0,
            left: null,
            fell: false,
          });
          continue;
        }
        const resolved = resolveHit(
          {
            attacker: shooter.c.id,
            damageBounds: { lo: shooter.c.leastDamage, hi: shooter.c.greatestDamage },
            currentArmor: struck.c.currentArmor,
            currentHealthHundredths: struck.c.healthHundredths,
          },
          random,
        );
        const { damage, armorRemoved, healthRemovedHundredths, left, fell } = take(sim, struck, resolved, 0);
        shots.push({
          at: end.at,
          hit: struck === target ? 'target' : 'combatant',
          combatant: struck.c.id,
          piece: null,
          damage,
          armorRemoved,
          healthRemovedHundredths,
          left,
          fell,
        });
      }
    }
    sim.shots += 1;
    sim.log.push({
      time: after,
      kind: 'fire',
      shooter: shooter.c.id,
      target: target.c.id,
      shotType: action.shotType,
      fire: action.fire,
      from: fire.from,
      to: fire.to,
      muzzle: sighted?.muzzle ?? null,
      spread: sighted?.spread ?? null,
      hitChance: sighted?.hitChance ?? null,
      shots,
    });
    // TAI, Decisions and Reactions: a decision falls due for the target of a Fire that has a Go to after its reaction
    // delay, the longer one when the shooter stands on a Tile that does not lie in front of it, and a Reaction for one
    // that has none.
    if (target.able) {
      const at = after + delayOf(sim, target, inFrontOf(sim, target, fire.from));
      if (hasGoTo(target)) {
        decideBy(sim, target, at, 'firedAt');
      } else {
        reactBy(target, at);
      }
    }
  }
}

/**
 * TCOMBAT, Effects of a shot: a damage outcome of a Blast or of a burn takes from a Combatant what a shot that hits it
 * takes: its current armor absorbs what it can, and the rest removes current health.
 */
const harm = (sim: Sim, unit: Unit, damage: number, stunAdded = 0): TacticalHarmRecord =>
  take(sim, unit, damageEffects(damage, unit.c.currentArmor, unit.c.healthHundredths), stunAdded);

/** One Blast of a Tick, with what its steps came to. */
interface BlastOfTick {
  readonly underWay: ExplosiveUnderWay;
  readonly explosive: Explosive;
  pieces: readonly TacticalBlastPiece[];
  readonly harmed: TacticalHarmRecord[];
  tilesSetBurning: number;
}

/**
 * TCOMBAT, Blast: the Blasts of the Explosives that burst in this Tick, after its Fires, in the order their Releases
 * took effect. Each step is made for all of them before the next: first each breaks its Voxel columns, and the Pieces
 * of which more than half are broken fall; then each harms the Combatants Able to fight near it, with the Pieces as the
 * first step left them, and presses on the nerve of those around it (TSTRAIN, Suppression); then each that has a
 * `burn_radius` leaves its Burning Tiles. A Combatant that an earlier Blast of the Tick left not Able to fight is
 * harmed by no later one. Returns whether a Voxel column broke.
 */
function blastsOf(sim: Sim): boolean {
  const after = sim.time + TICK;
  const blasts: BlastOfTick[] = [];
  const stay: ExplosiveUnderWay[] = [];
  for (const underWay of sim.underWay) {
    const explosive = sim.explosives.get(underWay.explosive);
    if (underWay.bursts > after || explosive === undefined) {
      stay.push(underWay);
    } else {
      blasts.push({ underWay, explosive, pieces: [], harmed: [], tilesSetBurning: 0 });
    }
  }
  if (blasts.length === 0) {
    return false;
  }
  if (probing.on) {
    probeCount('blast', blasts.length);
  }
  sim.underWay = stay;
  let broke = false;
  for (const blast of blasts) {
    const breaking = breakingOf(sim.ground, sim.broken, blast.underWay.point, blast.explosive.breachRadius);
    if (breaking.pieces.length > 0) {
      blast.pieces = breaking.pieces;
      sim.broken = breaking.broken;
      // Every kept value that follows from the Pieces is formed again.
      regrounded(sim);
      broke = true;
    }
  }
  for (const blast of blasts) {
    const { point, from } = blast.underWay;
    for (const unit of sim.units) {
      if (!unit.able) {
        continue;
      }
      const done = blastHarm(sim.ground.fire, blast.explosive, point, from, struckBodyOf(sim, unit));
      if (harms(done)) {
        blast.harmed.push(harm(sim, unit, done.damage, done.stun));
      }
      const middle = middleOf(unit.c.tile);
      const distance = Math.sqrt((middle.x - point.x) ** 2 + (middle.y - point.y) ** 2) / TILE_VOXELS;
      suppress(unit, blastSuppression(sim, blast.explosive.blastRadius / 100, unit, distance));
    }
  }
  let burning: BurningTile[] | null = null;
  for (const blast of blasts) {
    const { burnRadius, burnTime } = blast.explosive;
    if (burnRadius === null || burnTime === null) {
      continue;
    }
    const tiles = burnedTiles(sim.ground, [], blast.underWay.over, blast.underWay.point, burnRadius);
    blast.tilesSetBurning = tiles.length;
    for (const index of tiles) {
      burning ??= [...sim.burning];
      const tile = tileAt(sim.ground, index);
      const place = burning.findIndex((entry) => entry.tile.x === tile.x && entry.tile.y === tile.y);
      const already = burning[place];
      if (already !== undefined) {
        // A Tile that burns already burns until the later of its two ends.
        burning[place] = { ...already, until: Math.max(already.until, after + burnTime) };
        continue;
      }
      burning.push({ tile, since: after, until: after + burnTime });
      // TAI, Decisions: the Tile on which a Combatant stands comes to be a Burning Tile.
      for (const unit of sim.units) {
        if (unit.able && unit.at === index) {
          decideBy(sim, unit, after + delayOf(sim, unit), 'burning');
        }
      }
    }
  }
  if (burning !== null) {
    setBurning(sim, burning);
  }
  for (const blast of blasts) {
    sim.log.push({
      time: after,
      kind: 'blast',
      explosive: blast.explosive.id,
      by: blast.underWay.by,
      point: blast.underWay.point,
      tile: blast.underWay.over,
      pieces: blast.pieces,
      harmed: blast.harmed,
      tilesSetBurning: blast.tilesSetBurning,
    });
  }
  return broke;
}

/**
 * TCOMBAT, Burning Tiles: what the flames do in this Tick, after its Blasts. A Door that is no Open Door, on an Edge
 * of a Tile that has burned for `door_burn_time`, burns through: all its Voxel columns break. And in each Tick whose
 * time is a multiple of `burn_interval`, each Combatant Able to fight that stands on a Burning Tile takes a damage
 * outcome of `burn_damage`. The time of a Tick is the time it leaves. Returns whether a Voxel column broke.
 */
function flamesOf(sim: Sim): boolean {
  const after = sim.time + TICK;
  const { burnInterval, burnDamage, doorBurnTime } = sim.rules;
  const doors: BrokenPiece[] = [];
  for (const { tile, since } of sim.burning) {
    if (after - since !== doorBurnTime) {
      continue;
    }
    for (const direction of DIRECTIONS) {
      const edge = edgeOf(tile, direction);
      // On the ground as it stands an Open Door is a Piece of the kind its Door opens as, so a Piece there of a kind
      // that opens is a Door that is no Open Door.
      const piece = edgePieceOn(sim.ground.layout, edge);
      if (
        piece === null ||
        piece.kind.opensAs === null ||
        doors.some((door) => 'edge' in door && sameEdge(door.edge, edge))
      ) {
        continue;
      }
      // All its Voxel columns break: those of its kind, with those of it that were broken already.
      const columns = new Set([
        ...brokenColumnsOf(sim.broken, { edge }),
        ...sim.build.pieces.form(piece.kind.id).columns,
      ]);
      doors.push({ edge, columns: [...columns].sort((a, b) => a - b) });
    }
  }
  if (doors.length > 0) {
    const broken: BrokenPiece[] = sim.broken.filter(
      (entry) =>
        !('edge' in entry && doors.some((door) => 'edge' in door && sameEdge(door.edge, entry.edge))),
    );
    sim.broken = [...broken, ...doors];
    regrounded(sim);
  }
  if (burnDamage > 0 && after % burnInterval === 0) {
    for (const unit of sim.units) {
      if (unit.able && sim.flames[unit.at] === 1) {
        sim.log.push({ time: after, kind: 'burn', ...harm(sim, unit, burnDamage) });
      }
    }
  }
  return doors.length > 0;
}

/**
 * TCOMBAT, Blasts: what bursts and what burns in this Tick, after its Fires: the Blasts of the Explosives that burst
 * in it, and then what the flames do. A Tile burns until just before the time `until`, so it is a Burning Tile no
 * more in the Tick that leaves that time. Returns whether a Voxel column broke, so that the ground is another.
 */
function burst(sim: Sim): boolean {
  const after = sim.time + TICK;
  if (sim.burning.some((tile) => tile.until <= after)) {
    setBurning(
      sim,
      sim.burning.filter((tile) => tile.until > after),
    );
  }
  const blew = sim.underWay.length > 0 && blastsOf(sim);
  const burned = sim.burning.length > 0 && flamesOf(sim);
  return blew || burned;
}

/**
 * Where each Combatant stood, by its place, whether a side knew of it, and whether it saw it, as a Tick found what that
 * side knew.
 */
type Known = readonly { readonly at: number; readonly able: boolean; readonly spotted: boolean }[];

const knownTo = (sim: Sim, side: Side): Known => {
  const { units } = pictureOf(sim, side);
  return sim.units.map(({ place }) => {
    const unit = units[place] as Unit;
    return { at: unit.at, able: unit.able, spotted: isSpotted(sim, unit) };
  });
};

/**
 * TAI, Decisions and Reactions: after its reaction delay, the longer one when that opponent then stands on a Tile that
 * does not lie in front of it, a decision falls due for a Combatant that has a Go to when its Tile comes to have the
 * Tile of an opponent in sight or one there comes to be Spotted, and a Reaction for one that has none when either
 * happens, when it ceases to have such a Tile in sight, or when the Contact of an opponent on one ends. An opponent is
 * one its side knows of, on the Tile it knows, and one of which its side comes to have a Contact comes to stand on that
 * Tile. `before` is what each side knew as the Tick found it, and `found` the Tactical combat then.
 */
function noticeSightChanges(
  sim: Sim,
  found: readonly Standing[],
  before: Readonly<Record<Side, Known>>,
  groundBefore: Ground,
): void {
  const sightBefore = groundBefore === sim.ground;
  const opponentsOf = (side: Side, changedOnly: boolean): number[] => {
    const { units } = pictureOf(sim, side);
    return sim.units
      .map(({ place }) => place)
      .filter((place) => {
        const other = units[place];
        const was = before[side][place];
        return (
          other !== undefined &&
          was !== undefined &&
          other.c.side !== side &&
          (!changedOnly ||
            other.at !== was.at ||
            other.able !== was.able ||
            isSpotted(sim, other) !== was.spotted)
        );
      });
  };
  const opponents = { agents: opponentsOf('agents', false), enemies: opponentsOf('enemies', false) };
  const changed = { agents: opponentsOf('agents', true), enemies: opponentsOf('enemies', true) };
  for (const unit of sim.units) {
    const unitBefore = found[unit.place];
    if (!unit.able || unitBefore === undefined) {
      continue;
    }
    const { units } = pictureOf(sim, unit.c.side);
    // What a Combatant that stands where it stood has in sight changes only by an opponent of which something changed.
    const stands = sightBefore && unitBefore.at === unit.at;
    for (const place of (stands ? changed : opponents)[unit.c.side]) {
      const other = units[place];
      const otherBefore = before[unit.c.side][place];
      if (other === undefined || otherBefore === undefined) {
        continue;
      }
      const was = otherBefore.able && hasSight(groundBefore, otherBefore.at, unitBefore.at, unit.sightRange);
      const is = other.able && hasSight(sim.ground, other.at, unit.at, unit.sightRange);
      const noticed = is && !otherBefore.spotted && isSpotted(sim, other);
      if (was !== is || noticed) {
        // An opponent whose Contact ended is looked for where it was.
        const seen = inFrontOf(sim, unit, tileAt(sim.ground, other.able ? other.at : otherBefore.at));
        const at = sim.time + delayOf(sim, unit, seen);
        if (!hasGoTo(unit)) {
          reactBy(unit, at);
        } else if (is) {
          decideBy(sim, unit, at, 'opponentSeen');
        }
      }
    }
  }
}

/**
 * TAI, Reactions: after its reaction delay, a Reaction falls due for a Combatant that neither goes nor shoots, strikes,
 * or throws once an opponent that was Masked for it is so no more, e.g. since the one in its way fell, went on, or came
 * to be Kneeling. `before` is what each side knew as the Tick found it, and `found` the Tactical combat then.
 */
function noticeClearedWays(
  sim: Sim,
  found: readonly Standing[],
  before: Readonly<Record<Side, Known>>,
): void {
  for (const side of SIDES) {
    if (!sim.aiOn[side]) {
      continue;
    }
    const own = sim.units.filter((unit) => unit.c.side === side && found[unit.place]?.able === true);
    const waiting = own.filter((unit) => {
      const { order } = unit.c;
      const was = found[unit.place] as Standing;
      return (
        unit.able &&
        unit.at === was.at &&
        unit.c.kneeling === was.kneeling &&
        decidesFor(sim, unit) &&
        (order === null || order.kind === 'face')
      );
    });
    if (waiting.length === 0) {
      continue;
    }
    const isGone = own.map((other) => {
      const was = found[other.place] as Standing;
      return !other.able || other.at !== was.at || other.c.kneeling !== was.kneeling;
    });
    const anyGone = isGone.includes(true);
    const picture = pictureOf(sim, side);
    const foes: { readonly foe: Unit; readonly was: number }[] = [];
    for (const foe of picture.units) {
      const was = before[side][foe.place];
      if (
        foe.able &&
        !foe.standIn &&
        foe.c.side !== side &&
        was?.able === true &&
        (anyGone || was.at !== foe.at)
      ) {
        foes.push({ foe, was: was.at });
      }
    }
    if (foes.length === 0) {
      continue;
    }
    const stoodAll = own.map((other) => {
      const was = found[other.place] as Standing;
      return inTheWayOf(sim, other, was.at, was.kneeling);
    });
    const standAll = own.map((other) =>
      other.able ? inTheWayOf(sim, other, other.at, other.c.kneeling) : null,
    );
    for (const unit of waiting) {
      const stood: InTheWay[] = [];
      const gone: InTheWay[] = [];
      const stand: InTheWay[] = [];
      for (let place = 0; place < own.length; place += 1) {
        if (own[place] === unit) {
          continue;
        }
        stood.push(stoodAll[place] as InTheWay);
        if (isGone[place] === true) {
          gone.push(stoodAll[place] as InTheWay);
        }
        const stands = standAll[place] as InTheWay | null;
        if (stands !== null) {
          stand.push(stands);
        }
      }
      if (hasClearedWay(picture, unit, stood, gone, stand, foes)) {
        reactBy(unit, sim.time + delayOf(sim, unit));
      }
    }
  }
}

/**
 * TSTRAIN, Morale: what happened in a Tick changes the Morale of each Combatant Able to fight that is there to see it,
 * i.e. whose Tile would have in sight the Tile of the Combatant it happened to. `fallen` are those that ceased to be
 * Able to fight, each with whether it was Spotted, and `first` those that are Spotted for the first time. The changes
 * of a Tick count together. Gives the Combatants that it left with less Morale than they had.
 */
function moraleOfTick(
  sim: Sim,
  found: readonly Standing[],
  fallen: readonly { readonly unit: Unit; readonly spotted: boolean }[],
  first: readonly Unit[],
): Unit[] {
  const changes = new Map<Unit, number>();
  const change = (unit: Unit, by: number): void => {
    changes.set(unit, (changes.get(unit) ?? 0) + by);
  };
  const sees = (unit: Unit, other: Unit): boolean =>
    unit.able && unit !== other && hasSight(sim.ground, unit.at, other.at, unit.sightRange);
  for (const { unit, spotted } of fallen) {
    const of = sim.units.filter((each) => each.c.side === unit.c.side).length;
    for (const other of sim.units) {
      if (sees(other, unit)) {
        if (other.c.side === unit.c.side) {
          change(other, -moraleLostByFall(sim, other, of));
        } else if (spotted) {
          change(other, moraleWonByFall(sim, of));
        }
      }
    }
  }
  for (const unit of first) {
    for (const other of sim.units) {
      if (unit.c.terror > 0 && other.c.side !== unit.c.side && sees(other, unit)) {
        change(other, -moraleLostByTerror(other, unit.c.terror));
      }
    }
  }
  for (const unit of sim.units) {
    const removed = (found[unit.place]?.health ?? 0) - unit.c.healthHundredths;
    if (unit.able && removed > 0) {
      change(unit, -moraleLostByWound(sim, unit, removed));
    }
  }
  const shaken: Unit[] = [];
  for (const [unit, by] of changes) {
    const had = unit.c.moraleHundredths;
    changeMorale(sim, unit, by);
    if (unit.c.moraleHundredths < had) {
      shaken.push(unit);
    }
  }
  return shaken;
}

/**
 * TCOMBAT, Held back, Unconscious: a Combatant whose Stun has fallen so far comes to, once no other Combatant stands on
 * its Tile or is making a Step to it: it is Able to fight again, Kneeling, with its weapon lowered, no Lean, and no
 * Tactical order, and a decision falls due for it at once (TAI, Decisions). One that its wounds or its exhaustion leave
 * Incapacitated does not.
 */
function wake(sim: Sim, unit: Unit): void {
  if (!unit.c.unconscious || !isWaking(sim, unit) || tilesInUse(sim, unit).held[unit.at] === 1) {
    return;
  }
  unit.c.unconscious = false;
  refresh(sim, unit);
  if (!unit.able) {
    unit.c.unconscious = true;
    return;
  }
  unit.c.kneeling = true;
  unit.c.lean = null;
  unit.c.raised = false;
  unit.c.settled = null;
  sim.log.push({ time: sim.time, kind: 'cameTo', combatant: unit.c.id });
  decideBy(sim, unit, sim.time, 'recovered');
  showInPlainView(sim, unit);
  bodiesChanged(sim);
}

/**
 * TCOMBAT, Held back, Ducking: a Combatant that comes to be Ducking breaks off an Aim, a Lean out, and a Stand up that
 * no Go to has it make. Once it is Ducking no more, a decision falls due for it at once (TAI, Decisions).
 */
function settleHead(sim: Sim, unit: Unit): void {
  if (!settleDucking(sim, unit)) {
    return;
  }
  if (!unit.c.ducking) {
    if (unit.able) {
      decideBy(sim, unit, sim.time, 'recovered');
    }
    return;
  }
  const kind = unit.c.action?.kind;
  if (kind === 'aim' || kind === 'leanOut' || (kind === 'standUp' && !hasGoTo(unit))) {
    unit.c.action = null;
  }
  if (unit.able && makesPlans(sim, unit.c.side)) {
    // TAI, Plans: one in its place gets down at once.
    decideBy(sim, unit, sim.time, 'taskChanged');
  }
}

/**
 * TAI, Retreat of the Agents' side: whether the Set Tactical AI input that turned the Tactical AI of the Agents' side
 * on was made at a time.
 */
function agentsAiTurnedOnAt(sim: Sim, time: number): boolean {
  for (let place = sim.inputs.length - 1; place >= 0; place -= 1) {
    const record = sim.inputs[place];
    if (record === undefined || record.time !== time) {
      break;
    }
    const input = record.input;
    if (input.kind === 'setTacticalAi' && input.side === 'agents' && input.on) {
      return true;
    }
  }
  return false;
}

/** TCOMBAT, Time: takes a Tactical combat in the fight on by one Tick. */
export function tick(sim: Sim, randomOf: ShotRandom): void {
  const ticked = probing.on ? probeStart('tick') : 0;
  const found = sim.time;
  let started = probing.on ? probeStart('tick.start') : 0;
  // TDETECT, A better look: an Aim that follows its target turns the Combatant in this Tick already.
  const stood = sim.units.map(stoodOf);
  followTargets(sim);
  const before = sim.units.map((unit) => standingOf(sim, unit));
  const known = { agents: knownTo(sim, 'agents'), enemies: knownTo(sim, 'enemies') };
  const learned = { ...sim.learned };
  const groundBefore = sim.ground;
  if (probing.on) {
    probeEnd('tick.start', started);
    started = probeStart('tick.decisions');
  }

  decideAll(sim);
  if (probing.on) {
    probeEnd('tick.decisions', started);
    started = probeStart('tick.actions');
  }
  actOnNerve(sim);
  const { facings, bumped } = startActions(sim, before);
  if (probing.on) {
    probeEnd('tick.actions', started);
    started = probeStart('tick.progress');
  }
  const fires = firesOf(sim, before);
  const releases = releasesOf(sim);
  const blows = blowsOf(sim, before);
  const shown = givenAway(sim, fires, releases, blows, bumped);
  turn(sim, facings);
  const done = progress(sim, before, fires, releases);
  if (probing.on) {
    probeEnd('tick.progress', started);
    started = probeStart('tick.shots');
  }
  resolveShots(sim, before, fires, groundBefore, randomOf);
  resolveBlows(sim, blows);
  if (probing.on) {
    probeEnd('tick.shots', started, fires.length);
    started = probeStart('tick.blasts');
  }
  if (done.doorOpened) {
    regrounded(sim);
  }
  // Blast: it takes effect after the Fires of the Tick, on the ground as the Tactical actions of the Tick left it.
  const broke = burst(sim);
  if (probing.on) {
    probeEnd('tick.blasts', started);
    started = probeStart('tick.strain');
  }

  // From here on the time is that after the Tick, and what follows is what the effects of the Tick lead to.
  sim.time += TICK;
  for (const unit of sim.units) {
    if (unit.able && isKnockedOut(unit)) {
      // TSTRAIN, Stun: a Combatant is Unconscious from the Tick that leaves it alive with such a Stun.
      unit.c.unconscious = true;
      refresh(sim, unit);
      sim.log.push({ time: sim.time, kind: 'unconscious', combatant: unit.c.id });
    }
  }
  if (endsTimeUnit(sim.time)) {
    for (const unit of sim.units) {
      if (unit.able || unit.c.unconscious) {
        strainOfTimeUnit(sim, unit);
      }
    }
  }
  const fallen: { unit: Unit; spotted: boolean }[] = [];
  for (const unit of sim.units) {
    if (unit.able || before[unit.place]?.able !== true) {
      continue;
    }
    // Combatants out of the fight: the Tactical action it was making ends without taking effect, it has no Tactical
    // order, and it holds its Tile no longer. A decision under way for it ends with no Tactical order.
    unit.c.action = null;
    dropOrder(unit);
    fallen.push({ unit, spotted: unit.c.spotted });
    fallFromSight(sim, unit);
  }
  const detecting = probing.on ? probeStart('tick.detection') : 0;
  const throwers = new Set(
    releases.filter((release) => release.explosive.delivery === 'thrown').map((release) => release.unit),
  );
  const first = detect(sim, stood, shown, throwers, done.noises);
  if (probing.on) {
    probeEnd('tick.detection', detecting);
  }
  const shaken = moraleOfTick(sim, before, fallen, first);
  for (const unit of sim.units) {
    if (unit.able || unit.c.unconscious) {
      settleHead(sim, unit);
      rally(sim, unit);
    }
  }
  for (const unit of shaken) {
    checkNerve(sim, unit);
  }
  for (const unit of sim.units) {
    if (before[unit.place]?.able !== true) {
      wake(sim, unit);
    }
  }
  if (probing.on) {
    probeEnd('tick.strain', started);
    started = probeStart('tick.afterEffects');
  }
  // TAI, Decisions: a decision falls due at once when a Go to that a decision gave a Combatant ends, so that it takes
  // the body that its Tile asks for before it shoots.
  for (const unit of done.arrived) {
    if (!unit.able) {
      continue;
    }
    if (unit.c.task === 'bounding' && !overwatches(sim, unit)) {
      // TAI, Bounding overwatch, Move of the Bound: a Bounding Combatant whose Go to ends while it has nothing to
      // overwatch starts its next move from that Tile at once, as at the start of a Bound.
      unit.c.boundFrom = unit.c.tile;
      unit.c.boundStarts = [...unit.c.boundStarts.slice(-1), unit.c.tile];
    }
    decideBy(sim, unit, sim.time, 'goToEnded');
  }
  // TAI, Retreat of the Agents' side: while its Tactical AI is on, it starts the retreat after the first Tick after
  // which the Retreated check of a Combat holds for the Combat rating of the Agents' side as it then stands and that of
  // the opponents it knows of. What either follows from changes in few Ticks, so the check is made after a Tick that
  // changed some of it, after the first Tick, and after the first Tick with that Tactical AI turned on.
  if (
    sim.aiMayRetreat &&
    !sim.retreating &&
    sim.aiOn.agents &&
    (sim.learned.agents !== learned.agents ||
      sim.units.some((unit) => {
        const was = before[unit.place];
        const is = standingOf(sim, unit);
        return was?.able !== is.able || was.health !== is.health || was.exhaustion !== is.exhaustion;
      }) ||
      found === 0 ||
      agentsAiTurnedOnAt(sim, found))
  ) {
    const holds = retreatedCheckHolds(
      ratingOf(sim, 'agents'),
      ratingOf(pictureOf(sim, 'agents'), 'enemies'),
      sim.startRating,
      sim.build.combatParameters,
    );
    if (holds) {
      sim.retreating = true;
      sim.log.push({ time: sim.time, kind: 'retreat' });
    }
  }
  const tasking = probing.on ? probeStart('tick.tasks') : 0;
  updateTasks(sim);
  if (probing.on) {
    probeEnd('tick.tasks', tasking);
  }
  if (done.moved || done.doorOpened || broke || SIDES.some((side) => sim.learned[side] !== learned[side])) {
    const noticing = probing.on ? probeStart('tick.sightChanges') : 0;
    noticeSightChanges(sim, before, known, groundBefore);
    if (probing.on) {
      probeEnd('tick.sightChanges', noticing);
    }
  }
  if (
    fallen.length > 0 ||
    SIDES.some((side) => sim.learned[side] !== learned[side]) ||
    sim.units.some((unit) => {
      const was = before[unit.place];
      return was?.at !== unit.at || was.kneeling !== unit.c.kneeling;
    })
  ) {
    noticeClearedWays(sim, before, known);
  }
  checkEnd(sim);
  if (probing.on) {
    probeEnd('tick.afterEffects', started);
    started = probeStart('tick.tactician');
  }
  // TAI, Tactician of a side: it acts after every Tick, by the state as it then stands.
  command(sim);
  if (probing.on) {
    probeEnd('tick.tactician', started);
    probeEnd('tick', ticked);
  }
}

/**
 * TCOMBAT, Tactical combat in the Session API: takes a Tactical combat on by a number of Ticks, or to its end when
 * that comes first.
 */
export function advance(sim: Sim, ticks: number, randomOf: ShotRandom): void {
  for (let count = 0; count < ticks && sim.stage === 'fight'; count += 1) {
    tick(sim, randomOf);
  }
}
