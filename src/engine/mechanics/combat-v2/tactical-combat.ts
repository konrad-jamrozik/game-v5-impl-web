/**
 * TCOMBAT, Course of a Tactical combat: the state of a Tactical combat and the Tactical actions that turn it into its
 * next state. The state is one JSON value that holds everything the rules read, the values of
 * TacticalCombatParameters at the start, each Combatant's Tactical weapon, the seed, and the Tactical log among them,
 * so the next state follows from the state and the Tactical action alone. Nothing here keeps anything: the caller
 * holds the state and hands it back.
 *
 * Every number of Time Units is held in hundredths, as every Decimal quantity is (NUMBERS).
 */
import type { TacticalCombatParametersGdr } from '../../../gdr/index.ts';
import { isPermittedSeed, must, seedRng } from '../../../kernel/index.ts';
import { seededRandom, type Random } from '../../random.ts';
import { reject, type Rejection } from '../../result.ts';
import type { CombatOutcome } from '../../state/types.ts';
import { resolveAttack } from '../combat/combat.ts';
import {
  FACINGS,
  coverAgainst,
  coverOfSides,
  eighthsBetween,
  facingNearest,
  facingOfStep,
  inCone,
  lineOfSight,
  type Facing,
} from './geometry.ts';
import {
  SIDES,
  SIDE_NAMES,
  combatMapOfValue,
  combatMapProblems,
  hasTile,
  startingAreaAt,
  startingAreaTiles,
  withEdgePiece,
  type CombatMap,
  type Direction,
  type EdgePosition,
  type Side,
  type TilePosition,
} from './map.ts';
import { groundStep, reachFrom, type StepCosts } from './movement.ts';
import type { Cover } from './pieces.ts';
import {
  SHOT_TYPES,
  SHOT_TYPE_NAMES,
  shotCost,
  shotHitChance,
  shotValuesOf,
  tileDistance,
  type ShotRules,
  type ShotType,
  type TacticalShotValues,
  type TacticalWeapon,
} from './shots.ts';

/** The version of the shape of a Tactical combat state as a JSON value. */
export const TACTICAL_COMBAT_FORMAT = 2;

/** TCOMBAT, Combatants: a Tactical speed is a whole number from 0 to this. */
export const TACTICAL_SPEED_MAX = 200;

/** TCOMBAT, Combatants: an effective max health is a whole number from 1 to this, an effective armor from 0 to it. */
export const TACTICAL_HEALTH_MAX = 9999;

/** TCOMBAT, Combatants: a Shooting accuracy is a whole number from 0 to this. */
export const SHOOTING_ACCURACY_MAX = 200;

/** TCOMBAT, TacticalCombatParameters: the values a Tactical combat started with, each in hundredths. */
export interface TacticalRules extends StepCosts, ShotRules {
  readonly timeUnitsBase: number;
  readonly timeUnitsPerSpeed: number;
  readonly rotationCost: number;
  readonly incapacitationHealthFraction: number;
}

/** Whether a Combatant is Able to fight, and what it is when it is not. */
export type TacticalCondition = 'ableToFight' | 'incapacitated' | 'dead';

export interface TacticalCombatant {
  /** The side and the place in its order, e.g. `agents-1` for the first Agent. */
  readonly id: string;
  readonly side: Side;
  readonly name: string;
  /** TCOMBAT, Glossary: the Tactical speed. */
  readonly speed: number;
  readonly maxTimeUnits: number;
  readonly timeUnits: number;
  readonly tile: TilePosition;
  readonly facing: Facing;
  /** The effective max health; a whole number of health points, as the current health is. */
  readonly maxHealth: number;
  /** The current health, which starts at the effective max health. */
  readonly health: number;
  /** The effective armor. */
  readonly armor: number;
  /** The current armor, which starts at the effective armor and only falls. */
  readonly currentArmor: number;
  /** TCOMBAT, Glossary: the Shooting accuracy. */
  readonly accuracy: number;
  /** Its Tactical weapon, with the least and the greatest damage outcome of a hit. */
  readonly weapon: TacticalWeapon;
  /** Whether it is Incapacitated; a dead Combatant has a current health of 0 and is not. */
  readonly incapacitated: boolean;
}

/** TCOMBAT, Course of a Tactical combat: the Tactical actions. */
export type TacticalAction =
  | {
      readonly kind: 'place';
      readonly combatant: string;
      readonly tile: TilePosition;
      readonly facing: Facing;
    }
  | { readonly kind: 'begin' }
  /** `path` holds the Tiles stepped onto, in order. */
  | { readonly kind: 'move'; readonly combatant: string; readonly path: readonly TilePosition[] }
  | { readonly kind: 'rotate'; readonly combatant: string; readonly facing: Facing }
  /** A Standard shot or an Aimed shot of `combatant` at `target`. */
  | {
      readonly kind: 'shoot';
      readonly combatant: string;
      readonly target: string;
      readonly shotType: ShotType;
    }
  | { readonly kind: 'endPhase' }
  | { readonly kind: 'retreat' };

/** TCOMBAT, Tactical log: what the entry of a shot holds beyond the Tactical action. */
export interface TacticalShotRecord {
  /** The Hit chance, in thousandths. */
  readonly hitChance: number;
  /** The Hit roll, in thousandths: below the Hit chance for a hit, and at least it for a miss. */
  readonly hitRoll: number;
  /** The hit outcome. */
  readonly hit: boolean;
  /** The damage outcome, null for a miss. */
  readonly damage: number | null;
  readonly armorRemoved: number;
  readonly healthRemoved: number;
  /** What the shot left the target. */
  readonly left: TacticalCondition;
}

/** TCOMBAT, Tactical log: one Tactical action that was made. */
export interface TacticalLogEntry {
  readonly action: TacticalAction;
  /** The Tactical round in which it was made; 0 during Placement. */
  readonly round: number;
  /** The side of the Tactical phase in which it was made; null during Placement. */
  readonly phase: Side | null;
  /** The Time Units it cost. */
  readonly cost: number;
  /** Null for a Tactical action that is no shot. */
  readonly shot: TacticalShotRecord | null;
}

