/**
 * TCOMBAT, Phases: how a Combatant carries out a Tactical order in a Turn-based Tactical combat, how opponents
 * answer with Reaction shots, and how a Phase ends. The rules make each Tactical action at once and whole, and each
 * takes effect by `takeEffect`, i.e. by the same rules as in a Simultaneous Tactical combat; `turn-changes.ts` settles
 * when it is shown.
 *
 * Every Combatant has the same time in a Phase, `phase_time`. What they do takes of their Time left what it takes of
 * the time in a Simultaneous Tactical combat, so one with a greater Speed spends less on each Step. An Aim is that of
 * a Simultaneous Tactical combat too, except that time passes for the shooter alone. Only what a Volley takes of the
 * Time left differs: it is the Shot cost, which stands for raising the weapon, the Aim, and the Recover.
 */
import { hypot } from '../../../kernel/index.ts';
import { timeToBlast } from './blast.ts';
import { TILE_VOXELS, WEAPON_CARRIES, type VoxelPoint } from './bodies.ts';
import { hiddenOn, stoodOf } from './detection.ts';
import type { ExplosiveUnderWay } from './explosives.ts';
import { facingNearest, inFront, type Facing } from './geometry.ts';
import { hasSight, tileAt, tileIndex } from './ground.ts';
import { otherSide, type Side } from './map.ts';
import { actOnNerve } from './nerve.ts';
import {
  TICK,
  TIME_UNIT,
  aimStart,
  aimTime,
  aimedSpread,
  carryOfShot,
  carryTime,
  shotTime,
  startSpread,
  type ShotType,
} from './shots.ts';
import { withSight } from './search.ts';
import { isKnockedOut, isPressed, settleDucking, strainOfTimeUnit } from './strain.ts';
import { holdsFire, shotChoices } from './tactical-ai.ts';
import { giveOrder, nextOf } from './tactical-orders.ts';
import {
  bodiesChanged,
  hasUnitInSight,
  isSpotted,
  pictureOf,
  tilesInUse,
  type Sim,
  type Unit,
} from './tactical-sim.ts';
import {
  isDucking,
  type TacticalAction,
  type TacticalCombatant,
  type TacticalOrder,
  type TacticalOrderRequest,
  type TacticalSource,
} from './tactical-state.ts';
import {
  burn,
  burnThroughDoors,
  checkEnd,
  endFlames,
  fireSpreadOf,
  retreatWhenBeaten,
  settleAtStart,
  standingOf,
  takeEffect,
  type Standing,
} from './tactical-ticks.ts';
import { updateStances } from './tactician.ts';
import {
  allShownAt,
  drawAlso,
  drawn,
  freeFrom,
  keepMade,
  madeSince,
  opponentsShown,
  show,
  tileFreeFrom,
  type Made,
  type Turns,
} from './turn-changes.ts';

/** How long nothing is shown between two Phases, in Ticks, so that whoever watches sees that the side changes. */
export const TURN_PAUSE = 25;

/**
 * The Aim of a Reaction shot as it is shown: at most this long, since whoever it answers waits for it. No Aim is shown
 * shorter than the least one, so that a Hip shot, whose Aim takes no time, is seen to come.
 */
const REACTION_AIM = 70;
const LEAST_AIM = 16;

/** What a Combatant has left of the time of its last Phase. */
export const timeLeftOf = (unit: Unit): number => unit.c.timeLeft ?? 0;

/** The time of the rules for a Combatant of the side that acts: what it has spent of the Phase has passed for it. */
export const clockOf = (turns: Turns, unit: Unit): number =>
  turns.number * turns.sim.rules.phaseTime - timeLeftOf(unit);

/** The Combatants as they stand, for the effects of what is made next. */
const standing = (sim: Sim): Standing[] => sim.units.map((unit) => standingOf(sim, unit));

/**
 * TCOMBAT, Burning Tiles: how many burns come to a Combatant on a Burning Tile while it has spent from `from` to `to` of
 * a Phase. The one at the end of a Phase is the one at the start of the next of its side.
 */
const burnsBetween = ({ rules: { phaseTime, burnInterval } }: Sim, from: number, to: number): number =>
  Math.floor(Math.min(to, phaseTime - 1) / burnInterval) - Math.floor(from / burnInterval);

/**
 * TCOMBAT, Held back: a Combatant that comes to be Ducking in a Phase of its own side loses its Time left, and on a
 * Burning Tile the burns of that time come to it at once. `lefts` is what each Combatant had left before.
 */
function burnWhereDown(turns: Turns, lefts: readonly number[], at: number): void {
  const { sim } = turns;
  const { phaseTime } = sim.rules;
  const down = sim.units.filter(
    (unit) =>
      unit.able &&
      unit.c.ducking &&
      unit.c.side === turns.side &&
      sim.flames[unit.at] === 1 &&
      (lefts[unit.place] as number) > timeLeftOf(unit),
  );
  if (down.length === 0) {
    return;
  }
  const before = standing(sim);
  for (const unit of down) {
    const spent = phaseTime - (lefts[unit.place] as number);
    for (let burns = burnsBetween(sim, spent, phaseTime); burns > 0; burns -= 1) {
      burn(sim, unit, at);
    }
  }
  takesEffect(turns, null, null, at, null, [], before);
}

