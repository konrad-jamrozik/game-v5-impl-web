/**
 * TCOMBAT, Time: how a Tactical combat goes on by one Tick. No side acts before the other: every decision of a Tick
 * is made on the state as the Tick found it, and everything that takes effect in the Tick takes effect together,
 * e.g. two Combatants shoot each other down in the same Tick, and both shots count.
 *
 * A Tick that finds the time T leaves the time T + 0.1 Time Units. A Tactical action that starts in it and lasts d is
 * under way in the Ticks that find the times from T to just before T + d, and it has taken effect at the time T + d,
 * which the last of those Ticks leaves. Times are in Ticks.
 */
import { seedRng } from '../../../kernel/index.ts';
import { seededRandom, type Random } from '../../random.ts';
import type { CombatOutcome } from '../../state/types.ts';
import { combatRating, resolveAttack, retreatedCheckHolds } from '../combat/combat.ts';
import { facingNearest, inCone } from './geometry.ts';
import { areaOf, coverBetween, hasSight, tileIndex, type Ground } from './ground.ts';
import type { EdgePosition, Side, TilePosition } from './map.ts';
import { TICK, coverCounts, shotHandling, shotHitChance, tileDistance, type ShotType } from './shots.ts';
import { decide, type Decision } from './tactical-ai.ts';
import { command } from './tactician.ts';
import { breakOff, decideBy, giveOrder, loseOrder, nextOf, type Next } from './tactical-orders.ts';
import {
  isMoving,
  neverBrokenOff,
  refresh,
  regrounded,
  skillOf,
  tilesInUse,
  type Sim,
  type Unit,
} from './tactical-sim.ts';
import { combatValuesOf, type Stance, type Task } from './tactical-state.ts';

/** The source of the random outcomes of the shot that is made after `shotsBefore` others. */
export type ShotRandom = (seed: string, shotsBefore: number) => Random;

/**
 * TCOMBAT, Tactical log, Seed: every random outcome of a shot derives from the seed and from the number of shots made
 * before it, and from nothing else.
 */
export const seededShotRandom: ShotRandom = (seed, shotsBefore) =>
  seededRandom(seedRng(`${seed}#${shotsBefore}`), []);

const sameEdge = (a: EdgePosition, b: EdgePosition): boolean =>
  a.line === b.line && a.x === b.x && a.y === b.y;

/** A shot of a Tick, with its Hit chance formed from where both stood as the Tick found them. */
interface Shot {
  readonly shooter: Unit;
  readonly target: Unit;
  readonly shotType: ShotType;
  readonly from: TilePosition;
  readonly to: TilePosition;
  readonly hitChance: number;
}

/**
 * TCOMBAT, Hit chance of a shot: the shots of the Fires of this Tick, in the fixed order of their shooters, the
 * Agents' side first. Each Hit chance is formed from where both stand as the Tick finds them.
 */
function shotsOf(sim: Sim): Shot[] {
  const shots: Shot[] = [];
  for (const shooter of sim.units) {
    const action = shooter.c.action;
    if (action === null || action.kind !== 'fire') {
      continue;
    }
    const target = sim.byId.get(action.target);
    const shot = shotHandling(shooter.c.handling, action.shotType);
    if (target === undefined || shot === null) {
      continue;
    }
    shots.push({
      shooter,
      target,
      shotType: action.shotType,
      from: shooter.c.tile,
      to: target.c.tile,
      hitChance: shotHitChance(sim.rules, skillOf(sim, shooter, target), shot, {
        distance: tileDistance(shooter.c.tile, target.c.tile),
        // Cover factor: the cover the Tile of the target has against the Tile of the shooter.
        cover: coverBetween(sim.ground, coverCounts(sim.rules), target.at, shooter.at),
        // Unseen factor: the Cone is that of the target as it faces when the shot is made.
        unseenAttacker: !inCone(target.c.tile, target.c.facing, shooter.c.tile),
        shooterMoving: isMoving(sim, shooter),
        targetMoving: isMoving(sim, target),
      }),
    });
  }
  return shots;
}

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
 * Fall back, or when no Set Stance input gave it its Stance and its current health is at most
 * fall_back_health_fraction × its effective max health; Holding when its Stance is Hold position; Overwatching when its
 * side is in Bounding overwatch and its Fire team is not the one that makes the Bound; Bounding when its side is in Bounding overwatch; Advancing
 * otherwise.
 */
