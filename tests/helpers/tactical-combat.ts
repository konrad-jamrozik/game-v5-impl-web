/**
 * What the tests of TCOMBAT, TDETECT, TSTRAIN, and TAI share: the values of the worked examples of these specifications
 * as Fixture values, Fixture Weapon handlings, small Combat maps, and the making of Tactical inputs and Ticks. Every
 * time is in hundredths of a Time Unit.
 *
 * A Tactical combat of these tests is in Plain view and has no strain, unless a test asks for either, so that a test of
 * one rule reads no other.
 */
import {
  builtInCombatMaps,
  edgeOf,
  EMPTY_LETTER,
  emptyCombatMap,
  layoutOf,
  startingAreaTiles,
  withEdgePiece,
  withStartingArea,
  withTileObject,
  type CombatMap,
  type Direction,
  type EdgePosition,
  type Layout,
  type TilePosition,
} from '../../src/engine/mechanics/tactical-combat/map.ts';
import { ratingRulesOf } from '../../src/engine/mechanics/combat/combat-rating.ts';
import type { Attribute } from '../../src/engine/mechanics/tactical-combat/attributes.ts';
import type { BrokenPiece, Explosive } from '../../src/engine/mechanics/tactical-combat/explosives.ts';
import type { Facing } from '../../src/engine/mechanics/tactical-combat/geometry.ts';
import {
  groundOf,
  groundRulesFor,
  hasSight,
  tileIndex,
} from '../../src/engine/mechanics/tactical-combat/ground.ts';
import {
  plainStepTimes,
  type StepTimes,
  type StepType,
} from '../../src/engine/mechanics/tactical-combat/movement.ts';
import type { PiecePlace } from '../../src/gdr/types.ts';
import {
  pieceCatalogOf,
  pieceCatalogOfGdrs,
  type PieceCatalog,
  type PieceKind,
  type PieceMaterial,
  type PiecePart,
} from '../../src/engine/mechanics/tactical-combat/pieces.ts';
import {
  TICK,
  type ShotType,
  type SpreadOfShot,
  type WeaponHandling,
} from '../../src/engine/mechanics/tactical-combat/shots.ts';
import {
  advanceTacticalCombat,
  applyTacticalInput,
  startTacticalCombat,
  tacticalBodies,
  type TacticalBody,
  type TacticalContent,
} from '../../src/engine/mechanics/tactical-combat/tactical-combat.ts';
import {
  combatantOfArchetype,
  tacticalAiRulesOf,
  tacticalDetectionRulesOf,
  tacticalRulesOf,
  tacticalStrainRulesOf,
  type TacticalCombatSetup,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalCombatantSetup,
  type TacticalInput,
  type TacticalLogEntry,
  type TacticalOrderRequest,
} from '../../src/engine/mechanics/tactical-combat/tactical-state.ts';
import type { ShotRandom } from '../../src/engine/mechanics/tactical-combat/tactical-ticks.ts';
import { isRejection, type Rejection } from '../../src/engine/result.ts';
import type {
  ArmorGdr,
  CombatantSide,
  TacticalAiParametersGdr,
  TacticalCombatParametersGdr,
  TacticalDetectionParametersGdr,
  TacticalStrainParametersGdr,
  WeaponGdr,
} from '../../src/gdr/index.ts';
import { gdrs } from './game.ts';

/**
 * Fixture values of TCOMBAT: times in Ticks, and the other values in hundredths, but for the Health of a level. A
 * Combatant of these tests with a level of 5 in Speed goes a Tile in 4 Time Units by Standard steps. The Cautious step
 * and the Sprint step have paces by which no other time here equals theirs, so that a test tells the Step types apart by
 * their times.
 */
