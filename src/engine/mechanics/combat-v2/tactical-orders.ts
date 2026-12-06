/**
 * TCOMBAT, Tactical orders: how a Combatant carries out its Tactical order, one Tactical action after another. Each
 * time a Combatant with a Tactical order makes no Tactical action, `nextOf` says what it does next: start a Tactical
 * action, wait, or end the order, carried out or failed.
 */
import { FACINGS, facingNearest, facingOfStep, inCone, type Facing } from './geometry.ts';
import { hasSight, pathField, pathTo, tileAt, tileIndex } from './ground.ts';
import { madeRaised, type StepType } from './movement.ts';
import { shotHandling } from './shots.ts';
import { neverBrokenOff, tileBehind, type Sim, type Unit } from './tactical-sim.ts';
import type { TacticalAction, TacticalOrderRequest, TacticalSource } from './tactical-state.ts';

/** What a Combatant with a Tactical order does next. */
export type Next =
  /** It starts a Tactical action; a Step and an Aim give it a Facing at their start. */
  | { readonly kind: 'start'; readonly action: TacticalAction; readonly facing: Facing | null }
  /** It waits for a Combatant to leave the Tile its next Step goes to. */
  | { readonly kind: 'wait' }
  /** Its Tactical order ends: it is carried out, or it failed. */
  | { readonly kind: 'done' }
  | { readonly kind: 'failed' };

const WAIT: Next = { kind: 'wait' };
const DONE: Next = { kind: 'done' };
const FAILED: Next = { kind: 'failed' };

const times = (sim: Sim, lasts: number): { started: number; ends: number } => ({
  started: sim.time,
  ends: sim.time + lasts,
});

/** TCOMBAT, Rotation: a Rotation from a Facing toward another, the shorter way round, and clockwise at 180°. */
function rotationToward(sim: Sim, from: Facing, to: Facing): Next {
  const apart = (FACINGS.indexOf(to) - FACINGS.indexOf(from) + 8) % 8;
  const next = FACINGS[(FACINGS.indexOf(from) + (apart <= 4 ? 1 : 7)) % 8] ?? to;
  return {
    kind: 'start',
    action: { kind: 'rotation', ...times(sim, sim.rules.rotationTime), to: next },
    facing: null,
  };
}

const raise = (sim: Sim, unit: Unit): Next => ({
  kind: 'start',
  action: { kind: 'raise', ...times(sim, unit.c.handling.raise) },
  facing: null,
});

const lower = (sim: Sim, unit: Unit): Next => ({
  kind: 'start',
  action: { kind: 'lower', ...times(sim, unit.c.handling.lower) },
  facing: null,
});

/**
 * TCOMBAT, Tactical orders, Go to: the Tiles of the Path of a Step type and of the least time from the Tile of a
 * Combatant to a Tile, in order, with the time of the Path; null when no Path leads there. `closed` is that of
 * `tilesInUse` for the other Combatants.
 */
export function pathOfGoTo(
  sim: Sim,
  unit: Unit,
  target: number,
  stepType: StepType,
  closed: Uint8Array,
): { readonly tiles: readonly number[]; readonly time: number } | null {
  if (unit.at === target) {
    return { tiles: [], time: 0 };
  }
  const field = pathField(sim.ground, stepType, unit.at, closed, undefined, target);
  const tiles = pathTo(field, target);
  return tiles.length === 0 ? null : { tiles, time: field.time[target] as number };
}

/**
 * TCOMBAT, Tactical orders, Go to: a Raise when the weapon is lowered and the Step type is the Cautious step, or a
 * Lower when it is raised and the Step type is another, then the next Step of a Path of that Step type and of the
 * least time, found again before each Step. `held` and `closed` are those of `tilesInUse` for every Combatant.
 */
