/**
 * TCOMBAT, Tactical combat in the Session API: what a Combatant's shots would do, asked without letting time pass:
 * `getShotPicture`, where shots at a Combatant would end; `getAimSpreads`, the Spread an Aim gives Tick by Tick;
 * `getVolleys`, the Volleys a shooter makes one after another; and `getHitCounts`, how many of some shots hit. Each
 * is worked out by the rules the Ticks of a Tactical combat run, and draws no random outcome.
 */
import { tacticalCombatParametersOfValue, weaponHandlingsOfValues } from '../../../gdr/index.ts';
import { isRejection, malformed, reject, type Rejection } from '../../result.ts';
import { LEVEL_DEFAULT, LEVEL_MAX, levelFactor } from './attributes.ts';
import type { VoxelPoint, WeaponCarry } from './bodies.ts';
import {
  aimOf,
  aimPointOf,
  aimedAt,
  chanceToReach,
  hitChanceOf,
  shotLine,
  strayOf,
  traceShot,
  type Seen,
} from './fire.ts';
import { angleBetween } from './geometry.ts';
import { madeRaised, plainStepTimes, type StepType } from './movement.ts';
import {
  PLAIN_SHOT,
  TICK,
  aimPace,
  aimStart,
  aimTime,
  bestSpread,
  carryOfShot,
  carryTime,
  fireTime,
  handledBy,
  kicked,
  narrowed,
  shotSpread,
  startSpread,
  stepCrossing,
  tileDistance,
  unsteadinessOf,
  weaponHandlingOf,
  type ShotCircumstances,
  type SpreadOfShot,
  type WeaponHandling,
} from './shots.ts';
import { alwaysHits } from './stats.ts';
import type { TacticalContent } from './tactical-combat.ts';
import { SIDE_NAMES } from './map.ts';
import { bodyOfUnit, lineOfFire, pictureOf, simOf } from './tactical-sim.ts';
import {
  isMeasure,
  isRecord,
  isShotType,
  isStepType,
  isWhole,
  pointOfValue,
  tacticalCombatStateOf,
  tacticalRulesOf,
  type TacticalRules,
} from './tactical-state.ts';

// ---------------------------------------------------------------------------------------------------------------
// getShotPicture

/** Where the shots of one Spread would end, each share a Probability Round down to thousandths, from 0 to 1000. */
export interface ShotEnds {
  /** The Firing cone of the shot, in degrees. */
  readonly spread: number;
  /** The Aim point of a shot of the Spread, in Voxels: the one given, or else that of the rules. */
  readonly aimPoint: VoxelPoint;
  /** At the target: the Hit chance of the shot. */
  readonly hitChance: number;
  /** At another Combatant. */
  readonly combatant: number;
  /** At a Piece. */
  readonly piece: number;
  /** At the ground, or at the rim of the Combat map. */
  readonly groundOrRim: number;
}

/** TCOMBAT, Tactical combat in the Session API, `getShotPicture`: where shots at a Combatant would end. */
export interface ShotPicture {
  /** Whether the shooter sees some part of the target, i.e. whether it has a Line of fire to it. */
  readonly seesTarget: boolean;
  /** The distance from the shooter to the target, in Tiles. */
  readonly distance: number;
  /**
   * For each Spread asked about, in that order; none where no Aim point is given and the shooter sees nothing of the
   * target.
   */
  readonly ends: readonly ShotEnds[];
}

/** How many Spreads one `getShotPicture` is asked about at most. */
export const SHOT_PICTURE_SPREADS_MAX = 64;

/** TCOMBAT, Spread: the widest Spread a shot is asked about with, in degrees. */
export const SHOT_PICTURE_SPREAD_MOST = 90;
const SPREAD_MOST = SHOT_PICTURE_SPREAD_MOST;

/**
 * Into how many even parts the distances from the line to the Aim point are cut, within half the Spread and beyond it,
 * and into how many even bearings each, for the shots by which the share that does not hit is told apart.
 */
const STRAY_PARTS = 8;
const BEARINGS = 16;

