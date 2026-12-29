/**
 * TCOMBAT, Tactical orders: how a Combatant carries out its Tactical order, one Tactical action after another. Each
 * time a Combatant makes no Tactical action, `nextOf` says what it does next: start a Tactical action, wait, or end its
 * Tactical order, carried out or failed. A Combatant acts on what its side knows, so whoever asks hands in the picture
 * of its side (`pictureOf`).
 */
import { releaseRefusal } from './blast.ts';
import { WEAPON_CARRIES, type WeaponCarry } from './bodies.ts';
import { FACINGS, facingNearest, facingOfStep, inFront, type Facing } from './geometry.ts';
import {
  UNREACHED,
  leanOutAllowed,
  pathField,
  pathTo,
  stepTimeAt,
  tileAt,
  tileIndex,
  type Ground,
} from './ground.ts';
import { madeRaised, type StepTimes, type StepType } from './movement.ts';
import { TICK, aimTime, carryOfShot, carryTime, isFromHip, mayReload } from './shots.ts';
import { stepTimesOf } from './strain.ts';
import { strikeReaches } from './strikes.ts';
import {
  lineOfFire,
  neverBrokenOff,
  pictureOf,
  steppingTo,
  tileBehind,
  type Sim,
  type Unit,
} from './tactical-sim.ts';
import {
  isDucking,
  type TacticalAction,
  type TacticalOrderRequest,
  type TacticalSource,
} from './tactical-state.ts';

/** What a Combatant with a Tactical order does next. */
export type Next =
  /** It starts a Tactical action; a Step and an Aim give it a Facing at their start. */
  | { readonly kind: 'start'; readonly action: TacticalAction; readonly facing: Facing | null }
  /**
   * It waits: for a Combatant to leave the Tile its next Step goes to, which `for` names by its index, or until it is
   * Ducking no more.
   */
  | { readonly kind: 'wait'; readonly for?: number }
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

const start = (action: TacticalAction, facing: Facing | null = null): Next => ({
  kind: 'start',
  action,
  facing,
});

/** TCOMBAT, Rotation: a Rotation from a Facing toward another, the shorter way round, and clockwise at 180°. */
function rotationToward(sim: Sim, unit: Unit, to: Facing): Next {
  const from = unit.c.facing;
  const apart = (FACINGS.indexOf(to) - FACINGS.indexOf(from) + 8) % 8;
  const next = FACINGS[(FACINGS.indexOf(from) + (apart <= 4 ? 1 : 7)) % 8] ?? to;
  return start({ kind: 'rotation', ...times(sim, unit.stats.rotationTime), to: next });
}

/**
 * TCOMBAT, Raise and Lower: the Raise or the Lower that brings the weapon of a Combatant to a height at which they do not
 * have it.
 */
function bring(sim: Sim, unit: Unit, to: WeaponCarry): Next {
  const { carry, handling } = unit.c;
  const kind = WEAPON_CARRIES.indexOf(to) > WEAPON_CARRIES.indexOf(carry) ? 'raise' : 'lower';
  return start({ kind, ...times(sim, carryTime(sim.rules, handling, carry, to)), to });
}

const kneel = (sim: Sim): Next => start({ kind: 'kneel', ...times(sim, sim.rules.kneelTime) });

const standUp = (sim: Sim): Next => start({ kind: 'standUp', ...times(sim, sim.rules.standUpTime) });

const leanBack = (sim: Sim): Next => start({ kind: 'leanBack', ...times(sim, sim.rules.leanTime) });

/**
 * TCOMBAT, Magazine: what a Combatant does next to refill their Magazine: a Lean back when they have a Lean, then what
 * brings their weapon to the hip, then the Refill, or what is left of one that was broken off.
 */
function refill(sim: Sim, unit: Unit): Next {
  const { lean, carry, handling, refilled } = unit.c;
  if (lean !== null) {
    return leanBack(sim);
  }
  return carry === 'atHip'
    ? start({ kind: 'refill', ...times(sim, handling.refillTime - refilled) })
    : bring(sim, unit, 'atHip');
}

/**
 * TCOMBAT, Held back, Winded: the Step type of the Steps that a Combatant makes where its Go to names `stepType`: a
 * Winded one makes Standard steps in place of Sprint steps.
 */