export interface TacticalCombatState {
  readonly format: typeof TACTICAL_COMBAT_FORMAT;
  /** The Combat map as it was at the start: a Door on it that is an Open Door is listed in `openDoors`. */
  readonly map: CombatMap;
  readonly rules: TacticalRules;
  /** TCOMBAT, Tactical log, Seed: what every random outcome of a shot derives from. */
  readonly seed: string;
  /** TCOMBAT, Glossary: the Edges of the Open Doors, in the order they were opened. */
  readonly openDoors: readonly EdgePosition[];
  /** The Combatants of the Agents' side in their order, then those of the Enemies' side in theirs. */
  readonly combatants: readonly TacticalCombatant[];
  /** How far the Tactical combat has come: Placement, its Tactical rounds, or its end. */
  readonly stage: 'placement' | 'rounds' | 'ended';
  /** The number of the Tactical round, from 1; 0 during Placement. After the end, the one in which it ended. */
  readonly round: number;
  /** The side whose Tactical phase it is; null during Placement. After the end, the one in which it ended. */
  readonly phase: Side | null;
  /** TCOMBAT, End of a Tactical combat: the Combat outcome it ended with; null until then. */
  readonly outcome: CombatOutcome | null;
  /** TCOMBAT, Tactical log: one entry for each Tactical action made, in the order in which they were made. */
  readonly log: readonly TacticalLogEntry[];
}

/** TCOMBAT, Combatants: one Combatant as whoever starts a Tactical combat supplies it. */
export interface TacticalCombatantSetup {
  readonly name: string;
  /** The Tactical speed. */
  readonly speed: number;
  /** The effective max health. */
  readonly maxHealth: number;
  /** The effective armor. */
  readonly armor: number;
  /** The Shooting accuracy. */
  readonly accuracy: number;
  /** The identifier of its Tactical weapon. */
  readonly weapon: string;
}

export interface TacticalCombatSetup {
  readonly map: CombatMap;
  readonly agents: readonly TacticalCombatantSetup[];
  readonly enemies: readonly TacticalCombatantSetup[];
  /** A permitted Campaign seed. */
  readonly seed: string;
}

/** A Tile a Move of a Combatant can end on, with a Path to it of the least cost. */
export interface TacticalMoveOption {
  readonly tile: TilePosition;
  readonly path: readonly TilePosition[];
  readonly cost: number;
  readonly timeUnitsLeft: number;
}

export interface TacticalRotationOption {
  readonly facing: Facing;
  readonly cost: number;
}

/** TCOMBAT, Tactical combat in the Session API: one shot a Combatant would have from a Tile. */
export interface TacticalShotOption {
  readonly target: string;
  readonly shotType: ShotType;
  readonly cost: number;
  /** Whether the Combatant has that many Time Units now. */
  readonly affordable: boolean;
  /** The Hit chance, in thousandths. */
  readonly hitChance: number;
  /** The distance to the target, in Tiles. */
  readonly distance: number;
  /** The cover the Tile of the target has against the Tile the shot is made from. */
  readonly cover: Cover;
  /** Whether the shooter would be an Unseen attacker. */
  readonly unseenAttacker: boolean;
  /** The least and the greatest damage outcome of a hit. */
  readonly leastDamage: number;
  readonly greatestDamage: number;
}

/** TCOMBAT, Tactical combat in the Session API: what a Combatant can do in the Tactical phase of its side. */
export interface TacticalOptions {
  readonly moves: readonly TacticalMoveOption[];
  readonly rotations: readonly TacticalRotationOption[];
  /** Each shot from its Tile, as `tacticalShots` returns them. */
  readonly shots: readonly TacticalShotOption[];
  /** Whether the Retreat action is allowed. */
  readonly retreat: boolean;
}

/** A Combatant of the other side in Line of sight of a Tile. */
export interface TacticalSighting {
  readonly combatant: string;
  /** The cover the Tile has against the Tile of that Combatant. */
  readonly cover: Cover;
  /** Whether the Tile lies in the Cone of that Combatant. */
  readonly inItsCone: boolean;
}

/** TCOMBAT, Tactical combat in the Session API: what would hold for a Combatant of a side standing on a Tile. */
export interface TacticalOutlook {
  readonly cover: Readonly<Record<Direction, Cover>>;
  readonly sighted: readonly TacticalSighting[];
}

/** TCOMBAT, Tactical log, Replay: the state at the start of Placement, then the state each logged action left. */
export interface TacticalReplay {
  readonly states: readonly TacticalCombatState[];
}

/** The source of the random outcomes of the shot that is made after `shotsBefore` others. */
export type ShotRandom = (seed: string, shotsBefore: number) => Random;