/**
 * Where the shots of a Spread that do not hit the target would end: the shares of them that end at another Combatant,
 * at a Piece, and at the ground or the rim, from 0 to 1 together. They are told apart by shots traced as a shot of a
 * Fire is traced, along directions spread as a shot's random outcomes spread them: evenly over the parts of the
 * distance and over the bearings.
 */
function missedShares(
  aimed: Seen,
  spread: SpreadOfShot,
  ground: Parameters<typeof traceShot>[0],
  bodies: Parameters<typeof traceShot>[3],
  isTarget: (body: number) => boolean,
): { combatant: number; piece: number; groundOrRim: number } {
  let combatant = 0;
  let piece = 0;
  let groundOrRim = 0;
  for (const inner of [true, false]) {
    for (let part = 0; part < STRAY_PARTS; part += 1) {
      const stray = strayOf(inner, (part + 0.5) / STRAY_PARTS);
      for (let bearing = 0; bearing < BEARINGS; bearing += 1) {
        // Every other part is turned by half a bearing, so that no two lie on one line.
        const angle = ((bearing + 0.5 + (part % 2) * 0.5) / BEARINGS) * 2 * Math.PI;
        const end = traceShot(ground, aimed.weapon, shotLine(aimed, spread, stray, angle), bodies);
        const stop = end.stop;
        if (stop.kind === 'body') {
          if (!isTarget(stop.body)) {
            combatant += 1;
          }
        } else if (stop.kind === 'edge' || stop.kind === 'tile') {
          piece += 1;
        } else {
          groundOrRim += 1;
        }
      }
    }
  }
  const missed = combatant + piece + groundOrRim;
  return missed === 0
    ? { combatant: 0, piece: 0, groundOrRim: 1 }
    : { combatant: combatant / missed, piece: piece / missed, groundOrRim: groundOrRim / missed };
}

/**
 * TCOMBAT, Tactical combat in the Session API, `getShotPicture`: where shots of the Combatant `shooter` at the
 * Combatant `target` would end, with the shooter as it is, turned toward the target as an Aim turns it, and with each
 * Combatant of the other side as the side of the shooter knows it, i.e. by the Line of fire that its Hit chance reads,
 * which is that of a Hip shot where `fromHip` says so.
 * It returns for each Spread the Aim point, which is `aimPoint` where one is given and otherwise the Aim point of the
 * rules for a shot of that Spread, and the Probability, Round down to thousandths, that a shot ends at the target,
 * which is its Hit chance as a Fire has it, at another Combatant, at a Piece, and at the ground or at the rim. The
 * share that does not hit is told apart by shots traced as a Fire traces them; see `missedShares`. `trained` are the
 * Spreads of the same shots by somebody whose Level factor is 1, at whose Aim points everybody aims; the Spreads
 * themselves where none are given.
 */