export const stepTypeNow = (unit: Unit, stepType: StepType): StepType =>
  unit.c.winded && stepType === 'sprint' ? 'standard' : stepType;

/**
 * TCOMBAT, Held back, Ducking: what a Combatant that is Ducking and has no Go to does before anything else: a Lean back
 * when it has a Lean, and a Kneel when it is not Kneeling. Null for any other.
 */
function duckOf(sim: Sim, unit: Unit): Next | null {
  const { c } = unit;
  if (!isDucking(c) || (c.order !== null && c.order.kind === 'goTo')) {
    return null;
  }
  return c.lean !== null ? leanBack(sim) : c.kneeling ? null : kneel(sim);
}

/**
 * TCOMBAT, Tactical orders, Go to: the Tiles of the Path of a Step type and of the least time from the Tile of a
 * Combatant to a Tile, in order, with the time of the Path and that at which it comes to each of them; null when no
 * Path leads there. `closed` is that of `tilesInUse` for the other Combatants.
 */
export function pathOfGoTo(
  sim: Sim,
  unit: Unit,
  target: number,
  stepType: StepType,
  closed: Uint8Array,
): { readonly tiles: readonly number[]; readonly time: number; readonly times: Int32Array } | null {
  if (unit.at === target) {
    return { tiles: [], time: 0, times: NO_TIMES };
  }
  const steps = stepTimesOf(sim, unit, stepTypeNow(unit, stepType));
  // Burning Tiles, Steps: a Step goes to a Burning Tile only from a Burning Tile.
  const field = pathField(sim.ground, steps, unit.at, closed, undefined, target, sim.flames);
  const tiles = pathTo(field, target);
  return tiles.length === 0 ? null : { tiles, time: field.time[target] as number, times: field.time };
}

/** The times of a Path without a Tile. */
const NO_TIMES = new Int32Array(0);

/**
 * TCOMBAT, Tactical orders: what a Combatant who makes no Tactical action does next for a Tactical order before the
 * last part of it, i.e. before the Steps of a Go to: the Tactical action they start, or that the order ends or fails;
 * null when only that last part is left. It reads the state as the Tick found it and changes nothing.
 *
 * - Go to: a Lean back when they have a Lean, then what brings their weapon to where the Step type needs it, i.e. a Raise
 *   for the Cautious step or a Lower for another, and last a Stand up when they are Kneeling, so that whoever gets up from
 *   behind cover goes at once.
 * - Shoot: a Refill first where their Magazine is empty, then Rotations the shorter way round until the Tile of the target
 *   lies in front of them, then what brings their weapon to the hip for a Hip shot, or up for every other Shot type, then
 *   the Aim. Their body stays as it is, but for a Lean back before a Refill. The order fails once they have no round left.
 * - Reload: one Refill after another until the Magazine is full or no Spare rounds are left.
 * - Strike: Rotations the shorter way round until the Tile of the target lies in front of them, then the Blow. The order
 *   fails as soon as the Strike does not reach the target.
 * - Face: a Lean back when they have a Lean other than the one named, a Kneel or a Stand up when they are not as named,
 *   Rotations the shorter way round until they have the Facing, a Raise when their weapon is not raised, then a Lean out
 *   when a Lean is named that they have not.
 * - Use explosive: Rotations the shorter way round until the Tile lies in front of them, a Lower when their weapon is not
 *   lowered, then the Release. Their body stays as it is. The order fails as soon as the Release cannot start whatever
 *   they turn to: they carry none of the Explosive, or the Tile is not as the `delivery` asks.
 *
 * A Combatant who is Ducking starts no Stand up but for a Go to, no Lean out, and no Aim (Held back): they wait.
 */
