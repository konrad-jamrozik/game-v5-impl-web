/**
 * TCOMBAT, Tactical combat in the Session API: the operations on a Tactical combat. Each takes the state, and what a
 * Tactical combat reads of the Game build, and returns what it asks for or the next state; none keeps anything. The
 * state is described in `tactical-state.ts`, a Tick in `tactical-ticks.ts`, and the Tactical AI in `tactical-ai.ts`.
 * Each time is a whole number of Ticks.
 */
import {
  tacticalAiParametersOfValue,
  tacticalCombatParametersOfValue,
  tacticalDetectionParametersOfValue,
  tacticalStrainParametersOfValue,
  weaponHandlingsOfValues,
  type ArmorGdr,
  type CombatantArchetypeGdr,
  type GdrCatalog,
  type TacticalCombatTeamGdr,
} from '../../../gdr/index.ts';
import { isPermittedSeed, must, seedRng } from '../../../kernel/index.ts';
import { seededRandom } from '../../random.ts';
import { reject, type Rejection } from '../../result.ts';
import { hundredthsOf } from '../combat/detached-combat.ts';
import { ATTRIBUTE_DEFAULT, ATTRIBUTE_MAX, TERROR_MAX } from './attributes.ts';
import { breakingOf, foreseenBlast, releaseRefusal, type ReleaseRefusal } from './blast.ts';
import {
  BODY_BUILDS,
  BODY_HOLDS,
  BODY_STANCES,
  TILE_VOXELS,
  bodyOf,
  bodyShape,
  bodyVoxels,
  directionStep,
  figureIndex,
  stanceOf as stanceOfBody,
  weaponPoint,
  type Body,
  type BodyFigure,
  type BodyStance,
  type Posture,
  type VoxelPoint,
} from './bodies.ts';
import { openDetectionChance, showInPlainView } from './detection.ts';
import { EXPLOSIVES_CARRIED_MAX, explosiveOf, type Explosive } from './explosives.ts';
import { aimPointOf, hitChanceOf, sightOf } from './fire.ts';
import { facingNearest, type Facing } from './geometry.ts';
import { bodyOn, groundOf, kneelsUpAt, leanOutAllowed, tileAt, tileIndex, weaponOn } from './ground.ts';
import {
  SIDES,
  SIDE_NAMES,
  combatMapOfValue,
  combatMapProblems,
  combatMapShapeProblems,
  layoutOf,
  startingAreaAt,
  farFromMiddle,
  startingAreaTiles,
  sumOfTiles,
  type CombatMap,
  type Direction,
  type EdgePosition,
  type Side,
  type TilePosition,
} from './map.ts';
import { pieceCatalogOfGdrs, type PieceVoxels } from './pieces.ts';
import { probeEnd, probeStart, probing } from './probes.ts';
import { endSearch } from './search.ts';
import {
  SHOT_TYPE_NAMES,
  TICK,
  aimTime,
  fireSpreads,
  tileDistance,
  weaponHandlingOf,
  type AimConditions,
  type ShotType,
  type WeaponHandling,
} from './shots.ts';
import { refreshed, spreadFactor, strainOf, type TacticalStrain } from './strain.ts';
import {
  exposuresOf,
  tacticiansOf,
  tileScoresOf,
  type CombatantExposure,
  type TacticianOutlook,
  type TileScores,
} from './tactical-ai.ts';
import { breakOff, decideBy, giveOrder, pathOfGoTo } from './tactical-orders.ts';
import {
  figureOfUnit,
  groundRulesOf,
  handOut,
  hasTileInSight,
  hasUnitInSight,
  inFrontOf,
  inSightRange,
  isSpotted,
  liesLow,
  lineOfFire,
  makesPlans,
  pictureOf,
  seenOf,
  simOf,
  stateOf,
  struckBodyOf,
  takeUp,
  tilesInUse,
  unsteadinessAt,
  weaponOfUnit,
  type Sim,
  type Unit,
} from './tactical-sim.ts';
import {
  NO_TACTICIAN,
  TACTICAL_COMBAT_FORMAT,
  USUAL_TACTICAL_AI_VERSION,
  aimTargetOf,
  attributesOfValue,
  brokenOfValue,
  carriedOfValue,
  conditionOf,
  damageOutcomesOf,
  isDirection,
  isDucking,
  isFacing,
  isLean,
  isRecord,
  isSide,
  isFlankSide,
  isStance,
  isStepType,
  isTacticalAiVersion,
  isTerror,
  isTime,
  isWhole,
  orderRequestOf,
  pointOfValue,
  tacticalAiRulesOf,
  tacticalCombatStateOf,
  tacticalDetectionRulesOf,
  tacticalRulesOf,
  strainByEarlierRules,
  tacticalStrainRulesOf,
  tileOf,
  weighedExactly,
  type TacticalAiRules,
  type TacticalBuild,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalDetectionRules,
  type TacticalInput,
  type TacticalRules,
  type TacticalStrainRules,
} from './tactical-state.ts';
import {
  advance,
  checkEnd,
  fireSpreadOf,
  firstFireSpreadOf,
  ratingOf,
  seededShotRandom,
  type ShotRandom,
} from './tactical-ticks.ts';
import { divideByPlace, takeJobs } from './plan-side.ts';
import { command, fireTeamAt, stanceOf, taskOf, updateTasks } from './tactician.ts';
import { topOfSide } from './voxels.ts';

/** What a Tactical combat reads of a Game build. */
export interface TacticalContent extends TacticalBuild {
  /**
   * The values of TacticalCombatParameters, of TacticalAiParameters, of TacticalDetectionParameters, and of
   * TacticalStrainParameters, as a state holds them.
   */
  readonly rules: TacticalRules;
  readonly ai: TacticalAiRules;
  readonly detection: TacticalDetectionRules;
  readonly strain: TacticalStrainRules;
  /** ATTR, CombatantArchetype and TacticalCombatTeam: each in their authored order. */
  readonly archetypes: readonly CombatantArchetypeGdr[];
  readonly teams: readonly TacticalCombatTeamGdr[];
  /** TCOMBAT, WeaponHandling: the Weapon handlings, in their authored order. */
  readonly handlings: readonly WeaponHandling[];
  /** TCOMBAT, Explosive: the Explosives, in their authored order. */
  readonly explosives: readonly Explosive[];
  /** The Armors of the Game build, by their identifiers: the Combatants wear them. */
  readonly armors: ReadonlyMap<string, ArmorGdr>;
}

/** What a Tactical combat reads of the GDRs of a Game build. */
export function tacticalContentOf(gdrs: GdrCatalog): TacticalContent {
  return {
    combatParameters: gdrs.combatParameters,
    pieces: pieceCatalogOfGdrs(gdrs),
    rules: tacticalRulesOf(gdrs.tacticalCombatParameters),
    ai: tacticalAiRulesOf(gdrs.tacticalAiParameters),
    detection: tacticalDetectionRulesOf(gdrs.tacticalDetectionParameters),
    strain: tacticalStrainRulesOf(gdrs.tacticalStrainParameters),
    archetypes: gdrs.combatantArchetypes,
    teams: gdrs.tacticalCombatTeams,
    handlings: gdrs.weaponHandlings.map(weaponHandlingOf),
    explosives: gdrs.explosives.map(explosiveOf),
    weapons: gdrs.weapons,
    armors: gdrs.armors,
  };
}

/**
 * TCOMBAT, Tactical combat in the Session API, `startTacticalCombat`: the Weapon handlings and the
 * TacticalCombatParameters that a Tactical combat started with a setup reads: those of the Game build, with the ones
 * the setup gives in their place, or a rejection of a value its GDR would not permit. A Weapon handling given stands
 * in place of the one of the Game build for the same Weapon, or is added after them where that Weapon has none.
 */
export function shootingValuesOf(
  content: TacticalContent,
  handlingsValue: unknown,
  parametersValue: unknown,
): { readonly handlings: readonly WeaponHandling[]; readonly rules: TacticalRules } | Rejection {
  let handlings = content.handlings;
  if (handlingsValue !== undefined) {
    if (!Array.isArray(handlingsValue)) {
      return malformed(
        'The Weapon handlings of a setup are a list of values with the properties of a WeaponHandling.',
      );
    }
    const read = weaponHandlingsOfValues(handlingsValue as unknown[], content.weapons);
    if (!Array.isArray(read)) {
      return reject('value_not_permitted', `${read.problem}.`);
    }
    const given = read.map(weaponHandlingOf);
    handlings = [
      ...content.handlings.map(
        (handling) => given.find((item) => item.weapon === handling.weapon) ?? handling,
      ),
      ...given.filter((item) => !content.handlings.some((handling) => handling.weapon === item.weapon)),
    ];
  }
  let rules = content.rules;
  if (parametersValue !== undefined) {
    const read = tacticalCombatParametersOfValue(parametersValue);
    if ('problem' in read) {
      return reject('value_not_permitted', `${read.problem}.`);
    }
    rules = tacticalRulesOf(read);
  }
  return { handlings, rules };
}

/** One Fire of a shot a Combatant would have: the Spread of its shot, in degrees, and its Hit chance, in thousandths. */
export interface TacticalFireOption {
  readonly spread: number;
  readonly hitChance: number;
}

/** TCOMBAT, Tactical combat in the Session API: one shot a Combatant would have from a Tile. */
export interface TacticalShotOption {
  readonly target: string;
  readonly shotType: ShotType;
  /** The time of its Aim. */
  readonly aimTime: number;
  /** Each of its Fires, in their order. */
  readonly fires: readonly TacticalFireOption[];
  /** The distance to the target, in Tiles. */
  readonly distance: number;
  /** Whether the shooter would be an Unseen attacker. */
  readonly unseenAttacker: boolean;
  /** The least and the greatest damage outcome of a hit. */
  readonly leastDamage: number;
  readonly greatestDamage: number;
}

