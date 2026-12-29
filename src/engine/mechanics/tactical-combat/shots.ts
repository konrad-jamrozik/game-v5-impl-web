/**
 * TCOMBAT, Shots: the Weapon handling a Tactical combat reads of a Weapon, the Shot types, and how far a shot strays:
 * the Spread of a weapon as an Aim narrows it and a Fire widens it, and the Unsteadiness a Step leaves. Nothing here
 * draws a random outcome: what a shot would do is read before it is made.
 *
 * Every time is a whole number of Ticks. A Spread, an Unsteadiness, and what follows from them measure the ground and
 * not an amount of the game, so they are floating-point numbers that no rule rounds (TCOMBAT, Spread). The values of
 * the content that they are formed from are held as the content gives them, in whole hundredths.
 */
import { exp2 } from '../../../kernel/index.ts';
import { SHOT_TYPES, SHOT_TYPE_KEYS, type ShotType, type WeaponHandlingGdr } from '../../../gdr/index.ts';
import type { WeaponCarry } from './bodies.ts';
import type { TilePosition } from './map.ts';
import { TICK, TIME_UNIT, stepTypeRules, type StepRules, type StepType } from './movement.ts';

export { SHOT_TYPES, SHOT_TYPE_KEYS, TICK, TIME_UNIT, type ShotType };

/** The Shot types as the Glossary names them. */
export const SHOT_TYPE_NAMES: Readonly<Record<ShotType, string>> = {
  hipShot: 'Hip shot',
  snapShot: 'Snap shot',
  aimedShot: 'Aimed shot',
  scopedShot: 'Scoped shot',
  burst: 'Burst',
  fullAuto: 'Full auto',
};

/**
 * TCOMBAT, Glossary: the Weapon handling, i.e. what a Tactical combat reads of one Weapon. Each Spread, the `kick`,
 * the `tracking`, and the `weight` are in hundredths, e.g. a `bestSpread` of 1.5° is 150.
 */
export interface WeaponHandling {
  /** The identifier of the Weapon. */
  readonly weapon: string;
  readonly raise: number;
  readonly lower: number;
  readonly recover: number;
  readonly startSpread: number;
  readonly bestSpread: number;
  readonly aimHalfTime: number;
  readonly kick: number;
  readonly tracking: number;
  /** The distance, in Tiles, within which the Tactical AI brings the Weapon to bear. No rule of a shot reads it. */
  readonly range: number;
  /**
   * The Shot types the Weapon offers, in the order of `SHOT_TYPES`; none for a Weapon with which nobody shoots, e.g. a
   * Knife.
   */
  readonly shotTypes: readonly ShotType[];
  /**
   * TCOMBAT, Shot cost: in a Turn-based Tactical combat, how much time each of the `shotTypes` takes, in their order,
   * from raising the weapon to the next shot. A Weapon handling of a Simultaneous Tactical combat holds none, since
   * there the time of a shot is that of its Aim, its Fires, and its Recover.
   */
  readonly shotCosts?: readonly number[];
  /** TCOMBAT, Magazine: how many Fires a full Magazine of the Weapon holds; 0 for one with which nobody shoots. */
  readonly magazine: number;
  /** How long a Refill lasts, and how many Fires it adds to the Magazine; null for one that fills all of it. */
  readonly refillTime: number;
  readonly refillFires: number | null;
  /** What the Weapon weighs, in hundredths of a kilogram. */
  readonly weight: number;
  /** How many shots one Fire makes; null for a Weapon that makes one. */
  readonly pellets: number | null;
  /** The least Spread of each of those shots, in hundredths of a degree; null exactly when `pellets` is. */
  readonly pelletSpread: number | null;
  /** TCOMBAT, Strikes: the weapon damage of a Blow with the Weapon; null for that of a Blow with any other. */
  readonly blowDamage: number | null;
}

/** A WeaponHandling GDR as a Tactical combat holds it, with its Shot costs where the Tactical combat is Turn-based. */
export function weaponHandlingOf(gdr: WeaponHandlingGdr, turnBased = false): WeaponHandling {
  const costs = turnBased && gdr.shotTypes.length > 0 ? gdr.shotCosts : null;
  return {
    weapon: gdr.weapon,
    raise: gdr.raise,
    lower: gdr.lower,
    recover: gdr.recover,
    startSpread: gdr.startSpread,
    bestSpread: gdr.bestSpread,
    aimHalfTime: gdr.aimHalfTime,
    kick: gdr.kick,
    tracking: gdr.tracking,
    range: gdr.range,
    shotTypes: SHOT_TYPES.filter((shotType) => gdr.shotTypes.includes(shotType)),
    ...(costs === null
      ? {}
      : {
          shotCosts: SHOT_TYPES.filter((shotType) => gdr.shotTypes.includes(shotType)).map(
            (shotType) => costs[gdr.shotTypes.indexOf(shotType)] ?? 1,
          ),
        }),
    magazine: gdr.magazine,
    refillTime: gdr.refillTime,
    refillFires: gdr.refillFires,
    weight: gdr.weight,
    pellets: gdr.pellets,
    pelletSpread: gdr.pelletSpread,
    blowDamage: gdr.blowDamage,
  };
}