function leadOf(sim: Sim, unit: Unit, order: TacticalOrderRequest, fired: boolean): Next | null {
  const c = unit.c;
  const ducking = isDucking(c);
  switch (order.kind) {
    case 'goTo': {
      if (unit.at === tileIndex(sim.ground, order.tile)) {
        return DONE;
      }
      // Kneeling and Lean, No Step: a Combatant that is Kneeling or has a Lean starts no Step.
      if (c.lean !== null) {
        return leanBack(sim);
      }
      // Step type: a Step is made with the weapon raised for a Cautious step, and lowered for any other.
      const carry = madeRaised(order.stepType) ? 'raised' : 'lowered';
      if (c.carry !== carry) {
        return bring(sim, unit, carry);
      }
      return c.kneeling ? standUp(sim) : null;
    }
    case 'face':
      if (c.lean !== null && c.lean !== order.lean) {
        return leanBack(sim);
      }
      if (c.kneeling !== order.kneeling) {
        return order.kneeling ? kneel(sim) : ducking ? WAIT : standUp(sim);
      }
      if (c.facing !== order.facing) {
        return rotationToward(sim, unit, order.facing);
      }
      if (c.carry !== 'raised') {
        return bring(sim, unit, 'raised');
      }
      if (order.lean !== null && c.lean !== order.lean) {
        // Face fails when the rules do not allow the Lean out.
        return !leanOutAllowed(sim.ground, unit.at, order.lean)
          ? FAILED
          : ducking
            ? WAIT
            : start({ kind: 'leanOut', ...times(sim, sim.rules.leanTime), to: order.lean });
      }
      return DONE;
    case 'shoot': {
      // Shoot ends after the Recover that follows its last Fire.
      if (fired) {
        return DONE;
      }
      const target = sim.byId.get(order.target);
      if (
        target === undefined ||
        !target.able ||
        target.standIn ||
        target.c.side === c.side ||
        !c.handling.shotTypes.includes(order.shotType)
      ) {
        return FAILED;
      }
      if (c.magazine === 0) {
        return mayReload(c) ? refill(sim, unit) : FAILED;
      }
      const toward = facingNearest(target.c.tile.x - c.tile.x, target.c.tile.y - c.tile.y);
      if (!inFront(c.tile, c.facing, target.c.tile)) {
        return rotationToward(sim, unit, toward);
      }
      // Hip shot: it is made from the hip, whether the weapon was lowered or raised, and every other shot with it raised.
      const carry = carryOfShot(order.shotType);
      if (c.carry !== carry) {
        return bring(sim, unit, carry);
      }
      if (ducking) {
        return WAIT;
      }
      // Aim: it starts only while the shooter has a Line of fire to the target; otherwise the Tactical order fails.
      if (!lineOfFire(sim, unit, target, isFromHip(order.shotType)).visible) {
        return FAILED;
      }
      const lasts = aimTime(sim.rules, c.handling, order.shotType);
      // Aim: in every Tick of it, and of the Fires that follow it, the shooter has the Facing nearest to the
      // direction from its Tile to the Tile of the target.
      return lasts === 0
        ? // An Aim that lasts no time takes effect in the Tick in which it starts, and the first Fire follows at once.
          start(
            {
              kind: 'fire',
              ...times(sim, TICK),
              target: target.c.id,
              shotType: order.shotType,
              fire: 0,
            },
            toward,
          )
        : start(
            {
              kind: 'aim',
              ...times(sim, lasts),
              target: target.c.id,
              shotType: order.shotType,
              // The Tick that starts the Aim sets it, once the weapon is settled on the target.
              startSpread: null,
            },
            toward,
          );
    }
    case 'strike': {
      // Strike ends after the Blow.
      if (fired) {
        return DONE;
      }
      const target = sim.byId.get(order.target);
      if (
        target === undefined ||
        !target.able ||
        target.standIn ||
        target.c.side === c.side ||
        !strikeReaches(sim, unit, target.at)
      ) {
        return FAILED;
      }
      if (!inFront(c.tile, c.facing, target.c.tile)) {
        const toward = facingNearest(target.c.tile.x - c.tile.x, target.c.tile.y - c.tile.y);
        return rotationToward(sim, unit, toward);
      }
      return start({ kind: 'blow', ...times(sim, sim.rules.blowTime), target: target.c.id });
    }
    case 'reload':
      return mayReload(c) ? refill(sim, unit) : DONE;
    case 'bomb': {
      // Use explosive ends when the Release has taken effect.
      if (fired) {
        return DONE;
      }
      const explosive = sim.explosives.get(order.explosive);
      if (
        explosive === undefined ||
        releaseRefusal(sim, unit, explosive, tileIndex(sim.ground, order.tile)) !== null
      ) {
        return FAILED;
      }
      // Release: it starts only while the Tile lies in front of the Combatant and its weapon is lowered.
      if (!inFront(c.tile, c.facing, order.tile)) {
        return rotationToward(sim, unit, facingNearest(order.tile.x - c.tile.x, order.tile.y - c.tile.y));
      }
      if (c.carry !== 'lowered') {
        return bring(sim, unit, 'lowered');
      }
      return start({
        kind: 'release',
        ...times(sim, explosive.releaseTime),
        explosive: explosive.id,
        tile: order.tile,
      });
    }
  }
}

