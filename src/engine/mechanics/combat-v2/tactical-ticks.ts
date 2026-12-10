/**
 * TCOMBAT, Time: how a Tactical combat goes on by one Tick. No side acts before the other: every decision of a Tick
 * is made on the state as the Tick found it, and everything that takes effect in the Tick takes effect together,
 * e.g. two Combatants shoot each other down in the same Tick, and both shots count.
 *
 * A Tick that finds the time T leaves the time T + 1. A Tactical action that starts in it and lasts d is under way in
 * the Ticks that find the times from T to just before T + d, and it has taken effect at the time T + d, which the
 * last of those Ticks leaves. Times are in Ticks.
 */
import { ratio, seedRng } from '../../../kernel/index.ts';
import { seededRandom, type Random } from '../../random.ts';
import type { CombatOutcome } from '../../state/types.ts';
import {
  combatRating,
  damageEffects,
  resolveHit,
  retreatedCheckHolds,
  type HitResolution,
} from '../combat/combat.ts';
import { blastDamage, blastPlaceOf, breakingOf, burnedTiles, timeToBlast, type BlastPlace } from './blast.ts';
import type { Body, VoxelPoint } from './bodies.ts';
import {
  brokenColumnsOf,
  type BrokenPiece,
  type BurningTile,
  type Explosive,
  type ExplosiveUnderWay,
} from './explosives.ts';
import { hitChanceOf, shotLine, strayOf, traceShot, type Seen } from './fire.ts';
import { angleBetween, facingNearest, inFront, inFrontScoped, type Facing } from './geometry.ts';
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
import { probeCount, probeEnd, probeStart, probing } from './probes.ts';
import { cautionOf, reflexOf, think, tracedTiles, type Decision, type Thought } from './tactical-ai.ts';
import { command, overwatches, updateTasks } from './tactician.ts';
import { breakOff, decideBy, giveOrder, loseOrder, nextOf, reflexBy, type Next } from './tactical-orders.ts';
import {
  bodiesChanged,
  bodyOfUnit,
  inFrontOf,
  lineOfFire,
  hasGoTo,
  neverBrokenOff,
  refresh,
  regrounded,
  setBurning,
  stopThinking,
  tilesInUse,
  weaponOfUnit,
  type Sim,
  type Unit,
} from './tactical-sim.ts';
import {
  combatValuesOf,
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

/** Where a Combatant stood, how it looked, and what it was making, as a Tick found it. */
interface Standing {
  readonly at: number;
  readonly able: boolean;
  readonly facing: Facing;
  readonly action: TacticalAction | null;
}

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
  readonly to: TilePosition;
  /** What its shots are made with; null for a Fire with nothing to shoot at. */
  readonly sighted: Sighted | null;
}

/**
 * TCOMBAT, Line of sight: whether a Tile lay in front of a Combatant as a Tick found it: with the Facing
 * it then had, and narrowed while it was making the Aim of a Scoped shot.
 */
function sawAsFound(
  sim: Sim,
  unit: Unit,
  found: Pick<Standing, 'facing' | 'action'>,
  tile: TilePosition,
): boolean {
  const action = found.action;
  if (action !== null && action.kind === 'aim' && action.shotType === 'scopedShot') {
    const target = sim.byId.get(action.target);
    if (target !== undefined) {
      return inFrontScoped(unit.c.tile, target.c.tile, tile, sim.rules.scopedSightAngle / 100);
    }
  }
  return inFront(unit.c.tile, found.facing, tile);
}

/**
 * TCOMBAT, Spread, Spread of a shot: the Spread that a Fire of `shooter` at `target` gives its shot in the Tick that
 * starts at the time of the state: the Spread of the weapon where it is settled on that target, and `start` otherwise,
 * times the Unsteadiness of the shooter after the Tick, and times the Unseen attacker factor where the Tile of the
 * shooter does not lie in front of the target. `found` is the target as the Tick found it. Both the Fires of a Tick
 * and `getTacticalBodies` read it.
 */