/** A Combatant of the other side that would have a Line of fire to a Combatant on a Tile. */
export interface TacticalSighting {
  readonly combatant: string;
  /** The share of the body of the Combatant on the Tile that this one would see, from 0 to 1. */
  readonly share: number;
  /** Whether the Tile lies in front of this one. */
  readonly inFrontOfIt: boolean;
}

/** One side of a Tile, as an outlook tells it. */
export interface TacticalOutlookSide {
  /**
   * The greater of the top of the Edge piece on its Edge and the top of the Tile object on the Tile beyond it, in
   * Voxels; 0 with neither.
   */
  readonly top: number;
  /** Whether the rules allow a Lean out across it. */
  readonly leanOut: boolean;
}

/** TCOMBAT, Tactical combat in the Session API: what would hold for a Combatant on a Tile, with its body as it is. */
export interface TacticalOutlook {
  readonly sides: Readonly<Record<Direction, TacticalOutlookSide>>;
  readonly sighted: readonly TacticalSighting[];
}

/** TCOMBAT, Tactical combat in the Session API: the Path a Go to of a Combatant to a Tile would start along. */
export interface TacticalPath {
  /** The Tiles its Steps go to, in order; none for the Tile the Combatant stands on. */
  readonly tiles: readonly TilePosition[];
  /** The time of the Path. */
  readonly time: number;
}

const malformed = (message: string): Rejection => reject('malformed_input', message, 'invalid_input');

const NOT_A_STATE = 'The state is not the state of a Tactical combat.';

const NO_SUCH_COMBATANT = 'The Tactical combat has no such Combatant.';

const sameTile = (a: TilePosition, b: TilePosition): boolean => a.x === b.x && a.y === b.y;

const combatantId = (side: Side, index: number): string => `${side}-${index + 1}`;

/** A Combatant as it was supplied, with its Weapon handling looked up. */
type Supplied = Pick<
  TacticalCombatant,
  | 'name'
  | 'weapon'
  | 'handling'
  | 'armor'
  | 'attributes'
  | 'terror'
  | 'healthHundredths'
  | 'exhaustionHundredths'
  | 'weaponDamage'
  | 'effectiveArmor'
  | 'explosives'
  | 'invincible'
>;

/**
 * The greatest exhaustion, in hundredths, and the greatest effective weapon damage and effective armor a state holds,
 * so that no product of them leaves the whole numbers.
 */
const VALUE_MAX = 1_000_000_000;

function suppliedOf(
  value: unknown,
  side: Side,
  room: number,
  handlings: readonly WeaponHandling[],
  content: TacticalContent,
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
  for (const [index, entry] of (value as unknown[]).entries()) {
    const where = `Combatant ${index + 1} of the ${sideName}`;
    if (!isRecord(entry) || typeof entry['name'] !== 'string' || entry['name'].trim() === '') {
      return reject('value_out_of_range', `${where} needs a name.`);
    }
    // Combatants, Attributes: its `health` is always supplied, and each other Attribute that is not is 100.
    const attributes = attributesOfValue(entry['attributes'], ATTRIBUTE_DEFAULT);
    if (attributes === null) {
      return reject(
        'value_out_of_range',
        `${where} needs its health, and each Attribute it is given is one of the twelve and a whole number from 1 to ${ATTRIBUTE_MAX}.`,
      );
    }
    const terror = entry['terror'] ?? 0;
    if (!isTerror(terror)) {
      return reject('value_out_of_range', `${where}: its terror is a whole number from 0 to ${TERROR_MAX}.`);
    }
    // Combatants, A Weapon and An Armor: what its GDR gives, unless another is supplied.
    const handling = handlings.find((item) => item.weapon === entry['weapon']);
    if (handling === undefined) {
      return reject(
        'no_weapon_handling',
        `${where}: its Weapon must be one that has a Weapon handling, because any other makes no shot.`,
      );
    }
    const weaponDamage = entry['effectiveWeaponDamage'] ?? content.weapons.get(handling.weapon)?.damage;
    if (!isWhole(weaponDamage, 1, VALUE_MAX)) {
      return reject(
        'value_out_of_range',
        `${where}: its effective weapon damage is a whole number of at least 1.`,
      );
    }
    const armor = typeof entry['armor'] === 'string' ? content.armors.get(entry['armor']) : undefined;
    if (armor === undefined) {
      return reject('value_out_of_range', `${where}: its Armor must be one of the Game build.`);
    }
    const effectiveArmor = entry['effectiveArmor'] ?? armor.armor;
    if (!isWhole(effectiveArmor, 0, VALUE_MAX)) {
      return reject('value_out_of_range', `${where}: its effective armor is a whole number of at least 0.`);
    }
    // Combatants, Current health and exhaustion: its `health` and 0, unless others are supplied.
    const healthHundredths =
      entry['currentHealth'] === undefined ? attributes.health * 100 : hundredthsOf(entry['currentHealth']);
    if (healthHundredths === null || healthHundredths > attributes.health * 100) {
      return reject(
        'value_out_of_range',
        `${where}: its current health is from 0 to its health, with at most two digits after the decimal point.`,
      );
    }
    const exhaustionHundredths = entry['exhaustion'] === undefined ? 0 : hundredthsOf(entry['exhaustion']);
    if (exhaustionHundredths === null || exhaustionHundredths > VALUE_MAX) {
      return reject(
        'value_out_of_range',
        `${where}: its exhaustion is at least 0, with at most two digits after the decimal point.`,
      );
    }
    // Combatants, Explosives: how many of each Explosive it carries, and none of one that is not named.
    const carried =
      entry['explosives'] === undefined ? {} : carriedOfValue(entry['explosives'], content.explosives, 0);
    if (carried === null) {
      return reject(
        'value_out_of_range',
        `${where}: it carries a whole number from 0 to ${EXPLOSIVES_CARRIED_MAX} of each Explosive, each named by its identifier.`,
      );
    }
    // Combatants, Invincible: only where whoever starts the Tactical combat says so.
    const invincible = entry['invincible'];
    if (invincible !== undefined && typeof invincible !== 'boolean') {
      return malformed(`${where}: whether it is invincible is true or false.`);
    }
    combatants.push({
      ...(invincible === true ? { invincible } : {}),
      name: entry['name'],
      weapon: handling.weapon,
      handling,
      armor: armor.id,
      attributes,
      terror,
      healthHundredths,
      exhaustionHundredths,
      weaponDamage,
      effectiveArmor,
      explosives: carried,
    });
  }
  return combatants;
}

/** Starting areas: how many columns and rows a Starting location reaches from its Tile, before it reaches further. */
export const STARTING_LOCATION_REACH = 6;

/** Starting areas: a Starting location has at least this many Tiles for each Combatant of the side. */
export const STARTING_LOCATION_TILES_EACH = 4;

/**
 * Starting areas: the Starting location around a Tile of a Starting area, i.e. every Tile of that Starting area at
 * most 6 columns and at most 6 rows away from it, in the order of the Starting area. Where those are fewer than 4
 * Tiles for each Combatant of the side, it reaches further, by the least whole number of columns and rows at which
 * they are not, and no further than the whole Starting area.
 */
export function startingLocation(
  area: readonly TilePosition[],
  around: TilePosition,
  combatants: number,
): TilePosition[] {
  for (let reach = STARTING_LOCATION_REACH; ; reach += 1) {
    const location = area.filter(
      (tile) => Math.abs(tile.x - around.x) <= reach && Math.abs(tile.y - around.y) <= reach,
    );
    if (location.length >= combatants * STARTING_LOCATION_TILES_EACH || location.length === area.length) {
      return location;
    }
  }
}

/**
 * Placement, Start: the Tiles of a Starting area nearest to its middle, i.e. to the mean of the centres of its Tiles:
 * the nearest half of them, with every Tile as near as the farthest of that half, in the order of the Starting area.
 */
export function middleTiles(area: readonly TilePosition[]): TilePosition[] {
  const far = farFromMiddle(area);
  const sorted = area.map(far).sort((a, b) => a - b);
  const farthest = sorted[Math.ceil(area.length / 2) - 1] ?? 0;
  return area.filter((tile) => far(tile) <= farthest);
}

/**
 * Placement, Start: the seed draws where each side starts. First each side, the Agents' side before the Enemies'
 * side, comes to have one Starting location: the one around a Tile that is a random outcome whose possible values are
 * the Tiles of its Starting area nearest to its middle, each with the same Probability. Then the Combatants are put
 * down one after another, the Agents' side first and each side in its order. The Tile of each is a random outcome
 * whose possible values are the Tiles of the Starting location of its side that leave it wide room, i.e. those from
 * which every Combatant already put down stands more than 2 columns or more than 2 rows away, each with the same
 * Probability; when no Tile leaves it wide room, those that leave it room, i.e. those on which no Combatant stands and
 * around which none stands on any of the eight Tiles; and when none does, the Tiles on which no Combatant stands.
 * Each has the Facing nearest to the direction from the middle of the Starting location of its side to the middle of
 * that of the other side, its weapon lowered.
 *
 * TAI, Fire teams: the Combatants of a side belong to its Fire teams in turn, in the order of the side, the first of
 * them to the first Fire team, as Begin divides them.
 */