function nextOfGoTo(
  sim: Sim,
  unit: Unit,
  target: number,
  stepType: StepType,
  byAi: boolean,
  held: Uint8Array,
  closed: Uint8Array,
): Next {
  if (unit.at === target) {
    return DONE;
  }
  // Step type: a Step is made with the weapon raised for a Cautious step, and lowered for any other.
  if (unit.c.raised !== madeRaised(stepType)) {
    return unit.c.raised ? lower(sim, unit) : raise(sim, unit);
  }
  const ground = sim.ground;
  // A Go to that the Tactical AI gave enters the Tile the Combatant last left no sooner than a decision would.
  const behind = byAi ? tileBehind(sim, unit) : -1;
  const wasClosed = behind >= 0 ? (closed[behind] as number) : 0;
  if (behind >= 0) {
    closed[behind] = 1;
  }
  const next = pathOfGoTo(sim, unit, target, stepType, closed)?.tiles[0];
  if (behind >= 0) {
    closed[behind] = wasClosed;
  }
  if (next === undefined) {
    return FAILED;
  }
  // Step: a Step goes only to a Tile on which no Combatant Able to fight stands and to which none is making a Step.
  // The Path enters a Tile that a Combatant is leaving, so the Combatant waits until that one has left.
  if (held[next] === 1) {
    return WAIT;
  }
  let place = unit.at * 8;
  while (place < unit.at * 8 + 7 && ground.stepTo[place] !== next) {
    place += 1;
  }
  const from = tileAt(ground, unit.at);
  const to = tileAt(ground, next);
  const facing = facingOfStep(from, to);
  // Doors: a straight Step across an Edge whose Door is not an Open Door opens it, and the Door is an Open Door once
  // door_opening_time of the Step has passed.
  const door =
    ground.stepOpens[place] === 1
      ? from.y === to.y
        ? ({ line: 'west', x: Math.max(from.x, to.x), y: from.y } as const)
        : ({ line: 'north', x: from.x, y: Math.max(from.y, to.y) } as const)
      : null;
  return {
    kind: 'start',
    action: {
      kind: 'step',
      ...times(sim, ground.stepTime[stepType][place] as number),
      stepType,
      to,
      door,
      doorOpensAt: door === null ? null : sim.time + sim.rules.doorOpeningTime,
    },
    facing,
  };
}

/**
 * TCOMBAT, Tactical orders: what a Combatant that makes no Tactical action does next for its Tactical order. It
 * reads the state as the Tick found it and changes nothing.
 */
export function nextOf(sim: Sim, unit: Unit, held: Uint8Array, closed: Uint8Array): Next {
  const order = unit.c.order;
  if (order === null) {
    return WAIT;
  }
  switch (order.kind) {
    case 'goTo':
      return nextOfGoTo(
        sim,
        unit,
        tileIndex(sim.ground, order.tile),
        order.stepType,
        order.by === 'ai',
        held,
        closed,
      );
    case 'face':
      // Face: Rotations until it has the Facing, then a Raise when its weapon is lowered.
      if (unit.c.facing !== order.facing) {
        return rotationToward(sim, unit.c.facing, order.facing);
      }
      return unit.c.raised ? DONE : raise(sim, unit);
    case 'shoot': {
      // Shoot ends after the Recover that follows its Fire.
      if (order.fired) {
        return DONE;
      }
      const target = sim.byId.get(order.target);
      const shot = shotHandling(unit.c.handling, order.shotType);
      if (target === undefined || !target.able || target.c.side === unit.c.side || shot === null) {
        return FAILED;
      }
      // Rotations until the Tile of the target lies in its Cone, then a Raise when its weapon is lowered.
      if (!inCone(unit.c.tile, unit.c.facing, target.c.tile)) {
        const toward = facingNearest(target.c.tile.x - unit.c.tile.x, target.c.tile.y - unit.c.tile.y);
        return rotationToward(sim, unit.c.facing, toward);
      }
      if (!unit.c.raised) {
        return raise(sim, unit);
      }
      // Aim: it starts only while the two Tiles have Line of sight; otherwise the Tactical order fails.
      if (!hasSight(sim.ground, target.at, unit.at)) {
        return FAILED;
      }
      return {
        kind: 'start',
        action: {
          kind: 'aim',
          // The `aim_again` when the last Aim it completed was at the same target and its weapon stayed raised since.
          ...times(sim, unit.c.aimedAt === target.c.id ? shot.aimAgain : shot.aim),
          target: target.c.id,
          shotType: order.shotType,
        },
        // Aim: in every Tick of it the shooter has the Facing nearest to the direction of its target.
        facing: facingNearest(target.c.tile.x - unit.c.tile.x, target.c.tile.y - unit.c.tile.y),
      };
    }
  }
}