/**
 * Has one Tactical action of a Combatant take effect, or with none only what follows from the state, e.g. from a
 * Combatant that has just burned to death. The time of the rules is `at` afterwards. `before` is each Combatant before
 * it, where something has already happened that the effects are to count.
 */
function takesEffect(
  turns: Turns,
  unit: Unit | null,
  action: TacticalAction | null,
  at: number,
  facing: Facing | null = null,
  bumped: Unit[] = [],
  before: readonly Standing[] = standing(turns.sim),
): void {
  const { sim } = turns;
  const stood = sim.units.map(stoodOf);
  const lefts = sim.burning.length === 0 ? null : sim.units.map(timeLeftOf);
  sim.time = at - TICK;
  sim.acting = unit;
  if (unit !== null) {
    unit.c.action = action;
    if (action !== null) {
      settleAtStart(unit, action);
    }
  }
  takeEffect(
    sim,
    stood,
    before,
    sim.ground,
    { facings: unit === null || facing === null ? [] : [[unit, facing]], bumped },
    turns.randomOf,
  );
  if (unit !== null) {
    unit.c.action = null;
  }
  sim.acting = null;
  if (lefts !== null) {
    burnWhereDown(turns, lefts, at);
  }
}

/** Starts another Tactical action of the rules, from whose number its random outcomes derive. */
function begins(turns: Turns): void {
  turns.acts += 1;
  turns.sim.seed = `${turns.sim.from.seed}#${turns.acts}`;
}

/**
 * TCOMBAT, Phases, Time left: a Combatant of the side that acts spends time, in which on a Burning Tile each burn
 * comes to it. Returns whether it is Able to fight afterwards.
 */
export function spend(turns: Turns, unit: Unit, time: number): boolean {
  const { sim } = turns;
  const { phaseTime } = sim.rules;
  const before = standing(sim);
  const spent = phaseTime - timeLeftOf(unit);
  const now = spent + time;
  unit.c.timeLeft = phaseTime - now;
  for (let burns = burnsBetween(sim, spent, now); burns > 0; burns -= 1) {
    burn(sim, unit, sim.time);
  }
  if (!unit.able || isKnockedOut(unit)) {
    takesEffect(turns, null, null, clockOf(turns, unit), null, [], before);
  }
  return unit.able;
}

/** The Tactical order a Combatant is shown with while it carries it out. */
const orderShown = (request: TacticalOrderRequest, by: TacticalSource): TacticalOrder => ({
  ...request,
  by,
  given: 0,
  fired: false,
});

/**
 * Whether whoever watches would count on a Combatant to answer what comes onto a Tile: it is shown with time enough for
 * a shot and does not look away; and whether it has still to come to be Spotted, which must not follow the arrival of
 * somebody who sees it.
 */
function seemsToWatch(turns: Turns, other: Unit, tile: number): boolean {
  const { sim, shown } = turns;
  const was = shown.combatants[other.place] ?? other.c;
  const { handling } = other.c;
  return (
    was.spotted !== other.c.spotted ||
    ((was.facing !== other.c.facing || inFront(was.tile, was.facing, tileAt(sim.ground, tile))) &&
      handling.shotTypes.some((shotType) => shotTime(sim.rules, handling, shotType) <= (was.timeLeft ?? 0)))
  );
}

/**
 * When a Combatant may be shown to come into the view that opponents have of a Tile: not before what was made earlier
 * with any that seems to watch it, e.g. the shot that felled it, or the one with which it answered somebody else.
 */
function viewFreeFrom(turns: Turns, unit: Unit, tile: number, from: number): number {
  const { sim } = turns;
  let free = from;
  for (const other of sim.units) {
    const busy = turns.busyUnits[other.place] ?? 0;
    if (
      busy > free &&
      other.c.side !== unit.c.side &&
      hasSight(sim.ground, tile, other.at, other.sightRange) &&
      seemsToWatch(turns, other, tile)
    ) {
      free = busy;
    }
  }
  return free;
}

/**
 * How a Combatant is shown from the start of whatever they do. One who was Ducking is up from then on, as they already
 * are by the rules, e.g. over their whole Aim, and not only once what they do takes effect.
 */
const doing = (unit: Unit, now: Partial<TacticalCombatant> & { readonly action: TacticalAction }): Made =>
  drawn(unit, { ...now, ducking: false });

/**
 * TCOMBAT, Magazine: a Combatant refills their Magazine, or does as much of the Refill as their Time left suffices for;
 * the rest follows in their next Phase. One who is Ducking keeps their head down over it.
 */