function combatantsAtStart(
  map: CombatMap,
  supplied: Readonly<Record<Side, readonly Supplied[]>>,
  build: TacticalBuild,
  seed: string,
  read: { readonly rules: TacticalRules; readonly ai: TacticalAiRules; readonly strain: TacticalStrainRules },
): TacticalCombatant[] {
  const combatants: TacticalCombatant[] = [];
  const layout = layoutOf(map, build.pieces);
  // The Starting locations and the Tiles are drawn from one source: the Tile of the Starting location of each side,
  // and then the Tiles in the order in which the Combatants are put down.
  const roll = seededRandom(seedRng(`${seed}#placement`), []);
  const startOf = (side: Side): readonly TilePosition[] => {
    const area = startingAreaTiles(layout, side);
    const middle = middleTiles(area);
    const around = must(
      middle[roll.uniform('tcombat.startingLocation', 0, middle.length - 1)],
      'a Tile of the Starting area',
    );
    return startingLocation(area, around, supplied[side].length);
  };
  const areas = { agents: startOf('agents'), enemies: startOf('enemies') };
  const taken: TilePosition[] = [];
  const free = (tile: TilePosition): boolean => !taken.some((other) => sameTile(other, tile));
  /** Whether every Combatant already put down stands more than `gap` columns or more than `gap` rows away. */
  const hasRoom = (tile: TilePosition, gap: number): boolean =>
    !taken.some((other) => Math.abs(other.x - tile.x) <= gap && Math.abs(other.y - tile.y) <= gap);
  for (const side of SIDES) {
    const own = areas[side];
    const other = areas[side === 'agents' ? 'enemies' : 'agents'];
    // The direction between the two middles, scaled by both counts so that it stays in whole numbers.
    const ownSum = sumOfTiles(own);
    const otherSum = sumOfTiles(other);
    const facing = facingNearest(
      otherSum.x * own.length - ownSum.x * other.length,
      otherSum.y * own.length - ownSum.y * other.length,
    );
    supplied[side].forEach((entry, index) => {
      const wideRoom = own.filter((tile) => hasRoom(tile, 2));
      const withRoom = wideRoom.length > 0 ? wideRoom : own.filter((tile) => hasRoom(tile, 1));
      const possible = withRoom.length > 0 ? withRoom : own.filter(free);
      const tile = must(
        possible[roll.uniform('tcombat.placement', 0, possible.length - 1)],
        'a Tile of the Starting area',
      );
      taken.push(tile);
      combatants.push({
        id: combatantId(side, index),
        side,
        ...entry,
        // Combatants: the current armor starts at the effective armor.
        currentArmor: entry.effectiveArmor,
        ...damageOutcomesOf(entry, build),
        condition: conditionOf({ ...entry, unconscious: false }, read),
        // Its Energy and its Morale are those `refreshed` gives it, once the rest of the state is there to read.
        energyHundredths: 0,
        suppressionHundredths: 0,
        moraleHundredths: 0,
        stunHundredths: 0,
        winded: false,
        ducking: false,
        unconscious: false,
        unnerved: null,
        overlookedBy: [],
        spotted: false,
        spottedBefore: false,
        contact: null,
        tile,
        facing,
        kneeling: false,
        lean: null,
        raised: false,
        action: null,
        settled: null,
        lastStep: null,
        left: null,
        order: null,
        stance: 'advance',
        stanceChoice: null,
        stanceGiven: null,
        task: 'advancing',
        taskTile: tile,
        fireTeam: fireTeamAt(index, supplied[side].length, read.ai.fireTeamSize),
        boundFrom: null,
        boundStarts: [],
        ai: { decided: 0, decideAt: null, reactAt: null },
      });
    });
  }
  return combatants;
}

/**
 * TCOMBAT, Tactical combat in the Session API: the state of a new Tactical combat at the start of Placement, or a
 * rejection of a Combat map that is not valid, of Combatants the rules for them do not allow, or of a seed that is not
 * permitted.
 */
export function startTacticalCombat(
  content: TacticalContent,
  setup: unknown,
): TacticalCombatState | Rejection {
  if (!isRecord(setup)) {
    return malformed('The setup must hold a Combat map, the Combatants of each side, and a seed.');
  }
  const map = combatMapOfValue(setup['map']);
  if (map === null) {
    return malformed('The setup must hold a Combat map with the properties of a CombatMap.');
  }
  const problems = combatMapProblems(map, content.pieces);
  if (problems.length > 0) {
    return reject(
      'invalid_combat_map',
      `The Combat map is not valid: ${problems.map((problem) => problem.message).join(' ')}`,
    );
  }
  const layout = layoutOf(map, content.pieces);
  const room = (side: Side): number => startingAreaTiles(layout, side).length;
  // Tactical combat in the Session API: the Weapon handlings and the TacticalCombatParameters that the setup gives
  // stand for this Tactical combat in place of those of the Game build. The state holds them, so that every rule of
  // it, and the Tactical combat played again, reads them.
  const values = shootingValuesOf(content, setup['weaponHandlings'], setup['parameters']);
  if (isRejected(values)) {
    return values;
  }
  const { handlings, rules } = values;
  // TAI, Tactical AI in the Session API: TacticalAiParameters that the setup gives stand for this Tactical combat in
  // place of those of the Game build.
  let ai = content.ai;
  if (setup['aiParameters'] !== undefined) {
    const read = tacticalAiParametersOfValue(setup['aiParameters']);
    if ('problem' in read) {
      return reject('value_not_permitted', `${read.problem}.`);
    }
    ai = tacticalAiRulesOf(read);
  }
  // TDETECT and TSTRAIN in the Session API: so do TacticalDetectionParameters and TacticalStrainParameters.
  let { detection, strain } = content;
  if (setup['detectionParameters'] !== undefined) {
    const read = tacticalDetectionParametersOfValue(setup['detectionParameters']);
    if ('problem' in read) {
      return reject('value_not_permitted', `${read.problem}.`);
    }
    detection = tacticalDetectionRulesOf(read);
  }
  if (setup['strainParameters'] !== undefined) {
    const read = tacticalStrainParametersOfValue(setup['strainParameters']);
    if ('problem' in read) {
      return reject('value_not_permitted', `${read.problem}.`);
    }
    strain = tacticalStrainRulesOf(read);
  }
  if (setup['trace'] !== undefined && typeof setup['trace'] !== 'boolean') {
    return malformed('Whether the Tactical combat keeps a Decision trace is true or false.');
  }
  const traced = setup['trace'] === true;
  if (setup['plainView'] !== undefined && typeof setup['plainView'] !== 'boolean') {
    return malformed('Whether the Tactical combat is in Plain view is true or false.');
  }
  // TAI, Tactical AI versions: the version of the Tactical AI of each side.
  const versions = setup['aiVersions'] ?? {};
  if (!isRecord(versions)) {
    return malformed('The setup names the version of the Tactical AI of a side by the side.');
  }
  const {
    agents: agentsVersion = USUAL_TACTICAL_AI_VERSION,
    enemies: enemiesVersion = USUAL_TACTICAL_AI_VERSION,
  } = versions;
  if (!isTacticalAiVersion(agentsVersion) || !isTacticalAiVersion(enemiesVersion)) {
    return malformed('The setup names a version of the Tactical AI that there is not.');
  }
  // TCOMBAT, Earlier rules: whether the Tactical combat goes by them.
  const earlierRules =
    setup['earlierRules'] ?? (agentsVersion !== 'planning' && enemiesVersion !== 'planning');
  if (typeof earlierRules !== 'boolean') {
    return malformed('Whether the Tactical combat goes by the Earlier rules is true or false.');
  }
  if (earlierRules) {
    strain = strainByEarlierRules(strain);
  }
  const { explosives } = content;
  const agents = suppliedOf(setup['agents'], 'agents', room('agents'), handlings, content);
  if (!Array.isArray(agents)) {
    return agents;
  }
  const enemies = suppliedOf(setup['enemies'], 'enemies', room('enemies'), handlings, content);
  if (!Array.isArray(enemies)) {
    return enemies;
  }
  const seed = setup['seed'];
  if (!isPermittedSeed(seed)) {
    return reject('seed_not_permitted', 'The seed must be a permitted Campaign seed.');
  }
  const combatants = combatantsAtStart(map, { agents, enemies }, content, seed, { rules, ai, strain });
  if (!weighedExactly(rules, ai, combatants)) {
    return reject(
      'value_out_of_range',
      'The Combatants are too many or their Weapons too strong for a Tile score to be worked out exactly.',
    );
  }
  const sim = simOf(
    {
      format: TACTICAL_COMBAT_FORMAT,
      map,
      rules,
      ai,
      detection,
      strain,
      plainView: setup['plainView'] === true,
      seed,
      stage: 'placement',
      time: 0,
      openDoors: [],
      explosives,
      broken: [],
      burning: [],
      underWay: [],
      combatants,
      begun: null,
      aiOn: { agents: true, enemies: true },
      earlierRules,
      aiVersions: { agents: agentsVersion, enemies: enemiesVersion },
      tacticians: { agents: NO_TACTICIAN, enemies: NO_TACTICIAN },
      lastDecision: { agents: null, enemies: null },
      retreating: false,
      aiMayRetreat: true,
      startRating: 0,
      shots: 0,
      inputs: [],
      outcome: null,
      log: [],
      trace: traced ? [] : null,
      traceDue: traced ? {} : null,
    },
    content,
  );
  // TSTRAIN, Energy and Morale: a Combatant starts with all it can have of either.
  for (const unit of sim.units) {
    refreshed(sim, unit);
  }
  return stateOf(sim);
}