export const PARAMETERS: TacticalCombatParametersGdr = {
  type: 'TacticalCombatParameters',
  id: 'tactical_combat_parameters',
  exactLevel: 500,
  lowLevelPenalty: 20,
  healthPerLevel: 10,
  woundLevels: 400,
  standardPace: 5,
  standardPacePerLevel: 4,
  throwRange: 1000,
  throwRangePerLevel: 100,
  strikeGrowth: 120,
  sightRange: 2500,
  sightRangePerLevel: 100,
  cautiousStep: { pace: 57, unsteadiness: 100 },
  standardStep: { pace: 100, unsteadiness: 150 },
  sprintStep: { pace: 182, unsteadiness: 200 },
  doorOpeningTime: 40,
  rotationTime: 10,
  kneelTime: 15,
  standUpTime: 20,
  leanTime: 12,
  hipRaiseShare: 30,
  shotTypes: {
    hipShot: { aim: 0, fires: 1 },
    snapShot: { aim: 1, fires: 1 },
    aimedShot: { aim: 3, fires: 1 },
    scopedShot: { aim: 6, fires: 1 },
    burst: { aim: 1, fires: 3 },
    fullAuto: { aim: 1, fires: 10 },
  },
  burstInterval: 3,
  scopedSightAngle: 1500,
  incapacitatedHealthShare: 10,
  kneelingAimFactor: 150,
  kneelingKickFactor: 70,
  unseenAttackerSpread: 85,
  unspottedSpread: 150,
  unsteadinessHalfTime: 30,
  blowTime: 50,
  blowDamage: 10,
  // With no throw_scatter an Explosive comes down on the Tile it is thrown at, unless a test sets one.
  throwScatter: 0,
  // Burning Tiles: a burn every half Time Unit, and a Door that burns through after 2.2 Time Units.
  burnInterval: 50,
  burnDamage: 4,
  doorBurnTime: 220,
  phaseTime: 200,
  burnRounds: 2,
  duckingTimeShare: 50,
  reactionLead: 100,
  timeLimit: 60000,
};
export const RULES = tacticalRulesOf(PARAMETERS);

/** How long the Steps of each Step type take a Combatant of these tests whom nothing slows, in Ticks. */
export const STEPS: Readonly<Record<StepType, StepTimes>> = {
  cautious: plainStepTimes(RULES, 'cautious'),
  standard: plainStepTimes(RULES, 'standard'),
  sprint: plainStepTimes(RULES, 'sprint'),
};

/** The Sight range of a Combatant of these tests, in Tiles, and the rules by which a ground is built for them. */
export const SIGHT_RANGE = 30;
export const GROUND_RULES = groundRulesFor(RULES, SIGHT_RANGE);

/** The Firing cone of a shot of somebody whose Shooting accuracy neither widens nor narrows it. */
export const exactly = (spread: number): SpreadOfShot => ({ spread, trained: spread });

/** The values of the worked examples of TAI: times in Ticks, and weights in hundredths. */
export const AI_PARAMETERS: TacticalAiParametersGdr = {
  type: 'TacticalAiParameters',
  id: 'tactical_ai_parameters',
  reactionDelay: 20,
  unseenReactionDelay: 80,
  rethinkTime: 200,
  holdRadius: 3,
  unspottedWeight: 100,
  duckingValue: 0,
  stunWeight: 0,
  friendlyFireWeight: 100,
  // With no expected_burns a Blast value counts the damage outcomes of the Blast alone, unless a test sets it.
  expectedBurns: 0,
  // With so many least_explosive_tokens no side runs out of Explosive tokens, and with no cover_value a Blast value
  // counts no cover it brings down, unless a test sets them.
  leastExplosiveTokens: 1000,
  combatantsPerExplosiveToken: 1,
  explosiveTokenTime: 0,
  coverValue: 0,
  planTeamSize: 8,
  planTeamDistance: 24,
  lostContactTime: 600,
};
export const AI = tacticalAiRulesOf(AI_PARAMETERS);

/** Fixture values of TDETECT: each distance in hundredths of a Tile, and each angle in hundredths of a degree. */
export const DETECTION_PARAMETERS: TacticalDetectionParametersGdr = {
  type: 'TacticalDetectionParameters',
  id: 'tactical_detection_parameters',
  cautiousNoticingDistance: 1600,
  standardNoticingDistance: 2000,
  sprintNoticingDistance: 2500,
  noticingDistancePerLevel: 200,
  certainAngle: 4500,
  angleFade: 1500,
  closeDistance: 300,
  sideDistance: 1300,
  hidingDistance: 300,
  hidingDistancePerLevel: 200,
  fireNoise: 4000,
  sprintNoise: 800,
  standardNoise: 500,
  cautiousNoise: 100,
  doorNoise: 800,
  blowNoise: 600,
  noisePerLevel: 50,
  contactTime: 6000,
};
export const DETECTION = tacticalDetectionRulesOf(DETECTION_PARAMETERS);