function makeRefill(turns: Turns, unit: Unit, order: TacticalOrder, action: TacticalAction): void {
  const whole = action.ends - action.started;
  const lasts = Math.min(whole, timeLeftOf(unit));
  begins(turns);
  if (!spend(turns, unit, lasts)) {
    show(turns, freeFrom(turns, unit), madeSince(turns), [unit.place], []);
    return;
  }
  if (lasts === whole) {
    const at = clockOf(turns, unit);
    takesEffect(turns, unit, { ...action, started: at - TICK, ends: at }, at);
  } else {
    settleAtStart(unit, action);
    unit.c.refilled += lasts;
  }
  const made = madeSince(turns);
  const starts = freeFrom(turns, unit);
  const shown: TacticalAction = { ...action, started: starts, ends: starts + lasts };
  keepMade(turns, unit, shown, lasts);
  const { carry, ducking } = unit.c;
  show(turns, starts, drawn(unit, { action: shown, order, carry, ducking, settled: null }), [unit.place], []);
  drawDone(made, unit);
  show(turns, starts + lasts, made, [unit.place, ...opponentsShown(turns, unit, made)], []);
}

/** Adds to a moment that a Combatant is done with what they did, and whether they are Ducking after it. */
const drawDone = (made: Made, unit: Unit, now: Partial<TacticalCombatant> = {}): void =>
  drawAlso(made, unit, { action: null, order: null, ducking: unit.c.ducking, ...now });

/** A Step, or another Tactical action of the body: a Rotation, a Kneel, a Stand up, a Lean out, or a Lean back. */
function makeMove(
  turns: Turns,
  unit: Unit,
  order: TacticalOrder,
  action: TacticalAction,
  facing: Facing | null,
): void {
  const { sim } = turns;
  const lasts = action.ends - action.started;
  const from = unit.at;
  const to = action.kind === 'step' ? tileIndex(sim.ground, action.to) : from;
  begins(turns);
  if (!spend(turns, unit, lasts)) {
    show(turns, freeFrom(turns, unit), madeSince(turns), [unit.place], []);
    return;
  }
  const at = clockOf(turns, unit);
  const times = { started: at - TICK, ends: at };
  takesEffect(
    turns,
    unit,
    action.kind === 'step'
      ? { ...action, ...times, doorOpensAt: action.door === null ? null : at - TICK }
      : { ...action, ...times },
    at,
    facing,
  );
  const made = madeSince(turns);
  let ends = freeFrom(turns, unit) + lasts;
  if (action.kind === 'step') {
    ends = Math.max(ends, tileFreeFrom(turns, to));
  }
  if (action.kind === 'step' || action.kind === 'leanOut' || action.kind === 'standUp') {
    ends = viewFreeFrom(turns, unit, to, ends);
  }
  const starts = ends - lasts;
  const shown: TacticalAction =
    action.kind === 'step'
      ? {
          ...action,
          started: starts,
          ends,
          doorOpensAt: action.door === null ? null : starts + sim.rules.doorOpeningTime,
        }
      : { ...action, started: starts, ends };
  keepMade(turns, unit, shown, lasts);
  show(
    turns,
    starts,
    doing(unit, { action: shown, order, carry: unit.c.carry, ...(facing === null ? {} : { facing }) }),
    [unit.place],
    [],
  );
  drawDone(made, unit);
  show(turns, ends, made, [unit.place, ...opponentsShown(turns, unit, made)], [from, to]);
}

/** The Tiles that a shot passes over, from the Weapon voxel it leaves to where it ends. */
function tilesPassed(turns: Turns, from: VoxelPoint, to: VoxelPoint, into: Set<number>): void {
  const { ground } = turns.sim;
  const { width, height } = turns.sim.from.map;
  const reach = hypot(to.x - from.x, to.y - from.y);
  const samples = Math.max(1, Math.ceil(reach / (TILE_VOXELS / 2)));
  for (let sample = 0; sample <= samples; sample += 1) {
    const x = Math.floor((from.x + ((to.x - from.x) * sample) / samples) / TILE_VOXELS);
    const y = Math.floor((from.y + ((to.y - from.y) * sample) / samples) / TILE_VOXELS);
    if (x >= 0 && y >= 0 && x < width && y < height) {
      into.add(tileIndex(ground, { x, y }));
    }
  }
}

/**
 * TCOMBAT, Phases, Shot cost and Reaction shot: a Combatant makes a shot of a Shot type at an opponent, with the weapon
 * at the hip for a Hip shot and raised for every other. The Aim is that of a Simultaneous Tactical combat: it starts from
 * where the weapon is settled, narrows the Spread for as long, and leaves the weapon settled for the next shot, unless
 * that one needs the weapon at another height. The Combatant pays the Shot cost from their Time left. A Reaction shot is
 * made at the time `reactsAt` of the rules, that of the Combatant it answers, and no time passes for its shooter;
 * `reactsAt` is null for a shot in the Phase of its own side.
 */