/**
 * Placement, Place: any Tile of the Starting area of its side on which no other Combatant stands, with any Facing,
 * Kneeling or not, and with no Lean or a Lean that a Lean out on that Tile would give it.
 */
function place(
  state: TacticalCombatState,
  input: Record<string, unknown>,
  build: TacticalBuild,
): TacticalCombatState | Rejection {
  const combatant = state.combatants.find((item) => item.id === input['combatant']);
  if (combatant === undefined) {
    return reject('unknown_combatant', NO_SUCH_COMBATANT);
  }
  const tile = tileOf(input['tile'], state.map);
  const facing = input['facing'];
  const kneeling = input['kneeling'] ?? false;
  const lean = input['lean'] ?? null;
  if (tile === null || !isFacing(facing) || typeof kneeling !== 'boolean' || !isLean(lean)) {
    return malformed(
      'A Combatant is placed on a Tile of the Combat map, with a Facing, Kneeling or not, and with a Lean or none.',
    );
  }
  if (startingAreaAt(layoutOf(state.map, build.pieces), tile) !== combatant.side) {
    return reject(
      'outside_starting_area',
      `${combatant.name} is placed on a Tile of the Starting area of the ${SIDE_NAMES[combatant.side]}.`,
    );
  }
  if (state.combatants.some((other) => other.id !== combatant.id && sameTile(other.tile, tile))) {
    return reject('tile_taken', 'Another Combatant stands on that Tile.');
  }
  // Kneeling and Lean: the Lean is one that the one rule of a Lean out allows on that Tile.
  if (lean !== null) {
    const ground = groundOf(
      state.map,
      state.openDoors,
      groundRulesOf(state.rules, state.combatants),
      state.broken,
      build.pieces,
    );
    if (!leanOutAllowed(ground, tileIndex(ground, tile), lean)) {
      return reject('lean_out_not_allowed', `A Lean out toward ${lean} is not allowed on that Tile.`);
    }
  }
  return {
    ...state,
    combatants: state.combatants.map((other) =>
      other.id === combatant.id ? { ...other, tile, facing, kneeling, lean, taskTile: tile } : other,
    ),
  };
}

/**
 * Placement, Begin: ends Placement and starts the fight at the time 0. Every Combatant then has its weapon lowered
 * and no Tactical order, and is Kneeling and has the Lean as it was placed,
 * and has the Stance and the Task that are its own at Begin, a decision falls due for each at once, and the Agents'
 * side has the Combat rating it starts with. A Tactical combat in which a side has no Combatant Able to fight ends at
 * once, as a Combat does at its start.
 */
function begin(state: TacticalCombatState, build: TacticalBuild): TacticalCombatState {
  const sim = simOf({ ...state, stage: 'fight', begun: state.combatants }, build);
  sim.startRating = ratingOf(sim, 'agents');
  // TAI, Fire teams: at Begin the Tactician divides each side into its Fire teams.
  for (const side of SIDES) {
    const own = sim.units.filter((unit) => unit.c.side === side);
    if (makesPlans(sim, side)) {
      divideByPlace(own, sim.ai.planTeamSize);
      continue;
    }
    own.forEach((unit, place) => {
      unit.c.fireTeam = fireTeamAt(place, own.length, sim.ai.fireTeamSize);
    });
  }
  // TDETECT, Plain view: nothing is hidden in it from Begin on. Otherwise no side has a Contact yet.
  for (const unit of sim.units) {
    if (unit.able) {
      showInPlainView(sim, unit);
    }
  }
  for (const unit of sim.units) {
    unit.c.stance = stanceOf(sim, unit);
    unit.c.task = taskOf(sim, unit);
    unit.c.ai = { decided: 0, decideAt: 0, reactAt: null };
    if (sim.traceDue !== null) {
      sim.traceDue[unit.c.id] = 'begin';
    }
  }
  sim.log.push({ time: 0, kind: 'input', input: { kind: 'begin' } });
  checkEnd(sim);
  // TAI, Tactician of a side: it acts at Begin.
  command(sim);
  return stateOf(sim);
}

/** The Combatant a Tactical input names, when it is Able to fight, or why the input is not allowed. */
function actorOf(sim: Sim, id: unknown): Unit | Rejection {
  const unit = typeof id === 'string' ? sim.byId.get(id) : undefined;
  if (unit === undefined) {
    return reject('unknown_combatant', NO_SUCH_COMBATANT);
  }
  // Combatants out of the fight: a Combatant that is not Able to fight has no Tactical order.
  return unit.able ? unit : reject('not_able_to_fight', `${unit.c.name} is not Able to fight.`);
}

const isRejected = (value: object): value is Rejection => 'rejected' in value;

/**
 * TCOMBAT, Contacts, What a side acts on: the target that a Shoot or a Strike of a Combatant names, or why it may name
 * none: it is a Combatant of the other side of which the side of the one that is to carry it out has a Contact.
 */
function targetOf(sim: Sim, unit: Unit, id: string): Unit | Rejection {
  const target = sim.byId.get(id);
  if (target === undefined) {
    return reject('unknown_combatant', NO_SUCH_COMBATANT);
  }
  const { side } = unit.c;
  if (target.c.side === side) {
    return reject('not_of_the_other_side', `${unit.c.name} fights the Combatants of the other side.`);
  }
  const known = pictureOf(sim, side).byId.get(id);
  if (known !== undefined && known.able) {
    return known;
  }
  return target.able
    ? reject('no_contact', `The ${SIDE_NAMES[side]} has no Contact of ${target.c.name}.`)
    : reject('target_not_able_to_fight', `${target.c.name} is not Able to fight.`);
}

/**
 * TCOMBAT, Tactical inputs, and TAI, Combatants the Tactical AI decides for: a Tactical input made in the fight: Order,
 * Start retreat, Cancel retreat, Set Stance, and Set Tactical AI. Returns the Tactical input as the rules read it, or
 * why they do not allow it.
 */
function applyToFight(sim: Sim, input: Record<string, unknown>): TacticalInput | Rejection {
  const time = sim.time;
  switch (input['kind']) {
    case 'order': {
      const unit = actorOf(sim, input['combatant']);
      if (isRejected(unit)) {
        return unit;
      }
      if (unit.c.unnerved !== null) {
        return reject('unnerved', `${unit.c.name} is Unnerved and takes no Tactical order.`);
      }
      // Order: takes from the Combatant the Tactical order it has, so a decision falls due for it at once.
      if (input['order'] === null) {
        if (unit.c.order === null) {
          return reject('no_tactical_order', `${unit.c.name} has no Tactical order.`);
        }
        unit.c.order = null;
        decideBy(sim, unit, time, 'orderTaken');
        breakOff(unit);
        return { kind: 'order', combatant: unit.c.id, order: null };
      }
      const order = orderRequestOf(input['order'], sim.from.map);
      if (order === null) {
        return malformed(
          'A Tactical order is a Go to with a Tile and a Step type, a Shoot with a target and a Shot type, a Strike with a target, a Face with a Facing, whether to be Kneeling, and a Lean or none, or a Use explosive with an Explosive and a Tile.',
        );
      }
      // The ground as it stands: a Tile whose Tile object fell holds none.
      if (order.kind === 'goTo' && sim.ground.open[tileIndex(sim.ground, order.tile)] !== 1) {
        return reject('tile_not_open', 'A Combatant goes to a Tile that holds no Tile object.');
      }
      if (order.kind === 'bomb') {
        const explosive = sim.explosives.get(order.explosive);
        if (explosive === undefined) {
          return reject('unknown_explosive', 'The Tactical combat has no such Explosive.');
        }
        // Use explosive: it names an Explosive the Combatant carries. What else its Release asks is read when the Release
        // would start, and the Use explosive fails where that does not hold.
        if ((unit.c.explosives[explosive.id] ?? 0) < 1) {
          return reject('explosive_not_carried', `${unit.c.name} carries no ${explosive.name}.`);
        }
      }
      if (order.kind === 'shoot' || order.kind === 'strike') {
        const target = targetOf(sim, unit, order.target);
        if (isRejected(target)) {
          return target;
        }
      }
      if (order.kind === 'shoot' && !unit.c.handling.shotTypes.includes(order.shotType)) {
        return reject(
          'shot_type_not_offered',
          `The Weapon handling of ${unit.c.name} offers no ${SHOT_TYPE_NAMES[order.shotType]}.`,
        );
      }
      giveOrder(sim, unit, order, 'input');
      // TAI, Bounding overwatch, Move of the Bound: a Bounding Combatant has made its move of the Bound once an Order input gives it a Tactical order.
      unit.c.boundFrom = null;
      return { kind: 'order', combatant: unit.c.id, order };
    }
    case 'setStance': {
      const stance = input['stance'];
      if (stance !== null && !isStance(stance)) {
        return malformed(
          'A Stance is Advance, Flank, Hold position, or Fall back, or null to leave it to the Tactical AI.',
        );
      }
      const tile = input['tile'] === undefined ? null : tileOf(input['tile'], sim.from.map);
      const { flank = null } = input;
      if (
        (input['tile'] !== undefined && (tile === null || stance === null || stance === 'flank')) ||
        (flank !== null && (stance !== 'flank' || !isFlankSide(flank)))
      ) {
        return malformed(
          'Advance, Hold position, and Fall back may name a Tile of the Combat map, and Flank the left or the right.',
        );
      }
      let units: readonly Unit[];
      let named:
        | { readonly combatant: string }
        | { readonly combatants: readonly string[] }
        | { readonly side: Side };
      if (isSide(input['side']) && input['combatant'] === undefined) {
        const side = input['side'];
        units = sim.units.filter((unit) => unit.c.side === side);
        named = { side };
      } else if (Array.isArray(input['combatants']) && input['combatant'] === undefined) {
        const several: Unit[] = [];
        for (const id of new Set<unknown>(input['combatants'])) {
          const unit = actorOf(sim, id);
          if (isRejected(unit)) {
            return unit;
          }
          several.push(unit);
        }
        units = several;
        named = { combatants: units.map((unit) => unit.c.id) };
      } else {
        const unit = actorOf(sim, input['combatant']);
        if (isRejected(unit)) {
          return unit;
        }
        units = [unit];
        named = { combatant: unit.c.id };
      }
      for (const unit of units) {
        unit.c.stanceChoice = stance;
        unit.c.stanceGiven = stance === null ? null : { from: unit.c.tile, tile, flank };
      }
      updateTasks(sim, true);
      takeJobs(sim, units);
      return {
        kind: 'setStance',
        ...named,
        stance,
        ...(tile === null ? {} : { tile }),
        ...(flank === null ? {} : { flank }),
      };
    }
    case 'setTacticalAi': {
      const { side, on } = input;
      if (!isSide(side) || typeof on !== 'boolean') {
        return malformed('The Tactical AI is turned on or off for a side.');
      }
      if (sim.aiOn[side] === on) {
        return reject(
          'already_set',
          `The Tactical AI of the ${SIDE_NAMES[side]} is ${on ? 'on' : 'off'} already.`,
        );
      }
      sim.aiOn[side] = on;
      // TAI, Search: the search of a side ends when its Tactical AI is turned off.
      if (!on) {
        endSearch(sim, side);
      }
      for (const unit of sim.units) {
        if (unit.c.side !== side || !unit.able) {
          continue;
        }
        if (on) {
          // Decisions: a decision falls due at once when the Tactical AI of its side is turned on.
          decideBy(sim, unit, time, 'aiOn');
        } else if (unit.c.order !== null && unit.c.order.by === 'ai') {
          // Turning it off takes from each Combatant of the side the Tactical order that the Tactical AI gave it.
          unit.c.order = null;
          breakOff(unit);
        }
      }
      return { kind: 'setTacticalAi', side, on };
    }
    case 'startRetreat':
      if (sim.retreating) {
        return reject('already_retreating', `The ${SIDE_NAMES.agents} is retreating already.`);
      }
      sim.retreating = true;
      updateTasks(sim);
      return { kind: 'startRetreat' };
    case 'cancelRetreat':
      if (!sim.retreating) {
        return reject('not_retreating', `The ${SIDE_NAMES.agents} is not retreating.`);
      }
      sim.retreating = false;
      // Retreat of the Agents' side: after a Cancel retreat input the Tactical AI starts no retreat.
      sim.aiMayRetreat = false;
      updateTasks(sim);
      return { kind: 'cancelRetreat' };
    case 'place':
    case 'begin':
      return reject('placement_ended', 'Placement has ended.');
    default:
      return malformed('There is no such Tactical input.');
  }
}

