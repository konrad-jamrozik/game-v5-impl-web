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
  type AttributeParametersGdr,
  type CombatantArchetype,
  type GdrCatalog,
  type TacticalCombatTeamGdr,
} from '../../../gdr/index.ts';
import { isPermittedSeed, must, seedRng } from '../../../kernel/index.ts';
import { seededRandom } from '../../random.ts';
import { reject, type Rejection } from '../../result.ts';
import { ratingRulesOf } from '../combat/combat-rating.ts';

import { LEVEL_MAX, TERROR_MAX, levelFactor, mostHealthOf } from './attributes.ts';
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
  mayStandInTheWay,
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
import { aimPointOf, hitChanceOf, sightOf, voxelsOfFire, type Seen, type VoxelsOfFire } from './fire.ts';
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
  ROUNDS_MAX,
  SHOT_TYPE_NAMES,
  TICK,
  aimPace,
  aimTime,
  carryOfShot,
  fireSpreads,
  handledBy,
  isFromHip,
  mayReload,
  mayShoot,
  narrowed,
  shotTime,
  tileDistance,
  weaponHandlingOf,
  type AimConditions,
  type ShotType,
  type WeaponHandling,
} from './shots.ts';
import { refreshed, spreadFactor, strainOf, type TacticalStrain } from './strain.ts';
import { exposuresOf, type CombatantExposure } from './tactical-ai.ts';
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
  COMBAT_MODES,
  NO_TACTICIAN,
  TACTICAL_COMBAT_FORMAT,
  UNDECIDED,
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
  isTerror,
  isTime,
  isWeaponCarry,
  isWhole,
  orderRequestOf,
  pointOfValue,
  tacticalAiRulesOf,
  tacticalCombatStateOf,
  tacticalDetectionRulesOf,
  tacticalRulesOf,
  tacticalStrainRulesOf,
  tileOf,
  type CombatMode,
  type TacticalAiRules,
  type TacticalBuild,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalDetectionRules,
  type TacticalInput,
  type TacticalOrderRequest,
  type TacticalRules,
  type TacticalPhase,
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
import { divideByPlace } from './fire-teams.ts';
import { command, stanceOf, updateStances } from './tactician.ts';
import { takeJobs } from './told-where.ts';
import { carryOut, showEnd, type Stopped } from './turn-actions.ts';
import { madeSince, show, showDue, withAllShown } from './turn-changes.ts';
import { advanceTurns, keepTurns, openTurns, stateOfTurns, stateShown } from './turns.ts';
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
  /** ATTR, AttributeParameters: by which a Mission raises the level of an Agent. */
  readonly attributes: AttributeParametersGdr;
  /** ATTR, CombatantArchetype and TacticalCombatTeam: each in their authored order. */
  readonly archetypes: readonly CombatantArchetype[];
  readonly teams: readonly TacticalCombatTeamGdr[];
  /** TCOMBAT, WeaponHandling: the Weapon handlings, in their authored order. */
  readonly handlings: readonly WeaponHandling[];
  /** The same Weapon handlings as a Turn-based Tactical combat holds them, i.e. with their Shot costs. */
  readonly turnBasedHandlings: readonly WeaponHandling[];
  /** TCOMBAT, Explosive: the Explosives, in their authored order. */
  readonly explosives: readonly Explosive[];
  /** The Armors of the Game build, by their identifiers: the Combatants wear them. */
  readonly armors: ReadonlyMap<string, ArmorGdr>;
}

