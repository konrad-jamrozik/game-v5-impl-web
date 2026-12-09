/**
 * TCOMBAT: a Tactical combat state opened for work. The rules of the Ticks, of the Tactical orders, and of the Tactical
 * AI read and change this form, in which each Combatant is found by its place and stands on a Tile named by its index,
 * and `stateOf` turns it back into the state. It holds nothing that the state does not hold or imply.
 */
import { directionStep, type Body, type Posture, type VoxelPoint } from './bodies.ts';
import type { BrokenPiece, BurningTile, Explosive, ExplosiveUnderWay } from './explosives.ts';
import { seenNothing, sightOf, type Seen } from './fire.ts';
import { facingNearest, inFront, inFrontScoped } from './geometry.ts';
import { bodyOn, groundOf, hasSight, tileIndex, weaponOn, type Ground } from './ground.ts';
import { hasTile, type EdgePosition, type Side, type TilePosition } from './map.ts';
import { unsteadinessOf, withinRange } from './shots.ts';
import {
  combatValuesOf,
  derivedValues,
  type TacticalAction,
  type TacticalAiRules,
  type TacticalBuild,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalInputRecord,
  type TacticalLogEntry,
  type TacticalOrderRequest,
  type TacticalRules,
  type TacticalTactician,
  type TacticalThinking,
  type TacticalTraceEntry,
  type DueReason,
} from './tactical-state.ts';

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** A Combatant of a Tactical combat that is being worked on. */
export interface Unit {
  /** Its place among the Combatants: the Agents' side in its order, then the Enemies' side in its. */
  readonly place: number;
  /** Its values, which the work changes. What it holds within, e.g. its Tactical action, is replaced and never changed. */
  readonly c: Mutable<TacticalCombatant>;
  /** The index of the Tile it stands on. */
  at: number;
  /** Whether it is Able to fight. */
  able: boolean;
}

export interface Sim {
  readonly build: TacticalBuild;
  /** The state the work started from, for what the work does not change, e.g. the Combat map and the seed. */
  readonly from: TacticalCombatState;
  readonly rules: TacticalRules;
  readonly ai: TacticalAiRules;
  /** The ground as it stands, with the Open Doors and the broken Voxel columns. */
  ground: Ground;
  stage: TacticalCombatState['stage'];
  time: number;
  readonly openDoors: EdgePosition[];
  /** TCOMBAT, Explosive: the Explosives of the Tactical combat, by their identifiers. */
  readonly explosives: ReadonlyMap<string, Explosive>;
  /** TCOMBAT, Pieces, Voxel columns: the broken Voxel columns of the Pieces; a change replaces the list. */
  broken: readonly BrokenPiece[];
  /** TCOMBAT, Burning Tiles: the Burning Tiles; a change replaces the list, through `setBurning`. */
  burning: readonly BurningTile[];
  /** For each Tile: 1 where it is a Burning Tile. It follows from `burning`. */
  flames: Uint8Array;
  /** TCOMBAT, Release: the Explosives under way. */
  underWay: ExplosiveUnderWay[];
  readonly units: readonly Unit[];
  readonly byId: ReadonlyMap<string, Unit>;
  readonly aiOn: Record<Side, boolean>;
  /** TAI, Tactician of a side: what the Tactician of each side has settled. */
  readonly tacticians: Record<Side, Mutable<TacticalTactician>>;
  /** TAI, Decisions: the time of the Tick in which the last decision of each side started; null until one starts. */
  readonly lastDecision: Record<Side, number | null>;
  /** TAI, Decisions: the decision each side has under way; a change replaces it. */
  readonly thinking: Record<Side, TacticalThinking | null>;
  /**
   * TAI, Explosive tokens: how many Explosive tokens of each side the Use explosives that the decisions and the Reflexes
   * of the Tick under way came to spend before they are given. It lasts only through a Tick, so the state holds none of
   * it.
   */
  readonly tokensSpent: Record<Side, number>;
  retreating: boolean;
  aiMayRetreat: boolean;
  startRating: number;
  shots: number;
  readonly inputs: TacticalInputRecord[];
  outcome: TacticalCombatState['outcome'];
  readonly log: TacticalLogEntry[];
  /** TAI, Tactical AI in the Session API: the Decision trace; null where the Tactical combat keeps none. */
  readonly trace: TacticalTraceEntry[] | null;
  /** TAI, Decision trace: what set the time at which a decision falls due for each Combatant. */
  traceDue: Record<string, DueReason> | null;
  /**
   * What `lineOfFire` worked out since a body last changed, by the places of the shooter and of the Combatant looked
   * at. It follows from the state, so the state holds none of it.
   */
  readonly lines: Map<number, Seen>;
}