/** Applies a Tactical input to a state that `tacticalCombatStateOf` passed. */
function applied(
  state: TacticalCombatState,
  input: unknown,
  build: TacticalBuild,
): TacticalCombatState | Rejection {
  if (!isRecord(input)) {
    return malformed('A Tactical input is an object with its kind.');
  }
  // End of a Tactical combat: after its end a Tactical combat takes no Tactical input.
  if (state.stage === 'ended') {
    return reject('tactical_combat_ended', 'The Tactical combat has ended, so it takes no Tactical input.');
  }
  if (state.stage === 'placement') {
    switch (input['kind']) {
      case 'place':
        return place(state, input, build);
      case 'begin':
        return begin(state, build);
      case 'order':
      case 'setStance':
      case 'setTacticalAi':
      case 'startRetreat':
      case 'cancelRetreat':
        return reject('placement_not_ended', 'This Tactical input is made only in the fight.');
      default:
        return malformed('There is no such Tactical input.');
    }
  }
  const sim = simOf(state, build);
  const read = applyToFight(sim, input);
  if (isRejected(read)) {
    return read;
  }
  // Tactical log: every Tactical input is kept with its time, so that the Tactical combat is played again.
  sim.inputs.push({ time: sim.time, input: read });
  sim.log.push({ time: sim.time, kind: 'input', input: read });
  // TAI, Tactician of a side: it acts after every Tactical input made in the fight.
  command(sim);
  return stateOf(sim);
}

/**
 * TCOMBAT, Tactical combat in the Session API: the state that a Tactical input leaves, or a rejection that says why
 * the rules do not allow it. A rejected Tactical input changes nothing. It is made between two Ticks.
 */
export function applyTacticalInput(
  build: TacticalBuild,
  stateValue: unknown,
  input: unknown,
): TacticalCombatState | Rejection {
  const state = tacticalCombatStateOf(stateValue, build);
  return state === null ? malformed(NOT_A_STATE) : applied(state, input, build);
}

/** The most Ticks one call takes a Tactical combat on by. */
export const ADVANCE_MAX_TICKS = 1_000_000;

/**
 * TCOMBAT, Tactical combat in the Session API: the state after a number of Ticks, or at the end of the Tactical combat
 * when it ends first. `randomOf` gives the source of the random outcomes of a shot, which in play derive from the
 * seed of the state. `each`, where given, is handed the state after each Tick, as it stands only for the call: the
 * Ticks still to come change its Combatants and its lists, so whoever keeps one keeps a copy of what it reads.
 */
export function advanceTacticalCombat(
  build: TacticalBuild,
  stateValue: unknown,
  ticks: unknown,
  randomOf: ShotRandom = seededShotRandom,
  each?: (state: TacticalCombatState) => void,
): TacticalCombatState | Rejection {
  const checked = probing.on ? probeStart('state.check') : 0;
  const state = tacticalCombatStateOf(stateValue, build);
  if (probing.on) {
    probeEnd('state.check', checked);
  }
  if (state === null) {
    return malformed(NOT_A_STATE);
  }
  if (!isWhole(ticks, 0, ADVANCE_MAX_TICKS)) {
    return malformed(`A Tactical combat goes on by a whole number of Ticks from 0 to ${ADVANCE_MAX_TICKS}.`);
  }
  if (state.stage === 'placement') {
    return reject('placement_not_ended', 'The time of a Tactical combat starts at Begin.');
  }
  if (state.stage === 'ended' || ticks === 0) {
    return state;
  }
  const read = probing.on ? probeStart('state.read') : 0;
  const sim = takeUp(state, build);
  if (probing.on) {
    probeEnd('state.read', read);
  }
  if (each === undefined) {
    advance(sim, ticks, randomOf);
  } else {
    for (let count = 0; count < ticks && sim.stage === 'fight'; count += 1) {
      advance(sim, 1, randomOf);
      each(stateOf(sim));
    }
  }
  const written = probing.on ? probeStart('state.write') : 0;
  const next = handOut(sim, state);
  if (probing.on) {
    probeEnd('state.write', written);
  }
  return next;
}

/**
 * TCOMBAT, Tactical log, Played again: the state the Tactical combat had at a time, which follows from the Combatants
 * as Begin found them, the seed, and each Tactical input with its time. It is the state after every Tactical input
 * made at that time, so the state at the time of the state is the state itself.
 */
export function tacticalStateAt(
  build: TacticalBuild,
  stateValue: unknown,
  time: unknown,
): TacticalCombatState | Rejection {
  const state = tacticalCombatStateOf(stateValue, build);
  if (state === null) {
    return malformed(NOT_A_STATE);
  }
  if (state.begun === null) {
    return reject('placement_not_ended', 'The time of a Tactical combat starts at Begin.');
  }
  if (!isTime(time, 0, state.time)) {
    return reject(
      'value_out_of_range',
      'The time must be a whole number of Ticks from 0 to the time of the state.',
    );
  }
  let at = begin(
    {
      ...state,
      stage: 'placement',
      time: 0,
      openDoors: [],
      broken: [],
      burning: [],
      underWay: [],
      combatants: state.begun,
      begun: null,
      aiOn: { agents: true, enemies: true },
      tacticians: { agents: NO_TACTICIAN, enemies: NO_TACTICIAN },
      lastDecision: { agents: null, enemies: null },
      retreating: false,
      aiMayRetreat: true,
      startRating: 0,
      shots: 0,
      inputs: [],
      outcome: null,
      log: [],
      trace: state.trace === null ? null : [],
      traceDue: state.trace === null ? null : {},
    },
    build,
  );
  for (const record of state.inputs) {
    if (record.time > time) {
      break;
    }
    const sim = simOf(at, build);
    advance(sim, (record.time - at.time) / TICK, seededShotRandom);
    const next = applied(stateOf(sim), record.input, build);
    if (isRejected(next)) {
      return reject(
        'tactical_combat_not_replayed',
        'The state holds a Tactical input that the rules do not allow at its time.',
      );
    }
    at = next;
  }
  const sim = simOf(at, build);
  advance(sim, (time - at.time) / TICK, seededShotRandom);
  return stateOf(sim);
}

/** The Combatant an operation asks about, or why it names none. */
function combatantOf(sim: Sim, id: unknown): Unit | Rejection {
  const unit = typeof id === 'string' ? sim.byId.get(id) : undefined;
  return unit ?? reject('unknown_combatant', NO_SUCH_COMBATANT);
}

/**
 * TAI, Tactical AI in the Session API: for a Combatant Able to fight in the fight, its Caution, each of its Candidate
 * Tiles with its Tile score and each term, and the Tile that a decision made on that state would have the Combatant
 * keep or take, worked out by what the Tactical AI decides with.
 */