export function shotPicture(
  content: TacticalContent,
  stateValue: unknown,
  shooterId: unknown,
  targetId: unknown,
  spreadsValue: unknown,
  aimPointValue: unknown,
  fromHip: unknown = false,
  trainedValue?: unknown,
): ShotPicture | Rejection {
  const state = tacticalCombatStateOf(stateValue, content);
  if (state === null) {
    return malformed('The state is not the state of a Tactical combat.');
  }
  if (
    !Array.isArray(spreadsValue) ||
    spreadsValue.length > SHOT_PICTURE_SPREADS_MAX ||
    !(spreadsValue as unknown[]).every((spread) => isMeasure(spread, 0, SPREAD_MOST))
  ) {
    return malformed(
      `A shot picture is asked for at most ${SHOT_PICTURE_SPREADS_MAX} Spreads, each from 0 to ${SPREAD_MOST} degrees.`,
    );
  }
  if (
    trainedValue !== undefined &&
    (!Array.isArray(trainedValue) ||
      trainedValue.length !== spreadsValue.length ||
      !(trainedValue as unknown[]).every((spread) => isMeasure(spread, 0, SPREAD_MOST)))
  ) {
    return malformed('The Spreads of somebody trained are as many as the Spreads.');
  }
  if (typeof fromHip !== 'boolean') {
    return malformed('A shot is made from the hip or not.');
  }
  const trained = (trainedValue ?? spreadsValue) as number[];
  const spreads = (spreadsValue as number[]).map((spread, place): SpreadOfShot => ({
    spread,
    trained: trained[place] ?? spread,
  }));
  const whole = simOf(state, content);
  const shooter = typeof shooterId === 'string' ? whole.byId.get(shooterId) : undefined;
  const shotAt = typeof targetId === 'string' ? whole.byId.get(targetId) : undefined;
  if (shooter === undefined || shotAt === undefined) {
    return reject('unknown_combatant', 'The Tactical combat has no such Combatant.');
  }
  const { side } = shooter.c;
  // TCOMBAT, Contacts: whom a shot is meant for, and the bodies in its way, are as the side of the shooter knows them.
  const sim = pictureOf(whole, side);
  const target = shotAt.c.side === side ? shotAt : (sim.byId.get(shotAt.c.id) ?? shotAt);
  const out = [shooter, target].find((unit) => !unit.able);
  if (out !== undefined) {
    return out === target && shotAt.able && target !== shotAt
      ? reject('no_contact', `The ${SIDE_NAMES[side]} has no Contact of ${target.c.name}.`)
      : reject('not_able_to_fight', `${out.c.name} is not Able to fight.`);
  }
  if (target.c.side === side) {
    return reject('not_of_the_other_side', `${shooter.c.name} shoots at a Combatant of the other side.`);
  }
  const seen = lineOfFire(sim, shooter, target, fromHip);
  const distance = tileDistance(shooter.c.tile, target.c.tile);
  let aimed: Seen;
  if (aimPointValue === undefined || aimPointValue === null) {
    if (!seen.visible) {
      return { seesTarget: false, distance, ends: [] };
    }
    aimed = seen;
  } else {
    const point = pointOfValue(aimPointValue, state.map);
    if (point === null) {
      return malformed('An Aim point is a point of the Combat map, in Voxels.');
    }
    const at = aimedAt(seen, point);
    if (at === null) {
      return reject(
        'aim_point_behind',
        'The Aim point does not lie ahead of the Weapon voxel of the shooter.',
      );
    }
    aimed = at;
  }
  // What a Fire's shots are stopped by: the bodies of every Combatant Able to fight but the shooter.
  const owners = sim.units.filter((unit) => unit.able && unit !== shooter);
  const bodies = owners.map((unit) => bodyOfUnit(sim, unit));
  const ends = spreads.map((shot): ShotEnds => {
    const { spread } = shot;
    const aimPoint = aimPointOf(aimed, shot.trained) as VoxelPoint;
    const hitChance = hitChanceOf(aimed, spread, shot.trained);
    if (hitChance >= 1000) {
      return { spread, aimPoint, hitChance, combatant: 0, piece: 0, groundOrRim: 0 };
    }
    const aim = aimOf(aimed, shot.trained);
    const missed = 1 - chanceToReach(aimed, aim.a, aim.b, spread);
    const shares = missedShares(aimed, shot, sim.ground.fire, bodies, (body) => owners[body] === target);
    return {
      spread,
      aimPoint,
      hitChance,
      combatant: Math.floor(1000 * missed * shares.combatant),
      piece: Math.floor(1000 * missed * shares.piece),
      groundOrRim: Math.floor(1000 * missed * shares.groundOrRim),
    };
  });
  return { seesTarget: seen.visible, distance, ends };
}

// ---------------------------------------------------------------------------------------------------------------
// getAimSpreads and getVolleys

/**
 * TCOMBAT, Tactical combat in the Session API, `getAimSpreads`: a shooter whose weapon is lowered and settled on no
 * target, not wounded and with no Composure damage: the levels of their Shooting accuracy and of their Reflexes, in
 * hundredths, the latter that of LEVEL_DEFAULT where it is not supplied, whether they are Kneeling, the Step type of a
 * Step that took effect as their Raise began, or null for none, and the Steps of their target: null for none, or Steps of
 * one Step type square to the line from the shooter at a distance in Tiles.
 */
export interface AimShooter {
  readonly shootingAccuracy: number;
  readonly reflexes?: number;
  readonly kneeling: boolean;
  readonly lastStepType: StepType | null;
  readonly targetSteps: { readonly stepType: StepType; readonly distance: number } | null;
}