/** Opens a state that `tacticalCombatStateOf` passed. */
export function simOf(state: TacticalCombatState, build: TacticalBuild): Sim {
  const ground = groundOf(state.map, state.openDoors, state.rules, state.broken, build.pieces);
  const units = state.combatants.map((combatant, place): Unit => ({
    place,
    c: { ...combatant },
    at: tileIndex(ground, combatant.tile),
    able: combatant.condition === 'ableToFight',
  }));
  return {
    build,
    from: state,
    rules: state.rules,
    ai: state.ai,
    ground,
    stage: state.stage,
    time: state.time,
    openDoors: [...state.openDoors],
    explosives: new Map(state.explosives.map((explosive) => [explosive.id, explosive])),
    broken: state.broken,
    burning: state.burning,
    flames: flamesOf(ground, state.burning),
    underWay: [...state.underWay],
    units,
    byId: new Map(units.map((unit) => [unit.c.id, unit])),
    aiOn: { ...state.aiOn },
    tacticians: { agents: { ...state.tacticians.agents }, enemies: { ...state.tacticians.enemies } },
    lastDecision: { ...state.lastDecision },
    thinking: { ...state.thinking },
    tokensSpent: { agents: 0, enemies: 0 },
    retreating: state.retreating,
    aiMayRetreat: state.aiMayRetreat,
    startRating: state.startRating,
    shots: state.shots,
    inputs: [...state.inputs],
    outcome: state.outcome,
    log: [...state.log],
    trace: state.trace === null || state.trace === undefined ? null : [...state.trace],
    traceDue: state.trace === null || state.trace === undefined ? null : { ...state.traceDue },
    lines: new Map(),
  };
}

/** The state the work has come to. */
export function stateOf(sim: Sim): TacticalCombatState {
  return {
    format: sim.from.format,
    map: sim.from.map,
    rules: sim.rules,
    ai: sim.ai,
    seed: sim.from.seed,
    stage: sim.stage,
    time: sim.time,
    openDoors: sim.openDoors,
    explosives: sim.from.explosives,
    broken: sim.broken,
    burning: sim.burning,
    underWay: sim.underWay,
    combatants: sim.units.map((unit) => unit.c),
    begun: sim.from.begun,
    aiOn: sim.aiOn,
    tacticians: sim.tacticians,
    lastDecision: sim.lastDecision,
    thinking: sim.thinking,
    retreating: sim.retreating,
    aiMayRetreat: sim.aiMayRetreat,
    startRating: sim.startRating,
    shots: sim.shots,
    inputs: sim.inputs,
    outcome: sim.outcome,
    log: sim.log,
    trace: sim.trace,
    traceDue: sim.traceDue,
  };
}

/**
 * TAI, Decisions: ends the decision under way for a Combatant with no Tactical order, where it has one: when it ceases
 * to be Able to fight, or an Order input gives it a Tactical order.
 */
export function stopThinking(sim: Sim, unit: Unit): void {
  const side = unit.c.side;
  if (sim.thinking[side]?.combatant === unit.c.id) {
    sim.thinking[side] = null;
  }
}

/** Works out again what follows from the values of a Combatant, after a shot changed them. */
export function refresh(sim: Sim, unit: Unit): void {
  const wasAble = unit.able;
  Object.assign(unit.c, derivedValues(combatValuesOf(unit.c), unit.c.handling, sim.build));
  unit.able = unit.c.condition === 'ableToFight';
  if (wasAble !== unit.able) {
    // Combatants out of the fight: it has no body, so no shot hits it and none is stopped by it.
    bodiesChanged(sim);
  }
}

/** The ground as it stands after a Door opened or a Voxel column broke. */
export function regrounded(sim: Sim): void {
  sim.ground = groundOf(sim.from.map, sim.openDoors, sim.rules, sim.broken, sim.build.pieces);
  bodiesChanged(sim);
}

/**
 * What `lineOfFire` kept holds no longer: a body moved, rose, sank, or left the fight, a Door opened, or a Voxel column
 * broke.
 */
export function bodiesChanged(sim: Sim): void {
  sim.lines.clear();
}