export function taskOf(sim: Sim, unit: Unit): Task {
  const c = unit.c;
  const stance = stanceOf(sim, unit);
  // The fraction is in hundredths, and so is the current health: health ≤ fraction × max, in whole numbers.
  const wounded =
    c.stanceChoice === null && c.healthHundredths <= sim.ai.fallBackHealthFraction * c.maxHealth;
  if (stance === 'fallBack' || wounded) {
    return 'fallingBack';
  }
  if (stance === 'holdPosition') {
    return 'holding';
  }
  const bounding = sim.tacticians[c.side].bounding;
  if (bounding === null) {
    return 'advancing';
  }
  return c.fireTeam === bounding ? 'bounding' : 'overwatching';
}

/** Whether a Task is Advancing, Bounding, or Overwatching, i.e. one that the Tactician of a side gives. */
export const goesForward = (task: Task): boolean =>
  task === 'advancing' || task === 'bounding' || task === 'overwatching';

/**
 * TAI, Stance and Task: gives every Combatant Able to fight the Stance it has by `stanceOf` and the Task it has by
 * `taskOf`. One whose Task changes, other than among Advancing, Bounding, and Overwatching, comes to have it on the Tile it stands
 * on, and a decision falls due for it after its reaction delay. Such a change that no Set Stance input made is to or
 * from Falling back, and is entered in the Tactical log.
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
    decideBy(unit, sim.time + sim.ai.reactionDelay);
    if (!bySetStance) {
      sim.log.push({ time: sim.time, kind: 'task', combatant: unit.c.id, task });
    }
  }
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
 * TAI, Decisions: each decision that has fallen due is made, all by the state the Tick found, and then each Combatant
 * is given the Tactical order of its decision. The decisions are made one after another, in the order of the
 * Combatants, and each counts every Tactical order that an earlier decision of the Tick gave one of the others of its
 * side as the Tactical order which that Combatant has, so that two Combatants do not set off for the same Tile. The
 * Tactical AI decides for a Combatant that is Able to fight, whose side has its Tactical AI on, and that has no
 * Tactical order an Order input gave it. A decision falls due at the time kept for the Combatant, and in any case
 * rethink_time after its last decision; one that falls due while the Combatant makes a Step, a Rotation, a Fire, or a
 * Recover waits until that has taken effect. Once a decision is made, every delay that was running ends.
 */
function decideAll(sim: Sim): void {
  const decisions: (readonly [Unit, Decision])[] = [];
  sim.decided.clear();
  for (const unit of sim.units) {
    const { order, action, ai } = unit.c;
    if (
      !unit.able ||
      !sim.aiOn[unit.c.side] ||
      (order !== null && order.by === 'input') ||
      (action !== null && neverBrokenOff(action))
    ) {
      continue;
    }
    const due = ai.decideAt !== null && sim.time >= ai.decideAt;
    if (due || sim.time >= ai.decided + sim.ai.rethinkTime) {
      const decision = decide(sim, unit);
      sim.decided.set(unit, decision.order);
      decisions.push([unit, decision]);
    }
  }
  sim.decided.clear();
  for (const [unit, { order: request, keepsTile }] of decisions) {
    unit.c.ai = { decided: sim.time, decideAt: null };
    if (keepsTile) {
      // TAI, Bounding overwatch, Move of the Bound: a Bounding Combatant has made its move of the Bound once a decision has it keep the Tile it
      // stands on.
      unit.c.boundFrom = null;
    }
    if (request !== null) {
      giveOrder(sim, unit, request, 'ai');
    } else {
      // Tactical order of a decision: a Combatant that is given no Tactical order waits.
      unit.c.order = null;
      breakOff(unit);
    }
  }
}

/**
 * TCOMBAT, Tactical orders: each Combatant that makes no Tactical action does what its Tactical order asks next, all
 * by the state the Tick found. Time, One Tile, several Steps: where several Combatants would start a Step to the same
 * Tile, the Step winner, a random outcome that derives from the seed, starts it, and the others start no Tactical
 * action in that Tick.
 */
function startActions(sim: Sim): void {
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
      if (next.kind === 'done' && unit.c.order.kind === 'goTo') {
        // TAI, Bounding overwatch, Move of the Bound: its Go to ends on the Tile it names.
        unit.c.boundFrom = null;
      }
      loseOrder(unit, sim.time);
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
  for (const { unit, next } of starts) {
    if (stopped.has(unit)) {
      continue;
    }
    const c = unit.c;
    c.action = next.action;
    if (next.facing !== null) {
      c.facing = next.facing;
    }
    if (next.action.kind === 'step') {
      // Moving: from the Tick in which it starts a Step until settle_time after the Step takes effect.
      c.movingUntil = next.action.ends + sim.rules.settleTime;
    }
  }
}