/** Fixture values of TSTRAIN, in hundredths but for the three weights, the Stun of a Blow, and what is a time. */
export const STRAIN_PARAMETERS: TacticalStrainParametersGdr = {
  type: 'TacticalStrainParameters',
  id: 'tactical_strain_parameters',
  carryingCapacity: 500,
  armorWeight: 30,
  leastPace: 5,
  energyCapacity: 1000,
  energyRecovery: 5,
  sprintEnergy: 100,
  throwEnergy: 150,
  blowEnergy: 300,
  windedShare: 25,
  exertionExhaustion: 4,
  fightExhaustion: 1,
  exhaustionFree: 30,
  recoveryLoss: 1,
  exhaustionMoraleDamage: 50,
  collapseExhaustion: 100,
  shotComposureDamage: 1000,
  composureDamageRadius: 150,
  blastComposureDamage: 4000,
  blastReach: 200,
  duckingComposureShare: 25,
  duckingThreshold: 500,
  duckingEnd: 50,
  composureFade: 140,
  duckingSpread: 50,
  duckingSlowdown: 25,
  fallMoraleDamage: 16_000,
  fallMoraleDamageMost: 2000,
  winMoraleDamage: 8000,
  winMoraleDamageMost: 1000,
  woundMoraleDamage: 4000,
  nerveThreshold: 1000,
  unnervedTime: 1500,
  rallyShare: 80,
  freezingWeight: 2,
  fleeingWeight: 2,
  firingWildlyWeight: 1,
  blowStun: 20,
  stunFade: 10,
  wakingShare: 50,
};
export const STRAIN = tacticalStrainRulesOf(STRAIN_PARAMETERS);

/** The Composure damage at which a Combatant of these tests is Ducking, in hundredths: that of a Composure of 5. */
export const DUCKING_AT = 5 * STRAIN_PARAMETERS.duckingThreshold;

/** Values with which nothing that a fight does wears on a Combatant but a wound. */
export const NO_STRAIN = tacticalStrainRulesOf({
  ...STRAIN_PARAMETERS,
  sprintEnergy: 0,
  throwEnergy: 0,
  blowEnergy: 0,
  fightExhaustion: 0,
  shotComposureDamage: 0,
  blastComposureDamage: 0,
  fallMoraleDamage: 0,
  winMoraleDamage: 0,
  woundMoraleDamage: 0,
  blowStun: 0,
});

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
  // Enough for every test but those of the Magazine, which give a smaller one.
  magazine: 1000,
  refillTime: 200,
  refillFires: null,
  weight: 400,
  pellets: null,
  pelletSpread: null,
  blowDamage: null,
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
  magazine: 1000,
  refillTime: 200,
  refillFires: null,
  weight: 300,
  pellets: null,
  pelletSpread: null,
  blowDamage: null,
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
  magazine: 1000,
  refillTime: 60,
  refillFires: 1,
  weight: 350,
  pellets: 8,
  pelletSpread: 400,
  blowDamage: null,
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
  magazine: 1000,
  refillTime: 200,
  refillFires: null,
  weight: 600,
  pellets: null,
  pelletSpread: null,
  blowDamage: null,
};

/** The Fixture Weapon handlings as a Turn-based Tactical combat holds them, i.e. with their Shot costs, in Ticks. */
const TURN_BASED_HANDLINGS: readonly WeaponHandling[] = [
  { ...TEST_RIFLE, shotCosts: [50, 70, 120, 90] },
  { ...TEST_CARBINE, shotCosts: [30, 50] },
  { ...TEST_SHOTGUN, shotCosts: [40, 70] },
  { ...TEST_SCOPED_RIFLE, shotCosts: [70, 100, 150, 200] },
];