/** TCOMBAT, Burning Tiles: for each Tile of a ground, 1 where it is among the Burning Tiles given. */
function flamesOf(ground: Ground, burning: readonly BurningTile[]): Uint8Array {
  const flames = new Uint8Array(ground.size);
  for (const { tile } of burning) {
    flames[tileIndex(ground, tile)] = 1;
  }
  return flames;
}

/** TCOMBAT, Burning Tiles: the Burning Tiles change to those given. */
export function setBurning(sim: Sim, burning: readonly BurningTile[]): void {
  sim.burning = burning;
  sim.flames = flamesOf(sim.ground, burning);
}

/** The index of the Tile toward which a Combatant leans; -1 while it has no Lean. */
export function leanTileOf(sim: Sim, unit: Unit): number {
  if (unit.c.lean === null) {
    return -1;
  }
  const toward = directionStep(unit.c.lean);
  const tile = { x: unit.c.tile.x + toward.x, y: unit.c.tile.y + toward.y };
  return hasTile(sim.ground, tile) ? tileIndex(sim.ground, tile) : -1;
}

/**
 * TCOMBAT, Line of sight: whether a Tile is not hidden from a Combatant, i.e. the line to it from a Tile it looks from
 * is blocked nowhere: from the Tile it stands on or, while it has a Lean, from the Tile toward which it leans.
 */
export function notHidden(sim: Sim, unit: Unit, tile: number): boolean {
  const leansOver = leanTileOf(sim, unit);
  return hasSight(sim.ground, unit.at, tile) || (leansOver >= 0 && hasSight(sim.ground, leansOver, tile));
}

/** How a Combatant holds its body: whether it is Kneeling, and its Lean. */
export const postureOf = (unit: Unit): Posture => ({ kneeling: unit.c.kneeling, lean: unit.c.lean });

/** TCOMBAT, Bodies: the body of a Combatant as it stands. */
export const bodyOfUnit = (sim: Sim, unit: Unit): Body =>
  bodyOn(sim.ground, unit.c.tile, postureOf(unit), unit.c.facing);

/**
 * TCOMBAT, Bodies, Weapon voxel: the middle of the Weapon voxel of a shooter that looks or shoots at a Combatant on
 * `toward`: in every Tick of an Aim and of its Fires the shooter has the Facing nearest to the direction from its Tile
 * to the Tile of its target, so its Weapon voxel is where that Facing puts it.
 */
export function weaponOfUnit(sim: Sim, unit: Unit, toward: TilePosition): VoxelPoint {
  const facing = facingNearest(toward.x - unit.c.tile.x, toward.y - unit.c.tile.y);
  return weaponOn(sim.ground, unit.c.tile, postureOf(unit), facing);
}

/**
 * TCOMBAT, Line of fire: what a Combatant sees of another from its Weapon voxel as both stand, with the body of every
 * other Combatant Able to fight in the way. It has a Line of fire to the other where `visible` holds.
 */
export function lineOfFire(sim: Sim, shooter: Unit, target: Unit): Seen {
  const key = shooter.place * sim.units.length + target.place;
  let seen = sim.lines.get(key);
  if (seen === undefined && !inSightRange(sim, shooter.c.tile, target.c.tile)) {
    seen = seenNothing(weaponOfUnit(sim, shooter, target.c.tile));
    sim.lines.set(key, seen);
  }
  if (seen === undefined) {
    const others: Body[] = [];
    for (const other of sim.units) {
      if (other.able && other !== shooter && other !== target) {
        others.push(bodyOfUnit(sim, other));
      }
    }
    seen = sightOf(
      sim.ground.fire,
      weaponOfUnit(sim, shooter, target.c.tile),
      bodyOfUnit(sim, target),
      others,
    );
    sim.lines.set(key, seen);
  }
  return seen;
}

/** TCOMBAT, Line of fire: whether the Tile `to` lies at a distance of at most `sight_range` from the Tile `from`. */
export const inSightRange = (sim: Sim, from: TilePosition, to: TilePosition): boolean =>
  withinRange(to.x - from.x, to.y - from.y, sim.rules.sightRange);

/**
 * TCOMBAT, Line of sight: whether a Tile lies in front of a Combatant: its own Tile and every Tile in a
 * direction at most 60° away from its Facing, and during the Aim of a Scoped shot its own Tile and only the Tiles in a
 * direction at most `scoped_sight_angle` away from the direction to the Tile of its target.
 */
