/**
 * TCOMBAT: a Tactical combat state opened for work. The rules of the Ticks, of the Tactical orders, and of the Tactical
 * AI read and change this form, in which each Combatant is found by its place and stands on a Tile named by its index,
 * and `stateOf` turns it back into the state. It holds nothing that the state does not hold or imply.
 */
import type { Body, Posture, VoxelPoint } from './bodies.ts';
import { sightOf, type Seen } from './fire.ts';
import { facingNearest, inFieldOfView, inScopedFieldOfView } from './geometry.ts';
import { bodyOn, groundOf, tileIndex, weaponOn, type Ground } from './ground.ts';
import type { EdgePosition, Side, TilePosition } from './map.ts';
import { unsteadinessOf } from './shots.ts';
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
  /** The ground as it stands, with the Open Doors. */
  ground: Ground;
  stage: TacticalCombatState['stage'];
  time: number;
  readonly openDoors: EdgePosition[];
  readonly units: readonly Unit[];
  readonly byId: ReadonlyMap<string, Unit>;
  readonly aiOn: Record<Side, boolean>;
  /** TAI, Tactician of a side: what the Tactician of each side has settled. */
  readonly tacticians: Record<Side, Mutable<TacticalTactician>>;
  retreating: boolean;
  aiMayRetreat: boolean;
  startRating: number;
  shots: number;
  readonly inputs: TacticalInputRecord[];
  outcome: TacticalCombatState['outcome'];
  readonly log: TacticalLogEntry[];
  /**
   * What `lineOfFire` worked out since a body last changed, by the places of the shooter and of the Combatant looked
   * at. It follows from the state, so the state holds none of it.
   */
  readonly lines: Map<number, Seen>;
  /**
   * TAI, Decisions: the Tactical order each decision of the Tick under way gave, or null for none, by the Combatant
   * it was made for. A later decision of that Tick counts it as the Tactical order which that Combatant has. It is
   * empty between two Ticks, so the state holds none of it.
   */
  readonly decided: Map<Unit, TacticalOrderRequest | null>;
}

/** Opens a state that `tacticalCombatStateOf` passed. */
export function simOf(state: TacticalCombatState, build: TacticalBuild): Sim {
  const ground = groundOf(state.map, state.openDoors, state.rules);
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
    units,
    byId: new Map(units.map((unit) => [unit.c.id, unit])),
    aiOn: { ...state.aiOn },
    tacticians: { agents: { ...state.tacticians.agents }, enemies: { ...state.tacticians.enemies } },
    retreating: state.retreating,
    aiMayRetreat: state.aiMayRetreat,
    startRating: state.startRating,
    shots: state.shots,
    inputs: [...state.inputs],
    outcome: state.outcome,
    log: [...state.log],
    lines: new Map(),
    decided: new Map(),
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
    combatants: sim.units.map((unit) => unit.c),
    begun: sim.from.begun,
    aiOn: sim.aiOn,
    tacticians: sim.tacticians,
    retreating: sim.retreating,
    aiMayRetreat: sim.aiMayRetreat,
    startRating: sim.startRating,
    shots: sim.shots,
    inputs: sim.inputs,
    outcome: sim.outcome,
    log: sim.log,
  };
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

/** The ground as it stands after a Door opened. */
export function regrounded(sim: Sim): void {
  sim.ground = groundOf(sim.from.map, sim.openDoors, sim.rules);
  bodiesChanged(sim);
}

/** What `lineOfFire` kept holds no longer: a body moved, rose, sank, or left the fight, or a Door opened. */
export function bodiesChanged(sim: Sim): void {
  sim.lines.clear();
}

/** How a Combatant holds its body: whether it is Kneeling, and its Lean. */
export const postureOf = (unit: Unit): Posture => ({ kneeling: unit.c.kneeling, lean: unit.c.lean });

/** TCOMBAT, Bodies: the body of a Combatant as it stands. */
export const bodyOfUnit = (sim: Sim, unit: Unit): Body => bodyOn(sim.ground, unit.c.tile, postureOf(unit));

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

/**
 * TCOMBAT, Field of view: whether a Tile lies in the Field of view of a Combatant: its own Tile and every Tile in a
 * direction at most 60° away from its Facing, and during the Aim of a Scoped shot its own Tile and only the Tiles in a
 * direction at most `scoped_field_of_view` away from the direction to the Tile of its target.
 */
export function inViewOf(sim: Sim, unit: Unit, tile: TilePosition): boolean {
  const action = unit.c.action;
  if (action !== null && action.kind === 'aim' && action.shotType === 'scopedShot') {
    const target = sim.byId.get(action.target);
    if (target !== undefined) {
      return inScopedFieldOfView(unit.c.tile, target.c.tile, tile, sim.rules.scopedFieldOfView / 100);
    }
  }
  return inFieldOfView(unit.c.tile, unit.c.facing, tile);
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
 * TAI, Decisions: the Tactical order a decision counts a Combatant as having: the one that an earlier decision of the
 * Tick under way gave it, and otherwise the one it has.
 */
export function orderOf(sim: Sim, unit: Unit): TacticalOrderRequest | null {
  const given = sim.decided.get(unit);
  return given === undefined ? unit.c.order : given;
}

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

/** Whether a Tactical action is one that is never broken off: a Step, a Rotation, a Fire, or a Recover. */
export function neverBrokenOff(action: TacticalAction): boolean {
  return (
    action.kind === 'step' ||
    action.kind === 'rotation' ||
    action.kind === 'fire' ||
    action.kind === 'recover'
  );
}