/**
 * Fixture Explosives, each time in Ticks and each radius in hundredths of a Tile. The Test frag grenade has the values
 * of the worked examples of a Release and of a Blast: a `flight_time` of 8 Ticks a Tile, a `fuse` of 60 Ticks, a
 * `breach_radius` of 1.15, a `blast_radius` of 3.5, and a `damage` of 40. The Test incendiary grenade bursts as it
 * lands and leaves flames. The Test rocket is launched, and the Test charge is set. None of them stuns, and each weighs
 * the 0.5 of the worked example of Load.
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
  stun: null,
  burnRadius: null,
  burnTime: null,
  blast: 'frag',
  weight: 50,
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
  stun: null,
  burnRadius: 240,
  burnTime: 700,
  blast: 'incendiary',
  weight: 50,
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
  stun: null,
  burnRadius: null,
  burnTime: null,
  blast: 'rocket',
  weight: 50,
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
  stun: null,
  burnRadius: null,
  burnTime: null,
  blast: 'charge',
  weight: 50,
};

/** A part of a Fixture kind of Piece: a box of one PieceMaterial from one corner to the opposite one. */
export const boxPart = (from: PiecePlace, to: PiecePlace, material: string): PiecePart => ({
  shape: 'box',
  from,
  to,
  axis: null,
  taper: null,
  material,
});

/** Fixture PieceMaterials: one that stops a shot for each look, and a pane that stops none. */
export const TEST_MATERIALS: readonly PieceMaterial[] = [
  {
    id: 'test_stone',
    name: 'Test stone',
    covers: 'piece',
    stopsShots: true,
    color: '#808080',
    pattern: 'concrete',
    breaksAs: 'masonry',
  },
  {
    id: 'test_plaster',
    name: 'Test plaster',
    covers: 'piece',
    stopsShots: true,
    color: '#f0e8d8',
    pattern: 'plaster',
    breaksAs: 'masonry',
  },
  {
    id: 'test_pane',
    name: 'Test pane',
    covers: 'piece',
    stopsShots: false,
    color: '#9fc4d4',
    pattern: 'window',
    breaksAs: 'glass',
  },
  {
    id: 'test_leaf',
    name: 'Test leaf',
    covers: 'piece',
    stopsShots: true,
    color: '#3f6d54',
    pattern: 'door',
    breaksAs: 'wood',
  },
  {
    id: 'test_sack',
    name: 'Test sack',
    covers: 'piece',
    stopsShots: true,
    color: '#b5a27a',
    pattern: 'sandbag',
    breaksAs: 'soft',
  },
];

/** How high the Fixture kinds stand, in Voxels: a Wall, the sill of a window and a Half-wall, a lintel, and Sandbags. */
export const WALL_TOP = 38;
export const HALF_WALL_TOP = 13;
export const LINTEL_FROM = 30;
export const SANDBAGS_TOP = 8;

const edgeKind = (
  id: string,
  name: string,
  values: Pick<PieceKind, 'movement' | 'sight' | 'shelters' | 'parts'> & Partial<Pick<PieceKind, 'opensAs'>>,
): PieceKind => ({
  id,
  name,
  standsOn: 'edge',
  size: null,
  opensAs: null,
  variants: [{ id: 'plaster', name: 'Plaster', materials: [['test_stone', 'test_plaster']] }],
  ...values,
});

/** The posts and the lintel that a Fixture Door and a Fixture Doorway share. */
const DOOR_FRAME: readonly PiecePart[] = [
  boxPart([-1, 0, -1], [1, LINTEL_FROM, 1], 'test_stone'),
  boxPart([14, 0, -1], [16, LINTEL_FROM, 1], 'test_stone'),
  boxPart([-1, LINTEL_FROM, -1], [16, WALL_TOP, 1], 'test_stone'),
];

/**
 * Fixture kinds of Piece, so that no test depends on the kinds of the Game build: a Wall that stops every line, a Wall
 * with a window that a shot passes between its sill and its lintel, a Door that opens as a Doorway, a Half-wall whose
 * top is where a Kneeling Combatant kneels up, and Sandbags on one Tile that are lower than that.
 */