export function shoot(
  turns: Turns,
  unit: Unit,
  target: Unit,
  shotType: ShotType,
  reactsAt: number | null,
): void {
  const { sim } = turns;
  const { rules } = sim;
  const { c } = unit;
  const { handling } = c;
  const reaction = reactsAt !== null;
  begins(turns);
  const cost = shotTime(rules, handling, shotType);
  const picture = pictureOf(sim, c.side);
  const known = picture.byId.get(target.c.id) ?? target;
  const carry = carryOfShot(shotType);
  // Whoever carries out a Tactical order has brought the weapon there already, at no cost: what is shown of it starts
  // from where it was shown last.
  const carried = turns.kept[unit.place]?.carry ?? c.carry;
  if (c.carry !== carry) {
    c.carry = carry;
    c.settled = null;
  }
  c.facing = facingNearest(known.c.tile.x - c.tile.x, known.c.tile.y - c.tile.y);
  bodiesChanged(sim);
  const aim = aimTime(rules, handling, shotType);
  const weaponAtStart = aimStart(
    c.settled !== null && c.settled.target === target.c.id ? c.settled.spread : null,
    startSpread(handling),
  );
  const order: TacticalOrder = orderShown({ kind: 'shoot', target: target.c.id, shotType }, 'ai');
  c.order = order;
  const base = reactsAt ?? clockOf(turns, unit);
  // Whoever draws the Aim shows how it narrows from the Spread it starts with to that of its first Fire.
  sim.time = base;
  c.settled = { target: target.c.id, spread: weaponAtStart };
  const spreadAtStart = fireSpreadOf(picture, unit, known, known.c).spread;
  sim.time = base + aim;
  const spread = aimedSpread(rules, handling, shotType, c.kneeling, weaponAtStart);
  c.settled = { target: target.c.id, spread };
  const spreadAtFire = fireSpreadOf(picture, unit, known, known.c).spread;
  const moments: Made[] = [];
  /** The Spread that the kick of each Fire leaves. */
  const spreadsAfter: number[] = [];
  const { fires } = rules.shotTypes[shotType];
  for (let fire = 0; fire < fires && (fire === 0 || (target.able && unit.able)); fire += 1) {
    const at = base + aim + TICK + fire * rules.burstInterval;
    takesEffect(
      turns,
      unit,
      { kind: 'fire', started: at - TICK, ends: at, target: target.c.id, shotType, fire },
      at,
    );
    const made = madeSince(turns);
    moments.push(made);
    spreadsAfter.push(fireSpreadOf(picture, unit, known, known.c).spread);
    if (!made.log.some((entry) => entry.kind === 'fire' && entry.shots.length > 0) || c.magazine === 0) {
      // It has nothing to shoot at any more, or nothing to shoot with.
      break;
    }
  }
  c.order = null;
  if (reaction) {
    c.timeLeft = timeLeftOf(unit) - cost;
  } else {
    spend(turns, unit, cost);
  }
  const paid = madeSince(turns);

  // Shown: the first Fire waits for what was made before with its shooter, its target, whom it hit, and what its shots
  // passed over, and what brings the weapon to its height and the Aim before it, as long as in a Simultaneous Tactical
  // combat, are drawn over whatever goes on meanwhile. What the Shot cost takes beyond them is not shown.
  const last = moments.length - 1;
  const { recover } = handling;
  const raises = carryTime(rules, handling, carried, carry);
  const aims = reaction
    ? Math.max(LEAST_AIM, Math.min(raises + aim + TICK, REACTION_AIM))
    : raises + Math.max(LEAST_AIM, aim) + TICK;
  const free = freeFrom(turns, unit);
  let first = Math.max(free + (reaction ? LEAST_AIM : aims), freeFrom(turns, target) + TICK);
  const passed = moments.map(() => new Set<number>([target.at]));
  const concerned = moments.map(
    (made) => new Set<number>([unit.place, target.place, ...opponentsShown(turns, unit, made)]),
  );
  for (const [place, made] of moments.entries()) {
    const later = place * rules.burstInterval;
    for (const [at, entry] of made.log.entries()) {
      if (entry.kind !== 'fire') {
        continue;
      }
      if (reaction) {
        made.log[at] = { ...entry, reaction: true };
      }
      for (const shot of entry.shots) {
        if (entry.muzzle !== null) {
          tilesPassed(turns, entry.muzzle, shot.at, passed[place] as Set<number>);
        }
        const struck = shot.combatant === null ? undefined : sim.byId.get(shot.combatant);
        if (struck !== undefined) {
          (concerned[place] as Set<number>).add(struck.place);
        }
      }
    }
    for (const each of concerned[place] as Set<number>) {
      if (each !== unit.place) {
        first = Math.max(first, (turns.busyUnits[each] ?? 0) + TICK - later);
      }
    }
    for (const tile of passed[place] as Set<number>) {
      first = Math.max(first, (turns.busyTiles.get(tile) ?? 0) - later);
    }
  }
  const starts = Math.max(free, first - aims);
  const settled = { target: target.c.id, spread: spreadAtFire };
  const raise = reaction ? Math.min(raises, Math.floor((first - starts) / 2)) : raises;
  const aimed: TacticalAction = {
    kind: 'aim',
    started: starts + raise,
    ends: first - TICK,
    target: target.c.id,
    shotType,
    startSpread: spreadAtStart,
  };
  const { facing } = c;
  const over = first + last * rules.burstInterval + recover;
  keepMade(turns, unit, { ...aimed, started: starts, ends: over }, cost, reaction);
  if (raise > 0) {
    const raising: TacticalAction = {
      kind: WEAPON_CARRIES.indexOf(carry) > WEAPON_CARRIES.indexOf(carried) ? 'raise' : 'lower',
      started: starts,
      ends: starts + raise,
      to: carry,
    };
    show(turns, starts, doing(unit, { action: raising, order, facing }), [unit.place], []);
  }
  show(
    turns,
    starts + raise,
    doing(unit, { action: aimed, order, facing, carry, settled }),
    [unit.place],
    [],
  );
  for (const [place, made] of moments.entries()) {
    const at = first + place * rules.burstInterval;
    drawAlso(made, unit, {
      settled: { target: target.c.id, spread: spreadsAfter[place] ?? spread },
      action:
        place === last
          ? { kind: 'recover', started: at, ends: at + recover }
          : {
              kind: 'fire',
              started: at,
              ends: at + rules.burstInterval,
              target: target.c.id,
              shotType,
              fire: place + 1,
            },
    });
    show(turns, at, made, concerned[place] as Set<number>, passed[place] as Set<number>);
  }
  // What was drawn is the Firing cone of the shot. From here on the weapon has its own again, with which the rules go on.
  drawDone(paid, unit, { settled: c.settled });
  show(turns, over, paid, [unit.place], []);
}