/** What the Tactical actions of a Tick came to, beyond what each did to its own Combatant. */
interface Progress {
  /** Whether a Combatant ended a Step, so that it stands on another Tile. */
  moved: boolean;
  doorOpened: boolean;
  /** The Combatants whose Aim completed, each with the Fire that follows it. */
  readonly aimed: { readonly unit: Unit; readonly target: string; readonly shotType: ShotType }[];
}

/** Ends the Tactical order of a Combatant when the Tactical action that just ended completed it. */
function settleOrder(sim: Sim, unit: Unit, recovered: boolean): void {
  const order = unit.c.order;
  if (order === null) {
    return;
  }
  const done =
    order.kind === 'goTo'
      ? unit.at === tileIndex(sim.ground, order.tile)
      : order.kind === 'face'
        ? unit.c.facing === order.facing && unit.c.raised
        : order.fired && recovered;
  if (done) {
    if (order.kind === 'goTo') {
      // TAI, Bounding overwatch, Move of the Bound: a Bounding Combatant has made its move of the Bound once its Go to ends on the Tile it names.
      unit.c.boundFrom = null;
    }
    loseOrder(unit, sim.time + TICK);
  }
}

/** TCOMBAT, Tactical actions: every Tactical action under way goes on by one Tick, and those that end take effect. */
function progress(sim: Sim): Progress {
  const result: Progress = { moved: false, doorOpened: false, aimed: [] };
  const after = sim.time + TICK;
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
    if (after < action.ends) {
      continue;
    }
    c.action = null;
    switch (action.kind) {
      case 'step':
        c.left = { tile: c.tile, at: after };
        c.tile = action.to;
        unit.at = tileIndex(sim.ground, action.to);
        result.moved = true;
        break;
      case 'rotation':
        c.facing = action.to;
        break;
      case 'raise':
        c.raised = true;
        break;
      case 'lower':
        c.raised = false;
        c.aimedAt = null;
        break;
      case 'aim':
        c.aimedAt = action.target;
        result.aimed.push({ unit, target: action.target, shotType: action.shotType });
        break;
      case 'fire':
        // Recover follows every Fire.
        c.action = { kind: 'recover', started: after, ends: after + c.handling.recover };
        // The Fire is that of its Shoot unless the Shoot was given after the Aim, which then makes a shot of its own.
        if (
          c.order !== null &&
          c.order.kind === 'shoot' &&
          c.order.target === action.target &&
          c.order.shotType === action.shotType &&
          c.order.given < action.started
        ) {
          c.order = { ...c.order, fired: true };
        }
        break;
      case 'recover':
        break;
    }
    if (action.kind !== 'aim' && action.kind !== 'fire') {
      settleOrder(sim, unit, action.kind === 'recover');
    }
  }
  return result;
}

/**
 * TCOMBAT, Effects of a shot: resolves the shots of a Tick in the fixed order of their shooters, each as an attack of
 * Combat is, by the one implementation of it. A shooter that another shot of the same Tick fells still shoots.
 * Returns whether a shot hit.
 */
function resolveShots(sim: Sim, shots: readonly Shot[], randomOf: ShotRandom): boolean {
  const after = sim.time + TICK;
  let hit = false;
  for (const shot of shots) {
    const { shooter, target } = shot;
    const outcome = resolveAttack(
      {
        attacker: shooter.c.id,
        hitChance: shot.hitChance,
        damageBounds: () => ({ lo: shooter.c.leastDamage, hi: shooter.c.greatestDamage }),
        currentArmor: target.c.currentArmor,
        currentHealthHundredths: target.c.healthHundredths,
        recordRoll: true,
      },
      randomOf(sim.from.seed, sim.shots),
    );
    sim.shots += 1;
    const wasAble = target.able;
    target.c.currentArmor -= outcome.armorRemoved;
    hit ||= outcome.hit;
    if (outcome.healthRemovedHundredths > 0) {
      target.c.healthHundredths -= outcome.healthRemovedHundredths;
      refresh(sim, target);
    }
    sim.log.push({
      time: after,
      kind: 'fire',
      shooter: shooter.c.id,
      target: target.c.id,
      shotType: shot.shotType,
      from: shot.from,
      to: shot.to,
      hitChance: shot.hitChance,
      hitRoll: outcome.hitRoll,
      hit: outcome.hit,
      damage: outcome.damage,
      armorRemoved: outcome.armorRemoved,
      healthRemovedHundredths: outcome.healthRemovedHundredths,
      left: target.c.condition,
      fell: wasAble && !target.able,
    });
    // TAI, Decisions: a decision falls due for the target of a Fire after its reaction delay, the longer one when
    // the shooter stands on a Tile outside its Cone.
    if (target.able) {
      const seen = inCone(target.c.tile, target.c.facing, shot.from);
      decideBy(target, after + (seen ? sim.ai.reactionDelay : sim.ai.unseenReactionDelay));
    }
  }
  return hit;
}