/** What `handledBy` gave so far: what the Tactical AI keeps for a Weapon handling serves all who handle it alike. */
const handled = new WeakMap<WeaponHandling, Map<number, WeaponHandling>>();

/**
 * TCOMBAT, Handling time: a Weapon handling in the hands of somebody whose Reflexes make a Raise and an Aim take them
 * `quickness` times as long as the content says, each rounded up to whole Ticks.
 */
export function handledBy(handling: WeaponHandling, quickness: number): WeaponHandling {
  if (quickness === 1) {
    return handling;
  }
  let made = handled.get(handling);
  if (made === undefined) {
    made = new Map();
    handled.set(handling, made);
  }
  let by = made.get(quickness);
  if (by === undefined) {
    by = {
      ...handling,
      raise: Math.max(TICK, Math.ceil(handling.raise * quickness - 1e-9)),
      aimHalfTime: Math.max(TICK, Math.ceil(handling.aimHalfTime * quickness - 1e-9)),
    };
    made.set(quickness, by);
  }
  return by;
}

/** TCOMBAT, TacticalCombatParameters, Shot type: the two numbers in which the Shot types differ. */
interface ShotTypeValues {
  /** How long the Aim lasts, in `aimHalfTime`s of the Weapon handling. */
  readonly aim: number;
  /** How many Fires follow that Aim. */
  readonly fires: number;
}

/**
 * TCOMBAT, TacticalCombatParameters: the values the shots read. Each factor and each angle is in hundredths, and each
 * time a whole number of Ticks.
 */
export interface ShotRules extends StepRules {
  /** TCOMBAT, Raise and Lower: which share of the way from lowered to raised a weapon has come at the hip. */
  readonly hipRaiseShare: number;
  readonly shotTypes: Readonly<Record<ShotType, ShotTypeValues>>;
  readonly burstInterval: number;
  readonly scopedSightAngle: number;
  readonly kneelingAimFactor: number;
  readonly kneelingKickFactor: number;
  readonly unseenAttackerSpread: number;
  readonly unspottedSpread: number;
  readonly unsteadinessHalfTime: number;
}

/**
 * TCOMBAT, Tiles and Edges: the distance between the centres of two Tiles, in Tiles, rounded down: the greatest whole
 * number whose square is at most Δx² + Δy².
 */
export function tileDistance(a: TilePosition, b: TilePosition): number {
  return distanceOf(a.x - b.x, a.y - b.y);
}

/**
 * TCOMBAT, Line of sight and Line of fire: whether two Tiles that lie `dx` columns and `dy` rows apart lie at a
 * distance of at most `range`: the distance is at most `range` exactly when Δx² + Δy² is less than (range + 1)².
 */
export const withinRange = (dx: number, dy: number, range: number): boolean =>
  dx * dx + dy * dy < (range + 1) * (range + 1);

/** The distance of `tileDistance` between two Tiles that lie `dx` columns and `dy` rows apart. */
export function distanceOf(dx: number, dy: number): number {
  const square = dx * dx + dy * dy;
  let distance = Math.floor(Math.sqrt(square));
  while (distance * distance > square) {
    distance -= 1;
  }
  while ((distance + 1) * (distance + 1) <= square) {
    distance += 1;
  }
  return distance;
}

/**
 * NUMBERS, Round down, of the quotient of two whole numbers that are held exactly, `divisor` at least 1: the greatest
 * whole number that is at most `value` / `divisor`. The quotient itself is never formed, because a machine number
 * would round it.
 */
export function floorDiv(value: number, divisor: number): number {
  const rest = ((value % divisor) + divisor) % divisor;
  return (value - rest) / divisor;
}

/**
 * TCOMBAT, Shot types, Hip shot: whether a shot of a Shot type is made from the hip. Every other is made with the weapon
 * raised, and so from higher up.
 */
export const isFromHip = (shotType: ShotType): boolean => shotType === 'hipShot';