export function tileScores(
  build: TacticalBuild,
  stateValue: unknown,
  id: unknown,
  whole: unknown = false,
): TileScores | Rejection {
  const state = tacticalCombatStateOf(stateValue, build);
  if (state === null) {
    return malformed(NOT_A_STATE);
  }
  if (state.stage !== 'fight') {
    return reject('not_in_the_fight', 'A Combatant has Tile scores in the fight only.');
  }
  const sim = simOf(state, build);
  const unit = actorOf(sim, id);
  return isRejected(unit) ? unit : tileScoresOf(sim, unit, whole === true);
}

/**
 * TAI, Tactical AI in the Session API: what the Tactician of each side reads, by what that side knows: its Fire teams,
 * the Tile toward which its way left leads, its Search Tile, the least and the mean distance to the opponents, and what
 * its Bound waits for. Outside the fight no Tactician reads anything.
 */
export function tacticians(
  build: TacticalBuild,
  stateValue: unknown,
): readonly TacticianOutlook[] | Rejection {
  const state = tacticalCombatStateOf(stateValue, build);
  if (state === null) {
    return malformed(NOT_A_STATE);
  }
  if (state.stage !== 'fight' && state.stage !== 'ended') {
    return reject('not_in_the_fight', 'A Tactician reads the fight only.');
  }
  return tacticiansOf(simOf(state, build));
}

/**
 * TAI, Tactical AI in the Session API: the Exposure of each Combatant Able to fight on the Tile it stands on. Outside
 * the fight no Combatant has one.
 */
export function exposures(
  build: TacticalBuild,
  stateValue: unknown,
): readonly CombatantExposure[] | Rejection {
  const state = tacticalCombatStateOf(stateValue, build);
  if (state === null) {
    return malformed(NOT_A_STATE);
  }
  return state.stage === 'fight' ? exposuresOf(simOf(state, build)) : [];
}

/**
 * TSTRAIN, Tactical Strain in the Session API: for each Combatant, what follows from the rules of what a fight does to
 * it and the state does not hold.
 */
export function tacticalStrain(
  build: TacticalBuild,
  stateValue: unknown,
): readonly TacticalStrain[] | Rejection {
  const state = tacticalCombatStateOf(stateValue, build);
  if (state === null) {
    return malformed(NOT_A_STATE);
  }
  const sim = simOf(state, build);
  return sim.units.map((unit) => strainOf(sim, unit));
}

/**
 * TCOMBAT, Tactical combat in the Session API: the Path of the least time that a Go to of the Combatant to `tile`
 * with the Step type would start along, with its time, or null when none leads there, as the Combatants its side knows
 * of stand. A Combatant that is not Able to fight has none.
 */
export function tacticalPath(
  build: TacticalBuild,
  stateValue: unknown,
  id: unknown,
  tileValue: unknown,
  stepType: unknown,
): TacticalPath | null | Rejection {
  const state = tacticalCombatStateOf(stateValue, build);
  if (state === null) {
    return malformed(NOT_A_STATE);
  }
  const sim = simOf(state, build);
  const unit = combatantOf(sim, id);
  if (isRejected(unit)) {
    return unit;
  }
  const tile = tileOf(tileValue, state.map);
  if (tile === null) {
    return malformed('A Path is asked for a Tile of the Combat map.');
  }
  if (!isStepType(stepType)) {
    return malformed('A Path is asked for a Step type.');
  }
  if (!unit.able || sim.ground.open[tileIndex(sim.ground, tile)] !== 1) {
    return null;
  }
  const known = pictureOf(sim, unit.c.side);
  const { closed } = tilesInUse(known, unit);
  const path = pathOfGoTo(known, unit, tileIndex(sim.ground, tile), stepType, closed);
  return path === null
    ? null
    : { tiles: path.tiles.map((index) => tileAt(sim.ground, index)), time: path.time };
}

/**
 * How a Combatant would hold its body on a Tile: as it does on the Tile it stands on, and elsewhere with its Lean only
 * where the rules allow a Lean out from that Tile toward it.
 */
function postureOn(sim: Sim, unit: Unit, tile: number): Posture {
  const lean = unit.c.lean;
  return {
    kneeling: unit.c.kneeling,
    lean: lean !== null && (tile === unit.at || leanOutAllowed(sim.ground, tile, lean)) ? lean : null,
    ducking: isDucking(unit.c),
    figure: figureOfUnit(unit),
  };
}

/** The bodies of the Combatants Able to fight other than two of them, which stop a line between those two. */
const bodiesBut = (sim: Sim, one: Unit, other: Unit): Body[] =>
  sim.units
    .filter((unit) => unit.able && !unit.standIn && unit !== one && unit !== other)
    .map((unit) => struckBodyOf(sim, unit));

/**
 * TCOMBAT, Tactical combat in the Session API: each shot the Combatant would have from `tile`, with both Combatants as
 * they are but the shooter on `tile`: for each Combatant of the other side of which its side has a Contact and to which
 * it would have a Line of fire, in the order of that side, and each Shot type its Weapon handling offers, in the order
 * of the Shot types. The Spreads are those of an Aim that starts in this Tick at a target that makes no Step, with the
 * weapon settled as it is where `tile` is the Tile of the Combatant, and settled on no target with an Unsteadiness of 1
 * elsewhere. A Combatant that is not Able to fight has none. It draws no random outcome.
 */
export function tacticalShots(
  build: TacticalBuild,
  stateValue: unknown,
  id: unknown,
  tileValue: unknown,
): readonly TacticalShotOption[] | Rejection {
  const state = tacticalCombatStateOf(stateValue, build);
  if (state === null) {
    return malformed(NOT_A_STATE);
  }
  const real = simOf(state, build);
  const shooter = combatantOf(real, id);
  if (isRejected(shooter)) {
    return shooter;
  }
  const tile = tileOf(tileValue, state.map);
  if (tile === null) {
    return malformed('Shots are asked for a Tile of the Combat map.');
  }
  if (!shooter.able) {
    return [];
  }
  const c = shooter.c;
  const sim = pictureOf(real, c.side);
  const from = tileIndex(sim.ground, tile);
  const here = from === shooter.at;
  const posture = postureOn(sim, shooter, from);
  const shots: TacticalShotOption[] = [];
  for (const target of sim.units) {
    if (
      target.c.side === c.side ||
      !target.able ||
      target.standIn ||
      target.at === from ||
      !inSightRange(shooter, tile, target.c.tile)
    ) {
      continue;
    }
    const facing = facingNearest(target.c.tile.x - tile.x, target.c.tile.y - tile.y);
    const seen = seenOf(
      sim,
      weaponOn(sim.ground, tile, posture, facing),
      target,
      bodiesBut(sim, shooter, target),
    );
    if (!seen.visible) {
      continue;
    }
    const unseenAttacker = !inFrontOf(sim, target, tile);
    const step = c.action !== null && c.action.kind === 'step' ? c.action : null;
    const conditions: AimConditions = {
      accuracy: shooter.factors.shootingAccuracy,
      kneeling: posture.kneeling,
      settled: here && c.settled !== null && c.settled.target === target.c.id ? c.settled.spread : null,
      lastStep: !here
        ? null
        : step !== null
          ? { stepType: step.stepType, since: 0 }
          : c.lastStep === null
            ? null
            : { stepType: c.lastStep.stepType, since: sim.time - c.lastStep.at },
      spreadFactor: spreadFactor(sim, shooter),
      unseenAttacker,
      unspotted: !isSpotted(sim, target),
    };
    for (const shotType of c.handling.shotTypes) {
      shots.push({
        target: target.c.id,
        shotType,
        aimTime: aimTime(sim.rules, c.handling, shotType),
        fires: fireSpreads(sim.rules, c.handling, shotType, conditions).map((spread) => ({
          spread,
          hitChance: hitChanceOf(seen, spread),
        })),
        distance: tileDistance(tile, target.c.tile),
        unseenAttacker,
        leastDamage: c.leastDamage,
        greatestDamage: c.greatestDamage,
      });
    }
  }
  return shots;
}

/**
 * TCOMBAT, Tactical combat in the Session API: what would hold for the Combatant on `tile`, with its body as it is:
 * for each of the four sides of the Tile, the greater of the top of the Edge piece on its Edge and the top of the Tile
 * object on the Tile beyond it, and whether the rules allow a Lean out across it; and each Combatant of the other
 * side that is Able to fight and would have a Line of fire to it, in the order of that side, with the share of its
 * body that one would see and whether the Tile lies in front of that one.
 */
export function tacticalOutlook(
  build: TacticalBuild,
  stateValue: unknown,
  id: unknown,
  tileValue: unknown,
): TacticalOutlook | Rejection {
  const state = tacticalCombatStateOf(stateValue, build);
  if (state === null) {
    return malformed(NOT_A_STATE);
  }
  const tile = tileOf(tileValue, state.map);
  if (tile === null) {
    return malformed('An outlook is asked for a Combatant and a Tile of the Combat map.');
  }
  const sim = simOf(state, build);
  const unit = combatantOf(sim, id);
  if (isRejected(unit)) {
    return unit;
  }
  const at = tileIndex(sim.ground, tile);
  const sideOf = (direction: Direction): TacticalOutlookSide => {
    const toward = directionStep(direction);
    return {
      top: topOfSide(sim.ground.fire, tile.x, tile.y, toward.x, toward.y),
      leanOut: leanOutAllowed(sim.ground, at, direction),
    };
  };
  const body = bodyOn(sim.ground, tile, postureOn(sim, unit, at), unit.c.facing);
  const sighted: TacticalSighting[] = [];
  for (const other of sim.units) {
    if (
      other.c.side === unit.c.side ||
      !other.able ||
      other.at === at ||
      !inSightRange(other, other.c.tile, tile)
    ) {
      continue;
    }
    const seen = sightOf(sim.ground.fire, weaponOfUnit(sim, other, tile), body, bodiesBut(sim, unit, other));
    if (seen.visible) {
      sighted.push({
        combatant: other.c.id,
        share: seen.share,
        inFrontOfIt: inFrontOf(sim, other, tile),
      });
    }
  }
  return {
    sides: { north: sideOf('north'), east: sideOf('east'), south: sideOf('south'), west: sideOf('west') },
    sighted,
  };
}