export const TEST_KINDS: readonly PieceKind[] = [
  edgeKind('door', 'Door', {
    movement: 'open',
    sight: 'blocked',
    shelters: true,
    opensAs: 'doorway',
    parts: [...DOOR_FRAME, boxPart([1, 0, -1], [14, LINTEL_FROM, 1], 'test_leaf')],
  }),
  edgeKind('doorway', 'Doorway', { movement: 'open', sight: 'open', shelters: false, parts: DOOR_FRAME }),
  edgeKind('half_wall', 'Half-wall', {
    movement: 'blocked',
    sight: 'open',
    shelters: true,
    parts: [boxPart([-1, 0, -1], [16, HALF_WALL_TOP, 1], 'test_stone')],
  }),
  {
    id: 'sandbags',
    name: 'Sandbags',
    standsOn: 'tiles',
    size: [1, 1],
    movement: null,
    sight: 'open',
    shelters: true,
    opensAs: null,
    parts: [boxPart([0, 0, 0], [15, SANDBAGS_TOP, 15], 'test_sack')],
    variants: [],
  },
  edgeKind('wall', 'Wall', {
    movement: 'blocked',
    sight: 'blocked',
    shelters: true,
    parts: [boxPart([-1, 0, -1], [16, WALL_TOP, 1], 'test_stone')],
  }),
  edgeKind('wall_with_window', 'Wall with window', {
    movement: 'blocked',
    sight: 'open',
    shelters: true,
    parts: [
      boxPart([-1, 0, -1], [16, HALF_WALL_TOP, 1], 'test_stone'),
      boxPart([-1, HALF_WALL_TOP, -1], [2, LINTEL_FROM, 1], 'test_stone'),
      boxPart([13, HALF_WALL_TOP, -1], [16, LINTEL_FROM, 1], 'test_stone'),
      boxPart([2, HALF_WALL_TOP, -1], [13, LINTEL_FROM, 1], 'test_pane'),
      boxPart([-1, LINTEL_FROM, -1], [16, WALL_TOP, 1], 'test_stone'),
    ],
  }),
];

/** The catalogue of the Fixture kinds of Piece and the Fixture PieceMaterials. */
export const PIECES: PieceCatalog = pieceCatalogOf(TEST_KINDS, TEST_MATERIALS);

/** A catalogue of the Fixture kinds with more kinds, e.g. a table that a test makes, and more PieceMaterials. */
export const piecesWith = (
  kinds: readonly PieceKind[],
  materials: readonly PieceMaterial[] = [],
): PieceCatalog => pieceCatalogOf([...TEST_KINDS, ...kinds], [...TEST_MATERIALS, ...materials]);

/** The effective weapon damage that each Fixture Weapon gives. */
export const TEST_DAMAGE = 10;

/** A Fixture Weapon for each Fixture Weapon handling. */
const TEST_WEAPONS: readonly WeaponGdr[] = [TEST_RIFLE, TEST_CARBINE, TEST_SHOTGUN, TEST_SCOPED_RIFLE].map(
  ({ weapon }) => ({
    type: 'Weapon',
    id: weapon,
    name: weapon,
    damage: TEST_DAMAGE,
    shot: 'rifle',
    price: null,
    ammoType: null,
    unlockedBy: null,
    combatRating: 100,
  }),
);

/** A Fixture Armor that stops nothing. */
export const TEST_CLOTHING: ArmorGdr = {
  type: 'Armor',
  id: 'test_clothing',
  name: 'Test clothing',
  armor: 0,
  price: null,
  unlockedBy: null,
};

/** What the tests read of a Game build: the values of Combat of the Game build, and the Fixture values above. */
export const CONTENT: TacticalContent = {
  combatParameters: gdrs.combatParameters,
  // Whatever somebody carries counts for the same, also a Weapon or an Explosive that a test makes up.
  rating: { ...ratingRulesOf(gdrs), ofItem: { get: () => 0 } },
  attributes: gdrs.attributeParameters,
  pieces: PIECES,
  rules: RULES,
  ai: AI,
  detection: DETECTION,
  strain: NO_STRAIN,
  archetypes: gdrs.combatantArchetypes,
  teams: gdrs.tacticalCombatTeams,
  handlings: [TEST_RIFLE, TEST_CARBINE, TEST_SHOTGUN, TEST_SCOPED_RIFLE],
  turnBasedHandlings: TURN_BASED_HANDLINGS,
  explosives: [TEST_FRAG, TEST_INCENDIARY, TEST_ROCKET, TEST_CHARGE],
  // The Weapons and the Armors of the Game build, and the Fixture ones.
  weapons: new Map([...gdrs.weapons, ...TEST_WEAPONS.map((weapon) => [weapon.id, weapon] as const)]),
  armors: new Map([...gdrs.armors, [TEST_CLOTHING.id, TEST_CLOTHING]]),
};