/** TCOMBAT, Strikes: a Combatant makes a Blow at the opponent beside it. */
function makeBlow(
  turns: Turns,
  unit: Unit,
  order: TacticalOrder,
  action: TacticalAction & { kind: 'blow' },
): void {
  const { sim } = turns;
  const lasts = action.ends - action.started;
  const target = sim.byId.get(action.target);
  begins(turns);
  if (!spend(turns, unit, lasts) || target === undefined) {
    show(turns, freeFrom(turns, unit), madeSince(turns), [unit.place], []);
    return;
  }
  const at = clockOf(turns, unit);
  takesEffect(turns, unit, { ...action, started: at - TICK, ends: at }, at);
  const made = madeSince(turns);
  const ends = Math.max(freeFrom(turns, unit) + lasts, freeFrom(turns, target) + TICK);
  const shown: TacticalAction = { ...action, started: ends - lasts, ends };
  keepMade(turns, unit, shown, lasts);
  show(turns, ends - lasts, doing(unit, { action: shown, order }), [unit.place], []);
  drawDone(made, unit);
  show(
    turns,
    ends,
    made,
    [unit.place, target.place, ...opponentsShown(turns, unit, made)],
    [unit.at, target.at],
  );
}

/**
 * TCOMBAT, Release: a Combatant sends an Explosive on its way. In a Phase it bursts before anybody does anything
 * else, whatever its fuse; it is shown on its way, and bursting, for as long as both take.
 */
function makeRelease(
  turns: Turns,
  unit: Unit,
  order: TacticalOrder,
  action: TacticalAction & { kind: 'release' },
): void {
  const { sim } = turns;
  const lasts = action.ends - action.started;
  begins(turns);
  if (!spend(turns, unit, lasts)) {
    show(turns, freeFrom(turns, unit), madeSince(turns), [unit.place], []);
    return;
  }
  const at = clockOf(turns, unit);
  unit.c.released = true;
  takesEffect(turns, unit, { ...action, started: at - TICK, ends: at }, at);
  const sent = madeSince(turns);
  const [underWay] = sim.underWay;
  const explosive = sim.explosives.get(action.explosive);
  if (underWay === undefined || explosive === undefined) {
    show(turns, freeFrom(turns, unit) + lasts, sent, [unit.place], []);
    return;
  }
  const flies = timeToBlast(explosive, underWay.from, underWay.point);
  sim.underWay = [{ ...underWay, bursts: at + TICK }];
  takesEffect(turns, null, null, at + TICK);
  sim.underWay = [];
  const blast = madeSince(turns);

  // Shown: the Blast waits for what was made before with everybody it reaches, and on every Tile it reaches.
  const reached = [...blast.combatants.keys()];
  const reach = Math.max(explosive.blastRadius, explosive.burnRadius ?? 0) / 100 + 1;
  const tiles: number[] = [];
  const { x, y } = underWay.over;
  for (let tile = 0; tile < sim.ground.size; tile += 1) {
    const on = tileAt(sim.ground, tile);
    if (hypot(on.x - x, on.y - y) <= reach) {
      tiles.push(tile);
    }
  }
  let bursts = freeFrom(turns, unit) + lasts + flies;
  for (const place of reached) {
    bursts = Math.max(bursts, (turns.busyUnits[place] ?? 0) + TICK);
  }
  for (const tile of tiles) {
    bursts = Math.max(bursts, turns.busyTiles.get(tile) ?? 0);
  }
  const released = bursts - flies;
  const shown: ExplosiveUnderWay = { ...underWay, released, bursts };
  const releases: TacticalAction = { ...action, started: released - lasts, ends: released };
  keepMade(turns, unit, releases, lasts);
  show(
    turns,
    released - lasts,
    doing(unit, {
      action: releases,
      order,
      facing: unit.c.facing,
      carry: unit.c.carry,
    }),
    [unit.place],
    [],
  );
  drawDone(sent, unit);
  const log = sent.log.map((entry) => (entry.kind === 'release' ? { ...entry, bursts } : entry));
  show(
    turns,
    released,
    { ...sent, log, sent: shown },
    [unit.place, ...opponentsShown(turns, unit, sent)],
    [],
  );
  show(turns, bursts, { ...blast, burst: shown }, reached, tiles);
}