export function inFrontOf(sim: Sim, unit: Unit, tile: TilePosition): boolean {
  const action = unit.c.action;
  if (action !== null && action.kind === 'aim' && action.shotType === 'scopedShot') {
    const target = sim.byId.get(action.target);
    if (target !== undefined) {
      return inFrontScoped(unit.c.tile, target.c.tile, tile, sim.rules.scopedSightAngle / 100);
    }
  }
  return inFront(unit.c.tile, unit.c.facing, tile);
}

/**
 * TCOMBAT, Unsteadiness: the Unsteadiness of a Combatant at a time: that of the Step type of its last Step, counted
 * from the Tick in which that Step took effect, of the Step type of the Step it is making while one is under way, and
 * 1 for a Combatant that has made no Step.
 */
export function unsteadinessAt(sim: Sim, unit: Unit, time: number): number {
  const action = unit.c.action;
  if (action !== null && action.kind === 'step') {
    return unsteadinessOf(sim.rules, action.stepType, 0);
  }
  const last = unit.c.lastStep;
  return last === null ? 1 : unsteadinessOf(sim.rules, last.stepType, time - last.at);
}

/** The index of the Tile the Step a Combatant is making goes to; -1 when it makes none. */
export function steppingTo(sim: Sim, unit: Unit): number {
  const action = unit.c.action;
  return action !== null && action.kind === 'step' ? tileIndex(sim.ground, action.to) : -1;
}

/**
 * TAI, Decisions: the Tactical order a decision counts a Combatant as having, i.e. the one it has. A side makes at most
 * one decision in a Tick, so the Tactical orders that the earlier decisions of its side gave are those its Combatants
 * have.
 */
export function orderOf(_sim: Sim, unit: Unit): TacticalOrderRequest | null {
  return unit.c.order;
}

/**
 * TAI, Glossary: the Team leader of the Fire team of a Combatant that is Able to fight: the first Combatant of that
 * Fire team, in the order of its side, that is Able to fight.
 */
export function teamLeaderOf(sim: Sim, unit: Unit): Unit {
  for (const other of sim.units) {
    if (other.able && other.c.side === unit.c.side && other.c.fireTeam === unit.c.fireTeam) {
      return other;
    }
  }
  return unit;
}

/** Whether a Combatant has a Go to as its Tactical order. */
export const hasGoTo = (unit: Unit): boolean => unit.c.order !== null && unit.c.order.kind === 'goTo';

/** The index of the Tile that the Go to of a Combatant names, by `orderOf`; -1 when it has none. */
export function orderedTo(sim: Sim, unit: Unit): number {
  const order = orderOf(sim, unit);
  return order !== null && order.kind === 'goTo' ? tileIndex(sim.ground, order.tile) : -1;
}

/**
 * TAI, Tactical order of a decision: the index of the Tile to which the Tactical AI does not send a Combatant straight
 * back: the Tile its last Step left, until rethink_time after that Step took effect; -1 when there is none. No Path
 * that the Tactical AI weighs or gives enters that Tile, so that two Combatants that step into each other's sight do
 * not both step back and out again without end.
 */
export function tileBehind(sim: Sim, unit: Unit): number {
  const left = unit.c.left;
  return left !== null && sim.time < left.at + sim.ai.rethinkTime ? tileIndex(sim.ground, left.tile) : -1;
}

/**
 * TCOMBAT, Step: where the Combatants Able to fight other than `unit` stand and go. A Step goes to no Tile marked in
 * `held`: a Combatant stands on it, or one is making a Step to it. A Path enters no Tile marked in `closed`: those of
 * `held` but for a Tile that a Combatant is leaving by a Step, which is free once that Step takes effect, so that one
 * Combatant follows another through a passage one Tile wide.
 */
export function tilesInUse(sim: Sim, unit: Unit | null): { held: Uint8Array; closed: Uint8Array } {
  const held = new Uint8Array(sim.ground.size);
  const closed = new Uint8Array(sim.ground.size);
  for (const other of sim.units) {
    if (!other.able || other === unit) {
      continue;
    }
    held[other.at] = 1;
    const reserved = steppingTo(sim, other);
    if (reserved >= 0) {
      held[reserved] = 1;
      closed[reserved] = 1;
    } else {
      closed[other.at] = 1;
    }
  }
  return { held, closed };
}

/**
 * Whether a Tactical action is one that is never broken off: a Step, a Rotation, a Fire, or a Recover. A Release is
 * broken off in any Tick.
 */
export function neverBrokenOff(action: TacticalAction): boolean {
  return (
    action.kind === 'step' ||
    action.kind === 'rotation' ||
    action.kind === 'fire' ||
    action.kind === 'recover'
  );
}