/** TCOMBAT, Tactical combat in the Session API, `getAimSpreads`: the Spreads an Aim gives Tick by Tick. */
export interface AimSpreads {
  /**
   * The time of the Raise before the Aim: 0 for a shooter whose Step was a Cautious step, which makes none; before a Hip
   * shot that of what brings the weapon to the hip, which after a Cautious step is a Lower.
   */
  readonly raise: number;
  /** For each number of Ticks of the Aim, from 0 on, the Firing cone of the shot a Fire would then make, in degrees. */
  readonly spreads: readonly number[];
  /** The same of a shooter whose Level factor is 1, at whose Aim points every shooter aims. */
  readonly trained: readonly number[];
}

/** One Fire of `getVolleys`. */
export interface VolleyFire {
  /** The time at which it takes effect, counted from the start of the first Raise. */
  readonly time: number;
  /** The Volley it belongs to, from 0 for the first. */
  readonly volley: number;
  /** Its place among the Fires of its Volley, from 0 for the first. */
  readonly fire: number;
  /** The Firing cone of its shot, in degrees, and that of a shooter whose Level factor is 1. */
  readonly spread: number;
  readonly trained: number;
}

/** TCOMBAT, Tactical combat in the Session API, `getVolleys`: the Volleys a shooter makes one after another. */
export interface Volleys {
  /** The time of the first Raise, as `AimSpreads` gives it. */
  readonly raise: number;
  /**
   * For each time from 0 to the span, the Firing cone of a shot that the shooter would make then, in degrees, and that of a
   * shooter whose Level factor is 1.
   */
  readonly spreads: readonly number[];
  readonly trained: readonly number[];
  /** Each Fire made within the span, in order. */
  readonly fires: readonly VolleyFire[];
  /** The times of each Volley that begins its Aim within the span, in order. */
  readonly volleys: readonly VolleyTimes[];
}

/**
 * The times of one Volley of `getVolleys`, counted from the start of the first Raise: when its Aim begins, when the Aim
 * has taken effect and its Fires begin, when its last Fire takes effect and its Recover begins, and when the Recover
 * has taken effect. A time after the span is the time it would have.
 */
interface VolleyTimes {
  readonly aim: number;
  readonly fires: number;
  readonly recover: number;
  readonly end: number;
}

/** The most Ticks of an Aim that `getAimSpreads` is asked about. */
const AIM_SPREADS_TICKS_MAX = 10_000;

/** The longest span that `getVolleys` is asked about, in Ticks. */
export const VOLLEYS_SPAN_MAX = 100_000;

/** The farthest distance of a target that crosses the view of a shooter, in Tiles. */
const CROSSING_DISTANCE_MAX = 1000;

/** What `getAimSpreads` and `getVolleys` shoot by. */
interface ShootingAsked {
  /** The Weapon handling in the hands of the shooter. */
  readonly handling: WeaponHandling;
  readonly rules: TacticalRules;
  readonly shooter: AimShooter;
  readonly circumstances: ShotCircumstances;
}

/**
 * The Weapon handling, the TacticalCombatParameters, and the shooter that `getAimSpreads` and `getVolleys` shoot by, the
 * first two given as values with the properties of their GDRs, as a Tactical combat holds them, and read and checked as
 * `startTacticalCombat` reads and checks such values; or a rejection of a value that is not permitted.
 */
function shootingOf(
  content: TacticalContent,
  handlingValue: unknown,
  parametersValue: unknown,
  shooterValue: unknown,
): ShootingAsked | Rejection {
  const handlings = weaponHandlingsOfValues([handlingValue], content.weapons);
  if (!Array.isArray(handlings)) {
    return reject('value_not_permitted', `${handlings.problem}.`);
  }
  const parameters = tacticalCombatParametersOfValue(parametersValue);
  if ('problem' in parameters) {
    return reject('value_not_permitted', `${parameters.problem}.`);
  }
  const shooter = aimShooterOf(shooterValue);
  if (shooter === null) {
    return malformed(NOT_A_SHOOTER);
  }
  const rules = tacticalRulesOf(parameters);
  return {
    handling: handledBy(
      weaponHandlingOf(handlings[0] as (typeof handlings)[number]),
      levelFactor(rules, shooter.reflexes ?? LEVEL_DEFAULT),
    ),
    rules,
    shooter,
    circumstances: {
      ...PLAIN_SHOT,
      // Whoever asks stands for an Agent.
      cone: alwaysHits(content.variant, 'agents') ? 0 : levelFactor(rules, shooter.shootingAccuracy),
    },
  };
}