/**
 * TCOMBAT, Reaction shot: whether a Combatant may answer what an opponent does: it is Able to fight, neither Ducking
 * nor Unnerved, its Magazine is not empty, its side sees that opponent, and so does it itself, in front of it.
 */
export const mayReact = (sim: Sim, unit: Unit, to: Unit): boolean =>
  unit.able &&
  unit.c.side !== to.c.side &&
  timeLeftOf(unit) > 0 &&
  unit.c.magazine > 0 &&
  unit.c.unnerved === null &&
  !isDucking(unit.c) &&
  isSpotted(sim, to) &&
  hasUnitInSight(sim, unit, to);

/** TCOMBAT, Reaction shot: what is compared of two Combatants: the Time left of one times their Reflexes. */
export const reactionOf = (unit: Unit): number => timeLeftOf(unit) * unit.c.attributes.reflexes;

/**
 * TCOMBAT, Reaction shot: the shot with which a Combatant answers an opponent: of the Shot types that its Time left
 * suffices for the one that is worth most over as many shots as it and the Magazine suffice for, and of two worth about
 * the same the cheaper; null where it has none, or none is worth anything.
 */
export function reactionShot(sim: Sim, unit: Unit, to: Unit): ShotType | null {
  const picture = pictureOf(sim, unit.c.side);
  const known = picture.byId.get(to.c.id);
  if (known === undefined || !known.able) {
    return null;
  }
  const left = timeLeftOf(unit);
  let best: { readonly shotType: ShotType; readonly worth: number; readonly time: number } | null = null;
  for (const { shotType, seen, worth, time, first } of shotChoices(picture, unit, known)) {
    const shots = Math.floor(left / time);
    if (shots === 0 || worth <= 0 || holdsFire(picture, unit, known, seen, first)) {
      continue;
    }
    const all = worth * Math.min(shots, unit.c.magazine / sim.rules.shotTypes[shotType].fires);
    if (best === null || all > best.worth * 1.1 || (all > best.worth * 0.9 && time < best.time)) {
      best = { shotType, worth: all, time };
    }
  }
  return best?.shotType ?? null;
}

/**
 * TCOMBAT, Reaction shot: once a Combatant has made a Tactical action, the opponents that see it answer: the one with
 * the greatest Time left times Reflexes shoots where that is more than `reaction_lead` times what the Combatant itself
 * has, then the next, each at most once, until none has that much or the Combatant is Ducking, as there is nothing to
 * answer any more. So whoever has all of its time does the first of what it does before anybody answers, e.g. it leans
 * round a corner and shoots. Nobody answers a Reaction shot. Returns whether anybody shot.
 */
export function react(turns: Turns, unit: Unit): boolean {
  const { sim } = turns;
  const at = clockOf(turns, unit);
  const answered = new Set<Unit>();
  // Each opponent answers at most once, so this ends.
  for (;;) {
    if (!unit.able || unit.c.ducking) {
      return answered.size > 0;
    }
    sim.time = at;
    let most = (sim.rules.reactionLead * reactionOf(unit)) / 100;
    let answer: { readonly by: Unit; readonly shotType: ShotType } | null = null;
    for (const other of sim.units) {
      const reaction = reactionOf(other);
      if (reaction <= most || answered.has(other) || !mayReact(sim, other, unit)) {
        continue;
      }
      const shotType = reactionShot(sim, other, unit);
      if (shotType !== null) {
        most = reaction;
        answer = { by: other, shotType };
      }
    }
    if (answer === null) {
      return answered.size > 0;
    }
    shoot(turns, answer.by, unit, answer.shotType, at);
    answered.add(answer.by);
  }
}

/** Why a Combatant stopped carrying out a Tactical order. */
export type Stopped =
  /** It is carried out. */
  | 'done'
  /** The rules do not let it go on, or somebody stands in its way. */
  | 'failed'
  /** Its Time left does not suffice for what comes next. */
  | 'time'
  /** A Go to stops when its side comes to see another opponent, and when somebody shoots at the Combatant. */
  | 'found'
  | 'shotAt'
  /** It is Able to fight no more. */
  | 'fell';

export interface Carried {
  /** Whether it did anything at all. */
  readonly acted: boolean;
  readonly stopped: Stopped;
}

/** How many opponents a side sees. */
const spottedBy = (sim: Sim, side: Side): number =>
  sim.units.reduce(
    (count, unit) => count + (unit.able && unit.c.side !== side && isSpotted(sim, unit) ? 1 : 0),
    0,
  );