export function fireSpreadOf(
  sim: Sim,
  shooter: Unit,
  target: Unit,
  found: Pick<Standing, 'facing' | 'action'> | undefined,
): number {
  const c = shooter.c;
  const settled = c.settled;
  const weaponSpread =
    settled !== null && settled.target === target.c.id
      ? settled.spread
      : startSpread(sim.rules, c.handling, c.effectiveSkill);
  // Unsteadiness: the time is counted from the Tick in which the last Step took effect.
  const last = c.lastStep;
  const unsteadiness =
    last === null ? 1 : unsteadinessOf(sim.rules, last.stepType, sim.time + TICK - last.at);
  // Unseen attacker: the shot is made from a Tile that does not lie in front of the Combatant it is made at.
  const unseen = found !== undefined && !sawAsFound(sim, target, found, c.tile);
  return shotSpread(sim.rules, c.handling, weaponSpread, unsteadiness, unseen);
}

/**
 * TCOMBAT, What a shot hits: the Fires that take effect in this Tick, in the fixed order of their shooters, the
 * Agents' side first, each read from the state as the Tick found it: where every Combatant stands and how it holds its
 * body, the Spread of the weapon, and the Unsteadiness of the shooter. A Fire makes no shot when its target is not
 * Able to fight or its shooter has no Line of fire to its target (Shot types, A Fire with nothing to shoot at).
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
    if (target === undefined) {
      continue;
    }
    const c = shooter.c;
    const seen = target.able ? lineOfFire(sim, shooter, target) : null;
    let sighted: Sighted | null = null;
    if (seen !== null && seen.visible) {
      const spread = fireSpreadOf(sim, shooter, target, found[target.place]);
      const owners = sim.units.filter((unit) => unit.able && unit !== shooter);
      sighted = {
        seen,
        muzzle: weaponOfUnit(sim, shooter, target.c.tile),
        spread,
        hitChance: hitChanceOf(seen, spread),
        bodies: owners.map((unit) => bodyOfUnit(sim, unit)),
        owners,
      };
    }
    fires.push({ shooter, target, action, from: c.tile, to: target.c.tile, sighted });
  }
  return fires;
}

/** A Release that takes effect in a Tick, read from the state as the Tick found it. */
interface ReleaseOfTick {
  readonly unit: Unit;
  readonly explosive: Explosive;
  /** Where the Explosive leaves the Combatant, and its Blast point. */
  readonly place: BlastPlace;
}