/** The kinds of Piece of the Game build, which a CombatMap of the Game build names. */
export const GAME_PIECES: PieceCatalog = pieceCatalogOfGdrs(gdrs);

/** What a test that plays on a CombatMap of the Game build reads: the Fixture values, with the kinds of the Game build. */
export const GAME_MAP_CONTENT: TacticalContent = { ...CONTENT, pieces: GAME_PIECES };

/**
 * The CombatMap `compound` of the Game build, for a test that plays on it with the Fixture kinds, since these have every
 * kind of its Edge pieces: with its Edge pieces, its Tile objects of the kinds that the Fixture kinds have, e.g. its
 * Sandbags and not its trees, and its Starting areas, and without its ground and its roofs, which no rule reads and
 * which name PieceMaterials of the Game build.
 */
export const gameMapOfPieces = (): CombatMap => {
  const map = builtInCombatMaps(gdrs, GAME_PIECES).find((item) => item.id === 'compound')!;
  return {
    ...map,
    objects: map.objects.filter((object) => PIECES.kind(object.kind) !== null),
    groundMaterials: [],
    ground: map.ground.map((row) => EMPTY_LETTER.repeat(row.length)),
    roofs: [],
  };
};

export const at = (x: number, y: number): TilePosition => ({ x, y });

/** A Combat map that holds nothing. */
export const open = (width: number, height: number): CombatMap =>
  emptyCombatMap('test_map', 'Test map', width, height);

/** What stands where on a Combat map, with the Fixture kinds of Piece. */
export const layout = (map: CombatMap): Layout => layoutOf(map, PIECES);

/**
 * TCOMBAT, Line of sight: whether one Tile of a Combat map would have another in sight, for a Combatant of these tests.
 * The third argument may name the Open Doors, what is broken, as a state of a Tactical combat holds both, and the kinds
 * of Piece, where they are not the Fixture kinds.
 */
export function wouldHaveInSight(
  map: CombatMap,
  from: TilePosition,
  to: TilePosition,
  {
    openDoors = [],
    broken = [],
    pieces = PIECES,
  }: {
    readonly openDoors?: readonly EdgePosition[];
    readonly broken?: readonly BrokenPiece[];
    readonly pieces?: PieceCatalog;
  } = {},
): boolean {
  const ground = groundOf(map, openDoors, GROUND_RULES, broken, pieces);
  return hasSight(ground, tileIndex(ground, from), tileIndex(ground, to), SIGHT_RANGE);
}

/** A Combat map with an Edge piece of a Fixture kind on one side of a Tile, or with none there for null. */
export const withPiece = (
  map: CombatMap,
  tile: TilePosition,
  side: Direction,
  piece: string | null,
  variant: string | null = null,
): CombatMap => withEdgePiece(map, edgeOf(tile, side), piece === null ? null : { kind: piece, variant });

/** A Combat map with a Tile object of a Fixture kind, Sandbags unless another is named, whose north-west Tile is `tile`. */
export const withObject = (
  map: CombatMap,
  tile: TilePosition,
  kind = 'sandbags',
  turns: 0 | 1 | 2 | 3 = 0,
  pieces: PieceCatalog = PIECES,
): CombatMap => withTileObject(map, pieces, tile, { kind, turns });

/** A Combat map with a Tile in the Starting area of a side. */
export const withArea = (map: CombatMap, tile: TilePosition, side: 'agents' | 'enemies'): CombatMap =>
  withStartingArea(map, PIECES, tile, side);

/**
 * A Combat map `width` Tiles wide and `height` high, 8 unless a test says, that holds nothing but its two Starting areas: the first two columns of
 * its first four rows for the Agents' side, and the last two columns of those rows for the Enemies' side.
 */