/** What a Tactical combat reads of the GDRs of a Game build. */
export function tacticalContentOf(gdrs: GdrCatalog): TacticalContent {
  return {
    combatParameters: gdrs.combatParameters,
    rating: ratingRulesOf(gdrs),
    pieces: pieceCatalogOfGdrs(gdrs),
    rules: tacticalRulesOf(gdrs.tacticalCombatParameters),
    ai: tacticalAiRulesOf(gdrs.tacticalAiParameters),
    detection: tacticalDetectionRulesOf(gdrs.tacticalDetectionParameters),
    strain: tacticalStrainRulesOf(gdrs.tacticalStrainParameters),
    attributes: gdrs.attributeParameters,
    archetypes: gdrs.combatantArchetypes,
    teams: gdrs.tacticalCombatTeams,
    handlings: gdrs.weaponHandlings.map((gdr) => weaponHandlingOf(gdr)),
    turnBasedHandlings: gdrs.weaponHandlings.map((gdr) => weaponHandlingOf(gdr, true)),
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
  turnBased = false,
): { readonly handlings: readonly WeaponHandling[]; readonly rules: TacticalRules } | Rejection {
  const built = turnBased ? content.turnBasedHandlings : content.handlings;
  let handlings = built;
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
    const given = read.map((gdr) => weaponHandlingOf(gdr, turnBased));
    handlings = [
      ...built.map((handling) => given.find((item) => item.weapon === handling.weapon) ?? handling),
      ...given.filter((item) => !built.some((handling) => handling.weapon === item.weapon)),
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

/** One Fire of a shot a Combatant would have: the Firing cone of its shot, in degrees, and its Hit chance, in thousandths. */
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
  /** The time from it to the next such shot, i.e. its Shot cost in a Turn-based Tactical combat. */
  readonly time: number;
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
  /** TCOMBAT, Phases: how many of its Tiles the Combatant comes to with its Time left; all in a Simultaneous one. */
  readonly within: number;
  /** TCOMBAT, Phases: the Time left with which the Combatant would start along it; null in a Simultaneous one. */
  readonly timeLeft: number | null;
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
  | 'mostHealthHundredths'
  | 'healthHundredths'
  | 'exhaustionHundredths'
  | 'weaponDamage'
  | 'effectiveArmor'
  | 'explosives'
  | 'invincible'
> & {
  /** All the rounds they have, those in their Magazine among them; null for one who never runs out of them. */
  readonly rounds: number | null;
};

/**
 * The greatest exhaustion, in hundredths, and the greatest effective weapon damage and effective armor a state holds,
 * so that no product of them leaves the whole numbers.
 */
const VALUE_MAX = 1_000_000_000;

/** A non-negative number with at most two digits after the decimal point, in hundredths; null otherwise. */
function hundredthsOf(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return null;
  }
  const hundredths = Math.round(value * 100);
  return Number.isSafeInteger(hundredths) && Math.abs(hundredths - value * 100) < 1e-6 ? hundredths : null;
}

export function suppliedOf(
  value: unknown,
  side: Side,
  room: number,
  handlings: readonly WeaponHandling[],
  content: TacticalContent,
  { rules, mode }: { readonly rules: TacticalRules; readonly mode: CombatMode },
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
    // Combatants, Attributes: each that is not supplied has the level of a trained soldier.
    const attributes = attributesOfValue(entry['attributes'] ?? {});
    if (attributes === null) {
      return reject(
        'value_out_of_range',
        `${where}: each Attribute they are given is one of the twelve, and its level a whole number of hundredths from 0 to ${LEVEL_MAX}, of Toughness at least 1.`,
      );
    }
    const mostHealthHundredths = mostHealthOf(rules, attributes.toughness);
    const terror = entry['terror'] ?? 0;
    if (!isTerror(terror)) {
      return reject(
        'value_out_of_range',
        `${where}: their terror is a whole number from 0 to ${TERROR_MAX}.`,
      );
    }
    // Combatants, A Weapon and An Armor: what its GDR gives, unless another is supplied.
    const handling = handlings.find((item) => item.weapon === entry['weapon']);
    if (handling === undefined) {
      return reject(
        'no_weapon_handling',
        `${where}: their Weapon must be one that has a Weapon handling, which tells how they fight with it.`,
      );
    }
    const weaponDamage = entry['effectiveWeaponDamage'] ?? content.weapons.get(handling.weapon)?.damage;
    if (!isWhole(weaponDamage, 1, VALUE_MAX)) {
      return reject(
        'value_out_of_range',
        `${where}: their effective weapon damage is a whole number of at least 1.`,
      );
    }
    const armor = typeof entry['armor'] === 'string' ? content.armors.get(entry['armor']) : undefined;
    if (armor === undefined) {
      return reject('value_out_of_range', `${where}: their Armor must be one of the Game build.`);
    }
    const effectiveArmor = entry['effectiveArmor'] ?? armor.armor;
    if (!isWhole(effectiveArmor, 0, VALUE_MAX)) {
      return reject('value_out_of_range', `${where}: their effective armor is a whole number of at least 0.`);
    }
    // Combatants, Current health and exhaustion: the most Health they can have and 0, unless others are supplied.
    const healthHundredths =
      entry['currentHealth'] === undefined ? mostHealthHundredths : hundredthsOf(entry['currentHealth']);
    if (healthHundredths === null || healthHundredths > mostHealthHundredths) {
      return reject(
        'value_out_of_range',
        `${where}: their current Health is from 0 to the most they can have, with at most two digits after the decimal point.`,
      );
    }
    const exhaustionHundredths = entry['exhaustion'] === undefined ? 0 : hundredthsOf(entry['exhaustion']);
    if (exhaustionHundredths === null || exhaustionHundredths > VALUE_MAX) {
      return reject(
        'value_out_of_range',
        `${where}: their exhaustion is at least 0, with at most two digits after the decimal point.`,
      );
    }
    // Combatants, Explosives: how many of each Explosive it carries, and none of one that is not named.
    const carried =
      entry['explosives'] === undefined ? {} : carriedOfValue(entry['explosives'], content.explosives, 0);
    if (carried === null) {
      return reject(
        'value_out_of_range',
        `${where}: they carry a whole number from 0 to ${EXPLOSIVES_CARRIED_MAX} of each Explosive, each named by its identifier.`,
      );
    }
    // Spare rounds: whoever is not told how many rounds they have never runs out of them.
    const rounds = entry['rounds'] ?? null;
    if (rounds !== null && !isWhole(rounds, 0, ROUNDS_MAX)) {
      return reject(
        'value_out_of_range',
        `${where}: the rounds they have are a whole number from 0 to ${ROUNDS_MAX}.`,
      );
    }
    // Combatants, Invincible: only where whoever starts the Tactical combat says so.
    const invincible = entry['invincible'];
    if (invincible !== undefined && typeof invincible !== 'boolean') {
      return malformed(`${where}: whether they are invincible is true or false.`);
    }
    combatants.push({
      ...(invincible === true ? { invincible } : {}),
      name: entry['name'],
      weapon: handling.weapon,
      // Handling time: in a Turn-based Tactical combat a shot costs whoever makes it the same.
      handling:
        mode === 'turnBased' ? handling : handledBy(handling, levelFactor(rules, attributes.reflexes)),
      armor: armor.id,
      attributes,
      terror,
      mostHealthHundredths,
      healthHundredths,
      exhaustionHundredths,
      weaponDamage,
      effectiveArmor,
      explosives: carried,
      rounds,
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
    supplied[side].forEach(({ rounds, ...entry }, index) => {
      const wideRoom = own.filter((tile) => hasRoom(tile, 2));
      const withRoom = wideRoom.length > 0 ? wideRoom : own.filter((tile) => hasRoom(tile, 1));
      const possible = withRoom.length > 0 ? withRoom : own.filter(free);
      const tile = must(
        possible[roll.uniform('tcombat.placement', 0, possible.length - 1)],
        'a Tile of the Starting area',
      );
      taken.push(tile);
      const magazine = rounds === null ? entry.handling.magazine : Math.min(entry.handling.magazine, rounds);
      combatants.push({
        id: combatantId(side, index),
        side,
        ...entry,
        // Combatants: the current armor starts at the effective armor.
        currentArmor: entry.effectiveArmor,
        ...damageOutcomesOf(entry, build),
        condition: conditionOf({ ...entry, unconscious: false }, read),
        // Its Energy is that `refreshed` gives it, once the rest of the state is there to read.
        energyHundredths: 0,
        composureDamageHundredths: 0,
        moraleDamageHundredths: 0,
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
        carry: 'lowered',
        action: null,
        settled: null,
        magazine,
        spareRounds: rounds === null ? null : rounds - magazine,
        refilled: 0,
        lastStep: null,
        left: null,
        order: null,
        stance: 'advance',
        stanceChoice: null,
        stanceGiven: null,
        task: 'advancing',
        fireTeam: 0,
        ai: UNDECIDED,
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
  // TCOMBAT, Combat mode: Simultaneous unless the setup says otherwise.
  const asked = setup['mode'] ?? 'simultaneous';
  const mode = COMBAT_MODES.find((each) => each === asked);
  if (mode === undefined) {
    return malformed('The Combat mode of a setup is Simultaneous or Turn-based.');
  }
  const turnBased = mode === 'turnBased';
  const layout = layoutOf(map, content.pieces);
  const room = (side: Side): number => startingAreaTiles(layout, side).length;
  // Tactical combat in the Session API: the Weapon handlings and the TacticalCombatParameters that the setup gives
  // stand for this Tactical combat in place of those of the Game build. The state holds them, so that every rule of
  // it, and the Tactical combat played again, reads them.
  const values = shootingValuesOf(content, setup['weaponHandlings'], setup['parameters'], turnBased);
  if (isRejected(values)) {
    return values;
  }
  const { handlings } = values;
  let { rules } = values;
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
  const read = { rules, mode };
  const agents = suppliedOf(setup['agents'], 'agents', room('agents'), handlings, content, read);
  if (!Array.isArray(agents)) {
    return agents;
  }
  const enemies = suppliedOf(setup['enemies'], 'enemies', room('enemies'), handlings, content, read);
  if (!Array.isArray(enemies)) {
    return enemies;
  }
  const seed = setup['seed'];
  if (!isPermittedSeed(seed)) {
    return reject('seed_not_permitted', 'The seed must be a permitted Campaign seed.');
  }
  let { explosives } = content;
  if (turnBased) {
    ({ rules, ai, strain, explosives } = lastingThroughPhases({ rules, ai, strain, explosives }));
  }
  const placed = combatantsAtStart(map, { agents, enemies }, content, seed, { rules, ai, strain });
  // TCOMBAT, Time left: before its first Phase a Combatant has the time of a whole one for Reaction shots.
  const combatants = turnBased
    ? placed.map((combatant) => ({ ...combatant, timeLeft: rules.phaseTime }))
    : placed;
  const sim = simOf(
    {
      format: TACTICAL_COMBAT_FORMAT,
      mode: mode,
      turn: null,
      made: [],
      map,
      handlings: handlings.filter(({ weapon }) =>
        combatants.some((combatant) => combatant.weapon === weapon),
      ),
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
      tacticians: { agents: NO_TACTICIAN, enemies: NO_TACTICIAN },
      retreating: false,
      aiMayRetreat: true,
      startRating: 0,
      shots: 0,
      inputs: [],
      outcome: null,
      log: [],
      trace: traced ? [] : null,
    },
    content,
  );
  // TSTRAIN, Energy: a Combatant starts with all they can have.
  for (const unit of sim.units) {
    refreshed(unit);
  }
  return stateOf(sim);
}

/** The values of a Tactical combat that say for how long something lasts whoever acts meanwhile. */
export type Lasting = Pick<TacticalContent, 'rules' | 'ai' | 'strain' | 'explosives'>;

/**
 * TCOMBAT, Phases: a Phase of each side together stand for one span of time, while the time of the rules grows
 * with each of the two. So what lasts for a time whoever acts meanwhile lasts twice as long by it, e.g. how long a side
 * goes on fighting an opponent of whom they have lost sight. Flames burn for `burn_rounds` instead. And Composure damage
 * neither fades nor spoils anything little by little: it has a Combatant Ducking or not, and goes when their side acts, so
 * each shot counts in full.
 */
export function lastingThroughPhases({ rules, ai, strain, explosives }: Lasting): Lasting {
  // A state holds no longer time than this for any of them.
  const twice = (time: number): number => Math.min(10_000, 2 * time);
  return {
    rules: { ...rules, doorBurnTime: twice(rules.doorBurnTime) },
    ai: { ...ai, lostContactTime: twice(ai.lostContactTime) },
    strain: {
      ...strain,
      unnervedTime: twice(strain.unnervedTime),
      duckingComposureShare: 100,
      composureFade: 0,
      duckingSpread: 0,
      duckingSlowdown: 0,
    },
    explosives: explosives.map((explosive) =>
      explosive.burnTime === null
        ? explosive
        : { ...explosive, burnTime: twice(rules.burnRounds * rules.phaseTime) },
    ),
  };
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
      other.id === combatant.id ? { ...other, tile, facing, kneeling, lean } : other,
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
    divideByPlace(own, sim.ai.planTeamSize);
  }
  // TDETECT, Plain view: nothing is hidden in it from Begin on. Otherwise no side has a Contact yet.
  for (const unit of sim.units) {
    if (unit.able) {
      showInPlainView(sim, unit);
    }
  }
  for (const unit of sim.units) {
    unit.c.stance = stanceOf(sim, unit);
    unit.c.ai = { ...UNDECIDED, decideAt: 0 };
  }
  sim.log.push({ time: 0, kind: 'input', input: { kind: 'begin' } });
  if (sim.turnBased) {
    // Phases: the Agents' side acts first.
    sim.log.push({ time: 0, kind: 'phase', side: 'agents', number: 1 });
    checkEnd(sim);
    return { ...stateOf(sim), turn: FIRST_PHASE };
  }
  checkEnd(sim);
  // TAI, Tactician of a side: it acts at Begin.
  command(sim);
  return stateOf(sim);
}

/** TCOMBAT, Phases: the first Phase, as Begin starts it. */
const FIRST_PHASE: TacticalPhase = {
  side: 'agents',
  number: 1,
  started: 0,
  shown: 0,
  ended: false,
  acts: 0,
  quiet: 0,
  done: [],
  looked: '',
  pending: [],
};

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

/** What an Order input asks for: the Combatant it names, with the Tactical order it gives, or null to take one. */
interface OrderAsked {
  readonly unit: Unit;
  readonly order: TacticalOrderRequest | null;
}

/** TCOMBAT, Tactical inputs, Order: what an Order input asks for, or why the rules do not allow it. */
function orderAskedOf(sim: Sim, input: Record<string, unknown>): OrderAsked | Rejection {
  const unit = actorOf(sim, input['combatant']);
  if (isRejected(unit)) {
    return unit;
  }
  if (unit.c.unnerved !== null) {
    return reject('unnerved', `${unit.c.name} is Unnerved and takes no Tactical order.`);
  }
  if (input['order'] === null) {
    return unit.c.order === null
      ? reject('no_tactical_order', `${unit.c.name} has no Tactical order.`)
      : { unit, order: null };
  }
  const order = orderRequestOf(input['order'], sim.from.map);
  if (order === null) {
    return malformed(
      'A Tactical order is a Go to with a Tile and a Step type, a Shoot with a target and a Shot type, a Strike with a target, a Reload, a Face with a Facing, whether to be Kneeling, and a Lean or none, or a Use explosive with an Explosive and a Tile.',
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
    if (unit.c.released === true) {
      return reject('released_already', refusalMessage('releasedAlready', unit, explosive));
    }
  }
  if ((order.kind === 'shoot' || order.kind === 'reload') && unit.c.handling.shotTypes.length === 0) {
    return reject('nothing_to_shoot_with', `${unit.c.name} has no Weapon to shoot with.`);
  }
  if (order.kind === 'reload' && unit.c.magazine >= unit.c.handling.magazine) {
    return reject('magazine_full', `The Magazine of ${unit.c.name} is full.`);
  }
  if (order.kind === 'shoot' ? !mayShoot(unit.c) : order.kind === 'reload' && !mayReload(unit.c)) {
    return reject('no_rounds_left', `${unit.c.name} has no Spare rounds left.`);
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
  return { unit, order };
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
      const asked = orderAskedOf(sim, input);
      if (isRejected(asked)) {
        return asked;
      }
      const { unit, order } = asked;
      if (order === null) {
        // Order: takes from the Combatant the Tactical order it has, so a decision falls due for it at once.
        unit.c.order = null;
        decideBy(unit, time);
        breakOff(unit);
        return { kind: 'order', combatant: unit.c.id, order: null };
      }
      giveOrder(sim, unit, order, 'input');
      return { kind: 'order', combatant: unit.c.id, order };
    }
    case 'endPhase':
      return reject('no_phases', 'A Simultaneous Tactical combat has no Phases.');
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
      updateStances(sim);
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
          decideBy(unit, time);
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
      updateStances(sim);
      return { kind: 'startRetreat' };
    case 'cancelRetreat':
      if (!sim.retreating) {
        return reject('not_retreating', `The ${SIDE_NAMES.agents} is not retreating.`);
      }
      sim.retreating = false;
      // Retreat of the Agents' side: after a Cancel retreat input the Tactical AI starts no retreat.
      sim.aiMayRetreat = false;
      updateStances(sim);
      return { kind: 'cancelRetreat' };
    case 'place':
    case 'begin':
      return reject('placement_ended', 'Placement has ended.');
    default:
      return malformed('There is no such Tactical input.');
  }
}

/** Why a Combatant did nothing at all for a Tactical order that an Order input gave it in its Phase. */
const notCarriedOut = (unit: Unit, stopped: Stopped): Rejection =>
  stopped === 'time'
    ? reject('time_left_not_enough', `${unit.c.name} has too little Time left for it.`)
    : reject('order_not_carried_out', `${unit.c.name} cannot do that from where they stand.`);

/**
 * TCOMBAT, Phases: applies a Tactical input to a Turn-based Tactical combat in the fight. The Combatant that an
 * Order input names carries out its Tactical order at once, by the state after everything the rules have made, and it is
 * then shown with whatever else is under way.
 */
function appliedToTurns(
  state: TacticalCombatState,
  input: Record<string, unknown>,
  build: TacticalBuild,
): TacticalCombatState | Rejection {
  const turns = openTurns(state, build, seededShotRandom);
  if (turns === null) {
    return malformed(NOT_A_STATE);
  }
  const { sim, side } = turns;
  /** Nothing has changed, so the Tactical combat goes on from the same state. */
  const rejected = (rejection: Rejection): Rejection => {
    keepTurns(turns, state);
    return rejection;
  };
  if (sim.stage === 'ended') {
    return rejected(
      reject('tactical_combat_ended', 'The Tactical combat has ended, so it takes no Tactical input.'),
    );
  }
  let read: TacticalInput;
  if (input['kind'] === 'order') {
    const asked = orderAskedOf(sim, input);
    if (isRejected(asked)) {
      return rejected(asked);
    }
    const { unit, order } = asked;
    if (unit.c.side !== side || turns.ended) {
      return rejected(
        reject('not_its_phase', `${unit.c.name} acts in a Phase of the ${SIDE_NAMES[unit.c.side]}.`),
      );
    }
    if (order === null) {
      return rejected(reject('no_tactical_order', `${unit.c.name} has no Tactical order.`));
    }
    read = { kind: 'order', combatant: unit.c.id, order };
    sim.log.push({ time: turns.time, kind: 'input', input: read });
    show(turns, turns.time, madeSince(turns), [], []);
    const { acted, stopped } = carryOut(turns, unit, order, 'input');
    if (!acted && stopped !== 'done' && stopped !== 'found') {
      // The working form holds what it tried, so the Tactical combat is opened again from the state.
      return notCarriedOut(unit, stopped);
    }
    turns.done = turns.done.filter((id) => id !== unit.c.id);
  } else if (input['kind'] === 'endPhase') {
    if (sim.aiOn[side]) {
      return rejected(
        reject('tactical_ai_is_on', `The Tactical AI of the ${SIDE_NAMES[side]} ends its Phase.`),
      );
    }
    if (turns.ended) {
      return rejected(reject('phase_ended', `The Phase of the ${SIDE_NAMES[side]} has ended already.`));
    }
    turns.ended = true;
    read = { kind: 'endPhase' };
    sim.log.push({ time: turns.time, kind: 'input', input: read });
  } else {
    const applies = applyToFight(sim, input);
    if (isRejected(applies)) {
      return rejected(applies);
    }
    read = applies;
    sim.log.push({ time: turns.time, kind: 'input', input: read });
    // TAI, Phases: what its Combatants do in the rest of the Phase is settled anew.
    turns.done = [];
  }
  sim.inputs.push({ time: turns.time, input: read });
  show(turns, turns.time, madeSince(turns), [], []);
  showEnd(turns);
  showDue(turns);
  return stateOfTurns(turns, state);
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
      case 'endPhase':
        return reject('placement_not_ended', 'This Tactical input is made only in the fight.');
      default:
        return malformed('There is no such Tactical input.');
    }
  }
  if (state.mode === 'turnBased') {
    return appliedToTurns(state, input, build);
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
  if (state.mode === 'turnBased') {
    const turns = openTurns(state, build, randomOf);
    if (turns === null) {
      return malformed(NOT_A_STATE);
    }
    advanceTurns(turns, ticks, each === undefined ? undefined : () => each(stateShown(turns, state)));
    return stateOfTurns(turns, state);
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
  /** The state after the Ticks from the time of `from` to the time `to`. */
  const goneOn = (from: TacticalCombatState, to: number): TacticalCombatState | null => {
    if (from.mode === 'turnBased') {
      const turns = openTurns(from, build, seededShotRandom);
      if (turns === null) {
        return null;
      }
      advanceTurns(turns, (to - from.time) / TICK);
      return stateOfTurns(turns, from);
    }
    const sim = simOf(from, build);
    advance(sim, (to - from.time) / TICK, seededShotRandom);
    return stateOf(sim);
  };
  let at = begin(
    {
      ...state,
      stage: 'placement',
      turn: null,
      made: [],
      time: 0,
      openDoors: [],
      broken: [],
      burning: [],
      underWay: [],
      combatants: state.begun,
      begun: null,
      aiOn: { agents: true, enemies: true },
      tacticians: { agents: NO_TACTICIAN, enemies: NO_TACTICIAN },
      retreating: false,
      aiMayRetreat: true,
      startRating: 0,
      shots: 0,
      inputs: [],
      outcome: null,
      log: [],
      trace: state.trace === null ? null : [],
    },
    build,
  );
  for (const record of state.inputs) {
    if (record.time > time) {
      break;
    }
    const then = goneOn(at, record.time);
    const next = then === null ? malformed(NOT_A_STATE) : applied(then, record.input, build);
    if (isRejected(next)) {
      return reject(
        'tactical_combat_not_replayed',
        'The state holds a Tactical input that the rules do not allow at its time.',
      );
    }
    at = next;
  }
  return goneOn(at, time) ?? malformed(NOT_A_STATE);
}

/**
 * TCOMBAT, Phases: the state by which whoever gives a Tactical order sees what it would come to: that after
 * everything the rules have made, since the Tactical order is carried out from there.
 */
const settledSim = (state: TacticalCombatState, build: TacticalBuild): Sim =>
  simOf(withAllShown(state), build);

/**
 * The time of the rules for a Combatant: in its own Phase what it has spent of it has passed for it. In a
 * Simultaneous Tactical combat there is one time for all.
 */
const timeFor = (state: TacticalCombatState, sim: Sim, unit: Unit): number =>
  state.turn !== null && state.turn.side === unit.c.side
    ? sim.time + sim.rules.phaseTime - (unit.c.timeLeft ?? 0)
    : sim.time;

/** The Combatant an operation asks about, or why it names none. */
function combatantOf(sim: Sim, id: unknown): Unit | Rejection {
  const unit = typeof id === 'string' ? sim.byId.get(id) : undefined;
  return unit ?? reject('unknown_combatant', NO_SUCH_COMBATANT);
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
  const sim = settledSim(state, build);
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
  // Phases: getting up and leaning back take of the Time left before the first Step does.
  const { turnBased, rules } = sim;
  const lead = turnBased
    ? (unit.c.kneeling ? rules.standUpTime : 0) + (unit.c.lean === null ? 0 : rules.leanTime)
    : 0;
  if (!unit.able || sim.ground.open[tileIndex(sim.ground, tile)] !== 1) {
    return null;
  }
  const known = pictureOf(sim, unit.c.side);
  const { closed } = tilesInUse(known, unit);
  const path = pathOfGoTo(known, unit, tileIndex(sim.ground, tile), stepType, closed);
  if (path === null) {
    return null;
  }
  const { tiles, time, times } = path;
  const timeLeft = turnBased ? (unit.c.timeLeft ?? 0) : null;
  const beyond =
    timeLeft === null ? -1 : tiles.findIndex((index) => (times[index] as number) + lead > timeLeft);
  return {
    tiles: tiles.map((index) => tileAt(sim.ground, index)),
    time: time + (time > 0 ? lead : 0),
    within: beyond < 0 ? tiles.length : beyond,
    timeLeft,
  };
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
 * they are but the shooter on `tile`: for each opponent of whom the side of the shooter has a Contact, in the order of
 * their side, and each Shot type of the Weapon handling with which the shooter would have a Line of fire to them, in the
 * order of the Shot types. The Spreads are those of an Aim that starts in this Tick at a target who makes no Step, with
 * the weapon settled as it is where `tile` is the Tile of the Combatant and the Shot type needs the weapon where it is,
 * and settled on no target elsewhere, with an Unsteadiness of 1 on another Tile. A Combatant who is not Able to fight
 * has none. It draws no random outcome.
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
  const real = settledSim(state, build);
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
    const between = bodiesBut(sim, shooter, target);
    const seenFrom = (atHip: boolean): Seen =>
      seenOf(sim, weaponOn(sim.ground, tile, posture, facing, atHip), target, between);
    const raised = seenFrom(false);
    const hip = c.handling.shotTypes.some(isFromHip) ? seenFrom(true) : raised;
    const unseenAttacker = !inFrontOf(sim, target, tile);
    const step = c.action !== null && c.action.kind === 'step' ? c.action : null;
    const conditions: AimConditions = {
      cone: shooter.stats.cone,
      kneeling: posture.kneeling,
      settled: null,
      lastStep: !here
        ? null
        : step !== null
          ? { stepType: step.stepType, since: 0 }
          : c.lastStep === null
            ? null
            : { stepType: c.lastStep.stepType, since: timeFor(state, real, shooter) - c.lastStep.at },
      spreadFactor: spreadFactor(sim, shooter),
      unseenAttacker,
      unspotted: !isSpotted(sim, target),
    };
    const settled = here && c.settled !== null && c.settled.target === target.c.id ? c.settled.spread : null;
    for (const shotType of c.handling.shotTypes) {
      const seen = isFromHip(shotType) ? hip : raised;
      if (!seen.visible) {
        continue;
      }
      const from = { ...conditions, settled: c.carry === carryOfShot(shotType) ? settled : null };
      shots.push({
        target: target.c.id,
        shotType,
        aimTime: aimTime(sim.rules, c.handling, shotType),
        time: shotTime(sim.rules, c.handling, shotType),
        fires: fireSpreads(sim.rules, c.handling, shotType, from).map(({ spread, trained }) => ({
          spread,
          hitChance: hitChanceOf(seen, spread, trained),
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
  const sim = settledSim(state, build);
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
  /** TCOMBAT, Bodies, Height: how high its body is, in Voxels: 27 standing, 17 Kneeling, 20 kneeling up, 12 lying low. */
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
   * TCOMBAT, Firing cone: the Spread, in degrees, that a Fire at the Combatant it aims at would give a shot
   * in the Tick that starts at the time of the state; null wherever `aimPoint` is null.
   */
  readonly spread: number | null;
  /**
   * TCOMBAT, Tactical combat in the Session API: during an Aim the Firing cones of a shot, in degrees, between which `spread`
   * narrows: that in the Tick in which the Aim started, or null where the state does not hold it, and that of its first
   * Fire, were the target to make no Step and nothing else to change until then; null outside an Aim and wherever
   * `aimPoint` is null.
   */
  readonly aim: { readonly startSpread: number | null; readonly fireSpread: number } | null;
}

/**
 * TCOMBAT, Phases; Spread, Narrowing: the Spread that a shot of a Combatant would have as a Turn-based Tactical combat
 * shows it. The state holds the Spread with which its Aim starts and, as that of the weapon, the one of its first Fire,
 * and between them each Tick of the Aim narrows it as the rule does. An Aim that is shown longer or shorter than it
 * takes goes through the same course in that time.
 */
function shownSpreadOf(sim: Sim, { c }: Unit): number | null {
  const { action, settled, handling } = c;
  if (settled === null || action?.kind !== 'aim' || action.startSpread === null) {
    return settled?.spread ?? null;
  }
  const lasts = aimTime(sim.rules, handling, action.shotType);
  const pace = aimPace(sim.rules, handling, c.kneeling, 0);
  const leftAfter = (ticks: number): number => narrowed(1, 0, pace * ticks, handling);
  const atEnd = leftAfter(lasts);
  if (atEnd >= 1) {
    return settled.spread;
  }
  const share = Math.min(1, Math.max(0, (sim.from.time - action.started) / (action.ends - action.started)));
  const left = (leftAfter(lasts * share) - atEnd) / (1 - atEnd);
  return settled.spread + (action.startSpread - settled.spread) * left;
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
    const low = liesLow(unit);
    const stance = low ? 'low' : stanceOfBody(c.kneeling, kneelsUp);
    // From an Aim to its Recover the weapon stays where the Shot type has it.
    const seen =
      target === undefined || !unit.able || !target.able
        ? null
        : lineOfFire(known, unit, target, c.carry === 'atHip');
    const sighted = seen === null || !seen.visible || target === undefined ? null : target;
    const found = sighted === null ? undefined : { facing: sighted.c.facing, action: sighted.c.action };
    // Phases: the rules have made the shot already, so its Spread is on its way to the one it was made with.
    const shown = sighted === null || !sim.turnBased ? null : shownSpreadOf(sim, unit);
    const shot =
      sighted === null
        ? null
        : !sim.turnBased
          ? fireSpreadOf(known, unit, sighted, found)
          : shown === null
            ? null
            : { spread: shown, trained: shown / unit.stats.cone };
    return {
      combatant: c.id,
      kneelsUp,
      low,
      height: bodyShape(stance, c.facing, null, figureOfUnit(unit)).top,
      unsteadiness: unsteadinessAt(sim, unit, sim.time),
      aimPoint: seen === null || shot === null ? null : aimPointOf(seen, shot.trained),
      spread: shot?.spread ?? null,
      aim:
        sighted === null || c.action?.kind !== 'aim'
          ? null
          : sim.turnBased
            ? c.settled === null
              ? null
              : { startSpread: c.action.startSpread, fireSpread: c.settled.spread }
            : {
                startSpread: c.action.startSpread,
                fireSpread: firstFireSpreadOf(known, unit, sighted, found, c.action.ends).spread,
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
   * The greatest Detection chance, in percent, that one of those has for somebody whose Stealth is their own Perception
   * and who makes a Standard step onto the Tile, in the open.
   */
  readonly chance: number;
}

/**
 * TCOMBAT, Tactical combat in the Session API, `getVoxelsOfFire`: the Voxels of the body of one Combatant that are turned
 * toward the Weapon voxel of the Combatant asked about, by whether a straight line from there reaches them.
 */
export interface CombatantVoxelsOfFire extends VoxelsOfFire {
  readonly combatant: string;
}

/**
 * TCOMBAT, Tactical combat in the Session API: what a shot of a Combatant could meet of each other Combatant Able to
 * fight, of either side, were the first turned toward the other as in an Aim: each Voxel of the body that a shot meets, by
 * whether it lies in the Line of fire. The opponents are as the side of the Combatant knows them, as for every shot. A
 * Combatant that is not Able to fight has none.
 */
export function tacticalVoxelsOfFire(
  build: TacticalBuild,
  stateValue: unknown,
  id: unknown,
): readonly CombatantVoxelsOfFire[] | Rejection {
  const state = tacticalCombatStateOf(stateValue, build);
  if (state === null) {
    return malformed(NOT_A_STATE);
  }
  const whole = simOf(state, build);
  const unit = combatantOf(whole, id);
  if (isRejected(unit)) {
    return unit;
  }
  if (!unit.able) {
    return [];
  }
  const sim = pictureOf(whole, unit.c.side);
  const others = sim.units.filter((other) => other.able && !other.standIn && other.c.id !== unit.c.id);
  return others.map((target) => {
    const to = target.c.tile;
    const weapon = weaponOfUnit(sim, unit, to, unit.c.carry === 'atHip');
    const between = others.filter((other) => other !== target && mayStandInTheWay(weapon, to, other.c.tile));
    return {
      combatant: target.c.id,
      ...voxelsOfFire(
        sim.ground.fire,
        weapon,
        struckBodyOf(sim, target),
        between.map((other) => struckBodyOf(sim, other)),
        inSightRange(unit, unit.c.tile, to),
      ),
    };
  });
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
    case 'releasedAlready':
      return `${name} has sent an Explosive in this Phase already.`;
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
  const sim = settledSim(state, build);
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
  const ground = groundOf(map, [], groundRulesOf(content.rules, []), broken, content.pieces);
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

/** Whether a value names a figure: a build, a hold, and the height of the weapon. */
const isBodyFigure = (value: unknown): value is BodyFigure =>
  isRecord(value) &&
  BODY_BUILDS.some((build) => build === value['build']) &&
  BODY_HOLDS.some((hold) => hold === value['hold']) &&
  isWeaponCarry(value['carry']);

/**
 * TCOMBAT, Tactical combat in the Session API, `getBodyVoxels`: the Voxels of the body of a Combatant with a Facing
 * that stands, is Kneeling, kneels up, or lies low, with a Lean or none, and is that figure, and the Weapon voxel of
 * that body: that of a Hip shot for one with the weapon at the hip. They are the Voxels that a Line of fire and a Blast
 * read, so whoever shows a body forms none of them again.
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
  const weapon = weaponPoint(tile, posture, facing, up, figure.carry === 'atHip');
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