/** What the rules hold of the body and the weapon of one Combatant, for whoever draws it. */
export interface TacticalBody {
  readonly combatant: string;
  /** TCOMBAT, Bodies, Kneeling up: whether it kneels up, or would while Kneeling on its Tile; never while Ducking. */
  readonly kneelsUp: boolean;
  /** TCOMBAT, Held back: whether it lies low, so that a shot meets less of it than whoever aims at it sees. */
  readonly low: boolean;
  /** TCOMBAT, Bodies, Height: how high its body is, in Voxels: 27 standing, 17 Kneeling, 20 kneeling up, 11 lying low. */
  readonly height: number;
  /** TCOMBAT, Unsteadiness: its Unsteadiness at the time of the state. */
  readonly unsteadiness: number;
  /**
   * TCOMBAT, What a shot hits, Aim point: the Aim point, in Voxels, of a shot with the Spread of `spread` at the
   * Combatant it aims at, as `aimTargetOf` gives it, i.e. from the start of an Aim to the end of the Recover after it;
   * null at every other time, and where it sees nothing of that Combatant.
   */
  readonly aimPoint: VoxelPoint | null;
  /**
   * TCOMBAT, Spread, Spread of a shot: the Spread, in degrees, that a Fire at the Combatant it aims at would give a shot
   * in the Tick that starts at the time of the state; null wherever `aimPoint` is null.
   */
  readonly spread: number | null;
  /**
   * TCOMBAT, Tactical combat in the Session API: during an Aim the Spreads of a shot, in degrees, between which `spread`
   * narrows: that in the Tick in which the Aim started, or null where the state does not hold it, and that of its first
   * Fire, were the target to make no Step and nothing else to change until then; null outside an Aim and wherever
   * `aimPoint` is null.
   */
  readonly aim: { readonly startSpread: number | null; readonly fireSpread: number } | null;
}

/**
 * What the rules hold of the body and the weapon of each Combatant, in their order: whether it kneels up, or would
 * while Kneeling on its Tile, whether it lies low, how high its body is, its Unsteadiness, and, from the start of an
 * Aim to the end of the Recover after it, the Spread that a Fire would give a shot in this Tick and the Aim point of
 * such a shot, at its target as its side knows it, and during the Aim those of its start and of its first Fire. It
 * draws no random outcome.
 */
export function tacticalBodies(
  build: TacticalBuild,
  stateValue: unknown,
): readonly TacticalBody[] | Rejection {
  const state = tacticalCombatStateOf(stateValue, build);
  if (state === null) {
    return malformed(NOT_A_STATE);
  }
  const sim = simOf(state, build);
  return sim.units.map((unit): TacticalBody => {
    const { c } = unit;
    const known = pictureOf(sim, c.side);
    const aimedAt = aimTargetOf(c);
    const target = aimedAt === null ? undefined : known.byId.get(aimedAt);
    const kneelsUp = !isDucking(c) && kneelsUpAt(sim.ground, c.tile);
    const low = liesLow(sim, unit);
    const stance = low ? 'low' : stanceOfBody(c.kneeling, kneelsUp);
    const seen = target === undefined || !unit.able || !target.able ? null : lineOfFire(known, unit, target);
    const sighted = seen === null || !seen.visible || target === undefined ? null : target;
    const found = sighted === null ? undefined : { facing: sighted.c.facing, action: sighted.c.action };
    const spread = sighted === null ? null : fireSpreadOf(known, unit, sighted, found);
    return {
      combatant: c.id,
      kneelsUp,
      low,
      height: bodyShape(stance, c.facing, null, figureOfUnit(unit)).top,
      unsteadiness: unsteadinessAt(sim, unit, sim.time),
      aimPoint: seen === null || spread === null ? null : aimPointOf(seen, spread),
      spread,
      aim:
        sighted === null || c.action?.kind !== 'aim'
          ? null
          : {
              startSpread: c.action.startSpread,
              fireSpread: firstFireSpreadOf(known, unit, sighted, found, c.action.ends),
            },
    };
  });
}

/**
 * TCOMBAT, Tactical combat in the Session API: one Tile in sight of a Combatant asked about, with how many of them
 * have it in sight, and how likely one of them is to notice somebody there.
 */
export interface SightTile {
  readonly tile: TilePosition;
  /** How many of the Combatants asked about have the Tile in sight, at least 1. */
  readonly count: number;
  /**
   * The greatest Detection chance, in percent, that one of those has for a Combatant with a `stealth` of 100 that makes
   * a Standard step onto the Tile, in the open.
   */
  readonly chance: number;
}

/** Whose Line of sight is asked for: that of one Combatant, or that of every Combatant of a side. */
export type SightTilesOf = { readonly combatant: string } | { readonly side: Side };

/**
 * TCOMBAT, Tactical combat in the Session API: a Combatant of the other side that the Combatant asked about has in
 * sight or that has it in sight.
 */
export interface SightLine {
  readonly combatant: string;
  /** Whether the Combatant asked about has this one in sight. */
  readonly hasInSight: boolean;
  /** Whether this one has the Combatant asked about in sight. */
  readonly inSightOf: boolean;
}

/**
 * TCOMBAT, Tactical combat in the Session API: the Line of sight of one Combatant or of a side: every Tile in sight of
 * the Combatant, or of at least one Combatant Able to fight of the side, each with how many of them have it in sight
 * and the greatest Detection chance of one of them there, row by row from the north and each row from the west. A
 * Combatant that is not Able to fight has none in sight.
 */
export function sightTiles(
  build: TacticalBuild,
  stateValue: unknown,
  who: unknown,
): readonly SightTile[] | Rejection {
  const state = tacticalCombatStateOf(stateValue, build);
  if (state === null) {
    return malformed(NOT_A_STATE);
  }
  if (!isRecord(who) || (who['combatant'] === undefined) === (who['side'] === undefined)) {
    return malformed('Line of sight is asked for one Combatant or for one side.');
  }
  const sim = simOf(state, build);
  let units: readonly Unit[];
  if (who['combatant'] === undefined) {
    const side = who['side'];
    if (!isSide(side)) {
      return malformed('Line of sight is asked for one Combatant or for one side.');
    }
    units = sim.units.filter((unit) => unit.c.side === side && unit.able);
  } else {
    const unit = combatantOf(sim, who['combatant']);
    if (isRejected(unit)) {
      return unit;
    }
    units = unit.able ? [unit] : [];
  }
  const tiles: SightTile[] = [];
  for (let tile = 0; tile < sim.ground.size; tile += 1) {
    const at = tileAt(sim.ground, tile);
    let count = 0;
    let chance = 0;
    for (const unit of units) {
      if (hasTileInSight(sim, unit, tile)) {
        count += 1;
        chance = Math.max(chance, openDetectionChance(sim, unit, at));
      }
    }
    if (count > 0) {
      tiles.push({ tile: at, count, chance });
    }
  }
  return tiles;
}

/**
 * TCOMBAT, Tactical combat in the Session API: each Combatant of the other side that is Able to fight and that the
 * Combatant has in sight or that has the Combatant in sight, in the order of that side, with which of the two holds. A Combatant
 * that is not Able to fight has none.
 */
export function sightLines(
  build: TacticalBuild,
  stateValue: unknown,
  id: unknown,
): readonly SightLine[] | Rejection {
  const state = tacticalCombatStateOf(stateValue, build);
  if (state === null) {
    return malformed(NOT_A_STATE);
  }
  const sim = simOf(state, build);
  const unit = combatantOf(sim, id);
  if (isRejected(unit)) {
    return unit;
  }
  const lines: SightLine[] = [];
  if (!unit.able) {
    return lines;
  }
  for (const other of sim.units) {
    if (other.c.side === unit.c.side || !other.able) {
      continue;
    }
    const hasInSight = hasUnitInSight(sim, unit, other);
    const inSightOf = hasUnitInSight(sim, other, unit);
    if (hasInSight || inSightOf) {
      lines.push({ combatant: other.c.id, hasInSight, inSightOf });
    }
  }
  return lines;
}

/** TCOMBAT, Tactical combat in the Session API: one Piece of which a Blast would break Voxel columns. */
export interface TacticalBlastBreak {
  /** Where the Piece stands: the Edge of an Edge piece, or the Tile of a Tile object; the other is null. */
  readonly edge: EdgePosition | null;
  readonly tile: TilePosition | null;
  readonly piece: string;
  /** The Voxel columns that would break, those that would break as the Piece falls among them; see `BrokenPiece`. */
  readonly columns: readonly number[];
  /** Whether the Piece would fall. */
  readonly falls: boolean;
}

