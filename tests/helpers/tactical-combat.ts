/**
 * What the tests of TCOMBAT and TAI share: the values of the worked examples of the two specifications as Fixture
 * values, Fixture Weapon handlings, small Combat maps, and the making of Tactical inputs and Ticks. Every time is in
 * hundredths of a Time Unit.
 */
import {
  edgeOf,
  emptyCombatMap,
  startingAreaTiles,
  withEdgePiece,
  withStartingArea,
  type CombatMap,
  type Direction,
  type TilePosition,
} from '../../src/engine/mechanics/combat-v2/map.ts';
import type { StepType } from '../../src/engine/mechanics/combat-v2/movement.ts';
import type { PieceKindId } from '../../src/engine/mechanics/combat-v2/pieces.ts';
import { TICK, type ShotType, type WeaponHandling } from '../../src/engine/mechanics/combat-v2/shots.ts';
import {
  advanceTacticalCombat,
  applyTacticalInput,
  startTacticalCombat,
  type TacticalContent,
} from '../../src/engine/mechanics/combat-v2/tactical-combat.ts';
import {
  tacticalAiRulesOf,
  tacticalRulesOf,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalCombatantSetup,
  type TacticalInput,
  type TacticalLogEntry,
  type TacticalOrderRequest,
} from '../../src/engine/mechanics/combat-v2/tactical-state.ts';
import type { ShotRandom } from '../../src/engine/mechanics/combat-v2/tactical-ticks.ts';
import { isRejection, type Rejection } from '../../src/engine/result.ts';
import type { TacticalAiParametersGdr, TacticalCombatParametersGdr } from '../../src/gdr/index.ts';
import { gdrs } from './game.ts';

/**
 * The values of the worked examples of TCOMBAT: times in Ticks, and the other values in hundredths. The Standard step
 * has the times of the worked example of a Path. The Cautious step and the Sprint step have Fixture values of their
 * own, which no other time here equals, so that a test tells the Step types apart by their times.
 */
export const PARAMETERS: TacticalCombatParametersGdr = {
  type: 'TacticalCombatParameters',
  id: 'tactical_combat_parameters',
  cautiousStep: { stepTime: 70, diagonalStepTime: 99 },
  standardStep: { stepTime: 40, diagonalStepTime: 57 },
  sprintStep: { stepTime: 22, diagonalStepTime: 31 },
  doorOpeningTime: 40,
  rotationTime: 10,
  settleTime: 80,
  distancePenalty: 200,
  halfCover: 30,
  fullCover: 50,
  adjacentCoverFactor: 150,
  unseenAttackerFactor: 120,
  movingShooterFactor: 70,
  movingTargetFactor: 70,
  timeLimit: 60000,
};
export const RULES = tacticalRulesOf(PARAMETERS);

/** The values of the worked examples of TAI: times in Ticks, and weights in hundredths. */
export const AI_PARAMETERS: TacticalAiParametersGdr = {
  type: 'TacticalAiParameters',
  id: 'tactical_ai_parameters',
  reactionDelay: 20,
  unseenReactionDelay: 80,
  rethinkTime: 200,
  reachTime: 600,
  holdRadius: 3,
  boundingOverwatchDistance: 25,
  boundReach: 320,
  boundPause: 100,
  commitmentMargin: 20,
  fallBackHealthFraction: 35,
  caution: 100,
  woundedCaution: 150,
  advanceCaution: 70,
  holdPositionCaution: 100,
  fallBackCaution: 250,
  travelWeight: 1,
  routeExposureWeight: 2,
  pullWeight: 2,
  spacingPenalty: 15,
  // With a spacing_distance of 1 only the Tiles around one of the others lose Spacing, and with no shelter_bonus
  // and the least shelter_reach neither Shelter nor cover within reach plays a part, unless a test sets them.
  spacingDistance: 1,
  shelterBonus: 0,
  shelterReach: 1,
  focusBonus: 15,
};
export const AI = tacticalAiRulesOf(AI_PARAMETERS);

/**
 * Fixture Weapon handlings. The Test rifle has the times of the worked example of Shots: a Raise of 30, an Aim of 40,
 * an Aim again of 20, and a Recover of 20 Ticks, with the accuracy of 75 and the range of 20 of the worked example
 * of the Hit chance of a shot, and it offers an Aimed shot. The Test carbine offers none.
 */
export const TEST_RIFLE: WeaponHandling = {
  weapon: 'test_rifle',
  raise: 30,
  lower: 30,
  recover: 20,
  standardShot: { aim: 40, aimAgain: 20, accuracy: 75, range: 20 },
  aimedShot: { aim: 90, aimAgain: 60, accuracy: 125, range: 30 },
};
export const TEST_CARBINE: WeaponHandling = {
  weapon: 'test_carbine',
  raise: 20,
  lower: 20,
  recover: 30,
  standardShot: { aim: 30, aimAgain: 20, accuracy: 65, range: 3 },
  aimedShot: null,
};

