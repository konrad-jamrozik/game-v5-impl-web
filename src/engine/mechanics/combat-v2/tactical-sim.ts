/**
 * TCOMBAT: a Tactical combat state opened for work. The rules of the Ticks, of the Tactical orders, and of the Tactical
 * AI read and change this form, in which each Combatant is found by its place and stands on a Tile named by its index,
 * and `stateOf` turns it back into the state. It holds nothing that the state does not hold or imply.
 *
 * It also holds the Tactical combat as each side knows it (TCOMBAT, Contacts): `pictureOf` gives it, and every rule of
 * what a side or one of its Combatants decides, aims at, or plans reads that in place of the Tactical combat itself.
 */
import { attributeFactor, attributeFactorsOf, type AttributeFactors } from './attributes.ts';
import {
  bodyBuildOf,
  bodyHoldOf,
  directionStep,
  figureIndex,
  type Body,
  type Posture,
  type VoxelPoint,
} from './bodies.ts';
import type { BrokenPiece, BurningTile, Explosive, ExplosiveUnderWay } from './explosives.ts';
import { seenNothing, sightOf, type Seen } from './fire.ts';
import { facingNearest, inFront, inFrontScoped, type Facing } from './geometry.ts';
import {
  bodyNumber,
  bodyNumbers,
  bodyOn,
  groundOf,
  isOpenTo,
  tileAt,
  tileIndex,
  weaponOn,
  type Ground,
  type GroundRules,
} from './ground.ts';
import { probeEnd, probeStart, probing } from './probes.ts';
import { SIDES, hasTile, otherSide, type EdgePosition, type Side, type TilePosition } from './map.ts';
import { floorDiv, unsteadinessOf, withinRange } from './shots.ts';
import {
  conditionOf,
  isDucking,
  type TacticalAction,
  type TacticalAiRules,
  type TacticalBuild,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalContact,
  type TacticalDetectionRules,
  type TacticalInputRecord,
  type TacticalLogEntry,
  type TacticalOrderRequest,
  type TacticalRules,
  type TacticalStrainRules,
  type TacticalTactician,
  type TacticalTraceEntry,
  type TracedTactician,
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
  /** TCOMBAT, Attribute factors: its Attribute factors with the health it has, in hundredths. */
  factors: AttributeFactors;
  /** TCOMBAT, Line of sight: its Sight range, in Tiles, which nothing in a fight changes. */
  readonly sightRange: number;
  /**
   * TCOMBAT, Bodies, Bodies of a Game build: the place of its figure with its weapon lowered, by what it wears and by
   * as what it holds its weapon, neither of which changes; `figureOfUnit` gives that of the figure it is.
   */
  readonly figure: number;
  /**
   * TAI, Search: whether it is the opponent on the Search Tile that a side which knows of none acts as if there were.
   */
  readonly standIn: boolean;
}