/**
 * TAI, Tactical order of a decision: whether a decision gives the Tactical order the Combatant already has: a Go to
 * that names the same Tile, a Shoot at the same target, or a Face with the same Facing.
 */
function sameOrder(a: TacticalOrderRequest, b: TacticalOrderRequest): boolean {
  switch (a.kind) {
    case 'goTo':
      return b.kind === 'goTo' && a.tile.x === b.tile.x && a.tile.y === b.tile.y;
    case 'face':
      return b.kind === 'face' && a.facing === b.facing;
    case 'shoot':
      return b.kind === 'shoot' && a.target === b.target;
  }
}

/**
 * TCOMBAT, Tactical orders: whether the Tactical action a Combatant is making is the one its new Tactical order would
 * have it start, so that it goes on: a Raise for a Shoot whose target lies in its Cone, for a Face with the Facing
 * it has, or for a Go to another Tile by Cautious steps; a Lower for a Go to another Tile by Steps of another Step
 * type; and an Aim for a Shoot at the same target by the same Shot type.
 */
function goesOn(sim: Sim, unit: Unit, order: TacticalOrderRequest, action: TacticalAction): boolean {
  switch (action.kind) {
    case 'raise': {
      if (order.kind === 'face') {
        return unit.c.facing === order.facing;
      }
      if (order.kind === 'goTo') {
        return madeRaised(order.stepType) && tileIndex(sim.ground, order.tile) !== unit.at;
      }
      const target = sim.byId.get(order.target);
      return target !== undefined && target.able && inCone(unit.c.tile, unit.c.facing, target.c.tile);
    }
    case 'lower':
      return (
        order.kind === 'goTo' && !madeRaised(order.stepType) && tileIndex(sim.ground, order.tile) !== unit.at
      );
    case 'aim':
      return order.kind === 'shoot' && order.target === action.target && order.shotType === action.shotType;
    default:
      return false;
  }
}

/**
 * TCOMBAT, Tactical orders: gives a Combatant a Tactical order, for which it drops the one it has. The Tactical action
 * it is making goes on where the new Tactical order would have it start that same Tactical action; otherwise it is
 * broken off where that is allowed, and takes effect first where it is not. A decision of the Tactical AI that gives
 * the Tactical order the Combatant already has changes nothing (TAI, Tactical order of a decision).
 */
export function giveOrder(sim: Sim, unit: Unit, request: TacticalOrderRequest, by: TacticalSource): void {
  const current = unit.c.order;
  if (by === 'ai' && current !== null && sameOrder(current, request)) {
    return;
  }
  unit.c.order = { ...request, by, given: sim.time, fired: false };
  const action = unit.c.action;
  if (action !== null && !neverBrokenOff(action) && !goesOn(sim, unit, request, action)) {
    unit.c.action = null;
  }
}

/** TCOMBAT, Tactical actions: breaks off the Tactical action under way where that is allowed; its time is lost. */
export function breakOff(unit: Unit): void {
  if (unit.c.action !== null && !neverBrokenOff(unit.c.action)) {
    unit.c.action = null;
  }
}

/**
 * TAI, Decisions: a Combatant loses its Tactical order, because it ended, it failed, or an Order input took it, so a
 * decision falls due for it at once, at the time `at`.
 */
export function loseOrder(unit: Unit, at: number): void {
  unit.c.order = null;
  decideBy(unit, at);
}

/** TAI, Decisions: a decision falls due for a Combatant at the time `at`, unless one falls due sooner. */
export function decideBy(unit: Unit, at: number): void {
  unit.c.ai = { decided: unit.c.ai.decided, decideAt: Math.min(unit.c.ai.decideAt ?? at, at) };
}