export function field(width = 12, height = 8): CombatMap {
  let map = open(width, height);
  for (let y = 0; y < 4; y += 1) {
    for (const x of [0, 1]) {
      map = withArea(map, at(x, y), 'agents');
      map = withArea(map, at(width - 2 + x, y), 'enemies');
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

/** What a test says of a Combatant, in place of what `combatants` gives it, with only the Attributes it is about. */
export type CombatantValues = Partial<Omit<TacticalCombatantSetup, 'attributes'>> & {
  readonly attributes?: Readonly<Partial<Record<Attribute, number>>>;
};

/**
 * Combatants as a setup supplies them: each with a Toughness of 3, i.e. 30 Health, and a level of 5 in every other
 * Attribute, the Test rifle, the Test clothing, and no Explosive, unhurt and rested, unless `values` say otherwise.
 */
export const combatants = (count: number, values: CombatantValues = {}): TacticalCombatantSetup[] =>
  Array.from({ length: count }, (_, index) => ({
    name: `Combatant ${index + 1}`,
    weapon: TEST_RIFLE.weapon,
    armor: TEST_CLOTHING.id,
    ...values,
    attributes: { toughness: 300, ...values.attributes },
  }));

/** The Toughness that gives a Combatant of these tests so much Health. */
export const toughnessFor = (health: number): number => (100 * health) / PARAMETERS.healthPerLevel;

/** Combatants of the Game build: one of each of the first `count` Combatant archetypes of a side. */
export const archetypesOf = (side: CombatantSide, count: number): TacticalCombatantSetup[] =>
  gdrs.combatantArchetypes
    .filter((archetype) => archetype.side === side)
    .slice(0, count)
    .map((archetype) => combatantOfArchetype(archetype, archetype.name));

/** The seed of the Tactical combats the tests start. */
export const SEED = 'tactical-test';

/** What a test may ask of a Tactical combat besides its Combat map, its Combatants, and its seed. */
export type Asked = Partial<Omit<TacticalCombatSetup, 'map' | 'agents' | 'enemies' | 'seed'>>;

/**
 * A Tactical combat in Placement as the seed has it start: each Combatant on the Tile of the Starting area of its side
 * that the seed drew. It is in Plain view unless `asked` says otherwise.
 */
export function startedAsDrawn(
  map: CombatMap,
  agents: readonly TacticalCombatantSetup[],
  enemies: readonly TacticalCombatantSetup[],
  seed = SEED,
  content: TacticalContent = CONTENT,
  asked: Asked = {},
): TacticalCombatState {
  const usual: Asked = { plainView: true };
  const state = startTacticalCombat(content, { map, agents, enemies, seed, ...usual, ...asked });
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
  asked: Asked = {},
): TacticalCombatState {
  const state = startedAsDrawn(map, agents, enemies, seed, content, asked);
  const places = { agents: 0, enemies: 0 };
  return {
    ...state,
    combatants: state.combatants.map((item) => {
      const tile = startingAreaTiles(layoutOf(map, content.pieces), item.side)[places[item.side]]!;
      places[item.side] += 1;
      return { ...item, tile };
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

/** A state on which a Combatant stands on another Tile. */
export const standing = (
  state: TacticalCombatState,
  id: string,
  tile: TilePosition,
  values: Partial<TacticalCombatant> = {},
): TacticalCombatState => withValues(state, id, { tile, ...values });

/** Where a scene has a Combatant stand, with what else the scene says of it, e.g. a raised weapon. */
export interface Placed {
  readonly tile: TilePosition;
  readonly setup?: CombatantValues;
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
  asked: Asked = {},
): TacticalCombatState {
  const setups = (placed: readonly Placed[]): TacticalCombatantSetup[] =>
    placed.flatMap((item) => combatants(1, item.setup));
  const state = startedWith(map, setups(agents), setups(enemies), seed, content, asked);
  const all = [...agents, ...enemies];
  return {
    ...state,
    combatants: state.combatants.map((item, place) => {
      const placed = all[place]!;
      return { ...item, tile: placed.tile, ...placed.values };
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