/**
 * TCOMBAT, Phases: a Combatant of the side that acts carries out a Tactical order as far as their Time left goes, one
 * Tactical action after another, with every Reaction shot that they draw. A Raise and a Lower cost nothing: what they
 * take is part of each Shot cost. One who is Ducking comes up as soon as they do something, unless it is a Reload.
 */
export function carryOut(
  turns: Turns,
  unit: Unit,
  request: TacticalOrderRequest,
  by: TacticalSource,
  way?: readonly number[],
): Carried {
  const { sim } = turns;
  const { side } = unit.c;
  let acted = false;
  const order = orderShown(request, by);
  const ducking = unit.c.ducking && request.kind !== 'reload';
  if (ducking) {
    unit.c.ducking = false;
    bodiesChanged(sim);
  }
  const stop = (stopped: Stopped): Carried => {
    unit.c.order = null;
    if (ducking && !acted) {
      unit.c.ducking = true;
      bodiesChanged(sim);
    }
    if (sim.stage === 'fight') {
      checkEnd(sim);
    }
    // What no Tactical action showed, e.g. the energy spent in waiting: the state holds all that the rules have made.
    show(turns, freeFrom(turns, unit), madeSince(turns), [unit.place], []);
    return { acted, stopped };
  };
  sim.time = clockOf(turns, unit);
  giveOrder(sim, unit, request, by, way);
  // Each Tactical action spends of its Time left, and what spends nothing is made at most once, so this ends.
  for (;;) {
    if (!unit.able) {
      return stop('fell');
    }
    if (unit.c.order === null) {
      return stop('done');
    }
    sim.time = clockOf(turns, unit);
    const picture = pictureOf(sim, side);
    const { held } = tilesInUse(sim, null);
    const { closed } = tilesInUse(picture, null);
    const next = nextOf(picture, unit, held, closed);
    if (next.kind === 'done' || next.kind === 'failed') {
      return stop(next.kind);
    }
    if (next.kind === 'wait') {
      if (next.for !== undefined) {
        const hidden = hiddenOn(sim, side, next.for);
        if (hidden === undefined) {
          return stop('failed');
        }
        // TDETECT, Given away: it would walk into an opponent that its side does not see.
        begins(turns);
        takesEffect(turns, unit, null, clockOf(turns, unit), null, [hidden]);
        const made = madeSince(turns);
        show(turns, freeFrom(turns, unit), made, [unit.place, ...opponentsShown(turns, unit, made)], []);
        return stop('found');
      }
      // Freezing: it keeps its head down for the rest of its time.
      if (timeLeftOf(unit) < TIME_UNIT) {
        return stop('time');
      }
      acted = true;
      spend(turns, unit, TIME_UNIT);
      continue;
    }
    const { action, facing } = next;
    if (action.kind === 'raise' || action.kind === 'lower') {
      settleAtStart(unit, action);
      unit.c.carry = action.to;
      bodiesChanged(sim);
      continue;
    }
    if (action.kind === 'refill') {
      if (timeLeftOf(unit) <= 0) {
        return stop('time');
      }
      acted = true;
      makeRefill(turns, unit, order, action);
      if (!unit.able) {
        return stop('fell');
      }
      if (by === 'ai' && request.kind === 'reload') {
        // The Tactical AI weighs anew after each Refill, e.g. after each shell of a shotgun.
        return stop('done');
      }
      continue;
    }
    const cost =
      action.kind === 'aim' || action.kind === 'fire'
        ? shotTime(sim.rules, unit.c.handling, action.shotType)
        : action.ends - action.started;
    if (timeLeftOf(unit) < cost) {
      return stop('time');
    }
    acted = true;
    const saw = spottedBy(sim, side);
    switch (action.kind) {
      case 'aim':
      case 'fire':
        shoot(turns, unit, sim.byId.get(action.target) as Unit, action.shotType, null);
        react(turns, unit);
        return stop(unit.able ? 'done' : 'fell');
      case 'blow':
        makeBlow(turns, unit, order, action);
        react(turns, unit);
        return stop(unit.able ? 'done' : 'fell');
      case 'release':
        makeRelease(turns, unit, order, action);
        react(turns, unit);
        return stop(unit.able ? 'done' : 'fell');
      default: {
        makeMove(turns, unit, order, action, facing);
        const answers = action.kind === 'step' || action.kind === 'leanOut' || action.kind === 'standUp';
        const shotAt = answers && react(turns, unit);
        if (!unit.able) {
          return stop('fell');
        }
        turns.looked = withSight(sim, unit, turns.looked);
        if (shotAt && request.kind === 'goTo') {
          return stop('shotAt');
        }
        if (request.kind === 'goTo' && spottedBy(sim, side) > saw) {
          return stop('found');
        }
      }
    }
  }
}