export interface Sim {
  readonly build: TacticalBuild;
  /** The state the work started from, for what the work does not change, e.g. the Combat map and the seed. */
  readonly from: TacticalCombatState;
  readonly rules: TacticalRules;
  readonly ai: TacticalAiRules;
  readonly detection: TacticalDetectionRules;
  readonly strain: TacticalStrainRules;
  /** The Tactical combat as each side knows it; null during Placement, in which nothing is hidden from who places. */
  readonly pictures: Readonly<Record<Side, Sim>> | null;
  /**
   * How often what each side knows changed since the state was opened, so that a Tick finds out whether it did. The
   * state holds none of it.
   */
  readonly learned: Record<Side, number>;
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
  /** TCOMBAT, Earlier rules: whether the Tactical combat goes by them. */
  readonly earlierRules: boolean;
  /** TAI, Tactical AI versions: the version that the Tactical AI of each side has. */
  readonly aiVersions: TacticalCombatState['aiVersions'];
  /** TAI, Tactician of a side: what the Tactician of each side has settled. */
  readonly tacticians: Record<Side, Mutable<TacticalTactician>>;
  /** TAI, Decisions: the time of the Tick of the last decision of each side; null until it makes one. */
  readonly lastDecision: Record<Side, number | null>;
  /**
   * TAI, Explosive tokens: how many Explosive tokens of each side the Use explosives that the decisions and the
   * Reactions of the Tick under way came to spend before they are given. It lasts only through a Tick, so the state
   * holds none of it.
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

/** The place of the figure of a Combatant with its weapon lowered. */
function loweredFigureOf(build: TacticalBuild, { weapon, effectiveArmor }: TacticalCombatant): number {
  const shot = build.weapons.get(weapon)?.shot;
  return figureIndex({
    build: bodyBuildOf(effectiveArmor),
    hold: shot === undefined ? 'longWeapon' : bodyHoldOf(shot),
    raised: false,
  });
}

/**
 * TCOMBAT, Line of sight: the Sight range, in Tiles, of a Combatant with a `perception`:
 *
 *     Sight range = Round down(sight_range × max(1, perception factor))
 */
export const sightRangeOf = (rules: TacticalRules, perception: number): number =>
  floorDiv(rules.sightRange * Math.max(100, attributeFactor(rules, perception)), 100);

/** What `groundRulesOf` gave for some rules, by how far the ground is to be asked about sight. */
const groundRulesKept = new WeakMap<TacticalRules, Map<number, GroundRules>>();

/**
 * The rules that the ground of a fight between `combatants` is built by: it is asked about sight as far as the one of
 * them with the greatest Sight range sees, and a Tile further, since a Combatant that leans looks from the Tile beside
 * its own at what lies within its Sight range from its own.
 */
export function groundRulesOf(
  rules: TacticalRules,
  combatants: readonly Pick<TacticalCombatant, 'attributes'>[],
): GroundRules {
  let sightRange = rules.sightRange;
  for (const { attributes } of combatants) {
    sightRange = Math.max(sightRange, sightRangeOf(rules, attributes.perception));
  }
  let kept = groundRulesKept.get(rules);
  if (kept === undefined) {
    kept = new Map();
    groundRulesKept.set(rules, kept);
  }
  let found = kept.get(sightRange);
  if (found === undefined) {
    found = { ...rules, sightRange: sightRange + 1 };
    kept.set(sightRange, found);
  }
  return found;
}

/** Opens a state that `tacticalCombatStateOf` passed. */
export function simOf(state: TacticalCombatState, build: TacticalBuild): Sim {
  const ground = groundOf(
    state.map,
    state.openDoors,
    groundRulesOf(state.rules, state.combatants),
    state.broken,
    build.pieces,
  );
  const units = state.combatants.map((combatant, place): Unit => ({
    place,
    c: { ...combatant },
    at: tileIndex(ground, combatant.tile),
    able: combatant.condition === 'ableToFight',
    factors: attributeFactorsOf(state.rules, combatant),
    sightRange: sightRangeOf(state.rules, combatant.attributes.perception),
    figure: loweredFigureOf(build, combatant),
    standIn: false,
  }));
  const sim: Mutable<Sim> = {
    build,
    from: state,
    rules: state.rules,
    ai: state.ai,
    detection: state.detection,
    strain: state.strain,
    pictures: null,
    learned: { agents: 0, enemies: 0 },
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
    earlierRules: state.earlierRules,
    aiVersions: state.aiVersions,
    tacticians: { agents: { ...state.tacticians.agents }, enemies: { ...state.tacticians.enemies } },
    lastDecision: { ...state.lastDecision },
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
  if (state.begun !== null) {
    sim.pictures = { agents: openPicture(sim, 'agents'), enemies: openPicture(sim, 'enemies') };
    for (const side of SIDES) {
      setStandIn(sim, side, sim.tacticians[side].search?.tile ?? null);
    }
  }
  return sim;
}

/** The state the work has come to. */
export function stateOf(sim: Sim): TacticalCombatState {
  return {
    format: sim.from.format,
    map: sim.from.map,
    rules: sim.rules,
    ai: sim.ai,
    detection: sim.detection,
    strain: sim.strain,
    plainView: sim.from.plainView,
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
    earlierRules: sim.earlierRules,
    aiVersions: sim.aiVersions,
    tacticians: sim.tacticians,
    lastDecision: sim.lastDecision,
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
 * The working state behind each state that `handOut` wrote, until the Tactical combat goes on from that state: the
 * next call that takes the same state on goes on with it, so that what it keeps, e.g. its Lines of fire and what each
 * side knows, is not worked out again at each call.
 */
const working = new WeakMap<TacticalCombatState, Sim>();

/**
 * The working state to take a state that `tacticalCombatStateOf` passed on with: the one that state was written from,
 * where there is one for the same Game build, and one opened anew otherwise. A state gives its working state once,
 * since that then goes on to another time.
 */
export function takeUp(state: TacticalCombatState, build: TacticalBuild): Sim {
  const kept = working.get(state);
  if (kept === undefined || kept.build !== build) {
    return simOf(state, build);
  }
  working.delete(state);
  return kept;
}

/** Whether two objects hold the same fields, each the same. */
function holdsSame(a: object, b: object): boolean {
  const was = Object.values(a) as unknown[];
  const now = Object.values(b) as unknown[];
  return was.length === now.length && was.every((value, place) => value === now[place]);
}

/** A copy of an object that the work goes on changing, or `before` where that holds the same. */
const copied = <T extends object>(now: T, before: T | undefined): T =>
  before !== undefined && holdsSame(before, now) ? before : { ...now };

/** A copy of a list that the work only adds to, or `before`, the list as it was earlier, where nothing was added. */
const copiedList = <T>(now: readonly T[], before: readonly T[]): readonly T[] =>
  now.length === before.length ? before : [...now];

/**
 * The state the work has come to, as one that the work going on no longer changes, where `before` is the state it was
 * taken up from: whatever holds the same as in that state is shared with it. `takeUp` goes on from the state handed out
 * with this same work.
 */
export function handOut(sim: Sim, before: TacticalCombatState): TacticalCombatState {
  const { tacticians: was } = before;
  const state: TacticalCombatState = {
    ...stateOf(sim),
    openDoors: copiedList(sim.openDoors, before.openDoors),
    underWay: holdsSame(before.underWay, sim.underWay) ? before.underWay : [...sim.underWay],
    combatants: sim.units.map((unit, place) => copied<TacticalCombatant>(unit.c, before.combatants[place])),
    aiOn: copied(sim.aiOn, before.aiOn),
    tacticians: {
      agents: copied<TacticalTactician>(sim.tacticians.agents, was.agents),
      enemies: copied<TacticalTactician>(sim.tacticians.enemies, was.enemies),
    },
    lastDecision: copied(sim.lastDecision, before.lastDecision),
    inputs: copiedList(sim.inputs, before.inputs),
    log: copiedList(sim.log, before.log),
    trace: sim.trace === null ? null : copiedList(sim.trace, before.trace ?? []),
    traceDue: sim.traceDue === null ? null : { ...sim.traceDue },
  };
  working.set(state, sim);
  return state;
}

/** A picture, with its own list and its own index of the Combatants, which only this file changes. */
interface Picture extends Sim {
  readonly units: Unit[];
  readonly byId: Map<string, Unit>;
}

/** The name of the opponent on the Search Tile, which is that of no Combatant. */
const STAND_IN = 'search';

/**
 * TCOMBAT, Contacts: a Tactical combat as one side knows it. It is the Tactical combat itself with other Combatants in
 * it: those of the side as they are; each of the other side that is Spotted as it is; each other of which the side has
 * a Contact as that Contact shows it; and the rest as Combatants that are not Able to fight, so that no rule reads
 * anything of them. So whatever reads a picture finds nothing that the side does not know. Each Combatant has in it the
 * place it has in the Tactical combat.
 *
 * It reads everything but its Combatants, and the `lines` that it keeps for itself, from the Tactical combat, so it is
 * never opened anew as time passes. A change is made on the Tactical combat: what would set a value on a picture
 * throws.
 */
function openPicture(sim: Sim, side: Side): Sim {
  const units = sim.units.map((unit) => (unit.c.side === side ? unit : knownAs(sim, unit)));
  const picture = Object.create(sim, {
    units: { value: units },
    byId: { value: new Map(units.map((unit) => [unit.c.id, unit])) },
    lines: { value: new Map() },
  }) as Sim;
  return Object.preventExtensions(picture);
}

/** The Tactical combat as a side knows it, from the Tactical combat itself or from a picture of either side. */
export const pictureOf = (sim: Sim, side: Side): Sim => (sim.pictures === null ? sim : sim.pictures[side]);

/**
 * TAI, Combatants the Tactical AI decides for: the opponents of the Combatants of a side: those of the other side of
 * which it has a Contact, as it knows them.
 */
export const opponentsOf = (sim: Sim, side: Side): Unit[] =>
  pictureOf(sim, side).units.filter((unit) => unit.able && !unit.standIn && unit.c.side !== side);

/** TCOMBAT, Contacts: whether the other side sees a Combatant; during Placement nothing is hidden. */
export const isSpotted = (sim: Sim, unit: Unit): boolean => sim.pictures === null || unit.c.spotted;

/** TCOMBAT, Contacts: a Combatant as the other side knows it; see `openPicture`. */
function knownAs(sim: Sim, unit: Unit): Unit {
  const { contact } = unit.c;
  if (unit.able && unit.c.spotted) {
    return unit;
  }
  // What lasts throughout a fight is known of every Combatant, and nothing else that its Contact does not show.
  const begun = sim.from.begun?.[unit.place] ?? unit.c;
  const shown: Partial<TacticalContact> = contact ?? {};
  const c: TacticalCombatant = {
    ...begun,
    tile: shown.tile ?? begun.tile,
    facing: shown.facing ?? begun.facing,
    kneeling: shown.kneeling ?? false,
    lean: shown.lean ?? null,
    ducking: shown.ducking ?? false,
    healthHundredths: shown.healthHundredths ?? begun.healthHundredths,
    currentArmor: shown.currentArmor ?? begun.currentArmor,
    spotted: false,
    contact,
  };
  return {
    place: unit.place,
    c: { ...c, condition: conditionOf(c, sim) },
    at: tileIndex(sim.ground, c.tile),
    able: contact !== null,
    factors: attributeFactorsOf(sim.rules, c),
    sightRange: unit.sightRange,
    figure: unit.figure,
    standIn: false,
  };
}

/**
 * TCOMBAT, Contacts: what the other side knows of a Combatant changed: it is Spotted or ceases to be, or the Contact of
 * it began, shows something else, or ended.
 */
export function contactChanged(sim: Sim, unit: Unit): void {
  if (sim.pictures !== null) {
    const side = otherSide(unit.c.side);
    sim.learned[side] += 1;
    const picture = sim.pictures[side] as Picture;
    const known = knownAs(sim, unit);
    picture.units[unit.place] = known;
    picture.byId.set(unit.c.id, known);
    picture.lines.clear();
  }
}

/**
 * TAI, Search: has a side act as if one opponent stood on a Tile, not Kneeling and with no Lean, which harms nobody and
 * is in nobody's way; or with null, as if there were none. It stands last among the Combatants of the picture of the
 * side.
 */
export function setStandIn(sim: Sim, side: Side, tile: TilePosition | null): void {
  if (sim.pictures === null) {
    return;
  }
  const picture = sim.pictures[side] as Picture;
  picture.units.length = sim.units.length;
  picture.byId.delete(STAND_IN);
  // A line kept is named by the number of the Combatants, which this changes.
  picture.lines.clear();
  const like = sim.from.begun?.find((combatant) => combatant.side !== side);
  if (tile === null || like === undefined) {
    return;
  }
  const unit: Unit = {
    place: picture.units.length,
    c: {
      ...like,
      id: STAND_IN,
      name: 'Search Tile',
      weaponDamage: 0,
      leastDamage: 0,
      greatestDamage: 0,
      explosives: {},
      tile,
      kneeling: false,
      lean: null,
      spotted: false,
      contact: null,
    },
    at: tileIndex(sim.ground, tile),
    able: true,
    factors: attributeFactorsOf(sim.rules, like),
    sightRange: sightRangeOf(sim.rules, like.attributes.perception),
    figure: loweredFigureOf(sim.build, like),
    standIn: true,
  };
  picture.units.push(unit);
  picture.byId.set(STAND_IN, unit);
}

/** TCOMBAT, Combatants out of the fight: works out again what a Combatant is, after the fight did something to it. */
export function refresh(sim: Sim, unit: Unit): void {
  const wasAble = unit.able;
  unit.c.condition = conditionOf(unit.c, sim);
  unit.able = unit.c.condition === 'ableToFight';
  if (wasAble !== unit.able) {
    // Combatants out of the fight: it has no body, so no shot hits it and none is stopped by it.
    bodiesChanged(sim);
  }
}

/** The ground as it stands after a Door opened or a Voxel column broke. */
export function regrounded(sim: Sim): void {
  sim.ground = groundOf(
    sim.from.map,
    sim.openDoors,
    groundRulesOf(sim.rules, sim.from.combatants),
    sim.broken,
    sim.build.pieces,
  );
  bodiesChanged(sim);
}

/**
 * TCOMBAT, What a shot hits, Armor and health: a hit took something from the current health of a Combatant, so what
 * follows from it is worked out again, its Attribute factors among it.
 */
export function wounded(sim: Sim, unit: Unit): void {
  unit.factors = attributeFactorsOf(sim.rules, unit.c);
  refresh(sim, unit);
}

/**
 * What `lineOfFire` kept holds no longer: a body moved, rose, sank, or left the fight, a Door opened, or a Voxel column
 * broke.
 */
export function bodiesChanged(sim: Sim): void {
  sim.lines.clear();
  if (sim.pictures !== null) {
    sim.pictures.agents.lines.clear();
    sim.pictures.enemies.lines.clear();
  }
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

/** TAI, Tactical AI in the Session API, Decision trace: records what a Tactician settled, where the trace is kept. */
export function traced(sim: Sim, entry: TracedTactician): void {
  sim.trace?.push(entry);
}

/** TAI, Plans: whether the Tactician of a side makes Plans, i.e. the side has the version `planning`. */
export const makesPlans = (sim: Sim, side: Side): boolean => sim.aiVersions[side] === 'planning';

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
function notHidden(sim: Sim, unit: Unit, tile: number): boolean {
  const leansOver = leanTileOf(sim, unit);
  return isOpenTo(sim.ground, unit.at, tile) || (leansOver >= 0 && isOpenTo(sim.ground, leansOver, tile));
}

/**
 * TCOMBAT, Line of sight: a Combatant has in sight each Tile that lies in front of it, at a distance of at most its
 * Sight range from the Tile it stands on, and is not hidden from it, i.e. the line to it from the Tile it stands on or,
 * while it has a Lean, from the Tile toward which it leans is blocked nowhere.
 */
export function hasTileInSight(sim: Sim, unit: Unit, tile: number): boolean {
  const to = tileAt(sim.ground, tile);
  return inSightRange(unit, unit.c.tile, to) && inFrontOf(sim, unit, to) && notHidden(sim, unit, tile);
}

/**
 * TCOMBAT, Line of sight: a Combatant has another in sight when it has in sight the Tile on which that Combatant
 * stands, or the Tile toward which that Combatant leans.
 */
export function hasUnitInSight(sim: Sim, unit: Unit, other: Unit): boolean {
  const leansOver = leanTileOf(sim, other);
  return hasTileInSight(sim, unit, other.at) || (leansOver >= 0 && hasTileInSight(sim, unit, leansOver));
}

/** Whether an opponent of a Combatant that is Able to fight has it in sight. */
export const isInSight = (sim: Sim, unit: Unit): boolean =>
  sim.units.some((other) => other.able && other.c.side !== unit.c.side && hasUnitInSight(sim, other, unit));

/**
 * TCOMBAT, Bodies, Bodies of a Game build: the place of the figure a Combatant is: the one after that with its weapon
 * lowered while its weapon is raised.
 */
export const figureOfUnit = (unit: Unit): number => unit.figure + (unit.c.raised ? 1 : 0);

/** How a Combatant holds its body: whether it is Kneeling, its Lean, whether it is Ducking, and the figure it is. */
export const postureOf = (unit: Unit): Posture => ({
  kneeling: unit.c.kneeling,
  lean: unit.c.lean,
  ducking: isDucking(unit.c),
  figure: figureOfUnit(unit),
});

/** TCOMBAT, Bodies: the body of a Combatant as it stands, with which it looks and shoots, and which others look at. */
export const bodyOfUnit = (sim: Sim, unit: Unit): Body =>
  bodyOn(sim.ground, unit.c.tile, postureOf(unit), unit.c.facing);

/** TCOMBAT, Held back, Earlier rules: whether a Combatant is Lying low; by the Earlier rules nobody ever is. */
export const liesLow = (sim: Sim, unit: Unit): boolean =>
  !sim.earlierRules && unit.c.kneeling && isDucking(unit.c);

/**
 * TCOMBAT, Held back: the body of a Combatant that a shot and a Blast meet: the one it has while it lies low,
 * and that of `bodyOfUnit` otherwise. It keeps its head down, and looks up now and then, so whoever looks at it and
 * aims at it does so as if it were Kneeling.
 */
export const struckBodyOf = (sim: Sim, unit: Unit): Body =>
  liesLow(sim, unit)
    ? bodyOn(sim.ground, unit.c.tile, { ...postureOf(unit), low: true }, unit.c.facing)
    : bodyOfUnit(sim, unit);

/** TCOMBAT, Line of fire: what is seen from a Weapon voxel of a Combatant, with the bodies `others` in the way. */
export function seenOf(sim: Sim, weapon: VoxelPoint, target: Unit, others: readonly Body[]): Seen {
  const { fire } = sim.ground;
  const seen = sightOf(fire, weapon, bodyOfUnit(sim, target), others);
  return seen.visible && liesLow(sim, target)
    ? {
        ...seen,
        struck: sightOf(fire, weapon, struckBodyOf(sim, target), others, {
          x: seen.forwardX,
          y: seen.forwardY,
        }),
      }
    : seen;
}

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
 * other Combatant Able to fight in the way, and that of the opponent on the Search Tile never. It has a Line of fire to
 * the other where `visible` holds.
 */
export function lineOfFire(sim: Sim, shooter: Unit, target: Unit): Seen {
  const key = shooter.place * sim.units.length + target.place;
  let seen = sim.lines.get(key);
  if (seen === undefined) {
    const started = probing.on ? probeStart('sight.lineOfFire') : 0;
    seen = lineAnew(sim, shooter, target);
    if (probing.on) {
      probeEnd('sight.lineOfFire', started);
    }
    sim.lines.set(key, seen);
  }
  return seen;
}

/**
 * For each state of the ground: the pairs of a shooter and a body between which there is no Line of fire wherever the
 * others stand, e.g. past a Wall, each body by its `bodyNumber`. In a fight of many Combatants a body moves in most
 * Ticks, after which `lines` holds nothing, while the ground changes only as a Door opens or a Voxel column breaks.
 */
const hiddenKept = new WeakMap<Ground, Set<number>>();
/** How many such pairs are kept for a ground; they are let go once there are more. */
const HIDDEN_KEPT = 100_000;

/** For each state of the ground, by the same pairs: what `clearShareOf` gives. */
const clearKept = new WeakMap<Ground, Map<number, number>>();

/**
 * TCOMBAT, Line of fire: the share, from 0 to 1, of a body on the Tile `to` that a Combatant would see from its Weapon
 * voxel if no other Combatant stood in the way, so the most of it that it can see wherever the others stand.
 */
export function clearShareOf(
  sim: Sim,
  shooter: Unit,
  to: TilePosition,
  posture: Posture,
  facing: Facing,
): number {
  const { ground } = sim;
  let kept = clearKept.get(ground);
  if (kept === undefined) {
    kept = new Map();
    clearKept.set(ground, kept);
  }
  const from = shooter.c.tile;
  const pair =
    bodyNumber(ground, from, postureOf(shooter), facingNearest(to.x - from.x, to.y - from.y)) *
      bodyNumbers(ground) +
    bodyNumber(ground, to, posture, facing);
  let share = kept.get(pair);
  if (share === undefined) {
    ({ share } = sightOf(
      ground.fire,
      weaponOfUnit(sim, shooter, to),
      bodyOn(ground, to, posture, facing),
      [],
    ));
    if (kept.size >= HIDDEN_KEPT) {
      kept.clear();
    }
    kept.set(pair, share);
  }
  return share;
}

/** What `lineOfFire` gives, worked out anew. */
function lineAnew(sim: Sim, shooter: Unit, target: Unit): Seen {
  const { ground } = sim;
  const from = shooter.c.tile;
  const to = target.c.tile;
  const weapon = weaponOfUnit(sim, shooter, to);
  if (!inSightRange(shooter, from, to)) {
    return seenNothing(weapon);
  }
  let hidden = hiddenKept.get(ground);
  if (hidden === undefined) {
    hidden = new Set();
    hiddenKept.set(ground, hidden);
  }
  const pair =
    bodyNumber(ground, from, postureOf(shooter), facingNearest(to.x - from.x, to.y - from.y)) *
      bodyNumbers(ground) +
    bodyNumber(ground, to, postureOf(target), target.c.facing);
  if (hidden.has(pair)) {
    return seenNothing(weapon);
  }
  const others: Body[] = [];
  for (const other of sim.units) {
    if (other.able && !other.standIn && other !== shooter && other !== target) {
      others.push(struckBodyOf(sim, other));
    }
  }
  const seen = seenOf(sim, weapon, target, others);
  if (seen.hiddenByGround) {
    if (hidden.size >= HIDDEN_KEPT) {
      hidden.clear();
    }
    hidden.add(pair);
  }
  return seen;
}

/**
 * TCOMBAT, Line of sight and Line of fire: whether the Tile `to` lies at a distance of at most the Sight range of a
 * Combatant from the Tile `from`.
 */
export const inSightRange = (unit: Unit, from: TilePosition, to: TilePosition): boolean =>
  withinRange(to.x - from.x, to.y - from.y, unit.sightRange);

/**
 * TCOMBAT, Line of sight: whether a Tile lies in front of a Combatant: its own Tile and every Tile in a
 * direction at most 60° away from its Facing, and during the Aim of a Scoped shot its own Tile and only the Tiles in a
 * direction at most `scoped_sight_angle` away from the direction to the Tile on which its side takes its target to
 * stand.
 */
export const inFrontOf = (sim: Sim, unit: Unit, tile: TilePosition): boolean =>
  wasInFrontOf(sim, unit, unit.c, tile);

/** Whether a Tile lay in front of a Combatant with the Facing and the Tactical action that it had. */
export function wasInFrontOf(
  sim: Sim,
  unit: Unit,
  { action, facing }: Pick<TacticalCombatant, 'action' | 'facing'>,
  tile: TilePosition,
): boolean {
  if (action !== null && action.kind === 'aim' && action.shotType === 'scopedShot') {
    const target = pictureOf(sim, unit.c.side).byId.get(action.target);
    if (target !== undefined && target.able) {
      return inFrontScoped(unit.c.tile, target.c.tile, tile, sim.rules.scopedSightAngle / 100);
    }
  }
  return inFront(unit.c.tile, facing, tile);
}

/**
 * TAI, Combatants the Tactical AI decides for: whether it decides for a Combatant: one Able to fight and not Unnerved,
 * its side has its Tactical AI on, and it has no Tactical order that an Order input gave it.
 */
export const decidesFor = (sim: Sim, unit: Unit): boolean =>
  unit.able &&
  unit.c.unnerved === null &&
  sim.aiOn[unit.c.side] &&
  (unit.c.order === null || unit.c.order.by !== 'input');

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
    if (!other.able || other === unit || other.standIn) {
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
 * Whether a Tactical action is one that is never broken off: a Step, a Rotation, a Fire, a Recover, or a Blow. A
 * Release is broken off in any Tick.
 */
export function neverBrokenOff(action: TacticalAction): boolean {
  return (
    action.kind === 'step' ||
    action.kind === 'rotation' ||
    action.kind === 'fire' ||
    action.kind === 'recover' ||
    action.kind === 'blow'
  );
}