/** How far from their way, in straight Steps, a Combatant looks for a Path back to it. */
const BACK_TO_WAY = 6;
/** How many straight Steps longer than their way it may be to go round whoever stands on it. */
const WAY_ROUND = 2;
/** What stands for a Tile where somebody bars the way of a Combatant and they cannot go round them near there. */
const BARRED = -1;

/** How long the part of a way from one of its places to another lasts. */
function timeOfWay(
  ground: Ground,
  way: readonly number[],
  from: number,
  to: number,
  { straight, diagonal }: StepTimes,
): number {
  let time = 0;
  for (let place = from; place < to; place += 1) {
    const a = tileAt(ground, way[place] as number);
    const b = tileAt(ground, way[place + 1] as number);
    time += a.x !== b.x && a.y !== b.y ? diagonal : straight;
  }
  return time;
}

/**
 * TAI: where a Combatant goes next to a Tile of the way that their Go to names: to the Tile after their own or, where
 * somebody stands there or they have left the way, e.g. to go round somebody, along the Path by which they are there
 * soonest, going on along the way from where they come back to it past whoever stands on it. They never go back the way
 * they came for that, nor far round: `BARRED` where they would have to, so that they think of another way. Undefined where
 * the Go to names no way, or they have left it and it is nowhere near.
 */
function nextOfWay(
  sim: Sim,
  unit: Unit,
  target: number,
  stepType: StepType,
  closed: Uint8Array,
): number | undefined {
  const { ground, flames } = sim;
  const { order } = unit.c;
  const way = order !== null && order.kind === 'goTo' ? order.way : undefined;
  if (way === undefined) {
    return undefined;
  }
  const at = way.indexOf(unit.at);
  const next = at < 0 ? undefined : way[at + 1];
  if (next !== undefined && closed[next] === 0 && (flames[next] !== 1 || flames[unit.at] === 1)) {
    for (let place = unit.at * 8; place < unit.at * 8 + 8; place += 1) {
      if (ground.stepTo[place] === next) {
        return next;
      }
    }
  }
  const steps = stepTimesOf(sim, unit, stepTypeNow(unit, stepType));
  const passed = way.slice(0, Math.max(0, at)).filter((tile) => closed[tile] === 0);
  for (const tile of passed) {
    closed[tile] = 1;
  }
  const near = pathField(ground, steps, unit.at, closed, BACK_TO_WAY * steps.straight, -1, flames);
  for (const tile of passed) {
    closed[tile] = 0;
  }
  const end = way.indexOf(target);
  let back = -1;
  let soonest = Infinity;
  for (let place = end; place > at; place -= 1) {
    const tile = way[place] as number;
    if (back >= 0 && closed[tile] === 1) {
      // Whoever came back to the way before that Tile would stand before whoever is on it.
      break;
    }
    const arrival = near.time[tile] as number;
    const there = arrival === UNREACHED ? Infinity : arrival + timeOfWay(ground, way, place, end, steps);
    if (there < soonest) {
      soonest = there;
      back = tile;
    }
  }
  if (at < 0) {
    return back < 0 ? undefined : pathTo(near, back)[0];
  }
  return back < 0 || soonest > timeOfWay(ground, way, at, end, steps) + WAY_ROUND * steps.straight
    ? BARRED
    : pathTo(near, back)[0];
}

/**
 * Whether somebody of the side of a Combatant is on a Tile, or goes to it, only on their way: then the Combatant waits
 * until they have gone on, unless each would wait for the other.
 */
function isPassed(sim: Sim, unit: Unit, tile: number): boolean {
  return sim.units.some((other) => {
    const { order, side } = other.c;
    if (!other.able || other === unit || side !== unit.c.side || order === null || order.kind !== 'goTo') {
      return false;
    }
    const to = steppingTo(sim, other);
    const on = order.way?.indexOf(tile) ?? -1;
    return (
      (to >= 0 ? to : other.at) === tile &&
      tileIndex(sim.ground, order.tile) !== tile &&
      (on < 0 || order.way?.[on + 1] !== unit.at)
    );
  });
}

