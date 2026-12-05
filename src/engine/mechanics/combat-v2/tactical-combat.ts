/**
 * TCOMBAT, Course of a Tactical combat: the state of a Tactical combat and the Tactical actions that turn it into its
 * next state. The state is one JSON value that holds everything the rules read, the values of
 * TacticalCombatParameters at the start among them, so the next state follows from the state and the Tactical action
 * alone. Nothing here keeps anything: the caller holds the state and hands it back.
 *
 * Every number of Time Units is held in hundredths, as every Decimal quantity is (NUMBERS).
 */
import type { TacticalCombatParametersGdr } from '../../../gdr/index.ts';
import { must } from '../../../kernel/index.ts';
import { reject, type Rejection } from '../../result.ts';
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

/** The version of the shape of a Tactical combat state as a JSON value. */
export const TACTICAL_COMBAT_FORMAT = 1;

/** TCOMBAT, Combatants: a Tactical speed is a whole number from 0 to this. */
export const TACTICAL_SPEED_MAX = 200;

/** TCOMBAT, TacticalCombatParameters: the values a Tactical combat started with, each in hundredths. */
export interface TacticalRules extends StepCosts {
  readonly timeUnitsBase: number;
  readonly timeUnitsPerSpeed: number;
  readonly rotationCost: number;
}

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
}