/** The shooter of `getAimSpreads` that a value holds, or null. */
function aimShooterOf(value: unknown): AimShooter | null {
  if (!isRecord(value)) {
    return null;
  }
  const { shootingAccuracy, reflexes = LEVEL_DEFAULT, kneeling, lastStepType, targetSteps } = value;
  if (
    !isWhole(shootingAccuracy, 0, LEVEL_MAX) ||
    !isWhole(reflexes, 0, LEVEL_MAX) ||
    typeof kneeling !== 'boolean' ||
    (lastStepType !== null && !isStepType(lastStepType))
  ) {
    return null;
  }
  if (targetSteps === null || targetSteps === undefined) {
    return { shootingAccuracy, reflexes, kneeling, lastStepType, targetSteps: null };
  }
  if (
    !isRecord(targetSteps) ||
    !isStepType(targetSteps['stepType']) ||
    !isWhole(targetSteps['distance'], 1, CROSSING_DISTANCE_MAX)
  ) {
    return null;
  }
  return {
    shootingAccuracy,
    reflexes,
    kneeling,
    lastStepType,
    targetSteps: { stepType: targetSteps['stepType'], distance: targetSteps['distance'] },
  };
}

const NOT_A_SHOOTER =
  'A shooter has a level of Shooting accuracy, is Kneeling or not, has the Step type of their last Step or none, and has a target who makes no Step or Steps of a Step type at a distance in Tiles from 1 to 1000.';

/**
 * TCOMBAT, Raise and Lower: the time in which a shooter whose weapon is lowered brings it to the height `to`. Where the
 * Step that took effect as that began was a Cautious step, the weapon was raised.
 */
const raiseOf = (
  rules: TacticalRules,
  handling: WeaponHandling,
  lastStepType: StepType | null,
  to: WeaponCarry,
): number =>
  carryTime(rules, handling, lastStepType !== null && madeRaised(lastStepType) ? 'raised' : 'lowered', to);

/**
 * TCOMBAT, Spread, Crossing: how fast a target that makes Steps of a Step type square to the line from the shooter
 * crosses its view: the angle between the centres of two Tiles side by side at that distance, divided by the time of
 * a Step in Time Units.
 */
function crossingOfSteps(rules: TacticalRules, steps: AimShooter['targetSteps']): number {
  if (steps === null) {
    return 0;
  }
  const angle = angleBetween(0, 0, steps.distance, 0, steps.distance, 1);
  return stepCrossing(angle, plainStepTimes(rules, steps.stepType).straight);
}

/**
 * TCOMBAT, Tactical combat in the Session API, `getAimSpreads`: the Firing cone of the shot that a Fire would make after
 * each Tick of an Aim, from 0 to `ticks` Ticks, and the time of the Raise before the Aim. The Aim starts once the
 * Raise has taken effect, from a weapon settled on no target, and narrows it at the pace that the crossing of the
 * target gives; the Fire after `k` Ticks of it takes effect a Tick later, with the Unsteadiness of that time since the
 * Raise began. With `fromHip` the Raise is that before a Hip shot, whose Aim takes no time. The shooter is no Unseen
 * attacker and has no Composure damage, and their target is Spotted.
 */