/**
 * TCOMBAT, Tactical orders, Go to: the next Step of a Path of the Step type and of the least time, found again before
 * each Step. `held` and `closed` are those of `tilesInUse` for every Combatant.
 */
function nextStepOf(
  sim: Sim,
  unit: Unit,
  target: number,
  stepType: StepType,
  byAi: boolean,
  held: Uint8Array,
  closed: Uint8Array,
): Next {
  const ground = sim.ground;
  // A Go to that the Tactical AI gave enters the Tile the Combatant last left no sooner than a decision would.
  const behind = byAi ? tileBehind(sim, unit) : -1;
  const wasClosed = behind >= 0 ? (closed[behind] as number) : 0;
  if (behind >= 0) {
    closed[behind] = 1;
  }
  const next =
    nextOfWay(sim, unit, target, stepType, closed) ??
    pathOfGoTo(sim, unit, target, stepType, closed)?.tiles[0];
  if (behind >= 0) {
    closed[behind] = wasClosed;
  }
  if (next === BARRED) {
    const { order } = unit.c;
    const way = order !== null && order.kind === 'goTo' ? order.way : undefined;
    const barred = way?.[way.indexOf(unit.at) + 1];
    return barred !== undefined && isPassed(sim, unit, barred) ? { kind: 'wait', for: barred } : FAILED;
  }
  if (next === undefined) {
    return FAILED;
  }
  // Step: a Step goes only to a Tile on which no Combatant Able to fight stands and to which none is making a Step.
  // The Path enters a Tile that a Combatant is leaving, so the Combatant waits until that one has left.
  if (held[next] === 1) {
    return { kind: 'wait', for: next };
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
  const made = stepTypeNow(unit, stepType);
  return start(
    {
      kind: 'step',
      ...times(sim, stepTimeAt(ground, stepTimesOf(sim, unit, made), place)),
      stepType: made,
      to,
      door,
      doorOpensAt: door === null ? null : sim.time + sim.rules.doorOpeningTime,
    },
    facing,
  );
}

/**
 * TCOMBAT, Tactical orders: what a Combatant that makes no Tactical action does next, for its Tactical order or because
 * it is Ducking. It reads the state as the Tick found it and changes nothing.
 */
export function nextOf(sim: Sim, unit: Unit, held: Uint8Array, closed: Uint8Array): Next {
  const order = unit.c.order;
  const ducks = duckOf(sim, unit);
  if (order === null) {
    return ducks ?? WAIT;
  }
  const lead = ducks ?? leadOf(sim, unit, order, order.fired);
  if (lead !== null) {
    return lead;
  }
  if (order.kind !== 'goTo') {
    return DONE;
  }
  return nextStepOf(
    sim,
    unit,
    tileIndex(sim.ground, order.tile),
    order.stepType,
    order.by === 'ai' && order.way === undefined,
    held,
    closed,
  );
}

/**
 * TAI, Tactical order of a decision: whether a decision gives the Tactical order the Combatant already has: a Go to
 * that names the same Tile, a Shoot at the same target by the same Shot type, a Strike at the same target, a Reload, a
 * Face that names the same, or a Use explosive with the same Explosive at the same Tile.
 */
function sameOrder(a: TacticalOrderRequest, b: TacticalOrderRequest): boolean {
  switch (a.kind) {
    case 'goTo':
      return b.kind === 'goTo' && a.tile.x === b.tile.x && a.tile.y === b.tile.y;
    case 'face':
      return b.kind === 'face' && a.facing === b.facing && a.kneeling === b.kneeling && a.lean === b.lean;
    case 'shoot':
      return b.kind === 'shoot' && a.target === b.target && a.shotType === b.shotType;
    case 'strike':
      return b.kind === 'strike' && a.target === b.target;
    case 'reload':
      return b.kind === 'reload';
    case 'bomb':
      return (
        b.kind === 'bomb' && a.explosive === b.explosive && a.tile.x === b.tile.x && a.tile.y === b.tile.y
      );
  }
}

/** TAI, Plans: whether two ways go over the same Tiles, or neither is one. */
const sameWay = (a: readonly number[] | undefined, b: readonly number[] | undefined): boolean =>
  a === b ||
  (a !== undefined && b !== undefined && a.length === b.length && a.every((tile, at) => tile === b[at]));

/**
 * TCOMBAT, Tactical orders: whether the Tactical action a Combatant is making is the one its new Tactical order would
 * have it start, so that it goes on, e.g. a Raise under way when it is given a Shoot whose target lies in its Field
 * of view, or an Aim when it is given a Shoot at the same target by the same Shot type.
 */
function goesOn(sim: Sim, unit: Unit, order: TacticalOrderRequest, action: TacticalAction): boolean {
  const lead = duckOf(sim, unit) ?? leadOf(sim, unit, order, false);
  if (lead === null || lead.kind !== 'start' || lead.action.kind !== action.kind) {
    return false;
  }
  const would = lead.action;
  switch (action.kind) {
    case 'leanOut':
      return would.kind === 'leanOut' && would.to === action.to;
    case 'raise':
    case 'lower':
      return (would.kind === 'raise' || would.kind === 'lower') && would.to === action.to;
    case 'aim':
      return would.kind === 'aim' && would.target === action.target && would.shotType === action.shotType;
    case 'release':
      return (
        would.kind === 'release' &&
        would.explosive === action.explosive &&
        would.tile.x === action.tile.x &&
        would.tile.y === action.tile.y
      );
    default:
      return true;
  }
}

/**
 * TCOMBAT, Tactical orders: gives a Combatant a Tactical order, for which it drops the one it has. The Tactical action
 * it is making goes on where the new Tactical order would have it start that same Tactical action; otherwise it is
 * broken off where that is allowed, and takes effect first where it is not. A decision of the Tactical AI that gives
 * the Tactical order the Combatant already has changes nothing (TAI, Tactical order of a decision).
 */
export function giveOrder(
  real: Sim,
  unit: Unit,
  request: TacticalOrderRequest,
  by: TacticalSource,
  way?: readonly number[],
): void {
  const sim = pictureOf(real, unit.c.side);
  const current = unit.c.order;
  if (by === 'ai' && current !== null && sameOrder(current, request) && sameWay(current.way, way)) {
    return;
  }
  unit.c.order = { ...request, by, given: sim.time, fired: false, ...(way === undefined ? {} : { way }) };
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
 * TCOMBAT, Tactical orders: the Tactical order of a Combatant ends at the time `at`, carried out or failed. A
 * decision falls due for it reaction_delay later (TAI, Decisions), and at once where the order was a Go to that
 * a decision gave it and the Go to failed, and where it was a Use explosive that a decision gave it (TAI, Decisions).
 * Where such a Go to was carried out, that decision is left to the caller.
 */
export function loseOrder(sim: Sim, unit: Unit, at: number, failed: boolean): void {
  const order = unit.c.order;
  unit.c.order = null;
  if (failed && unit.c.ai.play !== null) {
    // What it was given for comes to nothing, so they weigh anew.
    unit.c.ai = { ...unit.c.ai, play: null };
  }
  if (order !== null && order.by === 'ai' && (!failed || order.kind === 'goTo' || order.decision === true)) {
    // TAI, Decisions: whoever has settled what they do goes on with it at once, with nothing to react to in between.
    decideBy(unit, at);
  }
  reactBy(unit, at + delayOf(sim, unit));
}

/**
 * TAI, Decisions, After a delay: the Reaction time of a Combatant: `reaction_delay`, or `unseen_reaction_delay` where
 * what they react to does not lie in front of them, times the Level factor of their Reflexes, rounded up.
 */
export const delayOf = (sim: Sim, unit: Unit, seen = true): number =>
  Math.ceil((seen ? sim.ai.reactionDelay : sim.ai.unseenReactionDelay) * unit.stats.quickness - 1e-9);

/** TAI, Decisions: a decision falls due for a Combatant at the time `at`, unless one falls due sooner. */
export function decideBy(unit: Unit, at: number): void {
  unit.c.ai = { ...unit.c.ai, decideAt: Math.min(unit.c.ai.decideAt ?? at, at) };
}

/**
 * TAI, Decisions: as `decideBy`, for what a Combatant that does not go notices, which is kept apart from what comes to
 * one that goes.
 */
export function reactBy(unit: Unit, at: number): void {
  unit.c.ai = { ...unit.c.ai, reactAt: Math.min(unit.c.ai.reactAt ?? at, at) };
}