/** TCOMBAT, Shot types: the height at which a Combatant has their weapon for a Shot type. */
export const carryOfShot = (shotType: ShotType): WeaponCarry => (isFromHip(shotType) ? 'atHip' : 'raised');

/**
 * TCOMBAT, Raise and Lower: how long a Raise lasts that brings a weapon from one of its heights up to another, or a
 * Lower that brings it down: the `raise` or the `lower` of the Weapon handling for the whole way, of which the hip is
 * `hipRaiseShare` up, rounded up; 0 for a weapon that is there.
 */
export function carryTime(
  rules: ShotRules,
  handling: WeaponHandling,
  from: WeaponCarry,
  to: WeaponCarry,
): number {
  if (from === to) {
    return 0;
  }
  const height = { lowered: 0, atHip: rules.hipRaiseShare, raised: 100 };
  const way = height[to] - height[from];
  const whole = to === 'raised' || from === 'lowered' ? handling.raise : handling.lower;
  // A Tactical action that lasts no time would let a Combatant act without end in one Tick.
  return Math.max(TICK, -floorDiv(-Math.abs(way) * whole, 100));
}

/**
 * TCOMBAT, Spare rounds: the rounds that somebody has beside those in their Magazine; null for one who never runs out of
 * them.
 */
export type SpareRounds = number | null;

/** The most rounds that a Combatant is told to have. */
export const ROUNDS_MAX = 1_000_000;

/** What of a Combatant tells what they have to shoot with. */
interface Loaded {
  readonly handling: Pick<WeaponHandling, 'shotTypes' | 'magazine'>;
  readonly magazine: number;
  readonly spareRounds: SpareRounds;
}

/** TCOMBAT, Magazine: the most that a Magazine which holds some Fires comes to hold with the Spare rounds there are. */
export const fullest = (
  { magazine }: Pick<WeaponHandling, 'magazine'>,
  held: number,
  spare: SpareRounds,
): number => (spare === null ? magazine : Math.min(magazine, held + spare));

/** TCOMBAT, Magazine: whether somebody has room in their Magazine and rounds to put into it. */
export const mayReload = ({ handling, magazine, spareRounds }: Loaded): boolean =>
  fullest(handling, magazine, spareRounds) > magazine;

/**
 * TCOMBAT, Spare rounds: whether somebody has something to shoot with: a Weapon that offers a Shot type, and a round for
 * it, be it in their Magazine or not.
 */
export const mayShoot = ({ handling, magazine, spareRounds }: Loaded): boolean =>
  handling.shotTypes.length > 0 && (magazine > 0 || spareRounds !== 0);

/** TCOMBAT, Magazine: what a Magazine holds after one more Refill, with the Spare rounds there are. */
export const refilledOnce = (handling: WeaponHandling, held: number, spare: SpareRounds): number => {
  const { magazine, refillFires } = handling;
  const most = refillFires === null ? magazine : held + refillFires;
  return Math.min(most, fullest(handling, held, spare));
};

/**
 * TCOMBAT, Magazine: how long it takes from now on until a Magazine that holds some Fires holds as many as it can with
 * the Spare rounds there are, where `refilled` Ticks of the next Refill are made already; 0 for one that does.
 */
export function reloadTime(
  handling: WeaponHandling,
  held: number,
  refilled: number,
  spare: SpareRounds,
): number {
  const { refillTime, refillFires } = handling;
  const lacks = fullest(handling, held, spare) - held;
  return lacks <= 0 ? 0 : (refillFires === null ? 1 : Math.ceil(lacks / refillFires)) * refillTime - refilled;
}

/** TCOMBAT, Strikes: the weapon damage that a Blow with a Weapon counts as when it hits. */
export const blowDamageOf = (rules: { readonly blowDamage: number }, handling: WeaponHandling): number =>
  handling.blowDamage ?? rules.blowDamage;

/** TCOMBAT, Shot types, Time of the Aim: the `aim` of the Shot type × the `aimHalfTime` of the Weapon handling. */
export function aimTime(rules: ShotRules, handling: WeaponHandling, shotType: ShotType): number {
  return rules.shotTypes[shotType].aim * handling.aimHalfTime;
}

/** TCOMBAT, Shot types, Fires: the first Fire of a Shot type lasts one Tick, and each further one `burstInterval`. */
export function fireTime(rules: ShotRules, fire: number): number {
  return fire === 0 ? TICK : rules.burstInterval;
}

/**
 * TAI, Damage rate, Time: the time of the Aim, of the Fires, and of the Recover of a Shot type, i.e. the time from one
 * such shot to the next; in a Turn-based Tactical combat its Shot cost.
 */