export function aimSpreads(
  content: TacticalContent,
  handlingValue: unknown,
  parametersValue: unknown,
  shooterValue: unknown,
  ticks: unknown,
  fromHip: unknown = false,
): AimSpreads | Rejection {
  const shooting = shootingOf(content, handlingValue, parametersValue, shooterValue);
  if (isRejection(shooting)) {
    return shooting;
  }
  if (!isWhole(ticks, 0, AIM_SPREADS_TICKS_MAX)) {
    return malformed(`An Aim is asked about for a whole number of Ticks from 0 to ${AIM_SPREADS_TICKS_MAX}.`);
  }
  if (typeof fromHip !== 'boolean') {
    return malformed('A shot is made from the hip or not.');
  }
  const { handling, rules, shooter, circumstances } = shooting;
  const { kneeling, lastStepType } = shooter;
  const raise = raiseOf(rules, handling, lastStepType, fromHip ? 'atHip' : 'raised');
  const best = bestSpread(handling);
  const pace = aimPace(rules, handling, kneeling, crossingOfSteps(rules, shooter.targetSteps));
  const spreads: number[] = [];
  const trained: number[] = [];
  let spread = aimStart(null, startSpread(handling));
  for (let tick = 0; tick <= ticks; tick += 1) {
    const fireAt = raise + tick + fireTime(rules, 0);
    const shot = shotSpread(
      rules,
      handling,
      spread,
      unsteadinessOf(rules, lastStepType, fireAt),
      circumstances,
    );
    spreads.push(shot.spread);
    trained.push(shot.trained);
    spread = narrowed(spread, best, pace, handling);
  }
  return { raise, spreads, trained };
}

/**
 * TCOMBAT, Tactical combat in the Session API, `getVolleys`: what the shooter of `getAimSpreads` makes with a Shot
 * type in `span` Ticks at a target that stays, as the Ticks of a Tactical combat would make it: its Raise, then Volleys
 * one after another. Each Volley is an Aim of the Shot type, which narrows the Spread of the weapon in each of its
 * Ticks; its Fires, the first a Tick after the Aim and each further one `burst_interval` after the one before it, each
 * with the Spread of the weapon times the Unsteadiness of its time, and each followed by its kick; and its Recover.
 * Each Volley after the first aims at once from the Spread the one before it left, or, where `lowered` is true, after a
 * Lower, which settles the weapon on no target, and a Raise. A Fire that would fall after `span` is left out.
 */
export function volleys(
  content: TacticalContent,
  handlingValue: unknown,
  parametersValue: unknown,
  shooterValue: unknown,
  shotType: unknown,
  span: unknown,
  lowered: unknown,
): Volleys | Rejection {
  const shooting = shootingOf(content, handlingValue, parametersValue, shooterValue);
  if (isRejection(shooting)) {
    return shooting;
  }
  if (!isShotType(shotType) || !isWhole(span, 0, VOLLEYS_SPAN_MAX) || typeof lowered !== 'boolean') {
    return malformed(
      `Volleys are asked about with a Shot type, a span of a whole number of Ticks from 0 to ${VOLLEYS_SPAN_MAX}, and whether the weapon is lowered between them.`,
    );
  }
  const { handling, rules, shooter, circumstances } = shooting;
  if (!handling.shotTypes.includes(shotType)) {
    return reject('shot_type_not_offered', 'The Weapon handling offers no such Shot type.');
  }
  const { kneeling, lastStepType } = shooter;
  const carry = carryOfShot(shotType);
  const raise = raiseOf(rules, handling, lastStepType, carry);
  const start = startSpread(handling);
  const best = bestSpread(handling);
  const pace = aimPace(rules, handling, kneeling, 0);
  const aim = aimTime(rules, handling, shotType);
  const { fires: firesEach } = rules.shotTypes[shotType];
  /** The Spread the weapon is settled with on the target; null while it is settled on none, as it has `start`. */
  let settled: number | null = null;
  const spreads: number[] = [];
  const trained: number[] = [];
  /** Writes the Firing cone of a shot at each time not written yet: that of the weapon, times the Unsteadiness. */
  const reach = (until: number): void => {
    for (let time = spreads.length; time <= Math.min(until, span); time += 1) {
      const spread =
        circumstances.cone === 0 ? 0 : (settled ?? start) * unsteadinessOf(rules, lastStepType, time);
      trained.push(spread);
      spreads.push(spread * circumstances.cone);
    }
  };
  const fires: VolleyFire[] = [];
  const times: VolleyTimes[] = [];
  let now = raise;
  reach(now);
  for (let volley = 0; now <= span; volley += 1) {
    // Aim: it settles the weapon on the target, and each of its Ticks narrows the Spread.
    const aimFrom = now;
    settled = aimStart(settled, start);
    reach(now);
    for (let tick = 0; tick < aim; tick += 1) {
      settled = narrowed(settled, best, pace, handling);
      now += TICK;
      reach(now);
    }
    const firesFrom = now;
    for (let fire = 0; fire < firesEach; fire += 1) {
      const at = now + fireTime(rules, fire);
      reach(at - TICK);
      if (at > span) {
        // The Fires left are made at their times after the span, which the times of the Volley count.
        now = at;
        for (let later = fire + 1; later < firesEach; later += 1) {
          now += fireTime(rules, later);
        }
        break;
      }
      const unsteadiness = unsteadinessOf(rules, lastStepType, at);
      fires.push({
        time: at,
        volley,
        fire,
        ...shotSpread(rules, handling, settled, unsteadiness, circumstances),
      });
      settled = kicked(rules, handling, settled, start, kneeling);
      now = at;
      reach(now);
    }
    // Recover; and where the weapon is lowered between the Volleys, a Lower, which settles it on no target, and a
    // Raise.
    const recoverFrom = now;
    now += handling.recover;
    times.push({ aim: aimFrom, fires: firesFrom, recover: recoverFrom, end: now });
    reach(now);
    if (lowered) {
      settled = null;
      now += carryTime(rules, handling, carry, 'lowered') + carryTime(rules, handling, 'lowered', carry);
      reach(now);
    }
  }
  reach(span);
  return { raise, spreads, trained, fires, volleys: times };
}

