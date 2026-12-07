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
import type { Explosive } from '../../src/engine/mechanics/combat-v2/explosives.ts';
import type { Facing } from '../../src/engine/mechanics/combat-v2/geometry.ts';
import type { StepType } from '../../src/engine/mechanics/combat-v2/movement.ts';
import type { PieceKindId } from '../../src/engine/mechanics/combat-v2/pieces.ts';
import { TICK, type ShotType, type WeaponHandling } from '../../src/engine/mechanics/combat-v2/shots.ts';
import {
  advanceTacticalCombat,
  applyTacticalInput,
  startTacticalCombat,
  tacticalBodies,
  type TacticalBody,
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
  cautiousStep: { stepTime: 70, diagonalStepTime: 99, unsteadiness: 100 },
  standardStep: { stepTime: 40, diagonalStepTime: 57, unsteadiness: 150 },
  sprintStep: { stepTime: 22, diagonalStepTime: 31, unsteadiness: 200 },
  doorOpeningTime: 40,
  rotationTime: 10,
  kneelTime: 15,
  standUpTime: 20,
  leanTime: 12,
  shotTypes: {
    hipShot: { aim: 0, fires: 1 },
    snapShot: { aim: 1, fires: 1 },
    aimedShot: { aim: 3, fires: 1 },
    scopedShot: { aim: 6, fires: 1 },
    burst: { aim: 1, fires: 3 },
    fullAuto: { aim: 1, fires: 10 },
  },
  burstInterval: 3,
  scopedFieldOfView: 1500,
  referenceSkill: 100,
  kneelingAimFactor: 150,
  kneelingKickFactor: 70,
  unseenAttackerSpread: 85,
  unsteadinessHalfTime: 30,
  // Burning Tiles: a burn every half Time Unit, and a Door that burns through after 2.2 Time Units.
  burnInterval: 50,
  burnDamage: 4,
  doorBurnTime: 220,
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
  friendlyFireWeight: 100,
  // With a cautious_reach of 0 no Go to of a decision is made by Cautious steps, unless a test sets it.
  cautiousReach: 0,
  // With a body_offence_share of 1 a Tile is weighed with the first body that gives the greatest Offence, unless a
  // test sets it.
  bodyOffenceShare: 100,
  // With no expected_burns a Blast value counts the damage outcomes of the Blast alone, unless a test sets it.
  expectedBurns: 0,
};
export const AI = tacticalAiRulesOf(AI_PARAMETERS);

/**
 * Fixture Weapon handlings, each Spread, `kick`, and `tracking` in hundredths. The Test rifle has the values of the
 * worked examples of Shots and of Spread: a Raise of 30 and a Recover of 20 Ticks, a `start_spread` of 14°, a
 * `best_spread` of 1.5°, an `aim_half_time` of 30 Ticks, a `kick` of 3°, and a `tracking` of 3, and it offers the Hip
 * shot, the Snap shot, the Aimed shot, and the Burst. The Test carbine offers the Hip shot and the Snap shot and has a
 * short range. The Test shotgun makes 8 shots with each Fire. The Test scoped rifle offers the Scoped shot too.
 */
export const TEST_RIFLE: WeaponHandling = {
  weapon: 'test_rifle',
  raise: 30,
  lower: 30,
  recover: 20,
  startSpread: 1400,
  bestSpread: 150,
  aimHalfTime: 30,
  kick: 300,
  tracking: 300,
  range: 20,
  shotTypes: ['hipShot', 'snapShot', 'aimedShot', 'burst'],
  pellets: null,
  pelletSpread: null,
};
export const TEST_CARBINE: WeaponHandling = {
  weapon: 'test_carbine',
  raise: 20,
  lower: 20,
  recover: 30,
  startSpread: 1000,
  bestSpread: 300,
  aimHalfTime: 20,
  kick: 300,
  tracking: 600,
  range: 3,
  shotTypes: ['hipShot', 'snapShot'],
  pellets: null,
  pelletSpread: null,
};
export const TEST_SHOTGUN: WeaponHandling = {
  weapon: 'test_shotgun',
  raise: 25,
  lower: 20,
  recover: 30,
  startSpread: 800,
  bestSpread: 300,
  aimHalfTime: 12,
  kick: 600,
  tracking: 800,
  range: 8,
  shotTypes: ['hipShot', 'snapShot'],
  pellets: 8,
  pelletSpread: 400,
};
export const TEST_SCOPED_RIFLE: WeaponHandling = {
  weapon: 'test_scoped_rifle',
  raise: 45,
  lower: 30,
  recover: 40,
  startSpread: 2000,
  bestSpread: 40,
  aimHalfTime: 35,
  kick: 800,
  tracking: 100,
  range: 40,
  shotTypes: ['hipShot', 'snapShot', 'aimedShot', 'scopedShot'],
  pellets: null,
  pelletSpread: null,
};