/** What the tests read of a Game build: the values of Combat of the Game build, and the Fixture values above. */
export const CONTENT: TacticalContent = {
  combatParameters: gdrs.combatParameters,
  agentParameters: gdrs.agentParameters,
  rules: RULES,
  ai: AI,
  handlings: [TEST_RIFLE, TEST_CARBINE],
};

export const at = (x: number, y: number): TilePosition => ({ x, y });

/** A Combat map that holds nothing. */
export const open = (width: number, height: number): CombatMap =>
  emptyCombatMap('test_map', 'Test map', width, height);

export const withPiece = (
  map: CombatMap,
  tile: TilePosition,
  side: Direction,
  piece: PieceKindId,
): CombatMap => withEdgePiece(map, edgeOf(tile, side), piece);

/**
 * A Combat map `width` Tiles wide and 8 high that holds nothing but its two Starting areas: the first two columns of
 * its first four rows for the Agents' side, and the last two columns of those rows for the Enemies' side.
 */
export function field(width = 12): CombatMap {
  let map = open(width, 8);
  for (let y = 0; y < 4; y += 1) {
    for (const x of [0, 1]) {
      map = withStartingArea(map, at(x, y), 'agents');
      map = withStartingArea(map, at(width - 2 + x, y), 'enemies');
    }
  }
  return map;
}

/**
 * A field with a line of Walls from north to south on the east side of one of its columns, and a Doorway in the line
 * in row 1.
 */
export function walled(column = 3): CombatMap {
  let map = field();
  for (let y = 0; y < map.height; y += 1) {
    map = withPiece(map, at(column, y), 'east', y === 1 ? 'doorway' : 'wall');
  }
  return map;
}

/**
 * Combatants as a setup supplies them: each with a base skill of 100, a current health and an effective max health of
 * 30, no exhaustion, an effective weapon damage of 10, no effective armor, and the Test rifle, unless `values` say
 * otherwise.
 */
export const combatants = (
  count: number,
  values: Partial<TacticalCombatantSetup> = {},
): TacticalCombatantSetup[] =>
  Array.from({ length: count }, (_, index) => ({
    name: `Combatant ${index + 1}`,
    baseSkill: 100,
    currentHealth: 30,
    effectiveMaxHealth: 30,
    exhaustion: 0,
    effectiveWeaponDamage: 10,
    effectiveArmor: 0,
    weapon: TEST_RIFLE.weapon,
    ...values,
  }));

/** The seed of the Tactical combats the tests start. */
export const SEED = 'tactical-test';

/**
 * A Tactical combat in Placement as the seed has it start: each Combatant on the Tile of the Starting area of its side
 * that the seed drew.
 */
export function startedAsDrawn(
  map: CombatMap,
  agents: readonly TacticalCombatantSetup[],
  enemies: readonly TacticalCombatantSetup[],
  seed = SEED,
  content: TacticalContent = CONTENT,
): TacticalCombatState {
  const state = startTacticalCombat(content, { map, agents, enemies, seed });
  if (isRejection(state)) {
    throw new Error(state.message);
  }
  return state;
}

/**
 * A Tactical combat in Placement whose Combatants stand where the scenes of the tests count on them: the Combatants
 * of each side on the Tiles of the Starting area of their side, taken row by row from the north and each row from the
 * west, whatever Tiles the seed drew.
 */
export function startedWith(
  map: CombatMap,
  agents: readonly TacticalCombatantSetup[],
  enemies: readonly TacticalCombatantSetup[],
  seed = SEED,
  content: TacticalContent = CONTENT,
): TacticalCombatState {
  const state = startedAsDrawn(map, agents, enemies, seed, content);
  const places = { agents: 0, enemies: 0 };
  return {
    ...state,
    combatants: state.combatants.map((item) => {
      const tile = startingAreaTiles(map, item.side)[places[item.side]]!;
      places[item.side] += 1;
      return { ...item, tile, taskTile: tile };
    }),
  };
}

export const started = (map: CombatMap = field(), agents = 2, enemies = 2): TacticalCombatState =>
  startedWith(map, combatants(agents), combatants(enemies));

export function applied(
  state: TacticalCombatState,
  input: TacticalInput,
  content: TacticalContent = CONTENT,
): TacticalCombatState {
  const next = applyTacticalInput(content, state, input);
  if (isRejection(next)) {
    throw new Error(`${input.kind}: ${next.message}`);
  }
  return next;
}