// ---------------------------------------------------------------------------------------------------------------
// getHitCounts

/** TCOMBAT, Tactical combat in the Session API, `getHitCounts`: how many of some shots hit. */
export interface HitCounts {
  /** For each k from 0 to the number of shots, the Probability that exactly k hit, Round down to thousandths. */
  readonly exactly: readonly number[];
  /** For each k from 0 to the number of shots, the Probability that at least k hit, Round down to thousandths. */
  readonly atLeast: readonly number[];
}

/** The most shots `getHitCounts` is asked about: the most Fires of a Shot type times the most `pellets`. */
export const HIT_COUNTS_SHOTS_MAX = 1500;

/**
 * TCOMBAT, Tactical combat in the Session API, `getHitCounts`: for shots that each hit or miss apart from the others,
 * each with its Hit chance in thousandths, the Probability that exactly k of them hit and that at least k of them hit,
 * for each k from 0 to their number. Each is worked out exactly, as a ratio of whole numbers, and then Round down to
 * thousandths, as a Hit chance is.
 */
export function hitCounts(hitChances: unknown): HitCounts | Rejection {
  if (
    !Array.isArray(hitChances) ||
    hitChances.length > HIT_COUNTS_SHOTS_MAX ||
    !(hitChances as unknown[]).every((chance) => isWhole(chance, 0, 1000))
  ) {
    return malformed(
      `Hit counts are asked about for at most ${HIT_COUNTS_SHOTS_MAX} Hit chances, each a whole number of thousandths from 0 to 1000.`,
    );
  }
  // The Probability that exactly k of the shots so far hit, each over 1000 to the power of their number.
  let exact: bigint[] = [1n];
  for (const chance of hitChances as number[]) {
    const hit = BigInt(chance);
    const miss = 1000n - hit;
    const next: bigint[] = [];
    for (let count = 0; count <= exact.length; count += 1) {
      next.push((exact[count] ?? 0n) * miss + (count > 0 ? (exact[count - 1] ?? 0n) * hit : 0n));
    }
    exact = next;
  }
  const divisor = 1000n ** BigInt(hitChances.length);
  const thousandths = (numerator: bigint): number => Number((numerator * 1000n) / divisor);
  const atLeast: number[] = [];
  let sum = 0n;
  for (let count = exact.length - 1; count >= 0; count -= 1) {
    sum += exact[count] ?? 0n;
    atLeast.unshift(thousandths(sum));
  }
  return { exactly: exact.map(thousandths), atLeast };
}