export function shotTime(rules: ShotRules, handling: WeaponHandling, shotType: ShotType): number {
  const cost = handling.shotCosts?.[handling.shotTypes.indexOf(shotType)];
  if (cost !== undefined) {
    return cost;
  }
  const { fires } = rules.shotTypes[shotType];
  return aimTime(rules, handling, shotType) + TICK + (fires - 1) * rules.burstInterval + handling.recover;
}

/** TCOMBAT, Spread: the Spread with which an Aim starts, `start_spread`, in degrees. */
export const startSpread = (handling: WeaponHandling): number => handling.startSpread / 100;

/** TCOMBAT, Spread: the Spread toward which an Aim narrows, `best_spread`, in degrees. */
export const bestSpread = (handling: WeaponHandling): number => handling.bestSpread / 100;

/**
 * TCOMBAT, Spread: `pace = kneeling factor / (1 + crossing / tracking)`, where `crossing` is how fast the target
 * crosses the view of the shooter, in degrees for each Time Unit. Everybody settles a weapon alike: what Shooting
 * accuracy narrows is the Firing cone of the shot.
 */
export function aimPace(
  rules: ShotRules,
  handling: WeaponHandling,
  kneeling: boolean,
  crossing: number,
): number {
  const kneelingFactor = kneeling ? rules.kneelingAimFactor / 100 : 1;
  return kneelingFactor / (1 + crossing / (handling.tracking / 100));
}

/**
 * TCOMBAT, Spread, Crossing: how fast a target crosses the view of a shooter, in degrees for each Time Unit, while it
 * makes a Step: the angle, seen from the centre of the Tile of the shooter, between the centres of the Tile that the
 * target leaves and the Tile it goes to, divided by the time of the Step in Time Units.
 */
export const stepCrossing = (angle: number, stepTime: number): number => angle / (stepTime / TIME_UNIT);

/**
 * TCOMBAT, Spread, Narrowing: the Spread one Tick of an Aim gives a weapon:
 * `spread = best + (spread − best) × 0.5 ^ (pace / aim_half_time)`.
 */
export function narrowed(spread: number, best: number, pace: number, handling: WeaponHandling): number {
  return best + (spread - best) * exp2(-pace / handling.aimHalfTime);
}

/**
 * TCOMBAT, Spread, Where an Aim starts: an Aim at the target on which the weapon is settled starts from the Spread
 * the weapon has, and at most from `start`; every other Aim settles the weapon with a Spread of `start`. `settled` is
 * the Spread the weapon is settled with on the target of the Aim, or null when it is settled on another or on none.
 */
export function aimStart(settled: number | null, start: number): number {
  return settled === null ? start : Math.min(settled, start);
}

/**
 * TCOMBAT, Spread, Kick: the Spread a Fire leaves a weapon with, once its shot is made: wider by the `kick` of the
 * Weapon handling, times `kneeling_kick_factor` for a Kneeling shooter, and at most `start`. A Fire narrows no
 * Spread.
 */
export function kicked(
  rules: ShotRules,
  handling: WeaponHandling,
  spread: number,
  start: number,
  kneeling: boolean,
): number {
  const kick = (handling.kick / 100) * (kneeling ? rules.kneelingKickFactor / 100 : 1);
  return Math.max(spread, Math.min(start, spread + kick));
}

/**
 * TCOMBAT, Unsteadiness: `1 + (unsteadiness − 1) × 0.5 ^ (time since the Step / unsteadiness_half_time)` for the Step
 * type of the last Step a Combatant made, `since` Ticks after the Tick in which that Step took effect, and 0 while it
 * is under way. A Combatant that has made no Step, i.e. a `stepType` of null, has an Unsteadiness of 1.
 */
export function unsteadinessOf(rules: ShotRules, stepType: StepType | null, since: number): number {
  if (stepType === null) {
    return 1;
  }
  const left = stepTypeRules(rules, stepType).unsteadiness / 100 - 1;
  return 1 + left * exp2(-Math.max(0, since) / rules.unsteadinessHalfTime);
}

/** What the Firing cone of a shot has besides that of the weapon and the Unsteadiness of the shooter. */
export interface ShotCircumstances {
  /** ATTR, Level factor: that of the Shooting accuracy of the shooter with the wounds they have; 0 where they always hit. */
  readonly cone: number;
  /** TSTRAIN, Composure damage: what that of the shooter widens a Spread by, at least 1. */
  readonly spreadFactor: number;
  /** Whether the shooter is an Unseen attacker. */
  readonly unseenAttacker: boolean;
  /** Whether the side of the shooter has a Contact of a target that is not Spotted. */
  readonly unspotted: boolean;
}