/**
 * Fixture Explosives, each time in Ticks and each radius in hundredths of a Tile. The Test frag grenade has the values
 * of the worked examples of a Release and of a Blast: a `flight_time` of 8 Ticks a Tile, a `fuse` of 60 Ticks, a
 * `breach_radius` of 1.15, a `blast_radius` of 3.5, and a `damage` of 40. The Test incendiary grenade bursts as it
 * lands and leaves flames. The Test rocket is launched, and the Test charge is set.
 */
export const TEST_FRAG: Explosive = {
  id: 'test_frag',
  name: 'Test frag grenade',
  delivery: 'thrown',
  range: 10,
  releaseTime: 50,
  flightTime: 8,
  fuse: 60,
  breachRadius: 115,
  blastRadius: 350,
  damage: 40,
  burnRadius: null,
  burnTime: null,
  blast: 'frag',
};
export const TEST_INCENDIARY: Explosive = {
  id: 'test_incendiary',
  name: 'Test incendiary grenade',
  delivery: 'thrown',
  range: 10,
  releaseTime: 50,
  flightTime: 8,
  fuse: 0,
  breachRadius: 75,
  blastRadius: 150,
  damage: 12,
  burnRadius: 240,
  burnTime: 700,
  blast: 'incendiary',
};
export const TEST_ROCKET: Explosive = {
  id: 'test_rocket',
  name: 'Test rocket',
  delivery: 'launched',
  range: 30,
  releaseTime: 80,
  flightTime: 2,
  fuse: 0,
  breachRadius: 190,
  blastRadius: 350,
  damage: 60,
  burnRadius: null,
  burnTime: null,
  blast: 'rocket',
};
export const TEST_CHARGE: Explosive = {
  id: 'test_charge',
  name: 'Test charge',
  delivery: 'set',
  range: null,
  releaseTime: 150,
  flightTime: null,
  fuse: 400,
  breachRadius: 310,
  blastRadius: 550,
  damage: 120,
  burnRadius: null,
  burnTime: null,
  blast: 'charge',
};

/** What the tests read of a Game build: the values of Combat of the Game build, and the Fixture values above. */
export const CONTENT: TacticalContent = {
  combatParameters: gdrs.combatParameters,
  agentParameters: gdrs.agentParameters,
  rules: RULES,
  ai: AI,
  handlings: [TEST_RIFLE, TEST_CARBINE, TEST_SHOTGUN, TEST_SCOPED_RIFLE],
  explosives: [TEST_FRAG, TEST_INCENDIARY, TEST_ROCKET, TEST_CHARGE],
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

/** A Face that names a Facing, with a body that is not Kneeling and has no Lean unless it is said otherwise. */
export const face = (
  facing: Facing,
  kneeling = false,
  lean: Direction | null = null,
): TacticalOrderRequest => ({ kind: 'face', facing, kneeling, lean });

/** A Shoot at a target by the Snap shot, unless another Shot type is named. */
export const shootAt = (target: string, shotType: ShotType = 'snapShot'): TacticalOrderRequest => ({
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

/** What the rules hold of the body and the weapon of each Combatant of a state, as `getTacticalBodies` returns it. */
export function bodiesOf(
  state: TacticalCombatState,
  content: TacticalContent = CONTENT,
): readonly TacticalBody[] {
  const bodies = tacticalBodies(content, state);
  if (isRejection(bodies)) {
    throw new Error(bodies.message);
  }
  return bodies;
}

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
  content: TacticalContent = CONTENT,
): TacticalCombatState {
  const setups = (placed: readonly Placed[]): TacticalCombatantSetup[] =>
    placed.flatMap((item) => combatants(1, item.setup));
  const state = startedWith(map, setups(agents), setups(enemies), seed, content);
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
 * The random outcomes of every shot, fixed. With `hit`, each shot goes along the line to its Aim point, so that it
 * hits what the shooter sees there, and a hit has the damage outcome `damage`. Without, each shot leaves so far above
 * its Spread that it meets nothing: such a source is no random source of the game, which draws no shot beyond its
 * Spread.
 */
export const fixedShots =
  (hit: boolean, damage?: number): ShotRandom =>
  () => ({
    chance: () => hit,
    uniform: (outcome, lo, hi) => {
      if (outcome === 'tcombat.shot.distance') {
        return hit ? 0 : 1e12;
      }
      if (outcome === 'tcombat.shot.bearing') {
        // A quarter of the way round: straight up from the Aim point.
        return 90_000;
      }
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