const malformed = (message: string): Rejection => reject('malformed_input', message, 'invalid_input');

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isWhole = (value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;

const isFacing = (value: unknown): value is Facing => FACINGS.includes(value as Facing);

const isSide = (value: unknown): value is Side => SIDES.includes(value as Side);

const isShotType = (value: unknown): value is ShotType => SHOT_TYPES.includes(value as ShotType);

const OUTCOMES: readonly CombatOutcome[] = ['Won', 'Wiped', 'Retreated'];

function tileOf(value: unknown, map: CombatMap): TilePosition | null {
  if (!isRecord(value) || !isWhole(value['x'], 0) || !isWhole(value['y'], 0)) {
    return null;
  }
  const tile = { x: value['x'], y: value['y'] };
  return hasTile(map, tile) ? tile : null;
}

const sameTile = (a: TilePosition, b: TilePosition): boolean => a.x === b.x && a.y === b.y;

const sameEdge = (a: EdgePosition, b: EdgePosition): boolean =>
  a.line === b.line && a.x === b.x && a.y === b.y;

/** The values of TacticalCombatParameters as a state holds them. */
export function tacticalRulesOf(parameters: TacticalCombatParametersGdr): TacticalRules {
  return {
    timeUnitsBase: parameters.timeUnitsBase,
    timeUnitsPerSpeed: parameters.timeUnitsPerSpeed,
    stepCost: parameters.stepCost,
    diagonalStepCost: parameters.diagonalStepCost,
    doorOpeningCost: parameters.doorOpeningCost,
    rotationCost: parameters.rotationCost,
    distancePenalty: parameters.distancePenalty,
    halfCoverFactor: parameters.halfCoverFactor,
    fullCoverFactor: parameters.fullCoverFactor,
    unseenAttackerFactor: parameters.unseenAttackerFactor,
    incapacitationHealthFraction: parameters.incapacitationHealthFraction,
  };
}

/**
 * TCOMBAT, Time Units, Maximum Time Units: Round down(10 × (time_units_base + Tactical speed × time_units_per_speed))
 * / 10, in hundredths: the sum in hundredths, rounded down to a whole multiple of 10 of them.
 */
export function maxTimeUnits(rules: TacticalRules, speed: number): number {
  const hundredths = rules.timeUnitsBase + speed * rules.timeUnitsPerSpeed;
  return hundredths - (hundredths % 10);
}

/**
 * TCOMBAT, Effects of a shot, Evaluation, and Combatants out of the fight: a Combatant is dead when its current health
 * is 0, and otherwise Incapacitated once a shot has left it so; either is not Able to fight.
 */
export function tacticalCondition(combatant: TacticalCombatant): TacticalCondition {
  return combatant.health === 0 ? 'dead' : combatant.incapacitated ? 'incapacitated' : 'ableToFight';
}

const able = (combatant: TacticalCombatant): boolean => tacticalCondition(combatant) === 'ableToFight';

/** TCOMBAT, Move, Doors: the ground as it stands, on which an Open Door acts as a Doorway in every rule. */
const grounds = new WeakMap<TacticalCombatState, CombatMap>();
export function groundOf(state: TacticalCombatState): CombatMap {
  let ground = grounds.get(state);
  if (ground === undefined) {
    ground = state.openDoors.reduce((map, edge) => withEdgePiece(map, edge, 'doorway'), state.map);
    grounds.set(state, ground);
  }
  return ground;
}

const combatantId = (side: Side, index: number): string => `${side}-${index + 1}`;

/** A Combatant as it was supplied, with its Tactical weapon looked up. */
interface Supplied {
  readonly name: string;
  readonly speed: number;
  readonly maxHealth: number;
  readonly armor: number;
  readonly accuracy: number;
  readonly weapon: TacticalWeapon;
}

function combatantsOf(
  value: unknown,
  side: Side,
  room: number,
  weapons: readonly TacticalWeapon[],
): Supplied[] | Rejection {
  const sideName = SIDE_NAMES[side];
  if (!Array.isArray(value)) {
    return malformed(`The setup must list the Combatants of the ${sideName}.`);
  }
  if (value.length === 0) {
    return reject('empty_side', `The ${sideName} must have at least 1 Combatant.`);
  }
  if (value.length > room) {
    return reject(
      'no_room_to_stand',
      `The ${sideName} has ${value.length} Combatants, and its Starting area has ${room} Tiles.`,
    );
  }
  const combatants: Supplied[] = [];
  for (const [index, entry] of value.entries()) {
    const where = `Combatant ${index + 1} of the ${sideName}`;
    if (!isRecord(entry) || typeof entry['name'] !== 'string' || entry['name'].trim() === '') {
      return reject('value_out_of_range', `${where} needs a name.`);
    }
    const { name, speed, maxHealth, armor, accuracy } = entry;
    if (!isWhole(speed, 0, TACTICAL_SPEED_MAX)) {
      return reject(
        'value_out_of_range',
        `${where}: the Tactical speed must be a whole number from 0 to ${TACTICAL_SPEED_MAX}.`,
      );
    }
    if (!isWhole(maxHealth, 1, TACTICAL_HEALTH_MAX)) {
      return reject(
        'value_out_of_range',
        `${where}: the effective max health must be a whole number from 1 to ${TACTICAL_HEALTH_MAX}.`,
      );
    }
    if (!isWhole(armor, 0, TACTICAL_HEALTH_MAX)) {
      return reject(
        'value_out_of_range',
        `${where}: the effective armor must be a whole number from 0 to ${TACTICAL_HEALTH_MAX}.`,
      );
    }
    if (!isWhole(accuracy, 0, SHOOTING_ACCURACY_MAX)) {
      return reject(
        'value_out_of_range',
        `${where}: the Shooting accuracy must be a whole number from 0 to ${SHOOTING_ACCURACY_MAX}.`,
      );
    }
    const weapon = weapons.find((item) => item.id === entry['weapon']);
    if (weapon === undefined) {
      return reject('unknown_tactical_weapon', `${where}: there is no such Tactical weapon.`);
    }
    combatants.push({ name, speed, maxHealth, armor, accuracy, weapon });
  }
  return combatants;
}

/** The sum of the columns and of the rows of some Tiles, from which their middle follows. */
const sumOf = (tiles: readonly TilePosition[]): TilePosition =>
  tiles.reduce((sum, tile) => ({ x: sum.x + tile.x, y: sum.y + tile.y }), { x: 0, y: 0 });

/**
 * Placement, Start: the Combatants of each side stand on the Tiles of the Starting area of their side, taken row by
 * row from the north and each row from the west, each with the Facing nearest to the direction from the middle of
 * the Starting area of its side to the middle of the other. Null when a side has more Combatants than its Starting
 * area has Tiles.
 */
function stateAtStart(
  map: CombatMap,
  rules: TacticalRules,
  seed: string,
  supplied: Readonly<Record<Side, readonly Supplied[]>>,
): TacticalCombatState | null {
  const areas = { agents: startingAreaTiles(map, 'agents'), enemies: startingAreaTiles(map, 'enemies') };
  const combatants: TacticalCombatant[] = [];
  for (const side of SIDES) {
    const own = areas[side];
    const other = areas[side === 'agents' ? 'enemies' : 'agents'];
    const entries = supplied[side];
    if (entries.length > own.length) {
      return null;
    }
    // The direction between the two middles, scaled by both counts so that it stays in whole numbers.
    const ownSum = sumOf(own);
    const otherSum = sumOf(other);
    const facing = facingNearest(
      otherSum.x * own.length - ownSum.x * other.length,
      otherSum.y * own.length - ownSum.y * other.length,
    );
    entries.forEach((entry, index) => {
      const max = maxTimeUnits(rules, entry.speed);
      combatants.push({
        id: combatantId(side, index),
        side,
        name: entry.name,
        speed: entry.speed,
        maxTimeUnits: max,
        timeUnits: max,
        tile: must(own[index], 'a Tile of the Starting area'),
        facing,
        maxHealth: entry.maxHealth,
        // Combatants: the current health and the current armor start at the effective values.
        health: entry.maxHealth,
        armor: entry.armor,
        currentArmor: entry.armor,
        accuracy: entry.accuracy,
        weapon: entry.weapon,
        incapacitated: false,
      });
    });
  }
  return {
    format: TACTICAL_COMBAT_FORMAT,
    map,
    rules,
    seed,
    openDoors: [],
    combatants,
    stage: 'placement',
    round: 0,
    phase: null,
    outcome: null,
    log: [],
  };
}

/**
 * TCOMBAT, Tactical combat in the Session API: the state of a new Tactical combat at the start of Placement, or a
 * rejection of a Combat map that is not valid, of Combatants the rules for them do not allow, or of a seed that is not
 * permitted. `weapons` are the Tactical weapons of the Game build.
 */
export function startTacticalCombat(
  parameters: TacticalCombatParametersGdr,
  weapons: readonly TacticalWeapon[],
  setup: unknown,
): TacticalCombatState | Rejection {
  if (!isRecord(setup)) {
    return malformed('The setup must hold a Combat map, the Combatants of each side, and a seed.');
  }
  const map = combatMapOfValue(setup['map']);
  if (map === null) {
    return malformed('The setup must hold a Combat map with the size and the texts of a CombatMap.');
  }
  const problems = combatMapProblems(map);
  if (problems.length > 0) {
    return reject(
      'invalid_combat_map',
      `The Combat map is not valid: ${problems.map((problem) => problem.message).join(' ')}`,
    );
  }
  const agents = combatantsOf(setup['agents'], 'agents', startingAreaTiles(map, 'agents').length, weapons);
  if (!Array.isArray(agents)) {
    return agents;
  }
  const enemies = combatantsOf(
    setup['enemies'],
    'enemies',
    startingAreaTiles(map, 'enemies').length,
    weapons,
  );
  if (!Array.isArray(enemies)) {
    return enemies;
  }
  const seed = setup['seed'];
  if (!isPermittedSeed(seed)) {
    return reject('seed_not_permitted', 'The seed must be a permitted Campaign seed.');
  }
  return must(
    stateAtStart(map, tacticalRulesOf(parameters), seed, { agents, enemies }),
    'room for the Combatants of each side',
  );
}

function rulesOf(value: unknown): TacticalRules | null {
  if (!isRecord(value)) {
    return null;
  }
  // Each value is bounded, so that no product of them leaves the whole numbers a rule is computed in.
  const bounds: Readonly<Record<keyof TacticalRules, readonly [number, number]>> = {
    timeUnitsBase: [0, 1_000_000],
    timeUnitsPerSpeed: [0, 1_000_000],
    // A Step that costs nothing would let a Move go on without end.
    stepCost: [1, 1_000_000],
    diagonalStepCost: [1, 1_000_000],
    doorOpeningCost: [0, 1_000_000],
    rotationCost: [0, 1_000_000],
    distancePenalty: [0, 1_000_000],
    halfCoverFactor: [0, 100],
    fullCoverFactor: [0, 100],
    unseenAttackerFactor: [100, 10_000],
    incapacitationHealthFraction: [0, 99],
  };
  const names = Object.keys(bounds) as (keyof TacticalRules)[];
  if (!names.every((name) => isWhole(value[name], bounds[name][0], bounds[name][1]))) {
    return null;
  }
  return Object.fromEntries(names.map((name) => [name, value[name]])) as unknown as TacticalRules;
}

function shotValuesOfValue(value: unknown): TacticalShotValues | null {
  if (
    !isRecord(value) ||
    !isWhole(value['costShare'], 1, 100) ||
    !isWhole(value['accuracy'], 1, 500) ||
    !isWhole(value['range'], 1)
  ) {
    return null;
  }
  return { costShare: value['costShare'], accuracy: value['accuracy'], range: value['range'] };
}

function weaponOf(value: unknown): TacticalWeapon | null {
  if (!isRecord(value)) {
    return null;
  }
  const { id, name, damage, leastDamage, greatestDamage, aimedShot } = value;
  const standardShot = shotValuesOfValue(value['standardShot']);
  const aimed = aimedShot === null ? null : shotValuesOfValue(aimedShot);
  if (
    typeof id !== 'string' ||
    typeof name !== 'string' ||
    !isWhole(damage, 1) ||
    !isWhole(leastDamage, 0) ||
    !isWhole(greatestDamage, leastDamage) ||
    standardShot === null ||
    (aimedShot !== null && aimed === null)
  ) {
    return null;
  }
  return { id, name, damage, leastDamage, greatestDamage, standardShot, aimedShot: aimed };
}

/** The entries of a Tactical log a value holds, each with the shape of an entry, or null. */
function logOf(value: unknown): TacticalLogEntry[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const wellFormed = (value as unknown[]).every((entry) => {
    if (!isRecord(entry) || !isRecord(entry['action']) || typeof entry['action']['kind'] !== 'string') {
      return false;
    }
    const { round, phase, cost, shot } = entry;
    if (!isWhole(round, 0) || (phase !== null && !isSide(phase)) || !isWhole(cost, 0)) {
      return false;
    }
    return (
      shot === null ||
      (isRecord(shot) &&
        isWhole(shot['hitChance'], 1, 999) &&
        isWhole(shot['hitRoll'], 0, 999) &&
        typeof shot['hit'] === 'boolean' &&
        (shot['damage'] === null || isWhole(shot['damage'], 0)) &&
        isWhole(shot['armorRemoved'], 0) &&
        isWhole(shot['healthRemoved'], 0) &&
        (shot['left'] === 'ableToFight' || shot['left'] === 'incapacitated' || shot['left'] === 'dead'))
    );
  });
  return wellFormed ? (value as TacticalLogEntry[]) : null;
}

/**
 * The Tactical combat state a value handed to an operation is, or null when it is not one. It checks what the rules
 * rely on, e.g. that every Combatant stands on a Tile of the Combat map and no two that are Able to fight on one, so
 * that a state that passes can be acted on without a defect.
 */
export function tacticalCombatStateOf(value: unknown): TacticalCombatState | null {
  if (!isRecord(value) || value['format'] !== TACTICAL_COMBAT_FORMAT) {
    return null;
  }
  const map = combatMapOfValue(value['map']);
  const rules = rulesOf(value['rules']);
  const log = logOf(value['log']);
  const { seed, openDoors, combatants, stage, round, phase, outcome } = value;
  if (
    map === null ||
    rules === null ||
    log === null ||
    !isPermittedSeed(seed) ||
    !Array.isArray(openDoors) ||
    !Array.isArray(combatants)
  ) {
    return null;
  }
  const doors: EdgePosition[] = [];
  for (const door of openDoors as unknown[]) {
    if (
      !isRecord(door) ||
      (door['line'] !== 'north' && door['line'] !== 'west') ||
      !isWhole(door['x'], 0) ||
      !isWhole(door['y'], 0)
    ) {
      return null;
    }
    doors.push({ line: door['line'], x: door['x'], y: door['y'] });
  }
  const list: TacticalCombatant[] = [];
  for (const entry of combatants as unknown[]) {
    if (!isRecord(entry)) {
      return null;
    }
    const tile = tileOf(entry['tile'], map);
    const weapon = weaponOf(entry['weapon']);
    const { id, side, name, speed, timeUnits, facing, maxHealth, health, armor, currentArmor, accuracy } =
      entry;
    const { incapacitated } = entry;
    if (
      tile === null ||
      weapon === null ||
      typeof id !== 'string' ||
      typeof name !== 'string' ||
      !isSide(side) ||
      !isFacing(facing) ||
      !isWhole(speed, 0, TACTICAL_SPEED_MAX) ||
      !isWhole(timeUnits, 0, maxTimeUnits(rules, speed)) ||
      !isWhole(maxHealth, 1, TACTICAL_HEALTH_MAX) ||
      !isWhole(health, 0, maxHealth) ||
      !isWhole(armor, 0, TACTICAL_HEALTH_MAX) ||
      !isWhole(currentArmor, 0, armor) ||
      !isWhole(accuracy, 0, SHOOTING_ACCURACY_MAX) ||
      typeof incapacitated !== 'boolean' ||
      (incapacitated && health === 0) ||
      list.some((other) => other.id === id)
    ) {
      return null;
    }
    const combatant: TacticalCombatant = {
      id,
      side,
      name,
      speed,
      maxTimeUnits: maxTimeUnits(rules, speed),
      timeUnits,
      tile,
      facing,
      maxHealth,
      health,
      armor,
      currentArmor,
      accuracy,
      weapon,
      incapacitated,
    };
    // Combatants: a Tile holds at most one Combatant Able to fight.
    if (able(combatant) && list.some((other) => able(other) && sameTile(other.tile, tile))) {
      return null;
    }
    list.push(combatant);
  }
  const placing = stage === 'placement' && round === 0 && phase === null && outcome === null;
  const fighting = stage === 'rounds' && isWhole(round, 1) && isSide(phase) && outcome === null;
  const ended =
    stage === 'ended' && isWhole(round, 1) && isSide(phase) && OUTCOMES.includes(outcome as CombatOutcome);
  if (!placing && !fighting && !ended) {
    return null;
  }
  return {
    format: TACTICAL_COMBAT_FORMAT,
    map,
    rules,
    seed,
    openDoors: doors,
    combatants: list,
    stage: placing ? 'placement' : fighting ? 'rounds' : 'ended',
    round: placing ? 0 : round,
    phase: placing ? null : phase,
    outcome: ended ? (outcome as CombatOutcome) : null,
    log,
  };
}

const NOT_A_STATE = 'The state is not the state of a Tactical combat.';

/** What making a Tactical action came to: the state it leaves, without its entry in the Tactical log, and that entry. */
interface Made {
  readonly state: TacticalCombatState;
  /** The Tactical action as the rules read it, with nothing else the caller handed in. */
  readonly action: TacticalAction;
  readonly cost: number;
  readonly shot: TacticalShotRecord | null;
}

const isRejected = (value: Made | TacticalCombatant | Rejection): value is Rejection => 'rejected' in value;

const withCombatant = (state: TacticalCombatState, changed: TacticalCombatant): TacticalCombatState => ({
  ...state,
  combatants: state.combatants.map((combatant) => (combatant.id === changed.id ? changed : combatant)),
});

/** The Combatant a Tactical action of a Tactical phase names, when it may act now, or why it may not. */
function actorOf(state: TacticalCombatState, id: unknown): TacticalCombatant | Rejection {
  const combatant = state.combatants.find((item) => item.id === id);
  if (combatant === undefined) {
    return reject('unknown_combatant', 'The Tactical combat has no such Combatant.');
  }
  if (state.stage !== 'rounds') {
    return reject('placement_not_ended', 'No Combatant acts before Placement ends.');
  }
  // Combatants out of the fight: a Combatant that is not Able to fight makes no Tactical action.
  if (!able(combatant)) {
    return reject('not_able_to_fight', `${combatant.name} is not Able to fight.`);
  }
  if (combatant.side !== state.phase) {
    return reject(
      'not_its_tactical_phase',
      `${combatant.name} acts in the Tactical phase of the ${SIDE_NAMES[combatant.side]}.`,
    );
  }
  return combatant;
}

/** TCOMBAT, Time Units, Cost: the Combatant must have at least the cost. */
const tooCostly = (combatant: TacticalCombatant, cost: number): Rejection =>
  reject(
    'not_enough_time_units',
    `${combatant.name} has ${timeUnitsText(combatant.timeUnits)} Time Units, and this costs ${timeUnitsText(cost)}.`,
  );

/** TCOMBAT, Time Units: Time Units are shown with one decimal place, e.g. 55.2. */
export function timeUnitsText(hundredths: number): string {
  const tenths = Math.round(hundredths / 10);
  return `${Math.trunc(tenths / 10)}.${Math.abs(tenths % 10)}`;
}

function place(state: TacticalCombatState, action: Record<string, unknown>): Made | Rejection {
  if (state.stage !== 'placement') {
    return reject('placement_ended', 'Placement has ended, so no Combatant is placed.');
  }
  const combatant = state.combatants.find((item) => item.id === action['combatant']);
  if (combatant === undefined) {
    return reject('unknown_combatant', 'The Tactical combat has no such Combatant.');
  }
  const tile = tileOf(action['tile'], state.map);
  const facing = action['facing'];
  if (tile === null || !isFacing(facing)) {
    return malformed('A Place action names a Tile of the Combat map and a Facing.');
  }
  // Placement, Place: any Tile of the Starting area of its side on which no other Combatant stands.
  if (startingAreaAt(state.map, tile) !== combatant.side) {
    return reject(
      'outside_starting_area',
      `${combatant.name} is placed on a Tile of the Starting area of the ${SIDE_NAMES[combatant.side]}.`,
    );
  }
  if (state.combatants.some((other) => other.id !== combatant.id && sameTile(other.tile, tile))) {
    return reject('tile_taken', 'Another Combatant stands on that Tile.');
  }
  return {
    state: withCombatant(state, { ...combatant, tile, facing }),
    action: { kind: 'place', combatant: combatant.id, tile, facing },
    cost: 0,
    shot: null,
  };
}

/** TCOMBAT, Time Units, Supply: at the start of each Tactical phase of its side a Combatant has its Maximum Time Units. */
function phaseStarted(state: TacticalCombatState, round: number, side: Side): TacticalCombatState {
  return {
    ...state,
    stage: 'rounds',
    round,
    phase: side,
    combatants: state.combatants.map((combatant) =>
      combatant.side === side ? { ...combatant, timeUnits: combatant.maxTimeUnits } : combatant,
    ),
  };
}

function move(state: TacticalCombatState, action: Record<string, unknown>): Made | Rejection {
  const actor = actorOf(state, action['combatant']);
  if (isRejected(actor)) {
    return actor;
  }
  const steps = action['path'];
  if (!Array.isArray(steps) || steps.length === 0) {
    return malformed('A Move names a Path of at least one Step.');
  }
  // Combatants out of the fight: the Tile of one is a Tile on which no Combatant stands.
  const others = state.combatants.filter((other) => other.id !== actor.id && able(other));
  let ground = groundOf(state);
  const opened: EdgePosition[] = [];
  const path: TilePosition[] = [];
  let at = actor.tile;
  let facing = actor.facing;
  let cost = 0;
  for (const entry of steps as unknown[]) {
    const next = tileOf(entry, state.map);
    const toward = next === null ? null : facingOfStep(at, next);
    const step = next === null ? null : groundStep(ground, at, next, state.rules);
    if (next === null || toward === null || step === null) {
      return reject('step_not_allowed', 'The Path holds a Step that the ground does not allow.');
    }
    // Where a Step goes: to a Tile that holds no Combatant of the other side.
    if (others.some((other) => other.side !== actor.side && sameTile(other.tile, next))) {
      return reject('tile_taken', 'A Combatant of the other side stands on the Path.');
    }
    if (step.opens !== null) {
      // Doors: the Door is an Open Door from then on, also for the Steps that follow in the same Path.
      opened.push(step.opens);
      ground = withEdgePiece(ground, step.opens, 'doorway');
    }
    cost += step.cost;
    at = next;
    path.push(next);
    // Facing: the Step gives the Combatant the Facing of the direction it goes, at no cost.
    facing = toward;
  }
  if (others.some((other) => sameTile(other.tile, at))) {
    return reject('tile_taken', 'A Move ends on a Tile on which no other Combatant stands.');
  }
  if (cost > actor.timeUnits) {
    return tooCostly(actor, cost);
  }
  return {
    state: {
      ...withCombatant(state, { ...actor, tile: at, facing, timeUnits: actor.timeUnits - cost }),
      openDoors: [
        ...state.openDoors,
        ...opened.filter((edge, index) => opened.findIndex((other) => sameEdge(other, edge)) === index),
      ],
    },
    action: { kind: 'move', combatant: actor.id, path },
    cost,
    shot: null,
  };
}

function rotate(state: TacticalCombatState, action: Record<string, unknown>): Made | Rejection {
  const actor = actorOf(state, action['combatant']);
  if (isRejected(actor)) {
    return actor;
  }
  const facing = action['facing'];
  if (!isFacing(facing)) {
    return malformed('A Rotation names a Facing.');
  }
  if (facing === actor.facing) {
    return reject('same_facing', `${actor.name} has that Facing already.`);
  }
  // Rotation: `rotation_cost` for each 45° between the two Facings, counted the shorter way round.
  const cost = eighthsBetween(actor.facing, facing) * state.rules.rotationCost;
  if (cost > actor.timeUnits) {
    return tooCostly(actor, cost);
  }
  return {
    state: withCombatant(state, { ...actor, facing, timeUnits: actor.timeUnits - cost }),
    action: { kind: 'rotate', combatant: actor.id, facing },
    cost,
    shot: null,
  };
}

/**
 * TCOMBAT, Shots and Hit chance of a shot: each shot `shooter` would have from `tile` in a state that
 * `tacticalCombatStateOf` passed: for each Combatant of the other side that is Able to fight and whose Tile has Line
 * of sight to `tile`, in the order of that side, the Standard shot and then the Aimed shot, where its Tactical weapon
 * offers it. A Combatant that is not Able to fight has none. It draws no random outcome.
 */
export function tacticalShotsFrom(
  state: TacticalCombatState,
  shooter: TacticalCombatant,
  tile: TilePosition,
): TacticalShotOption[] {
  if (!able(shooter)) {
    return [];
  }
  const ground = groundOf(state);
  const shots: TacticalShotOption[] = [];
  for (const target of state.combatants) {
    if (
      target.side === shooter.side ||
      !able(target) ||
      sameTile(target.tile, tile) ||
      !lineOfSight(ground, tile, target.tile)
    ) {
      continue;
    }
    const distance = tileDistance(tile, target.tile);
    // Cover factor: the cover the Tile of the target has against the Tile of the shooter.
    const cover = coverAgainst(ground, target.tile, tile);
    // Unseen factor: the Cone is that of the target as it faces when the shot is made.
    const unseenAttacker = !inCone(target.tile, target.facing, tile);
    for (const shotType of SHOT_TYPES) {
      const values = shotValuesOf(shooter.weapon, shotType);
      if (values === null) {
        continue;
      }
      const cost = shotCost(shooter.maxTimeUnits, values.costShare);
      shots.push({
        target: target.id,
        shotType,
        cost,
        affordable: cost <= shooter.timeUnits,
        hitChance: shotHitChance(state.rules, shooter.accuracy, values, distance, cover, unseenAttacker),
        distance,
        cover,
        unseenAttacker,
        leastDamage: shooter.weapon.leastDamage,
        greatestDamage: shooter.weapon.greatestDamage,
      });
    }
  }
  return shots;
}

/**
 * TCOMBAT, Tactical log, Seed: every random outcome of a shot derives from the seed and from the number of shots made
 * before it, and from nothing else.
 */
export const seededShotRandom: ShotRandom = (seed, shotsBefore) =>
  seededRandom(seedRng(`${seed}#${shotsBefore}`), []);

/** TCOMBAT, End of a Tactical combat, Won and Wiped: the Combat outcome once a side has no Combatant Able to fight. */
function sideOut(combatants: readonly TacticalCombatant[]): CombatOutcome | null {
  const anyAble = (side: Side): boolean =>
    combatants.some((combatant) => combatant.side === side && able(combatant));
  return !anyAble('enemies') ? 'Won' : !anyAble('agents') ? 'Wiped' : null;
}

function shoot(
  state: TacticalCombatState,
  action: Record<string, unknown>,
  randomOf: ShotRandom,
): Made | Rejection {
  const actor = actorOf(state, action['combatant']);
  if (isRejected(actor)) {
    return actor;
  }
  const shotType = action['shotType'];
  if (!isShotType(shotType)) {
    return malformed('A shot names its Shot type, the Standard shot or the Aimed shot.');
  }
  const target = state.combatants.find((item) => item.id === action['target']);
  if (target === undefined) {
    return reject('unknown_combatant', 'The Tactical combat has no such Combatant to shoot at.');
  }
  if (target.side === actor.side) {
    return reject('not_of_the_other_side', `${actor.name} shoots at a Combatant of the other side.`);
  }
  // Shots, Target: the target is Able to fight, and its Tile has Line of sight to the Tile of the shooter.
  if (!able(target)) {
    return reject('target_not_able_to_fight', `${target.name} is not Able to fight.`);
  }
  if (shotValuesOf(actor.weapon, shotType) === null) {
    return reject('shot_type_not_offered', `The ${actor.weapon.name} makes no ${SHOT_TYPE_NAMES[shotType]}.`);
  }
  const shot = tacticalShotsFrom(state, actor, actor.tile).find(
    (option) => option.target === target.id && option.shotType === shotType,
  );
  if (shot === undefined) {
    return reject('no_line_of_sight', `${actor.name} has no Line of sight to ${target.name}.`);
  }
  if (!shot.affordable) {
    return tooCostly(actor, shot.cost);
  }
  // Effects of a shot, steps 1 and 2: resolved as an attack of a Combat is, by the one implementation of it.
  const shotsBefore = state.log.filter((entry) => entry.shot !== null).length;
  const outcome = resolveAttack(
    {
      attacker: actor.id,
      hitChance: shot.hitChance,
      damageBounds: () => ({ lo: shot.leastDamage, hi: shot.greatestDamage }),
      currentArmor: target.currentArmor,
      currentHealthHundredths: target.health * 100,
      recordRoll: true,
    },
    randomOf(state.seed, shotsBefore),
  );
  // Step 3: on a hit, the current armor falls by the Armor removed, and the current health by the Health removed.
  const healthRemoved = outcome.healthRemovedHundredths / 100;
  const health = target.health - healthRemoved;
  // Step 4: Incapacitated when alive with a current health of at most incapacitation_health_fraction × effective
  // max health, compared exactly: with the fraction in hundredths, 100 × health ≤ fraction × max.
  const incapacitated =
    health > 0 && health * 100 <= state.rules.incapacitationHealthFraction * target.maxHealth;
  const hurt: TacticalCombatant = {
    ...target,
    health,
    currentArmor: target.currentArmor - outcome.armorRemoved,
    incapacitated,
  };
  const combatants = state.combatants.map((combatant) =>
    combatant.id === actor.id
      ? {
          ...actor,
          // Shots, Facing: the Facing nearest to the direction from its Tile to the Tile of the target, at no cost.
          facing: facingNearest(target.tile.x - actor.tile.x, target.tile.y - actor.tile.y),
          timeUnits: actor.timeUnits - shot.cost,
        }
      : combatant.id === target.id
        ? hurt
        : combatant,
  );
  // End of a Tactical combat: Won or Wiped is decided after a shot; the round and the phase stay as they were.
  const ended = sideOut(combatants);
  return {
    state:
      ended === null ? { ...state, combatants } : { ...state, combatants, stage: 'ended', outcome: ended },
    action: { kind: 'shoot', combatant: actor.id, target: target.id, shotType },
    cost: shot.cost,
    shot: {
      hitChance: shot.hitChance,
      hitRoll: outcome.hitRoll,
      hit: outcome.hit,
      damage: outcome.damage,
      armorRemoved: outcome.armorRemoved,
      healthRemoved,
      left: tacticalCondition(hurt),
    },
  };
}

/**
 * TCOMBAT, End of a Tactical combat, Retreated: the Retreat action is allowed in the Tactical phase of the Agents'
 * side while every Agent Able to fight stands on a Tile of the Starting area of the Agents' side.
 */
export function retreatAllowed(state: TacticalCombatState): boolean {
  return (
    state.stage === 'rounds' &&
    state.phase === 'agents' &&
    state.combatants.every(
      (combatant) =>
        combatant.side !== 'agents' ||
        !able(combatant) ||
        startingAreaAt(state.map, combatant.tile) === 'agents',
    )
  );
}

/** Makes a Tactical action on a state that `tacticalCombatStateOf` passed. */
function make(state: TacticalCombatState, action: unknown, randomOf: ShotRandom): Made | Rejection {
  if (!isRecord(action)) {
    return malformed('A Tactical action is an object with its kind.');
  }
  // End of a Tactical combat: after its end a Tactical combat takes no Tactical action.
  if (state.stage === 'ended') {
    return reject('tactical_combat_ended', 'The Tactical combat has ended, so it takes no Tactical action.');
  }
  switch (action['kind']) {
    case 'place':
      return place(state, action);
    case 'begin':
      // Placement, Begin: ends Placement and starts Tactical round 1 with the Tactical phase of the Agents' side.
      return state.stage === 'placement'
        ? { state: phaseStarted(state, 1, 'agents'), action: { kind: 'begin' }, cost: 0, shot: null }
        : reject('placement_ended', 'Placement has ended already.');
    case 'move':
      return move(state, action);
    case 'rotate':
      return rotate(state, action);
    case 'shoot':
      return shoot(state, action, randomOf);
    case 'endPhase':
      if (state.stage !== 'rounds') {
        return reject('placement_not_ended', 'No Tactical phase has started.');
      }
      // Tactical rounds: after the Tactical phase of the Enemies' side comes the next Tactical round.
      return {
        state:
          state.phase === 'agents'
            ? phaseStarted(state, state.round, 'enemies')
            : phaseStarted(state, state.round + 1, 'agents'),
        action: { kind: 'endPhase' },
        cost: 0,
        shot: null,
      };
    case 'retreat':
      if (state.stage !== 'rounds') {
        return reject('placement_not_ended', 'No Tactical phase has started.');
      }
      if (state.phase !== 'agents') {
        return reject(
          'not_its_tactical_phase',
          `The Agents retreat in the Tactical phase of the ${SIDE_NAMES.agents}.`,
        );
      }
      if (!retreatAllowed(state)) {
        return reject(
          'outside_starting_area',
          `The Agents retreat while every Agent Able to fight stands on a Tile of the Starting area of the ${SIDE_NAMES.agents}.`,
        );
      }
      return {
        state: { ...state, stage: 'ended', outcome: 'Retreated' },
        action: { kind: 'retreat' },
        cost: 0,
        shot: null,
      };
    default:
      return malformed('There is no such Tactical action.');
  }
}

/** TCOMBAT, Tactical log: the state a made Tactical action leaves, with its entry added to the Tactical log. */
const logged = (before: TacticalCombatState, made: Made): TacticalCombatState => ({
  ...made.state,
  log: [
    ...before.log,
    { action: made.action, round: before.round, phase: before.phase, cost: made.cost, shot: made.shot },
  ],
});

/**
 * TCOMBAT, Tactical combat in the Session API: the state a Tactical action leaves, or a rejection that says why the
 * rules do not allow it. A rejected Tactical action changes nothing. `randomOf` gives the source of the random
 * outcomes of a shot, which in play derive from the seed of the state.
 */
export function applyTacticalAction(
  stateValue: unknown,
  action: unknown,
  randomOf: ShotRandom = seededShotRandom,
): TacticalCombatState | Rejection {
  const state = tacticalCombatStateOf(stateValue);
  if (state === null) {
    return malformed(NOT_A_STATE);
  }
  const made = make(state, action, randomOf);
  return isRejected(made) ? made : logged(state, made);
}

const NO_OPTIONS: TacticalOptions = { moves: [], rotations: [], shots: [], retreat: false };

/**
 * TCOMBAT, Tactical combat in the Session API: what the Combatant can do in the Tactical phase of its side: each Tile
 * a Move of it can end on, with a Path to it of the least cost, each other Facing whose Rotation it has the Time Units
 * for, each shot from its Tile, and whether the Retreat action is allowed. Outside the Tactical phase of its side, and
 * for a Combatant that is not Able to fight, it returns none of these.
 */
export function tacticalOptions(stateValue: unknown, id: unknown): TacticalOptions | Rejection {
  const state = tacticalCombatStateOf(stateValue);
  if (state === null) {
    return malformed(NOT_A_STATE);
  }
  const combatant = state.combatants.find((item) => item.id === id);
  if (combatant === undefined) {
    return reject('unknown_combatant', 'The Tactical combat has no such Combatant.');
  }
  if (state.stage !== 'rounds' || state.phase !== combatant.side || !able(combatant)) {
    return NO_OPTIONS;
  }
  const others = state.combatants.filter((other) => other.id !== combatant.id && able(other));
  const moves = reachFrom(
    groundOf(state),
    combatant.tile,
    combatant.timeUnits,
    state.rules,
    others.filter((other) => other.side === combatant.side).map((other) => other.tile),
    others.filter((other) => other.side !== combatant.side).map((other) => other.tile),
  ).map((reach) => ({ ...reach, timeUnitsLeft: combatant.timeUnits - reach.cost }));
  const rotations = FACINGS.filter((facing) => facing !== combatant.facing)
    .map((facing) => ({ facing, cost: eighthsBetween(combatant.facing, facing) * state.rules.rotationCost }))
    .filter((rotation) => rotation.cost <= combatant.timeUnits);
  return {
    moves,
    rotations,
    shots: tacticalShotsFrom(state, combatant, combatant.tile),
    retreat: retreatAllowed(state),
  };
}

/**
 * TCOMBAT, Tactical combat in the Session API: each shot the Combatant would have from `tile`, whoever's Tactical
 * phase it is, as `tacticalShotsFrom` lists them.
 */
export function tacticalShots(
  stateValue: unknown,
  id: unknown,
  tileValue: unknown,
): readonly TacticalShotOption[] | Rejection {
  const state = tacticalCombatStateOf(stateValue);
  if (state === null) {
    return malformed(NOT_A_STATE);
  }
  const combatant = state.combatants.find((item) => item.id === id);
  if (combatant === undefined) {
    return reject('unknown_combatant', 'The Tactical combat has no such Combatant.');
  }
  const tile = tileOf(tileValue, state.map);
  if (tile === null) {
    return malformed('Shots are asked for a Tile of the Combat map.');
  }
  return tacticalShotsFrom(state, combatant, tile);
}

/**
 * TCOMBAT, Tactical combat in the Session API: what would hold for a Combatant of `side` standing on `tile`: the
 * cover of each of the four sides of the Tile, and each Combatant of the other side that is Able to fight and whose
 * Tile has Line of sight to it, with the cover the Tile has against the Tile of that Combatant and whether the Tile
 * lies in its Cone.
 */
export function tacticalOutlook(
  stateValue: unknown,
  side: unknown,
  tileValue: unknown,
): TacticalOutlook | Rejection {
  const state = tacticalCombatStateOf(stateValue);
  if (state === null) {
    return malformed(NOT_A_STATE);
  }
  const tile = tileOf(tileValue, state.map);
  if (!isSide(side) || tile === null) {
    return malformed('An outlook is asked for a side and a Tile of the Combat map.');
  }
  const ground = groundOf(state);
  return {
    cover: coverOfSides(ground, tile),
    sighted: state.combatants
      .filter((other) => other.side !== side && able(other) && lineOfSight(ground, tile, other.tile))
      .map((other) => ({
        combatant: other.id,
        cover: coverAgainst(ground, tile, other.tile),
        inItsCone: inCone(other.tile, other.facing, tile),
      })),
  };
}

/**
 * TCOMBAT, Tactical log, Replay: the state at the start of Placement, which follows from the Combat map, the
 * parameter values, and each Combatant as it was supplied, and after it the state that each Tactical action of the
 * Tactical log left, in their order; the last is the state itself. It rejects a state whose Tactical log holds a
 * Tactical action that the rules do not allow, which no state that play reached does.
 */
export function tacticalReplay(stateValue: unknown): TacticalReplay | Rejection {
  const state = tacticalCombatStateOf(stateValue);
  if (state === null) {
    return malformed(NOT_A_STATE);
  }
  const suppliedOf = (side: Side): Supplied[] =>
    state.combatants
      .filter((combatant) => combatant.side === side)
      .map(({ name, speed, maxHealth, armor, accuracy, weapon }) => ({
        name,
        speed,
        maxHealth,
        armor,
        accuracy,
        weapon,
      }));
  const start = stateAtStart(state.map, state.rules, state.seed, {
    agents: suppliedOf('agents'),
    enemies: suppliedOf('enemies'),
  });
  if (start === null) {
    return malformed(NOT_A_STATE);
  }
  const states = [start];
  let at = start;
  for (const entry of state.log) {
    const made = make(at, entry.action, seededShotRandom);
    if (isRejected(made)) {
      return reject(
        'tactical_log_not_replayed',
        'The Tactical log holds a Tactical action that the rules do not allow.',
      );
    }
    at = logged(at, made);
    states.push(at);
  }
  return { states };
}