/** The circumstances that widen and narrow nothing. */
export const PLAIN_SHOT: ShotCircumstances = {
  cone: 1,
  spreadFactor: 1,
  unseenAttacker: false,
  unspotted: false,
};

/**
 * TCOMBAT, Firing cone: the two Spreads of one shot, in degrees: that by which it strays, and `trained`,
 * that of the same shot were it made by somebody whose Level factor is 1. Everybody aims where that one would, since
 * Shooting accuracy narrows a Firing cone and does not tell where to aim.
 */
export interface SpreadOfShot {
  readonly spread: number;
  readonly trained: number;
}

/**
 * TCOMBAT, Firing cone: the Spread of the weapon, times the Unsteadiness of the shooter, times what their
 * Composure damage widens it by, times `unseen_attacker_spread` where the shooter is an Unseen attacker, times
 * `unspotted_spread` where the target is not Spotted, times the Level factor of their Shooting accuracy, and at least
 * the `pellet_spread` of a Weapon handling that has one. VARIANT, Always hitting: the shots of whoever always hits stray
 * nowhere, those of a Weapon handling with pellets among them, and are aimed at what is seen.
 */
export function shotSpread(
  rules: ShotRules,
  handling: WeaponHandling,
  weaponSpread: number,
  unsteadiness: number,
  circumstances: ShotCircumstances,
): SpreadOfShot {
  if (circumstances.cone === 0) {
    return { spread: 0, trained: 0 };
  }
  const spread =
    weaponSpread *
    unsteadiness *
    circumstances.spreadFactor *
    (circumstances.unseenAttacker ? rules.unseenAttackerSpread / 100 : 1) *
    (circumstances.unspotted ? rules.unspottedSpread / 100 : 1);
  const least = handling.pelletSpread === null ? 0 : handling.pelletSpread / 100;
  return { spread: Math.max(least, spread * circumstances.cone), trained: Math.max(least, spread) };
}

/** What the Firing cones of the shots of a Shot type are worked out from, before its Aim starts. */
export interface AimConditions extends ShotCircumstances {
  /** Whether the shooter is Kneeling. */
  readonly kneeling: boolean;
  /** The Spread the weapon is settled with on the target; null when it is settled on another or on none. */
  readonly settled: number | null;
  /**
   * The Step type of the last Step of the shooter, with the Ticks from the Tick in which that Step took effect to the
   * start of the Aim; null for a shooter that has made no Step, or that counts as steady.
   */
  readonly lastStep: { readonly stepType: StepType; readonly since: number } | null;
}

/**
 * TCOMBAT, Spread: the Spread a weapon has once the whole Aim of a Shot type has narrowed it from `spread`, at a target
 * that makes no Step.
 */
export function aimedSpread(
  rules: ShotRules,
  handling: WeaponHandling,
  shotType: ShotType,
  kneeling: boolean,
  spread = startSpread(handling),
): number {
  const best = bestSpread(handling);
  const pace = aimPace(rules, handling, kneeling, 0);
  const aim = aimTime(rules, handling, shotType);
  let aimed = spread;
  for (let tick = 0; tick < aim; tick += 1) {
    aimed = narrowed(aimed, best, pace, handling);
  }
  return aimed;
}

/**
 * TCOMBAT, Spread: the Firing cones of the shots of each Fire of a Shot type, were its Aim to start now at a target that
 * makes no Step and nothing to disturb it: the Aim narrows the Spread of the weapon Tick by Tick as the fight would,
 * each Fire has the Unsteadiness of the Tick in which it takes effect, and each Fire but the last is followed by its
 * kick.
 */
export function fireSpreads(
  rules: ShotRules,
  handling: WeaponHandling,
  shotType: ShotType,
  conditions: AimConditions,
): SpreadOfShot[] {
  const { kneeling, lastStep } = conditions;
  const start = startSpread(handling);
  let spread = aimedSpread(rules, handling, shotType, kneeling, aimStart(conditions.settled, start));
  const spreads: SpreadOfShot[] = [];
  let sinceAim = aimTime(rules, handling, shotType);
  for (let fire = 0; fire < rules.shotTypes[shotType].fires; fire += 1) {
    sinceAim += fireTime(rules, fire);
    const unsteadiness =
      lastStep === null ? 1 : unsteadinessOf(rules, lastStep.stepType, lastStep.since + sinceAim);
    spreads.push(shotSpread(rules, handling, spread, unsteadiness, conditions));
    spread = kicked(rules, handling, spread, start, kneeling);
  }
  return spreads;
}