/** The reason a Tactical input is rejected for. */
export function rejected(state: TacticalCombatState, input: unknown): string {
  const next = applyTacticalInput(CONTENT, state, input);
  if (!isRejection(next)) {
    throw new Error('The Tactical input was not rejected.');
  }
  return next.reason;
}

export const reasonOf = (value: unknown): string => (value as Rejection).reason;

/** The state after an Order input: a Tactical order for a Combatant, or null to take from it the one it has. */
export const ordered = (
  state: TacticalCombatState,
  id: string,
  order: TacticalOrderRequest | null,
): TacticalCombatState => applied(state, { kind: 'order', combatant: id, order });

/** A Shoot at a target by the Standard shot, unless another Shot type is named. */
export const shootAt = (target: string, shotType: ShotType = 'standard'): TacticalOrderRequest => ({
  kind: 'shoot',
  target,
  shotType,
});

/** A Go to a Tile by Standard steps, unless another Step type is named. */
export const goTo = (tile: TilePosition, stepType: StepType = 'standard'): TacticalOrderRequest => ({
  kind: 'goTo',
  tile,
  stepType,
});

export const begun = (state: TacticalCombatState, content: TacticalContent = CONTENT): TacticalCombatState =>
  applied(state, { kind: 'begin' }, content);

/** A fight in which no Tactical AI decides, so that each Combatant does only what an Order input has it do. */
export const begunByHand = (state: TacticalCombatState): TacticalCombatState =>
  applied(applied(begun(state), { kind: 'setTacticalAi', side: 'agents', on: false }), {
    kind: 'setTacticalAi',
    side: 'enemies',
    on: false,
  });

/** The state after a time has passed, given in hundredths of a Time Unit. */
export function after(
  state: TacticalCombatState,
  time: number,
  randomOf?: ShotRandom,
  content: TacticalContent = CONTENT,
): TacticalCombatState {
  const next = advanceTacticalCombat(content, state, time / TICK, randomOf);
  if (isRejection(next)) {
    throw new Error(next.message);
  }
  return next;
}

export const combatant = (state: TacticalCombatState, id: string): TacticalCombatant =>
  state.combatants.find((item) => item.id === id)!;

/** A state on which some values of one Combatant are others, e.g. the Tile a scene has it stand on. */
export function withValues(
  state: TacticalCombatState,
  id: string,
  values: Partial<TacticalCombatant>,
): TacticalCombatState {
  return {
    ...state,
    combatants: state.combatants.map((item) => (item.id === id ? { ...item, ...values } : item)),
  };
}

/** A state on which a Combatant stands on another Tile, having come to have its Stance there. */
export const standing = (
  state: TacticalCombatState,
  id: string,
  tile: TilePosition,
  values: Partial<TacticalCombatant> = {},
): TacticalCombatState => withValues(state, id, { tile, taskTile: tile, ...values });

/** Where a scene has a Combatant stand, with what else the scene says of it, e.g. a raised weapon. */
export interface Placed {
  readonly tile: TilePosition;
  readonly setup?: Partial<TacticalCombatantSetup>;
  readonly values?: Partial<TacticalCombatant>;
}

/**
 * A Tactical combat in Placement whose Combatants stand where a scene has them, wherever that is on the Combat map, so
 * that Begin finds them there.
 */
export function scene(
  map: CombatMap,
  agents: readonly Placed[],
  enemies: readonly Placed[],
  seed = SEED,
): TacticalCombatState {
  const setups = (placed: readonly Placed[]): TacticalCombatantSetup[] =>
    placed.flatMap((item) => combatants(1, item.setup));
  const state = startedWith(map, setups(agents), setups(enemies), seed);
  const all = [...agents, ...enemies];
  return {
    ...state,
    combatants: state.combatants.map((item, place) => {
      const placed = all[place]!;
      return { ...item, tile: placed.tile, taskTile: placed.tile, ...placed.values };
    }),
  };
}

/**
 * The random outcomes of every shot, fixed: each shot hits or misses as `hit` says, and a hit has the damage outcome
 * `damage`. Such a source gives no Hit roll, which is then the bound its hit outcome allows.
 */
export const fixedShots =
  (hit: boolean, damage?: number): ShotRandom =>
  () => ({
    chance: () => hit,
    uniform: (outcome, lo, hi) => {
      if (damage === undefined || damage < lo || damage > hi) {
        throw new Error(`No damage outcome from ${lo} to ${hi} is fixed for ${outcome}.`);
      }
      return damage;
    },
    weighted: (outcome) => {
      throw new Error(`No value is fixed for ${outcome}.`);
    },
  });

type FireEntry = Extract<TacticalLogEntry, { kind: 'fire' }>;

/** The Fires of the Tactical log, in order. */
export const firesOf = (state: TacticalCombatState): FireEntry[] =>
  state.log.filter((entry): entry is FireEntry => entry.kind === 'fire');