/** TCOMBAT, Tactical combat in the Session API: what a Use explosive of a Combatant with an Explosive at a Tile would bring. */
export type TacticalBlast =
  | {
      /** The rules would not let the Release start, even once the Combatant has turned and lowered its weapon. */
      readonly allowed: false;
      /** Why not, as a stable identifier, and as a text for whoever gives the Use explosive. */
      readonly reason: ReleaseRefusal;
      readonly message: string;
    }
  | {
      readonly allowed: true;
      /** TCOMBAT, Glossary: the Blast point, in Voxels. */
      readonly blastPoint: VoxelPoint;
      /** The time from the Release to the Blast. */
      readonly time: number;
      /** Each Piece of which Voxel columns would break. */
      readonly pieces: readonly TacticalBlastBreak[];
      /**
       * Each Combatant Able to fight that would be harmed or stunned, in the order of the Combatants, with its damage
       * outcome and the Stun it would gain.
       */
      readonly harmed: readonly {
        readonly combatant: string;
        readonly damage: number;
        readonly stun: number;
      }[];
      /** The Tiles that would burn, row by row from the north and each row from the west. */
      readonly burning: readonly TilePosition[];
    };

/** Why a Release cannot start, for whoever gives the Use explosive. */
function refusalMessage(reason: ReleaseRefusal, unit: Unit, explosive: Explosive): string {
  const { name } = unit.c;
  switch (reason) {
    case 'notCarried':
      return `${name} carries no ${explosive.name}.`;
    case 'tileObject':
      return `A ${explosive.name} is sent to a Tile that holds no Tile object.`;
    case 'outOfRange':
      return `A ${explosive.name} is sent to a Tile at a distance of at most ${explosive.range ?? 0} from ${name}.`;
    case 'ownTile':
      return `A ${explosive.name} is sent to another Tile than the one ${name} stands on.`;
    case 'anotherTile':
      return `A ${explosive.name} is set on the Tile ${name} stands on.`;
  }
}

/**
 * TCOMBAT, Tactical combat in the Session API: what a Use explosive of the Combatant with the Explosive at `tile` would bring,
 * were its Release to take effect in this Tick and the Explosive to burst in it. It says whether the rules would let
 * that Release start once the Combatant has turned toward `tile` and lowered its weapon, and why not where they would
 * not. Where they would, it returns the Blast point, each Piece of which Voxel columns would break, with those Voxel
 * columns and whether the Piece would fall, each Combatant Able to fight that would be harmed or stunned, with its
 * damage outcome and its Stun, and the Tiles that would burn. It is worked out by what a Blast is made with, and
 * changes nothing.
 */
export function tacticalBlast(
  build: TacticalBuild,
  stateValue: unknown,
  id: unknown,
  explosiveId: unknown,
  tileValue: unknown,
): TacticalBlast | Rejection {
  const state = tacticalCombatStateOf(stateValue, build);
  if (state === null) {
    return malformed(NOT_A_STATE);
  }
  const sim = simOf(state, build);
  const unit = actorOf(sim, id);
  if (isRejected(unit)) {
    return unit;
  }
  const explosive = typeof explosiveId === 'string' ? sim.explosives.get(explosiveId) : undefined;
  if (explosive === undefined) {
    return reject('unknown_explosive', 'The Tactical combat has no such Explosive.');
  }
  const tile = tileOf(tileValue, state.map);
  if (tile === null) {
    return malformed('A Blast is asked for a Tile of the Combat map.');
  }
  const reason = releaseRefusal(sim, unit, explosive, tileIndex(sim.ground, tile));
  if (reason !== null) {
    return { allowed: false, reason, message: refusalMessage(reason, unit, explosive) };
  }
  const blast = foreseenBlast(sim, unit, explosive, tile);
  return {
    allowed: true,
    blastPoint: blast.place.point,
    time: blast.time,
    pieces: blast.breaking.pieces.map(({ edge, tile: on, piece, columns, fell }) => ({
      edge,
      tile: on,
      piece,
      columns,
      falls: fell,
    })),
    harmed: blast.harmed.map(({ unit: other, damage, stun }) => ({ combatant: other.c.id, damage, stun })),
    burning: [...blast.burning].sort((a, b) => a - b).map((index) => tileAt(sim.ground, index)),
  };
}

/** TCOMBAT, Explosive: the greatest `breach_radius` an Explosive may have, in hundredths of a Tile. */
const BREACH_RADIUS_MOST = 2000;

/**
 * TCOMBAT, Tactical combat in the Session API, `getPieceBreaking`: what the first step of a Blast with a
 * `breach_radius`, in hundredths of a Tile, at a point, in Voxels, would do on a Combat map that is handed in as a
 * value with the properties of a CombatMap, with the Voxel columns of its Pieces that are broken already: each Piece
 * of which Voxel columns would break, with those Voxel columns and whether the Piece would fall. The Combat map need
 * not be valid, e.g. it may hold no Starting area, but what it holds must be Pieces of the Game build on its Tiles and
 * Edges. It is worked out by what a Blast is made with, so that a Piece is broken by the rules where no Tactical
 * combat runs, and it changes nothing.
 */
export function pieceBreaking(
  content: TacticalContent,
  mapValue: unknown,
  brokenValue: unknown,
  pointValue: unknown,
  radius: unknown,
): readonly TacticalBlastBreak[] | Rejection {
  const map = combatMapOfValue(mapValue);
  if (map === null || combatMapShapeProblems(map, content.pieces).length > 0) {
    return malformed('A Piece is broken on a Combat map with the properties of a CombatMap.');
  }
  const broken = brokenOfValue(brokenValue, map, layoutOf(map, content.pieces), content.pieces);
  if (broken === null) {
    return malformed('The broken Voxel columns are those of Pieces of the Combat map.');
  }
  const point = pointOfValue(pointValue, map);
  if (point === null) {
    return malformed('A Piece is broken at a point of the Combat map, in Voxels.');
  }
  if (!isWhole(radius, 0, BREACH_RADIUS_MOST)) {
    return malformed('A breach radius is a whole number of hundredths of a Tile, at most 20 Tiles.');
  }
  const ground = groundOf(map, [], content.rules, broken, content.pieces);
  return breakingOf(ground, broken, point, radius).pieces.map(({ edge, tile, piece, columns, fell }) => ({
    edge,
    tile,
    piece,
    columns,
    falls: fell,
  }));
}

/**
 * TCOMBAT, Tactical combat in the Session API, `getBodyVoxels`: one Voxel of a body by its place from the middle of
 * the Tile of its Combatant: how many Voxel columns it lies east and south of the Voxel column over that middle, each
 * below 0 toward west and toward north, and how many Voxels it lies over the ground.
 */
export interface BodyVoxel {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** TCOMBAT, Tactical combat in the Session API, `getBodyVoxels`: the Voxels of one body, and its Weapon voxel. */
export interface BodyVoxels {
  readonly voxels: readonly BodyVoxel[];
  readonly weaponVoxel: BodyVoxel;
}

/** Whether a value names a figure: a build, a hold, and whether the weapon is raised. */
const isBodyFigure = (value: unknown): value is BodyFigure =>
  isRecord(value) &&
  BODY_BUILDS.some((build) => build === value['build']) &&
  BODY_HOLDS.some((hold) => hold === value['hold']) &&
  typeof value['raised'] === 'boolean';

/**
 * TCOMBAT, Tactical combat in the Session API, `getBodyVoxels`: the Voxels of the body of a Combatant with a Facing
 * that stands, is Kneeling, kneels up, or lies low, with a Lean or none, and is that figure, and the Weapon voxel of
 * that body. They are the Voxels that a Line of fire and a Blast read, so whoever shows a body forms none of them again.
 */
export function bodyVoxelsOf(
  facing: unknown,
  stance: unknown,
  lean: unknown,
  figure: unknown,
): BodyVoxels | Rejection {
  if (
    !isFacing(facing) ||
    !BODY_STANCES.some((each): each is BodyStance => each === stance) ||
    (lean !== null && !isDirection(lean)) ||
    !isBodyFigure(figure)
  ) {
    return malformed('A body is asked for with a Facing, how it is high, a Lean or none, and a figure.');
  }
  const tile: TilePosition = { x: 0, y: 0 };
  const posture: Posture = {
    kneeling: stance !== 'standing',
    lean,
    figure: figureIndex(figure),
    low: stance === 'low',
  };
  const up = stance === 'kneelingUp';
  // The middle of a Voxel lies half a Voxel from its corner, and the Voxel column over the middle of a Tile is its 8th.
  const middle = (TILE_VOXELS - 1) / 2 + 0.5;
  const placed = (x: number, y: number, z: number): BodyVoxel => ({
    x: Math.round(x - middle),
    y: Math.round(y - middle),
    z: Math.round(z - 0.5),
  });
  const middles = bodyVoxels(bodyOf(tile, posture, facing, up));
  const voxels: BodyVoxel[] = [];
  for (let at = 0; at + 2 < middles.length; at += 3) {
    voxels.push(placed(middles[at] as number, middles[at + 1] as number, middles[at + 2] as number));
  }
  const weapon = weaponPoint(tile, posture, facing, up);
  return { voxels, weaponVoxel: placed(weapon.x, weapon.y, weapon.z) };
}

/**
 * TCOMBAT, Tactical combat in the Session API, `getPieceVoxels`: the Voxels of a kind of Piece of the Game build, each
 * with its place in the frame of the kind and its PieceMaterial, or a rejection of an identifier that names no kind.
 */
export function pieceVoxels(build: TacticalBuild, kind: unknown): PieceVoxels | Rejection {
  if (typeof kind !== 'string' || build.pieces.kind(kind) === null) {
    return reject('unknown_piece_kind', 'The Game build has no such kind of Piece.');
  }
  return build.pieces.form(kind).voxels;
}

export type { Facing };