/**
 * TCOMBAT, Release: the Releases that take effect in this Tick, in the order of their Combatants, each with its Blast
 * point, which is settled by the state the Tick found: where every Combatant stands and how it holds its body. Like
 * `firesOf`, it is called once the Tactical actions of the Tick have started and before any takes effect.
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
      const place = blastPlaceOf(sim, unit, explosive, action.tile, unit.c.facing);
      releases.push({ unit, explosive, place });
    }
  }
  return releases;
}

/** COMBAT, Combat rating, of a side of a Tactical combat as it stands. */
export function ratingOf(sim: Sim, side: Side): number {
  return combatRating(
    sim.units.filter((unit) => unit.c.side === side).map((unit) => combatValuesOf(unit.c)),
    sim.build.combatParameters,
    sim.build.agentParameters,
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
 * the direction from its Tile to the Tile of the target. An Aim is broken off in the Tick in which the target is not
 * Able to fight or the shooter has no Line of fire to it, and the Shoot fails with it, so that a Reflex falls due for
 * the shooter after its reaction delay. Both are read from the state as the Tick found it.
 */
function followTargets(sim: Sim): void {
  const facings: (readonly [Unit, Facing])[] = [];
  for (const unit of sim.units) {
    const action = unit.c.action;
    if (!unit.able || action === null || (action.kind !== 'aim' && action.kind !== 'fire')) {
      continue;
    }
    const target = sim.byId.get(action.target);
    if (action.kind === 'aim') {
      if (target === undefined || !target.able || !lineOfFire(sim, unit, target).visible) {
        unit.c.action = null;
        if (unit.c.order !== null && unit.c.order.kind === 'shoot') {
          loseOrder(sim, unit, sim.time, true);
        }
        continue;
      }
    }
    if (target !== undefined) {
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
 * TAI, Decisions: each side has at most one decision under way, and starts none in a Tick less than decision_interval
 * after the Tick in which its last decision started. In a Tick a side goes on with the decision it has under way, or
 * else may start one: of the decisions of its Combatants that may start, the one that fell due first starts, and
 * among those that fell due in the same Tick, the one of the first Combatant in the order of the Combatants; the others
 * stay due. A decision thinks over several Ticks where it weighs more than tiles_per_tick Candidate Tiles, and ends with
 * no Tactical order when its Combatant ceases to be Able to fight, the Tactical AI of its side is turned off, or an
 * Order input gives its Combatant a Tactical order. The decisions of both sides think by the state the Tick found, and
 * then each Combatant whose decision ended is given its Tactical order; so each decision counts the Tactical orders
 * that the earlier decisions of its side gave. The Tactical AI decides for a Combatant that is Able to fight, whose
 * side has its Tactical AI on, and that has no Tactical order an Order input gave it. A decision falls due at the time
 * kept for the Combatant, and in any case rethink_time after its last decision; one that falls due while the
 * Combatant makes a Step, a Rotation, a Release, a Fire, or a Recover waits until that has taken effect. Once a
 * decision is made, every delay that was running ends.
 */
/**
 * TAI, Tactical AI in the Session API, Decision trace: a decision that ended in this Tick, as the trace records it, by
 * the state the Tick found: why it fell due, i.e. what set the time kept for it where that came no later than
 * rethink_time after its last decision, and rethink_time otherwise; what it weighed; and the Tactical order it gave.
 */
function traceDecision(sim: Sim, unit: Unit, started: number, thought: Thought): void {
  const { weighed, decision } = thought;
  if (sim.trace === null || weighed === null || decision === null) {
    return;
  }
  const { ai } = unit.c;
  const byEvent = ai.decideAt !== null && ai.decideAt <= ai.decided + sim.ai.rethinkTime;
  const due = byEvent ? (sim.traceDue?.[unit.c.id] ?? 'rethink') : 'rethink';
  sim.trace.push({
    kind: 'decision',
    time: sim.time,
    started,
    combatant: unit.c.id,
    side: unit.c.side,
    task: unit.c.task,
    caution: cautionOf(sim.ai, unit),
    due,
    candidates: weighed.candidates,
    standing: unit.c.tile,
    present: tileAt(sim.ground, weighed.present),
    presentScore: weighed.presentScore,
    settled: tileAt(sim.ground, weighed.settled),
    settledBy: weighed.settledBy,
    best: tracedTiles(sim, unit, weighed),
    order: decision.order,
  });
}

function decideAll(sim: Sim): void {
  const decisions: (readonly [Unit, Decision])[] = [];
  // TAI, Explosive tokens: a Use explosive that a decision or a Reflex of this Tick comes to spends an Explosive token
  // of its side before it is given, so that two of one Tick do not spend the last one twice. One that a Combatant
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
  for (const side of SIDES) {
    const under = sim.thinking[side];
    if (under !== null) {
      const unit = sim.byId.get(under.combatant);
      if (
        unit === undefined ||
        !unit.able ||
        !sim.aiOn[side] ||
        (unit.c.order !== null && unit.c.order.by === 'input')
      ) {
        // It ends with no Tactical order.
        sim.thinking[side] = null;
        continue;
      }
      const deciding = probing.on ? probeStart() : 0;
      const thought = think(sim, unit, under);
      if (probing.on) {
        probeEnd('tai.decide', deciding);
      }
      sim.thinking[side] = thought.thinking;
      if (thought.decision !== null) {
        traceDecision(sim, unit, under.started, thought);
        decisions.push([unit, thought.decision]);
        spend(unit, thought.decision.order);
      }
      continue;
    }
    const last = sim.lastDecision[side];
    if (!sim.aiOn[side] || (last !== null && sim.time < last + sim.ai.decisionInterval)) {
      continue;
    }
    let first: Unit | null = null;
    let firstDue = Infinity;
    for (const unit of sim.units) {
      const { order, action, ai } = unit.c;
      if (
        unit.c.side !== side ||
        !unit.able ||
        (order !== null && order.by === 'input') ||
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
      const deciding = probing.on ? probeStart() : 0;
      const thought = think(sim, first, null);
      if (probing.on) {
        probeEnd('tai.decide', deciding);
      }
      sim.lastDecision[side] = sim.time;
      sim.thinking[side] = thought.thinking;
      if (thought.decision !== null) {
        traceDecision(sim, first, sim.time, thought);
        decisions.push([first, thought.decision]);
        spend(first, thought.decision.order);
      }
    }
  }
  // TAI, Reflexes: a Reflex is made, in the Tick it falls due and whatever decision_interval says, for a Combatant that
  // the Tactical AI decides for, that has no Go to, and that has no decision under way. It waits while a Step, a
  // Rotation, a Release, a Fire, or a Recover of the Combatant is under way, and a decision made before it ends it.
  const reflexes: (readonly [Unit, TacticalOrderRequest | null])[] = [];
  const decided = new Set(decisions.map(([unit]) => unit));
  for (const unit of sim.units) {
    const { order, action, ai } = unit.c;
    if (ai.reflexAt === null || ai.reflexAt > sim.time) {
      continue;
    }
    const side = unit.c.side;
    if (
      !unit.able ||
      !sim.aiOn[side] ||
      (order !== null && (order.by === 'input' || order.kind === 'goTo')) ||
      sim.thinking[side]?.combatant === unit.c.id ||
      decided.has(unit)
    ) {
      unit.c.ai = { ...ai, reflexAt: null };
      continue;
    }
    if (action !== null && (neverBrokenOff(action) || action.kind === 'release')) {
      continue;
    }
    const reflexing = probing.on ? probeStart() : 0;
    const reflex = reflexOf(sim, unit);
    reflexes.push([unit, reflex]);
    spend(unit, reflex);
    if (probing.on) {
      probeEnd('tai.reflex', reflexing);
    }
  }
  for (const [unit, request] of reflexes) {
    unit.c.ai = { ...unit.c.ai, reflexAt: null };
    // A Reflex that gives the Tactical order the Combatant already has changes nothing, and one that gives none
    // leaves it to the Tactical order it has. A Face toward the Facing, with the Kneeling and the Lean, that the
    // Combatant already has would change nothing either, and would end at once and so bring another Reflex.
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
    unit.c.ai = { decided: sim.time, decideAt: null, reflexAt: null };
    if (sim.traceDue !== null) {
      // Once a decision is made, every delay that was running ends, and with it what set its time.
      const done = unit.c.id;
      sim.traceDue = Object.fromEntries(Object.entries(sim.traceDue).filter(([id]) => id !== done));
    }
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
function settleAtStart(sim: Sim, unit: Unit, action: TacticalAction): void {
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
      const start = startSpread(sim.rules, c.handling, c.effectiveSkill);
      const settled = c.settled !== null && c.settled.target === action.target ? c.settled.spread : null;
      c.settled = { target: action.target, spread: aimStart(settled, start) };
      break;
    }
    default:
      break;
  }
}

/**
 * TCOMBAT, Tactical orders: each Combatant that makes no Tactical action does what its Tactical order asks next, all
 * by the state the Tick found. Time, One Tile, several Steps: where several Combatants would start a Step to the same
 * Tile, the Step winner, a random outcome that derives from the seed, starts it, and the others start no Tactical
 * action in that Tick.
 *
 * It returns the Facings that the Tactical actions which start give their Combatants, e.g. that of the direction a
 * Step goes. The Tick gives them once it has read its Fires and its Releases, which are made by the state it found.
 */
function startActions(sim: Sim): (readonly [Unit, Facing])[] {
  const { held, closed } = tilesInUse(sim, null);
  const starts: { readonly unit: Unit; readonly next: Next & { readonly kind: 'start' } }[] = [];
  for (const unit of sim.units) {
    if (!unit.able || unit.c.action !== null || unit.c.order === null) {
      continue;
    }
    const next = nextOf(sim, unit, held, closed);
    if (next.kind === 'start') {
      starts.push({ unit, next });
    } else if (next.kind !== 'wait') {
      const order = unit.c.order;
      if (next.kind === 'done' && order.kind === 'goTo') {
        // TAI, Bounding overwatch, Move of the Bound: its Go to ends on the Tile it names.
        unit.c.boundFrom = null;
        // TAI, Decisions: a decision falls due at once when a Go to that a decision gave it ends while no opponent
        // stands on a Tile that its Tile would have in sight.
        if (order.by === 'ai' && !seesOpponent(sim, unit)) {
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
    settleAtStart(sim, unit, next.action);
  }
  return facings;
}

/** What the Tactical actions of a Tick came to, beyond what each did to its own Combatant. */
interface Progress {
  /** Whether a Combatant ended a Step, so that it stands on another Tile. */
  moved: boolean;
  doorOpened: boolean;
  /** The Combatants whose Go to that a decision gave them ended on the Tile it names. */
  readonly arrived: Unit[];
}

/**
 * TAI, Decisions: whether an opponent of a Combatant stands on a Tile that the Tile of the Combatant would have in
 * sight.
 */
function seesOpponent(sim: Sim, unit: Unit): boolean {
  return sim.units.some(
    (other) => other.able && other.c.side !== unit.c.side && hasSight(sim.ground, unit.at, other.at),
  );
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
        : order.kind === 'bomb'
          ? // Use explosive ends when its Release has taken effect.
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
 * `found` is the target as the Tick found it.
 */
function crossingOf(sim: Sim, shooter: Unit, found: Standing): number {
  const step = found.action;
  if (step === null || step.kind !== 'step') {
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
  const result: Progress = { moved: false, doorOpened: false, arrived: [] };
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
      const pace = aimPace(rules, c.handling, c.effectiveSkill, c.kneeling, crossing);
      const best = bestSpread(rules, c.handling, c.effectiveSkill);
      c.settled = { target: c.settled.target, spread: narrowed(c.settled.spread, best, pace, c.handling) };
    }
    if (after < action.ends) {
      continue;
    }
    c.action = null;
    switch (action.kind) {
      case 'step':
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
        break;
      case 'lower':
        c.raised = false;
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
        if (made && c.settled !== null) {
          // Spread, Kick: each Fire, once its shot is made, widens the Spread of the weapon.
          const start = startSpread(rules, c.handling, c.effectiveSkill);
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
      case 'release': {
        const release = releases.find((entry) => entry.unit === unit);
        if (release === undefined) {
          break;
        }
        // Release: the Combatant carries one fewer of the Explosive, and the Explosive is under way: nothing moves
        // it, stops it, or sets it off sooner, whatever becomes of the Combatant that sent it.
        const { explosive, place } = release;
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
 * TCOMBAT, What a shot hits: makes the shots of the Fires of a Tick, in the fixed order of their shooters. Each shot
 * leaves the middle of the Weapon voxel along the line to the Aim point, turned aside by a random outcome: with a
 * Probability of 1/2 it lies at most half the Spread of the shot away from that line, and otherwise more than half of
 * it and at most the whole, and within either every direction is as likely as any other. It ends at the first thing
 * that stops its line, and a Combatant it hits takes the effects of a shot (Effects of a shot), by the one resolution
 * of a hit that an attack of a Combat has. Every shot of the Tick is stopped by the bodies as the Tick found them, so
 * a shooter that another shot of the same Tick fells still shoots. Returns whether a shot hit a Combatant.
 */
function resolveShots(
  sim: Sim,
  fires: readonly FireOfTick[],
  groundFound: Ground,
  randomOf: ShotRandom,
): boolean {
  const after = sim.time + TICK;
  let anyHit = false;
  for (const fire of fires) {
    const { shooter, target, action, sighted } = fire;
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
        if (stop.kind !== 'body') {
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
        const struck = sighted.owners[stop.body] as Unit;
        const resolved = resolveHit(
          {
            attacker: shooter.c.id,
            damageBounds: { lo: shooter.c.leastDamage, hi: shooter.c.greatestDamage },
            currentArmor: struck.c.currentArmor,
            currentHealthHundredths: struck.c.healthHundredths,
          },
          random,
        );
        const outcome = spared(struck, resolved);
        const wasAble = struck.able;
        struck.c.currentArmor -= outcome.armorRemoved;
        if (outcome.healthRemovedHundredths > 0) {
          struck.c.healthHundredths -= outcome.healthRemovedHundredths;
          refresh(sim, struck);
        }
        anyHit = true;
        shots.push({
          at: end.at,
          hit: struck === target ? 'target' : 'combatant',
          combatant: struck.c.id,
          piece: null,
          damage: outcome.damage,
          armorRemoved: outcome.armorRemoved,
          healthRemovedHundredths: outcome.healthRemovedHundredths,
          left: struck.c.condition,
          fell: wasAble && !struck.able,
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
    // TAI, Decisions and Reflexes: a decision falls due for the target of a Fire that has a Go to after its reaction
    // delay, the longer one when the shooter stands on a Tile that does not lie in front of it, and a Reflex for one that
    // has none.
    if (target.able) {
      const seen = inFrontOf(sim, target, fire.from);
      const at = after + (seen ? sim.ai.reactionDelay : sim.ai.unseenReactionDelay);
      if (hasGoTo(target)) {
        decideBy(sim, target, at, 'firedAt');
      } else {
        reflexBy(target, at);
      }
    }
  }
  return anyHit;
}

/** What the Blasts and the flames of a Tick came to. */
interface Burst {
  /** Whether a Blast or a burn harmed a Combatant. */
  harmed: boolean;
  /** Whether a Voxel column broke, so that the ground is another. */
  broke: boolean;
}

/**
 * TCOMBAT, Effects of a shot: a damage outcome above 0 of a Blast or of a burn takes from a Combatant what a shot that
 * hits it takes: its current armor absorbs what it can, and the rest removes current health.
 */
function harm(sim: Sim, unit: Unit, damage: number): TacticalHarmRecord {
  const effects = spared(unit, damageEffects(damage, unit.c.currentArmor, unit.c.healthHundredths));
  const wasAble = unit.able;
  unit.c.currentArmor -= effects.armorRemoved;
  if (effects.healthRemovedHundredths > 0) {
    unit.c.healthHundredths -= effects.healthRemovedHundredths;
    refresh(sim, unit);
  }
  return {
    combatant: unit.c.id,
    damage,
    armorRemoved: effects.armorRemoved,
    healthRemovedHundredths: effects.healthRemovedHundredths,
    left: unit.c.condition,
    fell: wasAble && !unit.able,
  };
}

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
 * of which more than half are broken fall; then each harms the Combatants Able to fight near it, with the Pieces as
 * the first step left them; then each that has a `burn_radius` leaves its Burning Tiles. A Combatant that an earlier
 * Blast of the Tick left not Able to fight is harmed by no later one.
 */
function blastsOf(sim: Sim, result: Burst): void {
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
    return;
  }
  if (probing.on) {
    probeCount('blast', blasts.length);
  }
  sim.underWay = stay;
  for (const blast of blasts) {
    const breaking = breakingOf(sim.ground, sim.broken, blast.underWay.point, blast.explosive.breachRadius);
    if (breaking.pieces.length > 0) {
      blast.pieces = breaking.pieces;
      sim.broken = breaking.broken;
      // Every kept value that follows from the Pieces is formed again.
      regrounded(sim);
      result.broke = true;
    }
  }
  for (const blast of blasts) {
    const { point, from } = blast.underWay;
    for (const unit of sim.units) {
      if (!unit.able) {
        continue;
      }
      const body = bodyOfUnit(sim, unit);
      const damage = blastDamage(sim.ground.fire, blast.explosive, point, from, body);
      if (damage > 0) {
        blast.harmed.push(harm(sim, unit, damage));
        result.harmed = true;
      }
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
          decideBy(sim, unit, after + sim.ai.reactionDelay, 'burning');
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
}

/**
 * TCOMBAT, Burning Tiles: what the flames do in this Tick, after its Blasts. A Door that is no Open Door, on an Edge
 * of a Tile that has burned for `door_burn_time`, burns through: all its Voxel columns break. And in each Tick whose
 * time is a multiple of `burn_interval`, each Combatant Able to fight that stands on a Burning Tile takes a damage
 * outcome of `burn_damage`. The time of a Tick is the time it leaves.
 */
function flamesOf(sim: Sim, result: Burst): void {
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
    result.broke = true;
  }
  if (burnDamage > 0 && after % burnInterval === 0) {
    for (const unit of sim.units) {
      if (unit.able && sim.flames[unit.at] === 1) {
        sim.log.push({ time: after, kind: 'burn', ...harm(sim, unit, burnDamage) });
        result.harmed = true;
      }
    }
  }
}

/**
 * TCOMBAT, Blasts: what bursts and what burns in this Tick, after its Fires: the Blasts of the Explosives that burst
 * in it, and then what the flames do. A Tile burns until just before the time `until`, so it is a Burning Tile no
 * more in the Tick that leaves that time.
 */
function burst(sim: Sim): Burst {
  const after = sim.time + TICK;
  const result: Burst = { harmed: false, broke: false };
  if (sim.burning.some((tile) => tile.until <= after)) {
    setBurning(
      sim,
      sim.burning.filter((tile) => tile.until > after),
    );
  }
  if (sim.underWay.length > 0) {
    blastsOf(sim, result);
  }
  if (sim.burning.length > 0) {
    flamesOf(sim, result);
  }
  return result;
}

/**
 * TAI, Decisions and Reflexes: after its reaction delay, the longer one when that opponent then stands on a Tile
 * that does not lie in front of it, a decision falls due for a Combatant that has a Go to when its Tile comes to
 * have the Tile of an opponent in sight, and a Reflex for one that has none when it comes to have it in sight or
 * ceases to, or an opponent on such a Tile ceases to be Able to fight.
 */
function noticeSightChanges(sim: Sim, before: readonly Standing[], groundBefore: Ground): void {
  for (const unit of sim.units) {
    const unitBefore = before[unit.place];
    if (!unit.able || unitBefore === undefined) {
      continue;
    }
    for (const other of sim.units) {
      const otherBefore = before[other.place];
      if (other.c.side === unit.c.side || otherBefore === undefined) {
        continue;
      }
      const was = otherBefore.able && hasSight(groundBefore, otherBefore.at, unitBefore.at);
      const is = other.able && hasSight(sim.ground, other.at, unit.at);
      if (was !== is) {
        const seen = inFrontOf(sim, unit, other.c.tile);
        const at = sim.time + (seen ? sim.ai.reactionDelay : sim.ai.unseenReactionDelay);
        if (!hasGoTo(unit)) {
          reflexBy(unit, at);
        } else if (is) {
          decideBy(sim, unit, at, 'opponentSeen');
        }
      }
    }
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
  const ticked = probing.on ? probeStart() : 0;
  const found = sim.time;
  followTargets(sim);
  const before = sim.units.map((unit): Standing => ({
    at: unit.at,
    able: unit.able,
    facing: unit.c.facing,
    action: unit.c.action,
  }));
  const groundBefore = sim.ground;

  let started = probing.on ? probeStart() : 0;
  decideAll(sim);
  if (probing.on) {
    probeEnd('tick.decisions', started);
    started = probeStart();
  }
  const facings = startActions(sim);
  if (probing.on) {
    probeEnd('tick.actions', started);
    started = probeStart();
  }
  const fires = firesOf(sim, before);
  const releases = releasesOf(sim);
  turn(sim, facings);
  const done = progress(sim, before, fires, releases);
  if (probing.on) {
    probeEnd('tick.progress', started);
    started = probeStart();
  }
  const hit = resolveShots(sim, fires, groundBefore, randomOf);
  if (probing.on) {
    probeEnd('tick.shots', started, fires.length);
    started = probeStart();
  }
  if (done.doorOpened) {
    regrounded(sim);
  }
  // Blast: it takes effect after the Fires of the Tick, on the ground as the Tactical actions of the Tick left it.
  const burstNow = burst(sim);
  if (probing.on) {
    probeEnd('tick.blasts', started);
    started = probeStart();
  }

  // From here on the time is that after the Tick, and what follows is what the effects of the Tick lead to.
  sim.time += TICK;
  let fell = false;
  for (const unit of sim.units) {
    if (unit.able || before[unit.place]?.able !== true) {
      continue;
    }
    // Combatants out of the fight: the Tactical action it was making ends without taking effect, it has no Tactical
    // order, and it holds its Tile no longer.
    fell = true;
    unit.c.action = null;
    unit.c.order = null;
    unit.c.boundFrom = null;
    unit.c.ai = { decided: unit.c.ai.decided, decideAt: null, reflexAt: null };
    // TAI, Decisions: a decision under way for it ends with no Tactical order.
    stopThinking(sim, unit);
  }
  // TAI, Decisions: a decision falls due at once when a Go to that a decision gave a Combatant ends while no opponent
  // stands on a Tile that its Tile would have in sight, by the state the Tick left.
  for (const unit of done.arrived) {
    if (unit.able && unit.c.task === 'bounding' && !overwatches(sim, unit)) {
      // TAI, Bounding overwatch, Move of the Bound: a Bounding Combatant whose Go to ends while it has nothing to
      // overwatch starts its next move from that Tile at once, as at the start of a Bound, and decides at once.
      unit.c.boundFrom = unit.c.tile;
      unit.c.boundStarts = [...unit.c.boundStarts.slice(-1), unit.c.tile];
      decideBy(sim, unit, sim.time, 'goToEnded');
      continue;
    }
    if (unit.able && !seesOpponent(sim, unit)) {
      decideBy(sim, unit, sim.time, 'goToEnded');
    }
  }
  // TAI, Retreat of the Agents' side: while its Tactical AI is on, it starts the retreat after the first Tick after
  // which the Retreated check of a Combat holds for the Combat ratings as they then stand. The Combat ratings change
  // only by a hit, by a Blast, and by a burn, so the check is made after a Tick with one, after the first Tick, and
  // after the first Tick with that Tactical AI turned on.
  if (
    sim.aiMayRetreat &&
    !sim.retreating &&
    sim.aiOn.agents &&
    (hit || burstNow.harmed || found === 0 || agentsAiTurnedOnAt(sim, found))
  ) {
    const holds = retreatedCheckHolds(
      ratingOf(sim, 'agents'),
      ratingOf(sim, 'enemies'),
      sim.startRating,
      sim.build.combatParameters,
    );
    if (holds) {
      sim.retreating = true;
      sim.log.push({ time: sim.time, kind: 'retreat' });
    }
  }
  updateTasks(sim);
  if (done.moved || done.doorOpened || fell || burstNow.broke) {
    noticeSightChanges(sim, before, groundBefore);
  }
  checkEnd(sim);
  if (probing.on) {
    probeEnd('tick.afterEffects', started);
    started = probeStart();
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