/**
 * TCOMBAT, Aim: an Aim breaks off by itself when its target is not Able to fight or Line of sight is lost, and the
 * Shoot order fails with it. While an Aim lasts the shooter has the Facing nearest to the direction of its target.
 * A Fire follows each Aim that completed and did not break off.
 */
function settleAims(sim: Sim, aimed: Progress['aimed']): void {
  const holds = (unit: Unit, targetId: string): Unit | null => {
    const target = sim.byId.get(targetId);
    return target !== undefined && target.able && hasSight(sim.ground, target.at, unit.at) ? target : null;
  };
  const fail = (unit: Unit): void => {
    if (unit.c.order !== null && unit.c.order.kind === 'shoot') {
      loseOrder(unit, sim.time);
    }
  };
  const face = (unit: Unit, target: Unit): void => {
    unit.c.facing = facingNearest(target.c.tile.x - unit.c.tile.x, target.c.tile.y - unit.c.tile.y);
  };
  for (const { unit, target: targetId, shotType } of aimed) {
    if (!unit.able) {
      continue;
    }
    const target = holds(unit, targetId);
    if (target === null) {
      fail(unit);
      continue;
    }
    face(unit, target);
    // Fire: one Tick, which follows a completed Aim at once.
    unit.c.action = { kind: 'fire', started: sim.time, ends: sim.time + TICK, target: targetId, shotType };
  }
  for (const unit of sim.units) {
    const action = unit.c.action;
    if (!unit.able || action === null || action.kind !== 'aim') {
      continue;
    }
    const target = holds(unit, action.target);
    if (target === null) {
      unit.c.action = null;
      fail(unit);
    } else {
      face(unit, target);
    }
  }
}

/** Where a Combatant stood and whether it was Able to fight, as a Tick found it. */
interface Standing {
  readonly at: number;
  readonly able: boolean;
}

/**
 * TAI, Decisions: a decision falls due for a Combatant after its reaction delay when its Tile and the Tile of an
 * opponent come to have Line of sight or cease to have it, the longer delay when that opponent then stands on a Tile
 * outside its Cone.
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
        const seen = inCone(unit.c.tile, unit.c.facing, other.c.tile);
        decideBy(unit, sim.time + (seen ? sim.ai.reactionDelay : sim.ai.unseenReactionDelay));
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
  const found = sim.time;
  const shots = shotsOf(sim);
  const before = sim.units.map((unit): Standing => ({ at: unit.at, able: unit.able }));
  const groundBefore = sim.ground;

  decideAll(sim);
  startActions(sim);
  const done = progress(sim);
  const hit = resolveShots(sim, shots, randomOf);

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
    unit.c.ai = { decided: unit.c.ai.decided, decideAt: null };
    // TAI, Decisions: one of the others of its side ceases to be Able to fight.
    for (const other of sim.units) {
      if (other.able && other.c.side === unit.c.side) {
        decideBy(other, sim.time + sim.ai.reactionDelay);
      }
    }
  }
  if (done.doorOpened) {
    regrounded(sim);
  }
  settleAims(sim, done.aimed);
  // TAI, Retreat of the Agents' side: while its Tactical AI is on, it starts the retreat after the first Tick after
  // which the Retreated check of a Combat holds for the Combat ratings as they then stand. The Combat ratings change
  // only by a hit, so the check is made after a Tick with one, after the first Tick, and after the first Tick with
  // that Tactical AI turned on.
  if (
    sim.aiMayRetreat &&
    !sim.retreating &&
    sim.aiOn.agents &&
    (hit || found === 0 || agentsAiTurnedOnAt(sim, found))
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
  if (done.moved || done.doorOpened || fell) {
    noticeSightChanges(sim, before, groundBefore);
  }
  checkEnd(sim);
  // TAI, Tactician of a side: it acts after every Tick, by the state as it then stands.
  command(sim);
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