export interface TacticalCombatState {
  readonly format: typeof TACTICAL_COMBAT_FORMAT;
  /** The Combat map as it was at the start: a Door on it that is an Open Door is listed in `openDoors`. */
  readonly map: CombatMap;
  readonly rules: TacticalRules;
  /** TCOMBAT, Glossary: the Edges of the Open Doors, in the order they were opened. */
  readonly openDoors: readonly EdgePosition[];
  /** The Combatants of the Agents' side in their order, then those of the Enemies' side in theirs. */
  readonly combatants: readonly TacticalCombatant[];
  /** How far the Tactical combat has come: Placement, or its Tactical rounds. */
  readonly stage: 'placement' | 'rounds';
  /** The number of the Tactical round, from 1; 0 during Placement. */
  readonly round: number;
  /** The side whose Tactical phase it is; null during Placement. */
  readonly phase: Side | null;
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
  | { readonly kind: 'endPhase' };

/** TCOMBAT, Combatants: one Combatant as whoever starts a Tactical combat supplies it. */
export interface TacticalCombatantSetup {
  readonly name: string;
  readonly speed: number;
}

export interface TacticalCombatSetup {
  readonly map: CombatMap;
  readonly agents: readonly TacticalCombatantSetup[];
  readonly enemies: readonly TacticalCombatantSetup[];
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

/** TCOMBAT, Tactical combat in the Session API: what a Combatant can do with the Time Units it has. */
export interface TacticalOptions {
  readonly moves: readonly TacticalMoveOption[];
  readonly rotations: readonly TacticalRotationOption[];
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

const malformed = (message: string): Rejection => reject('malformed_input', message, 'invalid_input');

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isWhole = (value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;

const isFacing = (value: unknown): value is Facing => FACINGS.includes(value as Facing);

const isSide = (value: unknown): value is Side => SIDES.includes(value as Side);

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

function combatantsOf(value: unknown, side: Side, room: number): TacticalCombatantSetup[] | Rejection {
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
  const combatants: TacticalCombatantSetup[] = [];
  for (const [index, entry] of value.entries()) {
    const where = `Combatant ${index + 1} of the ${sideName}`;
    if (!isRecord(entry) || typeof entry['name'] !== 'string' || entry['name'].trim() === '') {
      return reject('value_out_of_range', `${where} needs a name.`);
    }
    if (!isWhole(entry['speed'], 0, TACTICAL_SPEED_MAX)) {
      return reject(
        'value_out_of_range',
        `${where}: the Tactical speed must be a whole number from 0 to ${TACTICAL_SPEED_MAX}.`,
      );
    }
    combatants.push({ name: entry['name'], speed: entry['speed'] });
  }
  return combatants;
}

/** The sum of the columns and of the rows of some Tiles, from which their middle follows. */
const sumOf = (tiles: readonly TilePosition[]): TilePosition =>
  tiles.reduce((sum, tile) => ({ x: sum.x + tile.x, y: sum.y + tile.y }), { x: 0, y: 0 });

/**
 * TCOMBAT, Tactical combat in the Session API: the state of a new Tactical combat at the start of Placement, or a
 * rejection of a Combat map that is not valid or of Combatants the rules for them do not allow.
 *
 * Placement, Start: the Combatants of each side stand on the Tiles of the Starting area of their side, taken row by
 * row from the north and each row from the west, each with the Facing nearest to the direction from the middle of
 * the Starting area of its side to the middle of the other.
 */
export function startTacticalCombat(
  parameters: TacticalCombatParametersGdr,
  setup: unknown,
): TacticalCombatState | Rejection {
  if (!isRecord(setup)) {
    return malformed('The setup must hold a Combat map and the Combatants of each side.');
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
  const rules = tacticalRulesOf(parameters);
  const areas = { agents: startingAreaTiles(map, 'agents'), enemies: startingAreaTiles(map, 'enemies') };
  const combatants: TacticalCombatant[] = [];
  for (const side of SIDES) {
    const own = areas[side];
    const other = areas[side === 'agents' ? 'enemies' : 'agents'];
    const entries = combatantsOf(setup[side], side, own.length);
    if (!Array.isArray(entries)) {
      return entries;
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
      });
    });
  }
  return {
    format: TACTICAL_COMBAT_FORMAT,
    map,
    rules,
    openDoors: [],
    combatants,
    stage: 'placement',
    round: 0,
    phase: null,
  };
}

function rulesOf(value: unknown): TacticalRules | null {
  if (!isRecord(value)) {
    return null;
  }
  const names = [
    'timeUnitsBase',
    'timeUnitsPerSpeed',
    'stepCost',
    'diagonalStepCost',
    'doorOpeningCost',
    'rotationCost',
  ] as const;
  if (!names.every((name) => isWhole(value[name], 0))) {
    return null;
  }
  const rules = value as unknown as TacticalRules;
  // A Step that costs nothing would let a Move go on without end.
  return rules.stepCost >= 1 && rules.diagonalStepCost >= 1 ? rules : null;
}

/**
 * The Tactical combat state a value handed to an operation is, or null when it is not one. It checks what the rules
 * rely on, e.g. that every Combatant stands on a Tile of the Combat map and no two on one, so that a state that
 * passes can be acted on without a defect.
 */
export function tacticalCombatStateOf(value: unknown): TacticalCombatState | null {
  if (!isRecord(value) || value['format'] !== TACTICAL_COMBAT_FORMAT) {
    return null;
  }
  const map = combatMapOfValue(value['map']);
  const rules = rulesOf(value['rules']);
  const { openDoors, combatants, stage, round, phase } = value;
  if (map === null || rules === null || !Array.isArray(openDoors) || !Array.isArray(combatants)) {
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
    const { id, side, name, speed, timeUnits, facing } = entry;
    if (
      tile === null ||
      typeof id !== 'string' ||
      typeof name !== 'string' ||
      !isSide(side) ||
      !isFacing(facing) ||
      !isWhole(speed, 0, TACTICAL_SPEED_MAX) ||
      !isWhole(timeUnits, 0, maxTimeUnits(rules, speed)) ||
      list.some((other) => other.id === id || sameTile(other.tile, tile))
    ) {
      return null;
    }
    list.push({ id, side, name, speed, maxTimeUnits: maxTimeUnits(rules, speed), timeUnits, tile, facing });
  }
  const placing = stage === 'placement' && round === 0 && phase === null;
  const fighting = stage === 'rounds' && isWhole(round, 1) && isSide(phase);
  if (!placing && !fighting) {
    return null;
  }
  return {
    format: TACTICAL_COMBAT_FORMAT,
    map,
    rules,
    openDoors: doors,
    combatants: list,
    stage: placing ? 'placement' : 'rounds',
    round: placing ? 0 : round,
    phase: placing ? null : phase,
  };
}

const NOT_A_STATE = 'The state is not the state of a Tactical combat.';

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

function place(state: TacticalCombatState, action: Record<string, unknown>): TacticalCombatState | Rejection {
  if (state.stage !== 'placement') {
    return reject('placement_ended', 'Placement has ended, so no Combatant is placed.');
  }
  const combatant = state.combatants.find((item) => item.id === action['combatant']);
  if (combatant === undefined) {
    return reject('unknown_combatant', 'The Tactical combat has no such Combatant.');
  }
  const tile = tileOf(action['tile'], state.map);
  if (tile === null || !isFacing(action['facing'])) {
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
  return withCombatant(state, { ...combatant, tile, facing: action['facing'] });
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

function move(state: TacticalCombatState, action: Record<string, unknown>): TacticalCombatState | Rejection {
  const actor = actorOf(state, action['combatant']);
  if ('rejected' in actor) {
    return actor;
  }
  const steps = action['path'];
  if (!Array.isArray(steps) || steps.length === 0) {
    return malformed('A Move names a Path of at least one Step.');
  }
  let ground = groundOf(state);
  const opened: EdgePosition[] = [];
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
    if (state.combatants.some((other) => other.side !== actor.side && sameTile(other.tile, next))) {
      return reject('tile_taken', 'A Combatant of the other side stands on the Path.');
    }
    if (step.opens !== null) {
      // Doors: the Door is an Open Door from then on, also for the Steps that follow in the same Path.
      opened.push(step.opens);
      ground = withEdgePiece(ground, step.opens, 'doorway');
    }
    cost += step.cost;
    at = next;
    // Facing: the Step gives the Combatant the Facing of the direction it goes, at no cost.
    facing = toward;
  }
  if (state.combatants.some((other) => other.id !== actor.id && sameTile(other.tile, at))) {
    return reject('tile_taken', 'A Move ends on a Tile on which no other Combatant stands.');
  }
  if (cost > actor.timeUnits) {
    return tooCostly(actor, cost);
  }
  return {
    ...withCombatant(state, { ...actor, tile: at, facing, timeUnits: actor.timeUnits - cost }),
    openDoors: [
      ...state.openDoors,
      ...opened.filter((edge, index) => opened.findIndex((other) => sameEdge(other, edge)) === index),
    ],
  };
}

function rotate(
  state: TacticalCombatState,
  action: Record<string, unknown>,
): TacticalCombatState | Rejection {
  const actor = actorOf(state, action['combatant']);
  if ('rejected' in actor) {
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
  return withCombatant(state, { ...actor, facing, timeUnits: actor.timeUnits - cost });
}

/**
 * TCOMBAT, Tactical combat in the Session API: the state a Tactical action leaves, or a rejection that says why the
 * rules do not allow it. A rejected Tactical action changes nothing.
 */
export function applyTacticalAction(stateValue: unknown, action: unknown): TacticalCombatState | Rejection {
  const state = tacticalCombatStateOf(stateValue);
  if (state === null) {
    return malformed(NOT_A_STATE);
  }
  if (!isRecord(action)) {
    return malformed('A Tactical action is an object with its kind.');
  }
  switch (action['kind']) {
    case 'place':
      return place(state, action);
    case 'begin':
      // Placement, Begin: ends Placement and starts Tactical round 1 with the Tactical phase of the Agents' side.
      return state.stage === 'placement'
        ? phaseStarted(state, 1, 'agents')
        : reject('placement_ended', 'Placement has ended already.');
    case 'move':
      return move(state, action);
    case 'rotate':
      return rotate(state, action);
    case 'endPhase':
      if (state.stage !== 'rounds') {
        return reject('placement_not_ended', 'No Tactical phase has started.');
      }
      // Tactical rounds: after the Tactical phase of the Enemies' side comes the next Tactical round.
      return state.phase === 'agents'
        ? phaseStarted(state, state.round, 'enemies')
        : phaseStarted(state, state.round + 1, 'agents');
    default:
      return malformed('There is no such Tactical action.');
  }
}

/**
 * TCOMBAT, Tactical combat in the Session API: each Tile a Move of the Combatant can end on, with a Path to it of the
 * least cost, and each other Facing whose Rotation it has the Time Units for. Outside the Tactical phase of its side
 * it returns neither.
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
  if (state.stage !== 'rounds' || state.phase !== combatant.side) {
    return { moves: [], rotations: [] };
  }
  const others = state.combatants.filter((other) => other.id !== combatant.id);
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
  return { moves, rotations };
}

/**
 * TCOMBAT, Tactical combat in the Session API: what would hold for a Combatant of `side` standing on `tile`: the
 * cover of each of the four sides of the Tile, and each Combatant of the other side whose Tile has Line of sight to
 * it, with the cover the Tile has against the Tile of that Combatant and whether the Tile lies in its Cone.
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
      .filter((other) => other.side !== side && lineOfSight(ground, tile, other.tile))
      .map((other) => ({
        combatant: other.id,
        cover: coverAgainst(ground, tile, other.tile),
        inItsCone: inCone(other.tile, other.facing, tile),
      })),
  };
}