/** What an Unnerved Combatant does with its Phase, by itself (TSTRAIN, Losing one's nerve). */
function actUnnerved(turns: Turns, unit: Unit): void {
  const { sim } = turns;
  // Each round spends of its Time left or is the last.
  for (;;) {
    if (!unit.able || unit.c.unnerved === null || sim.stage !== 'fight') {
      return;
    }
    sim.time = clockOf(turns, unit);
    actOnNerve(sim, [unit]);
    const { order } = unit.c;
    unit.c.order = null;
    if (order === null) {
      return;
    }
    const { acted, stopped } = carryOut(turns, unit, order, 'nerve');
    if (!acted || stopped === 'failed' || stopped === 'time') {
      return;
    }
  }
}

/**
 * TCOMBAT, Phases: starts the Phase of `turns.side`: each of its Combatants has all its time again, or its
 * `ducking_time_share` where its Composure damage is one that has it Ducking, and is free of its Composure damage; those
 * that stand on a Burning Tile take a burn, and each Unnerved one does what it does.
 */
export function startPhase(turns: Turns): void {
  const { sim, side } = turns;
  begins(turns);
  const start = (turns.number - 1) * sim.rules.phaseTime;
  const before = standing(sim);
  turns.made = turns.made.filter(({ combatant }) => sim.byId.get(combatant)?.c.side !== side);
  for (const unit of sim.units) {
    if (unit.c.side === side) {
      const { phaseTime, duckingTimeShare } = sim.rules;
      unit.c.timeLeft = isPressed(unit) ? Math.floor((phaseTime * duckingTimeShare) / 100) : phaseTime;
      unit.c.composureDamageHundredths = 0;
      if (unit.c.released === true) {
        unit.c.released = false;
      }
      burn(sim, unit, start);
    }
  }
  takesEffect(turns, null, null, start, null, [], before);
  if (side === 'agents') {
    // TAI, Retreat of the Agents' side: its Tactical AI sees at the start of each Phase of it whether it is beaten.
    retreatWhenBeaten(sim);
  }
  updateStances(sim);
  sim.log.push({ time: start, kind: 'phase', side, number: turns.number });
  checkEnd(sim);
  show(turns, turns.time, madeSince(turns), [], []);
  for (const unit of sim.units) {
    if (unit.c.side === side) {
      actUnnerved(turns, unit);
    }
  }
}

/** TSTRAIN, Energy: in how many Time Units of the Phase that ends a Combatant made no Sprint step. */
function unitsOfRest({ made, sim }: Turns, unit: Unit): number {
  const sprinted = made.reduce(
    (sum, { combatant, action, cost, reaction }) =>
      combatant === unit.c.id && !reaction && action.kind === 'step' && action.stepType === 'sprint'
        ? sum + cost
        : sum,
    0,
  );
  return Math.floor((sim.rules.phaseTime - sprinted) / TIME_UNIT);
}

/**
 * TCOMBAT, Phases: ends the Phase under way and starts that of the other side. Each Combatant of the side that
 * acted has the strain of a whole Phase, e.g. it regains Energy, and keeps its Time left for Reaction shots, unless
 * the fire that it came under has it Ducking from now on. The other side has the strain of its own Phase. Tiles burn
 * on, and what outlives its time ends.
 */
export function endPhase(turns: Turns): void {
  const { sim } = turns;
  const { phaseTime } = sim.rules;
  begins(turns);
  const before = standing(sim);
  const end = turns.number * phaseTime;
  for (const unit of sim.units) {
    if (unit.c.side !== turns.side || (!unit.able && !unit.c.unconscious)) {
      continue;
    }
    const rests = unitsOfRest(turns, unit);
    for (let units = Math.floor(phaseTime / TIME_UNIT); units > 0; units -= 1) {
      strainOfTimeUnit(sim, unit, units <= rests);
    }
    const spent = phaseTime - timeLeftOf(unit);
    for (let burns = burnsBetween(sim, spent, phaseTime); burns > 0; burns -= 1) {
      burn(sim, unit, end);
    }
  }
  endFlames(sim, end);
  burnThroughDoors(sim, end, phaseTime);
  takesEffect(turns, null, null, end, null, [], before);
  turns.quiet += 1;
  turns.side = otherSide(turns.side);
  sim.acts = turns.side;
  for (const unit of sim.units) {
    if (unit.able) {
      settleDucking(sim, unit);
    }
  }
  show(turns, turns.time, madeSince(turns), [], []);
  turns.number += 1;
  turns.started = turns.time + TURN_PAUSE;
  turns.ended = false;
  turns.done = [];
  turns.looked = '';
  startPhase(turns);
}

/**
 * Settles that the end of the Tactical combat is shown once everything before it has been, where the rules have come to
 * it and that is not settled yet.
 */
export function showEnd(turns: Turns): void {
  const { sim } = turns;
  if (
    sim.stage !== 'ended' ||
    turns.shown.stage === 'ended' ||
    turns.pending.some((change) => change.now.stage !== undefined)
  ) {
    return;
  }
  const made = madeSince(turns);
  const now = { ...made.now, stage: sim.stage, outcome: sim.outcome };
  show(turns, allShownAt(turns) + TURN_PAUSE, { ...made, now }, [], []);
}
