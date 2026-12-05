/**
 * TCOMBAT: a Tactical combat state opened for work. The rules of the Ticks, of the Tactical orders, and of the Tactical
 * AI read and change this form, in which each Combatant is found by its place and stands on a Tile named by its index,
 * and `stateOf` turns it back into the state. It holds nothing that the state does not hold or imply.
 */
import { skillSquares } from '../combat/combat.ts';
import { groundOf, tileIndex, type Ground } from './ground.ts';
import type { EdgePosition, Side } from './map.ts';
import type { SkillSquares } from './shots.ts';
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
  /** What `skillOf` worked out so far, by the two effective skills. */
  readonly skills: Map<number, SkillSquares>;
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
    skills: new Map(),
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
  Object.assign(unit.c, derivedValues(combatValuesOf(unit.c), sim.build));
  unit.able = unit.c.condition === 'ableToFight';
}

/** The ground as it stands after a Door opened. */
export function regrounded(sim: Sim): void {
  sim.ground = groundOf(sim.from.map, sim.openDoors, sim.rules);
}

/** TCOMBAT, Glossary, Moving: whether a Combatant is Moving at the time the work has come to. */
export const isMoving = (sim: Sim, unit: Unit): boolean => sim.time < unit.c.movingUntil;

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

/**
 * TCOMBAT, Hit chance of a shot, Skill: A² and A² + D² for the effective skill A of a shooter and D of a target, by
 * the one implementation of them in Combat, which the Hit chance of a shot starts from.
 */
export function skillOf(sim: Sim, shooter: Unit, target: Unit): SkillSquares {
  const a = shooter.c.effectiveSkill;
  const d = target.c.effectiveSkill;
  // Both are at most 10,000,000, the greatest base skill a state holds, so the two share one whole number, and their
  // squares are whole numbers a machine holds exactly.
  const key = a * 67_108_864 + d;
  let squares = sim.skills.get(key);
  if (squares === undefined) {
    const { attacker, both } = skillSquares(a, d);
    squares = { attacker: Number(attacker), both: Number(both) };
    sim.skills.set(key, squares);
  }
  return squares;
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
