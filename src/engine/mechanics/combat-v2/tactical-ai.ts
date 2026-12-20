/**
 * TAI: the Tactical AI, the same rules and numbers for both sides. A decision gives each Candidate Tile of a Combatant
 * a Tile score, settles the Tile the Combatant keeps or takes, and gives the Tactical order that follows: a Go to
 * another Tile, a Face that takes the body of the Tile it stands on, a Shoot or a Use explosive from that Tile, or a
 * Face toward the nearest opponent. It knows what the side of the Combatant knows: what decides here is handed the
 * Tactical combat as that side knows it (`pictureOf`), so nothing in this file asks what is hidden. Every number it
 * decides with is a value of TacticalAiParameters, held in the state.
 *
 * A Tile score and each of its terms is a Decimal quantity in health per Time Unit, held in hundredths. Each is
 * evaluated exactly, in whole numbers, and rounded once, as its formula says. A Damage rate reads the Estimated Hit
 * chance, in thousandths, from the tables of `estimate.ts`, and only a shot value reads the Hit chance itself.
 */
import {
  blastHarm,
  blastPlaceOf,
  bodyAmong,
  breakingOf,
  burnedTiles,
  facingOnceTurned,
  harms,
  inBlast,
  mayBreak,
  mayBurn,
  middleOf,
  mostBlastHarm,
  releaseRefusal,
  throwScatterOf,
  type BlastHarm,
  type BlastPlace,
} from './blast.ts';
import {
  BODY_HEIGHTS,
  WEAPON_VOXELS,
  stanceOf,
  type Body,
  type LookingStance,
  type Posture,
  type VoxelPoint,
} from './bodies.ts';
import { estimateOf, openChance, seenEstimateOf, spreadPlace } from './estimate.ts';
import { standingLayout, type Explosive } from './explosives.ts';
import {
  SLICES,
  aimOf,
  chanceToPass,
  chanceToReach,
  hitChanceOf,
  sightOf,
  spreadRadius,
  type Seen,
} from './fire.ts';
import { FACINGS, facingNearest, facingStep, rotatedFacing, shelterOnLine } from './geometry.ts';
import {
  POSTURES,
  UNREACHED,
  areaTiles,
  concealedWaysBy,
  hasCornerLean,
  hasSight,
  kneelingLeanIndex,
  kneelsUpAt,
  nearestByWay,
  pastDoors,
  pathField,
  postureIndex,
  seenByField,
  seenFrom,
  seerOn,
  sheltered,
  stepTimeAt,
  tileAt,
  tileIndex,
  waysFrom,
  type Ground,
  type Ways,
} from './ground.ts';
import { DIRECTIONS, SIDES, type Direction, type Side, type TilePosition } from './map.ts';
import type { StepType } from './movement.ts';
import { probeCount, probeEnd, probeStart, probing } from './probes.ts';
import { spreadFactor, stepTimesOf } from './strain.ts';
import { strikeChance, strikeReaches } from './strikes.ts';
import {
  EXACT,
  PLAIN_SHOT,
  TIME_UNIT,
  aimPace,
  aimTime,
  bestSpread,
  distanceOf,
  tileDistance,
  fireSpreads,
  floorDiv,
  kicked,
  shotSpread,
  shotTime,
  startSpread,
  type AimConditions,
  type ShotRules,
  type ShotType,
  type WeaponHandling,
} from './shots.ts';
import {
  bodyOfUnit,
  decidesFor,
  inFrontOf,
  isSpotted,
  leanTileOf,
  lineOfFire,
  orderOf,
  orderedTo,
  pictureOf,
  postureOf,
  teamLeaderOf,
  tileBehind,
  tilesInUse,
  type Sim,
  type Unit,
} from './tactical-sim.ts';
import {
  damageRateBound,
  halfOf,
  type FireTeamHalf,
  explosiveTokensHeld,
  isDucking,
  type Stance,
  type TacticalAiRules,
  type TacticalOrderRequest,
  type SettledBy,
  type TracedTile,
  type Task,
  type TacticalFlank,
} from './tactical-state.ts';
import { piecesBeside, voxelGroundAfter } from './voxels.ts';

/**
 * TAI: every Path and every way of these rules is measured in Standard steps: a Path in those of the Combatant, and a
 * way, which is the same for every Combatant, in those that its Attributes and its Suppression change nothing of.
 */
const STEP_TYPE: StepType = 'standard';

/** The places in `POSTURES` of the body that neither kneels nor leans, and of the Kneeling body with no Lean. */
const UPRIGHT_BODY = 0;
const KNEELING_BODY = 5;

/**
 * TAI, Tactical order of a decision, shot value: the share of its whole Suppression that a shot adds which passes at
 * half the suppression_radius.
 */
const HALF_WAY = 0.5;

/** TAI, Tile score: one Candidate Tile with its Tile score and each term of it, each in hundredths. */
export interface TileScore {
  readonly tile: TilePosition;
  /**
   * Round down to hundredths(Offence − Caution × Exposure − Travel + Pull − Spacing + Shelter + field_of_fire_weight ×
   * Field of fire).
   */
  readonly score: number;
  readonly offence: number;
  readonly exposure: number;
  readonly travel: number;
  readonly pull: number;
  readonly spacing: number;
  readonly shelter: number;
  /** TAI, Field of fire: the share of the Approach Tiles of the Tile that a Combatant on it would see. */
  readonly fieldOfFire: number;
  /** TAI, Body on a Tile: the body the Tile is weighed with: whether it is Kneeling, and its Lean. */
  readonly kneeling: boolean;
  readonly lean: Direction | null;
  /** TAI, Sheltered Tiles: whether it is a Sheltered Tile for the Combatant. */
  readonly sheltered: boolean;
}

/** TAI, Tactical AI in the Session API: the Tile scores of a Combatant, and the Tile a decision would settle on. */
export interface TileScores {
  readonly combatant: string;
  readonly stance: Stance;
  readonly task: Task;
  /** The Caution of the Combatant, in hundredths. */
  readonly caution: number;
  /** Whether it stands in a Firing position, has its move of the Bound to make, keeps its Tile, or none of these. */
  readonly bound: BoundState;
  /** Its Candidate Tiles: the Tile it stands on, then the others in the order of the time of the Path to each. */
  readonly tiles: readonly TileScore[];
  /**
   * Every other Tile to which a Path of at most reach_time leads, or, where the whole Combat map was asked for, to
   * which a Path leads at all, in that order, with the Tile score it would have as a Candidate Tile. No decision
   * weighs them.
   */
  readonly others: readonly TileScore[];
  /** The Tile that a decision made on the state would have the Combatant keep or take. */
  readonly chosen: TilePosition;
  /** TAI, Pull: the Tile to which its way left leads; null where it has none. */
  readonly goal: TilePosition | null;
}

/**
 * TAI, Firing positions and Bounding overwatch: whether a Combatant stands in a Firing position, so that it keeps its
 * Tile, or else has not made its move of the Bound, or keeps its Tile until the Bound ends; null for one of which none
 * holds, e.g. one that is Holding.
 */
export type BoundState = 'firingPosition' | 'moveToMake' | 'keepsTile' | null;

/**
 * TAI, Damage rate: one Shot type as a shooter makes it: its time, and for each of its Fires the part that the Spread
 * of its shot gives of the place in an Open Hit chance table, to which the length of the line adds its own part; see
 * `spreadPlace`.
 */
export interface ShotPlan {
  /** The time of the Aim, of the Fires, and of the Recover. */
  readonly time: number;
  readonly places: Float64Array;
}

/** The Shot types that a Weapon handling offers, for a shooter that is not Kneeling, and for a Kneeling one. */
interface HandlingPlans {
  readonly standing: readonly ShotPlan[];
  readonly kneeling: readonly ShotPlan[];
}

/** TAI, Damage rate: what the Damage rates of one shooter are formed from. */
export interface ShooterPlans extends HandlingPlans {
  /** The Attribute factor of its `shooting_accuracy`, in hundredths. */
  readonly accuracy: number;
  readonly damage: number;
}

/**
 * TAI, Damage rate, Hit chance: the Spreads of the Fires of a Shot type for a shot that starts anew and that nothing
 * disturbs: the weapon is settled on no target when the Aim starts, the target makes no Step, the Unsteadiness of the
 * shooter and its Spread factor are 1, and it counts as no Unseen attacker. The Aim narrows the Spread at one pace
 * throughout, so what its Ticks come to is formed at once.
 */
function planOf(
  rules: ShotRules,
  handling: WeaponHandling,
  shotType: ShotType,
  accuracy: number,
  kneeling: boolean,
): ShotPlan {
  const start = startSpread(handling, accuracy);
  const best = bestSpread(handling, accuracy);
  const pace = aimPace(rules, handling, accuracy, kneeling, 0);
  const aim = aimTime(rules, handling, shotType);
  const fires = rules.shotTypes[shotType].fires;
  const places = new Float64Array(fires);
  let spread = best + (start - best) * Math.pow(0.5, (aim * pace) / handling.aimHalfTime);
  for (let fire = 0; fire < fires; fire += 1) {
    places[fire] = spreadPlace(shotSpread(rules, handling, spread, 1, PLAIN_SHOT));
    spread = kicked(rules, handling, spread, start, kneeling);
  }
  return { time: shotTime(rules, handling, shotType), places };
}

/** The plans of each Weapon handling, by the rules they were formed by and by the accuracy of the shooter. */
const plansKept = new WeakMap<
  WeaponHandling,
  { readonly rules: ShotRules; readonly byAccuracy: Map<number, HandlingPlans> }
>();

/** TAI, Damage rate: what the Damage rates of a Combatant as a shooter are formed from, as its values stand. */
export function plansOf(sim: Sim, unit: Unit): ShooterPlans {
  const { handling, weaponDamage } = unit.c;
  const accuracy = unit.factors.shootingAccuracy;
  let kept = plansKept.get(handling);
  if (kept === undefined || kept.rules !== sim.rules) {
    kept = { rules: sim.rules, byAccuracy: new Map() };
    plansKept.set(handling, kept);
  }
  let plans = kept.byAccuracy.get(accuracy);
  if (plans === undefined) {
    const plan = (kneeling: boolean): ShotPlan[] =>
      handling.shotTypes.map((shotType) => planOf(sim.rules, handling, shotType, accuracy, kneeling));
    plans = { standing: plan(false), kneeling: plan(true) };
    kept.byAccuracy.set(accuracy, plans);
  }
  return { accuracy, damage: weaponDamage, standing: plans.standing, kneeling: plans.kneeling };
}

/**
 * TAI, Damage rate, in hundredths: the greatest that a Shot type offered by the Weapon handling of the shooter gives,
 *
 *     Round down to hundredths(Σ over each Fire of (hit chance) / 1000 × effective weapon damage × 10 / time)
 *
 * The time is in Ticks, of which a Time Unit has 10, so the Damage rate in hundredths is Round down(Σ hit chance ×
 * effective weapon damage / time). The hit chance of each Fire is its Estimated Hit chance, Round down(Open Hit
 * chance × shown share × clear weapon): the Open Hit chance is what `table` gives at the place of the Fire, to which
 * the length of the line adds `length`, and the shown share times the clear weapon is `shown`, in hundredths.
 */
export function damageRateOf(
  plans: readonly ShotPlan[],
  damage: number,
  table: Uint16Array,
  length: number,
  shown: number,
): number {
  if (shown === 0) {
    return 0;
  }
  let best = 0;
  for (const plan of plans) {
    const { places } = plan;
    let hits = 0;
    for (let fire = 0; fire < places.length; fire += 1) {
      hits += floorDiv(openChance(table, (places[fire] as number) + length) * shown, 100);
    }
    const rate = floorDiv(hits * damage, plan.time);
    if (rate > best) {
      best = rate;
    }
  }
  return best;
}

/**
 * TAI, Damage rate, in hundredths, by Estimated Hit chances, of a shooter that makes the Shot types `plans` with the
 * effective weapon damage `damage` from a Tile with a body at a target on another Tile with a body, each body a place
 * in `POSTURES`. `fixed` says which of the two stays put while the Tactical AI weighs many Tiles of the other, and
 * `range` is the Sight range of the shooter.
 */
export function estimatedRate(
  ground: Ground,
  plans: readonly ShotPlan[],
  damage: number,
  from: number,
  fromPosture: number,
  to: number,
  toPosture: number,
  fixed: 'shooter' | 'target',
  range: number,
): number {
  if (from === to) {
    // A Tile that an opponent is leaving by a Step: no two bodies stand on one Tile, so none shoots at the other.
    return 0;
  }
  const { table, length, shown } = estimateOf(ground, from, fromPosture, to, toPosture, fixed, range);
  return damageRateOf(plans, damage, table, length, shown);
}

/**
 * TAI, Plans, Places: the Damage rate that `estimatedRate` gives, but by what the shooter really
 * sees of the target past every Piece between them.
 */
export function seenRate(
  ground: Ground,
  plans: readonly ShotPlan[],
  damage: number,
  from: number,
  fromPosture: number,
  to: number,
  toPosture: number,
  fixed: 'shooter' | 'target',
  range: number,
): number {
  const { table, length, shown } = seenEstimateOf(ground, from, fromPosture, to, toPosture, fixed, range);
  return damageRateOf(plans, damage, table, length, shown);
}

/**
 * TAI, Damage rate, in hundredths, of a Combatant that stands on a Tile with a body against another that stands on
 * another Tile with a body, each body a place in `POSTURES`, by Estimated Hit chances.
 */
export function damageRate(
  sim: Sim,
  shooter: Unit,
  from: number,
  fromPosture: number,
  to: number,
  toPosture: number,
): number {
  const plans = plansOf(sim, shooter);
  return estimatedRate(
    sim.ground,
    (POSTURES[fromPosture] as { kneeling: boolean }).kneeling ? plans.kneeling : plans.standing,
    plans.damage,
    from,
    fromPosture,
    to,
    toPosture,
    'shooter',
    shooter.sightRange,
  );
}

/**
 * TAI, Caution, in hundredths:
 *
 *     Round down to hundredths(caution × (1 + wounded_caution × (1 − current health / `health`))
 *                              × (1 + suppressed_caution × Suppression / 100) × Task factor)
 */
export function cautionOf(ai: TacticalAiRules, unit: Unit): number {
  const c = unit.c;
  const taskFactor =
    c.task === 'holding'
      ? ai.holdPositionCaution
      : c.task === 'fallingBack'
        ? ai.fallBackCaution
        : ai.advanceCaution;
  // With the current health in hundredths h and the `health` m, 1 − h / (100 × m) is (100 × m − h) / (100 × m),
  // and with the Suppression in hundredths s, the third factor is (10⁶ + suppressed_caution × s) / 10⁶. So the Caution
  // in hundredths is caution × Task factor × (10⁴ × m + wounded_caution × (100 × m − h)) × (10⁶ + suppressed_caution ×
  // s) / (10¹² × m).
  const max = BigInt(c.attributes.health);
  const lost = 100n * max - BigInt(c.healthHundredths);
  return Number(
    (BigInt(ai.caution) *
      BigInt(taskFactor) *
      (10_000n * max + BigInt(ai.woundedCaution) * lost) *
      (1_000_000n + BigInt(ai.suppressedCaution) * BigInt(c.suppressionHundredths))) /
      (1_000_000_000_000n * max),
  );
}

/**
 * TAI, Pull: how far, in Tiles, a Combatant sees an opponent in range: as far as the range of its Weapon handling, and
 * no further than its Sight range.
 */
export const reachOf = (unit: Unit): number => Math.min(unit.c.handling.range, unit.sightRange);

/**
 * TAI, Pull: the Tiles a Combatant can stand on that would have the Tile `foe` in sight at a distance of at most
 * `reach`, i.e. those from which a Combatant with that reach would see the opponent there in range.
 */
export const tilesWithinReach = (ground: Ground, foe: number, reach: number): Int32Array =>
  seenFrom(ground, seerOn(ground, foe, reach)).filter((tile) => ground.open[tile] === 1);

/**
 * TAI, Pull: whether a Combatant would see an opponent in range from the Tile it stands on: that Tile would have the
 * Tile of the opponent in sight and lies at a distance of at most the range of its Weapon handling from it.
 */
export const seesInRange = (sim: Sim, unit: Unit, foe: Unit): boolean =>
  hasSight(sim.ground, unit.at, foe.at, reachOf(unit));

/**
 * TAI, Firing positions: what a Combatant would deal to an opponent from the Tile it stands on: its Damage rate from
 * there, Kneeling or not, whichever is greater, and with no Lean, as its Offence counts it, whether or not the opponent
 * is Masked.
 */
export function dealtFromHere(sim: Sim, unit: Unit, foe: Unit): number {
  if (!hasSight(sim.ground, unit.at, foe.at, unit.sightRange)) {
    return 0;
  }
  const body = postureIndex(postureOf(foe));
  const rate = Math.max(
    damageRate(sim, unit, unit.at, UPRIGHT_BODY, foe.at, body),
    damageRate(sim, unit, unit.at, KNEELING_BODY, foe.at, body),
  );
  return floorDiv(rate * certaintyOf(sim, foe), 100);
}

/** TAI, Firing positions: whether a Combatant would deal enough to an opponent from the Tile it stands on. */
const dealsEnough = (sim: Sim, unit: Unit, foe: Unit): boolean =>
  dealtFromHere(sim, unit, foe) >= sim.ai.firingPositionOffence;

/**
 * TAI, Firing positions: whether an opponent is Open to a Combatant: the Combatant would deal enough to it from the
 * Tile it stands on, and the Tile of the opponent does not shelter it against the Combatant.
 */
export const isOpenTo = (sim: Sim, unit: Unit, foe: Unit): boolean =>
  !sheltered(sim.ground, foe.at, unit.at) && dealsEnough(sim, unit, foe);

/**
 * TAI, Firing positions: whether a Combatant has an Open shot at one of `foes`: one that is Open to it, and that does
 * not have the Tile of the Combatant in front of it or is at a distance of at most flank_halt_distance from it.
 */
const hasOpenShot = (sim: Sim, unit: Unit, foes: readonly Unit[]): boolean =>
  foes.some(
    (foe) =>
      (!inFrontOf(sim, foe, unit.c.tile) ||
        tileDistance(unit.c.tile, foe.c.tile) <= sim.ai.flankHaltDistance) &&
      isOpenTo(sim, unit, foe),
  );

/**
 * TAI, Flanking, Under fire: whether a Combatant makes its Fire team have an opponent Under fire, where it goes
 * forward: it would see the opponent in range from the Tile it stands on, or deal enough to it from there.
 */
export const hasUnderFire = (sim: Sim, unit: Unit, foe: Unit): boolean =>
  seesInRange(sim, unit, foe) || dealsEnough(sim, unit, foe);

/** TAI, Fire teams: whether a Combatant goes forward: its Task is Advancing, Bounding, Overwatching, or Flanking. */
export const isForward = (unit: Unit): boolean => unit.c.task !== 'holding' && unit.c.task !== 'fallingBack';

/**
 * TAI, Flanking, Under fire: the opponents of `foes` that the Combatants `team` of one Fire team, those Able to fight,
 * have Under fire: each that at least one of them that goes forward would see in range or deal enough to.
 */
export const underFireOf = (sim: Sim, team: readonly Unit[], foes: readonly Unit[]): Unit[] =>
  foes.filter((foe) => team.some((unit) => isForward(unit) && hasUnderFire(sim, unit, foe)));

/**
 * TAI, Flanking: the flank that a Combatant with a Stance takes part in, i.e. that of the Combatants with the Stance
 * Flank, or with the Stance Advance that of its Fire team; null where its side has no such flank.
 */
export function flankOf(sim: Sim, unit: Unit, stance: Stance = unit.c.stance): TacticalFlank | null {
  if (stance !== 'flank' && stance !== 'advance') {
    return null;
  }
  const team = stance === 'flank' ? null : unit.c.fireTeam;
  return sim.tacticians[unit.c.side].flanks.find((flank) => flank.fireTeam === team) ?? null;
}

function gcd(a: number, b: number): number {
  let x = a;
  let y = b;
  while (y !== 0) {
    const rest = x % y;
    x = y;
    y = rest;
  }
  return x;
}

/** How far the Tile toward each of `DIRECTIONS` lies, in columns and in rows. */
const DIRECTION_STEPS: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

/** The Fields of fire kept, by the ground they read, each by `fieldOfFireKey`: for each Tile, in hundredths; -1 while unknown. */
const fieldsOfFireKept = new WeakMap<Ground, Map<number, Int16Array>>();

/**
 * TAI, Field of fire, in hundredths, of a Tile against the nearest opponent standing on the Tile `nearest`:
 *
 *     Field of fire = Round down to hundredths(Approach Tiles in Line of sight / Approach Tiles)
 *
 * The Approach Tiles are the Tiles a Combatant can stand on, at a distance of at most `reach` from the Tile, nearer
 * than it to `nearest`, whose column and row are both even. One is in Line of sight where the Tile, or the Tile toward
 * which a Lean past a corner of the Tile goes, would have it in sight for a Combatant with the Sight range `range`. It
 * is 0 where the Tile has no Approach Tile. It depends on the ground, the two Tiles, and the two distances alone, so a
 * ground keeps it.
 */
export function fieldOfFire(
  ground: Ground,
  tile: number,
  nearest: number,
  reach: number,
  range: number,
): number {
  let kept = fieldsOfFireKept.get(ground);
  if (kept === undefined) {
    kept = new Map();
    fieldsOfFireKept.set(ground, kept);
  }
  // An Approach Tile lies at most `reach` + 1 from a Tile that is looked from, so no Sight range past that matters.
  const key = (nearest * 1024 + reach) * 1024 + Math.min(range, reach + 1);
  let known = kept.get(key);
  if (known === undefined) {
    known = new Int16Array(ground.size).fill(-1);
    kept.set(key, known);
  }
  const value = known[tile] as number;
  if (value >= 0) {
    return value;
  }
  const found = fieldOfFireOf(ground, tile, nearest, reach, range);
  known[tile] = found;
  return found;
}

/** TAI, Field of fire: as `fieldOfFire`, worked out anew rather than kept by the ground. */
export function fieldOfFireOf(
  ground: Ground,
  tile: number,
  nearest: number,
  reach: number,
  range: number,
): number {
  const { width, height, open } = ground;
  const x = tile % width;
  const y = (tile - x) / width;
  const ox = nearest % width;
  const oy = (nearest - ox) / width;
  const here = distanceOf(x - ox, y - oy);
  const looks = [tile];
  for (let direction = 0; direction < DIRECTIONS.length; direction += 1) {
    if (hasCornerLean(ground, tile, direction)) {
      const [dx, dy] = DIRECTION_STEPS[direction] as readonly [number, number];
      looks.push(tile + dy * width + dx);
    }
  }
  let count = 0;
  let seen = 0;
  const firstY = Math.max(0, y - reach);
  const firstX = Math.max(0, x - reach);
  for (let ay = firstY + (firstY % 2); ay <= Math.min(height - 1, y + reach); ay += 2) {
    for (let ax = firstX + (firstX % 2); ax <= Math.min(width - 1, x + reach); ax += 2) {
      const approach = ay * width + ax;
      if (
        open[approach] !== 1 ||
        distanceOf(ax - x, ay - y) > reach ||
        distanceOf(ax - ox, ay - oy) >= here
      ) {
        continue;
      }
      count += 1;
      // The sight of an Approach Tile is asked from it, since there are fewer Approach Tiles than Tiles weighed.
      if (looks.some((look) => hasSight(ground, approach, look, range))) {
        seen += 1;
      }
    }
  }
  return count === 0 ? 0 : floorDiv(100 * seen, count);
}

/**
 * TAI, Masked opponents: one that may stand in the way of a shot: the Tile it stands on, and how high its body is, in
 * Voxels.
 */
export interface InTheWay {
  readonly at: number;
  readonly top: number;
}

/**
 * TAI, Masked opponents: the least height of a Weapon voxel, counted in Voxels from the ground, from which a shot from
 * the Tile `from` at a body `height` Voxels high on the Tile `to` passes over one in its way; 0 where that one stands
 * aside.
 *
 * It stands in the way where the middle of its Tile lies between the two, at a distance of less than half a Tile from
 * the straight line between their centres; and the shot passes over it where the straight line from the Weapon voxel to
 * the middle of the height of the target is higher than its body there. Each Tile is an index of a ground `width` Tiles
 * wide.
 */
export function heightOver(width: number, by: InTheWay, from: number, to: number, height: number): number {
  const fromX = from % width;
  const fromY = (from - fromX) / width;
  const lineX = (to % width) - fromX;
  const lineY = Math.floor(to / width) - fromY;
  const x = (by.at % width) - fromX;
  const y = Math.floor(by.at / width) - fromY;
  const along = x * lineX + y * lineY;
  const square = lineX * lineX + lineY * lineY;
  if (along <= 0 || along >= square) {
    return 0;
  }
  const aside = x * lineY - y * lineX;
  if (4 * aside * aside >= square) {
    return 0;
  }
  // A line from the height w to height / 2 is w + (height / 2 − w) × along / square high over the middle of that Tile.
  return Math.max(0, Math.floor((2 * by.top * square - height * along) / (2 * (square - along))) + 1);
}

/**
 * TAI, Masked opponents: how high the body of a Combatant on a Tile is, in Voxels, and its Weapon voxel, by how it
 * holds itself.
 */
const stanceAt = (ground: Ground, at: number, kneeling: boolean, ducking = false): LookingStance =>
  stanceOf(kneeling, kneeling && !ducking && kneelsUpAt(ground, tileAt(ground, at)));

/** TCOMBAT, Bodies, Height: how high the body of a Combatant is as it stands, in Voxels. */
const heightOfUnit = (sim: Sim, unit: Unit): number =>
  BODY_HEIGHTS[stanceAt(sim.ground, unit.at, unit.c.kneeling, isDucking(unit.c))];

/** TCOMBAT, Bodies, Weapon voxel: how high the Weapon voxel of a Combatant is as it stands, in Voxels. */
const weaponHeightOfUnit = (sim: Sim, unit: Unit): number =>
  WEAPON_VOXELS[stanceAt(sim.ground, unit.at, unit.c.kneeling, isDucking(unit.c))];

/**
 * TAI, Masked opponents: where the others of the side of a Combatant may stand in its way: each on the Tile on which it
 * stands with the body it has, or the one that its Face names, and Kneeling on the Tile that its Go to names.
 */
function othersInTheWay(sim: Sim, others: readonly Unit[]): InTheWay[] {
  const { ground } = sim;
  const standing: InTheWay[] = [];
  for (const other of others) {
    const order = orderOf(sim, other);
    const kneeling = order !== null && order.kind === 'face' ? order.kneeling : other.c.kneeling;
    standing.push({
      at: other.at,
      top: BODY_HEIGHTS[stanceAt(ground, other.at, kneeling, isDucking(other.c))],
    });
    const to = orderedTo(sim, other);
    if (to >= 0 && to !== other.at) {
      standing.push({ at: to, top: BODY_HEIGHTS[stanceAt(ground, to, true)] });
    }
  }
  return standing;
}

/**
 * TAI, Masked opponents: whether an opponent is Masked for a Combatant by some of `inTheWay`, as the Combatant stands:
 * with the body it has, from its Tile or, with a Lean, from the Tile toward which it leans.
 */
export function isMaskedBy(
  sim: Sim,
  unit: Unit,
  foe: Unit,
  at: number,
  inTheWay: readonly InTheWay[],
): boolean {
  if (inTheWay.length === 0) {
    return false;
  }
  const leansOver = leanTileOf(sim, unit);
  const from = leansOver >= 0 ? leansOver : unit.at;
  const weapon = weaponHeightOfUnit(sim, unit);
  const height = heightOfUnit(sim, foe);
  return inTheWay.some((by) => weapon < heightOver(sim.ground.width, by, from, at, height));
}

/** Whether a Combatant would have an opponent on a Tile in sight as it stands, whichever way it faces. */
const seesOn = (sim: Sim, unit: Unit, at: number): boolean => {
  const leansOver = leanTileOf(sim, unit);
  return hasSight(sim.ground, leansOver >= 0 ? leansOver : unit.at, at, unit.sightRange);
};

/**
 * TAI, Reactions, Masked opponents: whether an opponent that a Combatant would have in sight as it stands is Masked for
 * it by one of the others of its side.
 */
export function facesMasked(sim: Sim, unit: Unit): boolean {
  const { foes, others } = sidesOf(sim, unit);
  const inTheWay = othersInTheWay(sim, others);
  return foes.some(
    (foe) => !foe.standIn && seesOn(sim, unit, foe.at) && isMaskedBy(sim, unit, foe, foe.at, inTheWay),
  );
}

/**
 * TAI, Reactions, Masked opponents: whether an opponent that was Masked for a Combatant, which stands as it stood, is
 * so no more, and it would have that opponent in sight. `before` is where the others of its side stood and how high
 * each was, `now` where they stand, and `gone` those of `before` that are not among `now`: for an opponent that stands
 * where it stood, only one of them can have cleared the way. `foes` are the opponents that its side knows of, each with
 * the Tile on which it stood.
 */
export function hasClearedWay(
  sim: Sim,
  unit: Unit,
  before: readonly InTheWay[],
  gone: readonly InTheWay[],
  now: readonly InTheWay[],
  foes: readonly { readonly foe: Unit; readonly was: number }[],
): boolean {
  return foes.some(
    ({ foe, was }) =>
      isMaskedBy(sim, unit, foe, was, foe.at === was ? gone : before) &&
      !isMaskedBy(sim, unit, foe, foe.at, now) &&
      seesOn(sim, unit, foe.at),
  );
}

/** TAI, Masked opponents: where a Combatant stands and how high its body is. */
export const inTheWayOf = (sim: Sim, unit: Unit, at: number, kneeling: boolean): InTheWay => ({
  at,
  top: BODY_HEIGHTS[stanceAt(sim.ground, at, kneeling, isDucking(unit.c))],
});

/** The place in `FACINGS` of the Step that goes `1 + dx` columns and `1 + dy` rows, at `3 × (1 + dy) + 1 + dx`. */
const FACING_OF_STEP: readonly number[] = [7, 0, 1, 6, -1, 2, 5, 4, 3];

/**
 * TAI, Offence and Exposure, Damage rate a few Tiles on: the Tile from which an opponent on the Tile `from` would shoot
 * at the Tile `to`: the first Tile at a distance of at least `distance` from `from` that the straight line from the
 * centre of `from` to the centre of `to` passes over, or the last Tile before it that the line reaches without crossing
 * a Piece that a Step cannot pass, and `from` where `to` is nearer than `distance`. It is never `to`: where the
 * line comes to `to` first, it is the Tile before it.
 *
 * The line is walked from Tile to Tile in half Tiles, as Line of sight walks it: it goes to the Tile beside across the
 * grid line it meets first, and across a corner of four Tiles to the Tile beyond the corner where it meets both at
 * once.
 */
export function foresightTile(ground: Ground, from: number, to: number, distance: number): number {
  const { width } = ground;
  const fx = from % width;
  const fy = (from - fx) / width;
  const tx = to % width;
  const ty = (to - tx) / width;
  if (distance === 0 || distanceOf(tx - fx, ty - fy) < distance) {
    return from;
  }
  const sx = Math.sign(tx - fx);
  const sy = Math.sign(ty - fy);
  const dx = 2 * Math.abs(tx - fx);
  const dy = 2 * Math.abs(ty - fy);
  let at = from;
  let crossedX = 0;
  let crossedY = 0;
  for (;;) {
    // The line meets the next grid line between columns after (2 × crossedX + 1) / dx of its length, and the next one
    // between rows after (2 × crossedY + 1) / dy of it.
    let mx = 0;
    let my = 0;
    if (dx === 0) {
      my = sy;
    } else if (dy === 0) {
      mx = sx;
    } else {
      const acrossColumn = (2 * crossedX + 1) * dy;
      const acrossRow = (2 * crossedY + 1) * dx;
      mx = acrossColumn <= acrossRow ? sx : 0;
      my = acrossRow <= acrossColumn ? sy : 0;
    }
    const facing = FACING_OF_STEP[3 * (1 + my) + 1 + mx] as number;
    const next = at + my * width + mx;
    if ((ground.stepTo[at * 8 + facing] as number) < 0 || next === to) {
      return at;
    }
    at = next;
    crossedX += mx === 0 ? 0 : 1;
    crossedY += my === 0 ? 0 : 1;
    if (distanceOf(crossedX, crossedY) >= distance) {
      return at;
    }
  }
}

/**
 * TAI, Offence and Exposure, Damage rate a few Tiles on: for one opponent as it stands, the Tile from which it would
 * shoot at each Tile a few Tiles on, and its Damage rate from there, standing and with no Lean, against a Combatant on
 * each Tile with each body. It holds while the opponent keeps its Tile, its Weapon handling, its accuracy, its Sight
 * range, and its effective weapon damage, and while the ground keeps its Pieces.
 */
interface Foresight {
  readonly at: number;
  readonly sightRange: number;
  readonly handling: WeaponHandling;
  readonly accuracy: number;
  readonly damage: number;
  readonly distance: number;
  readonly plans: readonly ShotPlan[];
  /** For each Tile: the Tile the opponent would shoot at it from; -1 while unknown. */
  readonly from: Paged;
  /** At `10 × tile + body`: the Damage rate from there, in hundredths; -1 while unknown. */
  readonly rates: Paged;
}

/**
 * A whole number of 0 or more for each place, -1 until it is set, held in pages of `PAGE` places, each made the first
 * time one of its places is set: a decision reads a few hundred places near the Combatant of the many a ground has,
 * so that one made anew for each opponent that moves, and for all after a Blast, costs little.
 */
interface Paged {
  readonly pages: (Int32Array | undefined)[];
}

const PAGE_BITS = 8;
const PAGE = 1 << PAGE_BITS;

const paged = (): Paged => ({ pages: [] });

function pagedAt(store: Paged, place: number): number {
  const page = store.pages[place >> PAGE_BITS];
  return page === undefined ? -1 : (page[place & (PAGE - 1)] as number);
}

function setPaged(store: Paged, place: number, value: number): void {
  let page = store.pages[place >> PAGE_BITS];
  if (page === undefined) {
    page = new Int32Array(PAGE).fill(-1);
    store.pages[place >> PAGE_BITS] = page;
  }
  page[place & (PAGE - 1)] = value;
}

/** The Damage rates a few Tiles on, by the ground they read, each by the id of the opponent. */
const foresightsKept = new WeakMap<Ground, Map<string, Foresight>>();

/** The Damage rates a few Tiles on of an opponent as it stands, made anew where what they depend on has changed. */
function foresightOf(sim: Sim, foe: Unit, plans: ShooterPlans): Foresight {
  const { ground } = sim;
  let kept = foresightsKept.get(ground);
  if (kept === undefined) {
    kept = new Map();
    foresightsKept.set(ground, kept);
  }
  const c = foe.c;
  const distance = sim.ai.foresightDistance;
  const known = kept.get(c.id);
  if (
    known !== undefined &&
    known.at === foe.at &&
    known.sightRange === foe.sightRange &&
    known.handling === c.handling &&
    known.accuracy === plans.accuracy &&
    known.damage === plans.damage &&
    known.distance === distance
  ) {
    return known;
  }
  const foresight: Foresight = {
    at: foe.at,
    sightRange: foe.sightRange,
    handling: c.handling,
    accuracy: plans.accuracy,
    damage: plans.damage,
    distance,
    plans: plans.standing,
    from: paged(),
    rates: paged(),
  };
  kept.set(c.id, foresight);
  return foresight;
}

/** The Damage rate a few Tiles on of an opponent against a Combatant on a Tile with a body, a place in `POSTURES`. */
function foreseenRate(ground: Ground, foresight: Foresight, tile: number, posture: number): number {
  const place = tile * 10 + posture;
  let rate = pagedAt(foresight.rates, place);
  if (rate >= 0) {
    return rate;
  }
  let from = pagedAt(foresight.from, tile);
  if (from < 0) {
    from = foresightTile(ground, foresight.at, tile, foresight.distance);
    setPaged(foresight.from, tile, from);
  }
  // The Tile it would shoot from differs from Tile to Tile, so neither stays put.
  rate = estimatedRate(
    ground,
    foresight.plans,
    foresight.damage,
    from,
    UPRIGHT_BODY,
    tile,
    posture,
    'target',
    foresight.sightRange,
  );
  setPaged(foresight.rates, place, rate);
  return rate;
}

/**
 * TAI, Offence and Exposure: the threat map of a side, for one opponent of it as that opponent stands: the Damage rate
 * of the opponent against a Combatant of the side on each Tile with each body. The body of every Combatant is the
 * same, so it does not depend on which Combatant of the side stands there, and every decision of the side reads it.
 * It holds while the opponent keeps its Tile, its body, its Weapon handling, its accuracy, its Sight range, and its
 * effective weapon damage, and while the ground keeps its Pieces, which a Voxel column that breaks or a Door that opens
 * changes.
 */
interface Threat {
  readonly at: number;
  readonly sightRange: number;
  readonly posture: number;
  readonly handling: WeaponHandling;
  readonly accuracy: number;
  readonly damage: number;
  /** At `10 × tile + body`: the Damage rate of the opponent at that body on that Tile, in hundredths; -1 while unknown. */
  readonly rates: Paged;
}

/** The threat maps by the ground they read, each by the id of the opponent. */
const threatsKept = new WeakMap<Ground, Map<string, Threat>>();

/** The threat map for an opponent as it stands, made anew where what it depends on has changed. */
function threatOf(sim: Sim, foe: Unit, posture: number, plans: ShooterPlans): Threat {
  const { ground } = sim;
  let kept = threatsKept.get(ground);
  if (kept === undefined) {
    kept = new Map();
    threatsKept.set(ground, kept);
  }
  const c = foe.c;
  const known = kept.get(c.id);
  if (
    known !== undefined &&
    known.at === foe.at &&
    known.sightRange === foe.sightRange &&
    known.posture === posture &&
    known.handling === c.handling &&
    known.accuracy === plans.accuracy &&
    known.damage === plans.damage
  ) {
    return known;
  }
  const threat: Threat = {
    at: foe.at,
    sightRange: foe.sightRange,
    posture,
    handling: c.handling,
    accuracy: plans.accuracy,
    damage: plans.damage,
    rates: paged(),
  };
  kept.set(c.id, threat);
  return threat;
}

/** An opponent as the Tile scores of one Combatant read it. */
interface Opponent {
  readonly unit: Unit;
  readonly at: number;
  readonly x: number;
  readonly y: number;
  /** The body it has, as a place in `POSTURES`. */
  readonly posture: number;
  /** The Shot types it makes with the body it has, and its effective weapon damage. */
  readonly plans: readonly ShotPlan[];
  readonly damage: number;
  /** The threat map of the side of the Combatant for it: its Damage rates, as `Threat` keeps them. */
  readonly rates: Paged;
  /** Its Damage rates a few Tiles on; null where foresight_weight is 0, so that they count for nothing. */
  readonly foresight: Foresight | null;
  /** The greatest Damage rate it could have, as `damageRateBound` gives it, in hundredths. */
  readonly bound: number;
  /** 1 + the number of the others of the side of the Combatant whose Tile its Tile would have in sight. */
  readonly shared: number;
  /** How much each of its Damage rates counts in an Exposure, in hundredths: ducking_threat while it is Ducking. */
  readonly threat: number;
  /** How much hitting it counts, in hundredths: unspotted_weight while it is not Spotted. */
  readonly certainty: number;
  /** Its part of the common denominator of an Exposure: that denominator / `shared`, × `threat`. */
  weight: number;
}

/** TAI, Offence, shot value, and Blast value: how much hitting an opponent counts, in hundredths. */
const certaintyOf = (sim: Sim, foe: Unit): number => (isSpotted(sim, foe) ? 100 : sim.ai.unspottedWeight);

/**
 * The opponents of a Combatant, with the one on the Search Tile while its side searches, and the others of its side,
 * each Able to fight.
 */
function sidesOf(sim: Sim, unit: Unit): { readonly foes: Unit[]; readonly others: Unit[] } {
  const foes: Unit[] = [];
  const others: Unit[] = [];
  for (const other of sim.units) {
    if (other.able && other !== unit) {
      (other.c.side === unit.c.side ? others : foes).push(other);
    }
  }
  return { foes, others };
}

/** What the Exposure of a Combatant on a Tile is formed from. */
interface Exposing {
  readonly opponents: readonly Opponent[];
  /** TAI, Offence and Exposure, Exposure, of the Combatant on a Tile with a body, a place in `POSTURES`. */
  readonly exposureAt: (tile: number, posture: number) => number;
}

/**
 * TAI, Offence and Exposure: the opponents of a Combatant as its Tile scores read them, each on the Tile on which it
 * stands and with the body it has, and the Exposure they bring about:
 *
 *     Exposure = Round down to hundredths(Σ over each opponent of (max(Damage rate of the opponent,
 *                foresight_weight × Damage rate a few Tiles on) / (1 + others seen)))
 *
 * Each Damage rate of an opponent that is Ducking counts ducking_threat times.
 */
function exposing(sim: Sim, foes: readonly Unit[], others: readonly Unit[]): Exposing {
  const { ground, rules, ai } = sim;
  const { width } = ground;
  // With a foresight_weight of 0 a Damage rate a few Tiles on counts for nothing, and none is worked out. Otherwise
  // each term is held 100 times over, as foresight_weight is in hundredths.
  const foresees = ai.foresightWeight > 0;
  const scale = foresees ? 100 : 1;
  const opponents = foes.map((foe): Opponent => {
    // Only the others seen are worked out for each Combatant; the rest is read from the threat map of its side.
    let seen = 0;
    for (const other of others) {
      if (hasSight(ground, foe.at, other.at, foe.sightRange)) {
        seen += 1;
      }
    }
    const plans = plansOf(sim, foe);
    const posture = postureIndex(postureOf(foe));
    const threat = threatOf(sim, foe, posture, plans);
    return {
      unit: foe,
      at: foe.at,
      x: foe.at % width,
      y: Math.floor(foe.at / width),
      posture,
      plans: foe.c.kneeling ? plans.kneeling : plans.standing,
      damage: plans.damage,
      rates: threat.rates,
      foresight: foresees ? foresightOf(sim, foe, plans) : null,
      bound: damageRateBound(rules, foe.c.handling, foe.c.weaponDamage),
      shared: 1 + seen,
      threat: isDucking(foe.c) ? ai.duckingThreat : 100,
      certainty: certaintyOf(sim, foe),
      weight: 1,
    };
  });
  // One that deals nothing, e.g. the opponent on the Search Tile, adds nothing to an Exposure.
  const threatening = opponents.filter((opponent) => opponent.bound > 0 && opponent.threat > 0);

  // Exposure: the sum of each Damage rate / (1 + others seen) is formed over the least common denominator, in whole
  // numbers, each Damage rate 100 times over, as ducking_threat is in hundredths. Where that sum would leave the
  // numbers a machine holds exactly, e.g. with sides of many dozens, it is formed in whole numbers of any size instead.
  let common = 1;
  let exact = true;
  for (const opponent of threatening) {
    common = (common / gcd(common, opponent.shared)) * opponent.shared;
    if (common > 2 ** 31) {
      exact = false;
      break;
    }
  }
  if (exact) {
    let most = 0;
    for (const opponent of threatening) {
      opponent.weight = (common / opponent.shared) * opponent.threat;
      most += scale * opponent.bound * opponent.weight;
    }
    exact = most < EXACT;
  }

  /** The Damage rate of an opponent against the Combatant on a Tile with a body. */
  const takenFrom = (opponent: Opponent, tile: number, posture: number): number => {
    const place = tile * 10 + posture;
    let rate = pagedAt(opponent.rates, place);
    if (rate < 0) {
      rate = estimatedRate(
        ground,
        opponent.plans,
        opponent.damage,
        opponent.at,
        opponent.posture,
        tile,
        posture,
        'shooter',
        opponent.unit.sightRange,
      );
      setPaged(opponent.rates, place, rate);
    }
    return rate;
  };

  /**
   * max(Damage rate of an opponent, foresight_weight × Damage rate a few Tiles on), `scale` times over. A Damage rate
   * a few Tiles on is worked out only where it could be the greater.
   */
  const termOf = (opponent: Opponent, tile: number, posture: number): number => {
    const now = takenFrom(opponent, tile, posture);
    const { foresight } = opponent;
    if (foresight === null) {
      return now;
    }
    const held = 100 * now;
    if (ai.foresightWeight * opponent.bound <= held) {
      return held;
    }
    return Math.max(held, ai.foresightWeight * foreseenRate(ground, foresight, tile, posture));
  };

  const exposureAt = (tile: number, posture: number): number => {
    if (exact) {
      let sum = 0;
      for (const opponent of threatening) {
        sum += termOf(opponent, tile, posture) * opponent.weight;
      }
      return floorDiv(sum, 100 * scale * common);
    }
    let over = 0n;
    let under = 1n;
    for (const opponent of threatening) {
      const shared = BigInt(opponent.shared);
      over = over * shared + BigInt(termOf(opponent, tile, posture) * opponent.threat) * under;
      under *= shared;
    }
    return Number(over / (BigInt(100 * scale) * under));
  };
  return { opponents, exposureAt };
}

/** What `drawnToward` settled on a ground, by what it was asked for. */
const drawnKept = new WeakMap<Ground, Map<string, number>>();
const DRAWN_KEPT = 64;

/**
 * TAI, Pull: for a Combatant with the reach `reach` of `reachOf`: whether it would see an opponent in range from a
 * Tile, i.e. whether a Combatant can stand there and the Tile would have the Tile of an opponent in sight at a distance
 * of at most that reach; and of the Tiles from which it would, the one at the least way from the Tile `from`, of
 * several at that way the northernmost, and of those the westernmost, i.e. the one of the least index; -1 where none is
 * reached.
 */
export function drawnToward(
  ground: Ground,
  reach: number,
  foes: readonly Unit[],
  from: number,
  seenStepWeight: number,
): { readonly seesFrom: (tile: number) => boolean; readonly drawnTo: number } {
  const seers = seersOf(ground, foes);
  const seenBy = seers.length > 0 ? seenByField(ground, seers) : null;
  // Where every opponent sees as far as the Combatant reaches, a Tile that none of them would have in sight is none
  // from which the Combatant would see one, which spares asking of each.
  const bothWays = foes.every((foe) => foe.sightRange >= reach);
  const seesFrom = (tile: number): boolean =>
    seenBy !== null &&
    (!bothWays || seenBy[tile] !== 0) &&
    ground.open[tile] === 1 &&
    foes.some((foe) => hasSight(ground, foe.at, tile, reach));
  let kept = drawnKept.get(ground);
  if (kept === undefined) {
    kept = new Map();
    drawnKept.set(ground, kept);
  }
  const key = `${reach} ${from} ${seenStepWeight} ${seers.join(',')}`;
  let drawnTo = kept.get(key);
  if (drawnTo === undefined) {
    drawnTo = nearestByWay(ground, from, seenStepWeight === 0 ? null : seenBy, seenStepWeight, seesFrom);
    if (kept.size >= DRAWN_KEPT) {
      kept.clear();
    }
    kept.set(key, drawnTo);
  }
  return { seesFrom, drawnTo };
}

/** Where `units` stand and how far each sees, as `seerOn` names them, in the order of those numbers. */
export const seersOf = (ground: Ground, units: readonly Unit[]): number[] =>
  units.map((unit) => seerOn(ground, unit.at, unit.sightRange)).sort((a, b) => a - b);

/**
 * TAI, Concealed way: the least Concealed way between each Tile and the nearest of `sources`, with the opponents on
 * `seers`, as `seersOf` gives them: from the sources to each Tile, or, where `toward` is true, from each
 * Tile to the sources. With a seen_step_weight of 0 it is the way.
 */
export function concealedWays(
  ground: Ground,
  seers: readonly number[],
  seenStepWeight: number,
  sources: readonly number[],
  toward: boolean,
): Ways {
  const started = probing.on ? probeStart('tai.concealedWays') : 0;
  const ways =
    seenStepWeight === 0 || seers.length === 0
      ? waysFrom(ground, sources)
      : concealedWaysBy(
          ground,
          `${sources.join(',')} seen by ${seers.join(',')} at ${seenStepWeight}`,
          sources,
          seenByField(ground, seers),
          seenStepWeight,
          toward,
        );
  if (probing.on) {
    probeEnd('tai.concealedWays', started);
  }
  return ways;
}

/** What a Combatant would find on a Tile: its Tile score there and every term of it, each in hundredths. */
interface WeighedTile {
  readonly tile: number;
  readonly score: number;
  readonly offence: number;
  readonly exposure: number;
  readonly travel: number;
  readonly pull: number;
  readonly spacing: number;
  readonly shelter: number;
  readonly fieldOfFire: number;
  /** TAI, Body on a Tile: the body the Tile is weighed with, as a place in `POSTURES`. */
  readonly body: number;
}

/** The Tile scores of a Combatant. */
interface Scoring {
  readonly caution: number;
  readonly bound: BoundState;
  /** The Candidate Tiles: the Tile it stands on, then the others in the order of the time of the Path to each. */
  readonly candidates: readonly WeighedTile[];
  /** Where they are asked for: every other Tile to which a Path of at most reach_time leads, weighed all the same. */
  readonly others: readonly WeighedTile[];
  /** The Tile that the Go to of the Combatant names, or the Tile it stands on. */
  readonly present: number;
  /** The Candidate Tile that a decision keeps or takes. */
  readonly chosen: WeighedTile;
  /** TAI, Travel, Exposure of a Step: that of a Tile for the Combatant not Kneeling and with no Lean. */
  readonly stepExposure: (tile: number) => number;
  /** For each Tile a Path leads to: the Tile from which its last Step goes; -1 for the Tile the Combatant stands on. */
  readonly from: Int32Array;
  readonly opponents: readonly Opponent[];
  /** The Damage rate of the Combatant on a Tile with a body against an opponent, as its Offence counts it. */
  readonly dealtTo: (opponent: Opponent, tile: number, posture: number) => number;
  /** TAI, Sheltered Tiles: whether a Tile is a Sheltered Tile for the Combatant. */
  readonly isSheltered: (tile: number) => boolean;
  /**
   * TAI, Pull: the Tile to which the way left leads: the Tile toward which an Advancing, Bounding, or Overwatching
   * Combatant is drawn, or the Flank Tile; -1 where it has none, and -2 where its way left leads to the Starting area
   * of its side.
   */
  readonly goal: number;
}

/**
 * TAI, Tile score: the Tile score of each Candidate Tile of a Combatant that is Able to fight, and the Tile a decision
 * settles on. It reads the state as it stands and changes nothing. `getTileScores` shows what it returns and `decide`
 * decides by it, so what is shown is what the Tactical AI decides with.
 */
function scoreTiles(sim: Sim, unit: Unit, wide = -1): Scoring {
  const scored = probing.on ? probeStart('tai.scoreTiles') : 0;
  let started = probing.on ? probeStart('tai.opponents') : 0;
  const { ground, ai, rules } = sim;
  const { width } = ground;
  const c = unit.c;
  const { foes, others } = sidesOf(sim, unit);
  const caution = cautionOf(ai, unit);
  const { opponents, exposureAt } = exposing(sim, foes, others);
  const plans = plansOf(sim, unit);

  const inTheWay = othersInTheWay(sim, others);
  /** The least height of a Weapon voxel over all that stand in the way, by the opponent and the Tile looked from. */
  const heightsKnown = new Map<number, number>();
  const heightOverAll = (opponent: Opponent, from: number): number => {
    const key = opponent.at * ground.size + from;
    let height = heightsKnown.get(key);
    if (height === undefined) {
      const target = heightOfUnit(sim, opponent.unit);
      height = 0;
      for (const by of inTheWay) {
        height = Math.max(height, heightOver(width, by, from, opponent.at, target));
      }
      heightsKnown.set(key, height);
    }
    return height;
  };
  /**
   * TAI, Masked opponents: whether an opponent is Masked from a Tile for the Combatant with a body: whether a shot at
   * it from the Tile from which it looks, i.e. the Tile toward which its Lean goes, or its own where it has none, does
   * not pass over one of the others of its side that stands in the way.
   */
  const isMasked = (opponent: Opponent, tile: number, posture: number): boolean => {
    const { kneeling, lean } = POSTURES[posture] as Posture;
    const [dx, dy] =
      lean === null ? [0, 0] : (DIRECTION_STEPS[DIRECTIONS.indexOf(lean)] as readonly [number, number]);
    const height = heightOverAll(opponent, tile + dy * width + dx);
    return height > 0 && WEAPON_VOXELS[stanceAt(ground, tile, kneeling)] < height;
  };

  /**
   * TAI, Offence and Exposure, Offence: the Damage rate of the Combatant on a Tile with a body against an opponent,
   * which counts unspotted_weight times, Round down to hundredths, against one that is not Spotted, were none of the
   * others of its side in the way.
   */
  const clearlyDealtTo = (opponent: Opponent, tile: number, posture: number): number => {
    const rate = estimatedRate(
      ground,
      posture >= KNEELING_BODY ? plans.kneeling : plans.standing,
      plans.damage,
      tile,
      posture,
      opponent.at,
      opponent.posture,
      'target',
      unit.sightRange,
    );
    return opponent.certainty === 100 ? rate : floorDiv(rate * opponent.certainty, 100);
  };

  /** TAI, Offence and Exposure, Offence: that Damage rate as the Offence counts it: 0 against a Masked opponent. */
  const dealtTo = (opponent: Opponent, tile: number, posture: number): number => {
    const rate = clearlyDealtTo(opponent, tile, posture);
    return rate > 0 && isMasked(opponent, tile, posture) ? 0 : rate;
  };

  /** TAI, Offence and Exposure, Offence: the greatest Damage rate of the Combatant, on the Tile with a body. */
  const offenceWith = (tile: number, posture: number): number => {
    let best = 0;
    for (const opponent of opponents) {
      const rate = clearlyDealtTo(opponent, tile, posture);
      if (rate > best && !isMasked(opponent, tile, posture)) {
        best = rate;
      }
    }
    return best;
  };

  /** The Offence of one Tile with a Lean toward each direction; −1 where it has no Lean past a corner. */
  const leaning = new Float64Array(DIRECTIONS.length);
  /**
   * TAI, Body on a Tile: the body of a Tile, as a place in `POSTURES`, its Offence, and the greatest that any body
   * gives there. The body is the first of these whose Offence is at least body_offence_share of that greatest one:
   * Kneeling with no Lean, not Kneeling with no Lean, and Kneeling with a Lean past a corner of the Tile, those in
   * the order of the directions. Each Offence and the share are in hundredths.
   */
  const bodyOn = (
    tile: number,
  ): { readonly held: number; readonly dealt: number; readonly greatest: number } => {
    const kneeling = offenceWith(tile, KNEELING_BODY);
    const upright = offenceWith(tile, UPRIGHT_BODY);
    let greatest = Math.max(kneeling, upright);
    if (opponents.length > 0) {
      for (let direction = 0; direction < DIRECTIONS.length; direction += 1) {
        const dealt = hasCornerLean(ground, tile, direction)
          ? offenceWith(tile, kneelingLeanIndex(direction))
          : -1;
        leaning[direction] = dealt;
        greatest = Math.max(greatest, dealt);
      }
    }
    const least = ai.bodyOffenceShare * greatest;
    if (100 * kneeling < least) {
      if (100 * upright >= least) {
        return { held: UPRIGHT_BODY, dealt: upright, greatest };
      }
      for (let direction = 0; direction < DIRECTIONS.length; direction += 1) {
        const dealt = leaning[direction] as number;
        if (dealt >= 0 && 100 * dealt >= least) {
          return { held: kneelingLeanIndex(direction), dealt, greatest };
        }
      }
    }
    return { held: KNEELING_BODY, dealt: kneeling, greatest };
  };

  if (probing.on) {
    probeEnd('tai.opponents', started);
    started = probeStart('tai.ways');
  }
  // Pull: the way left from each Tile, which follows from the Task. It is a Concealed way, which ignores every
  // Combatant as something in the way, so it is read from the times over the ground and from what the opponents see.
  const tactician = sim.tacticians[c.side];
  const flank = flankOf(sim, unit);
  const seers = seersOf(ground, foes);
  const forward = c.task === 'advancing' || c.task === 'bounding' || c.task === 'overwatching';
  let ways: Ways | null = null;
  let goal = -1;
  /** Advancing, Bounding, and Overwatching: whether the Combatant would see an opponent in range from a Tile. */
  let inRange: ((tile: number) => boolean) | null = null;
  if (forward && foes.length > 0) {
    // Advancing, Bounding, and Overwatching: 0 from a Tile from which the Combatant would see an opponent in range,
    // i.e. one that would have the Tile of an opponent in sight at a distance of at most the range of its Weapon
    // handling. From every other Tile it is the way to one such Tile: the one at the least way from the Tile on which
    // the Pathfinder of its side stands, and of several at that way the northernmost, and of those the westernmost,
    // i.e. the one of the least index. A Combatant whose side has no Pathfinder takes the Tile it stands on in place
    // of that of the Pathfinder.
    const pathfinder = tactician.pathfinder === null ? undefined : sim.byId.get(tactician.pathfinder);
    const drawing = probing.on ? probeStart('tai.drawnToward') : 0;
    const { seesFrom, drawnTo } = drawnToward(
      ground,
      reachOf(unit),
      foes,
      pathfinder !== undefined && pathfinder.able ? pathfinder.at : unit.at,
      ai.seenStepWeight,
    );
    if (probing.on) {
      probeEnd('tai.drawnToward', drawing);
    }
    if (drawnTo >= 0) {
      goal = drawnTo;
      ways = concealedWays(ground, seers, ai.seenStepWeight, [drawnTo], true);
      inRange = seesFrom;
    }
  } else if (c.task === 'fallingBack') {
    // Falling back: the least way to a Tile of the Starting area of its side.
    goal = -2;
    ways = concealedWays(ground, seers, ai.seenStepWeight, areaTiles(ground, c.side), true);
  } else if (c.task === 'flanking' && flank !== null) {
    // Flanking: the way to the Flank Tile of its flank.
    goal = tileIndex(ground, flank.tile);
    ways = concealedWays(ground, seers, ai.seenStepWeight, [goal], true);
  }
  const wayLeft = (tile: number): number => {
    if (inRange !== null && inRange(tile)) {
      return 0;
    }
    const way = ways === null ? UNREACHED : ways.at(tile);
    return way === UNREACHED ? -1 : way;
  };
  const wayLeftHere = wayLeft(unit.at);
  // Falling back: a Combatant that is not yet on a Tile of the Starting area of its side weighs only Tiles from which
  // the way left is less than from its own, and one that is there only Tiles of that Starting area, so that it goes
  // back whatever lies on the way, by the best of the Tiles that take it there.
  const goingBack = c.task === 'fallingBack' && wayLeftHere >= 0;
  /** Whether only those Tiles are Candidate Tiles; not where no Path leads to one of them. */
  let nearerOnly = goingBack;
  // Bounding overwatch: in a side that is in Bounding overwatch, a Bounding Combatant has not made its move of the
  // Bound, from the Tile from which that move started, or it keeps its Tile, as an Overwatching one does.
  // One that is Holding or Falling back takes no part.
  const boundFrom = c.boundFrom === null ? -1 : tileIndex(ground, c.boundFrom);
  // No Combatant keeps a Burning Tile: one that stands on it has the Candidate Tiles of a Combatant that keeps no
  // Tile.
  const inFlames = sim.flames[unit.at] === 1;
  /** The opponents that a Tactical order may name: none while its side searches. */
  const contacts = foes.filter((foe) => !foe.standIn);
  const bodyHeld = postureIndex(postureOf(unit));
  let shot: boolean | null = null;
  /** Whether a Shoot from the Tile it stands on, with the body it has, has a shot value above 0. */
  const hasShot = (): boolean => (shot ??= bestShotOf(sim, unit, contacts).value > 0);
  /** Whether the Combatant is Flanking and has got round the cover of an opponent, which is then Open to it. */
  const gotRound = c.task === 'flanking' && contacts.some((foe) => isOpenTo(sim, unit, foe));
  // Firing positions: the Tile that a Combatant that goes forward and whose side has a Contact stands on is one where
  // some body gives it an Offence of at least firing_position_offence there, unless it has the body of that Tile and no
  // shot value above 0, and, where it is Flanking, where an opponent is Open to it. It keeps that Tile, whether or not
  // its side is in Bounding overwatch. No Combatant keeps a Burning Tile.
  const inFiringPosition = (): boolean => {
    if (!(forward || gotRound) || inFlames || contacts.length === 0) {
      return false;
    }
    const { held, greatest } = bodyOn(unit.at);
    return greatest >= ai.firingPositionOffence && (held !== bodyHeld || hasShot());
  };
  const bound: BoundState = inFiringPosition()
    ? 'firingPosition'
    : tactician.bounding === null || !forward
      ? null
      : boundFrom >= 0
        ? 'moveToMake'
        : inFlames
          ? null
          : 'keepsTile';
  const keepsTile = bound === 'firingPosition' || bound === 'keepsTile';
  // Flanking: a Flanking Combatant that does not keep its Tile weighs only Tiles from which the way left to the Flank
  // Tile is less than from its own, so that it keeps going round rather than stopping to shoot at whatever it sees on
  // the way.
  const goingRound = c.task === 'flanking' && wayLeftHere >= 0 && !keepsTile;
  // Candidate Tiles, Behind its own side: whether the Combatant stands on a Tile whose Offence is below
  // firing_position_offence and would be at least that were no opponent Masked. One that is Flanking with no opponent
  // Open to it, or Falling back, goes on its way.
  const behind =
    (c.task !== 'flanking' || gotRound) &&
    c.task !== 'fallingBack' &&
    !inFlames &&
    contacts.length > 0 &&
    bound !== 'firingPosition' &&
    bodyOn(unit.at).greatest < ai.firingPositionOffence &&
    [UPRIGHT_BODY, KNEELING_BODY, ...DIRECTIONS.map((_, direction) => kneelingLeanIndex(direction))].some(
      (posture) =>
        (posture <= KNEELING_BODY || hasCornerLean(ground, unit.at, posture - kneelingLeanIndex(0))) &&
        opponents.some((opponent) => clearlyDealtTo(opponent, unit.at, posture) >= ai.firingPositionOffence),
    );
  // Candidate Tiles, move of the Bound: the way to the Tile from the Tile from which its move of the Bound started is
  // at most bound_reach, and, when the way left from the Tile it stands on is more than 0, the way left from the Tile
  // is less than that, or, for a Sheltered Tile, at most bound_detour more than that, and in either case less than the
  // way left from the Tile from which its move of the Bound before this one started.
  const boundWays = bound === 'moveToMake' ? waysFrom(ground, [boundFrom]) : null;
  const comingNearer = bound === 'moveToMake' && wayLeftHere > 0;
  // Candidate Tiles, move of the Bound: one at the end of its way that has no shot goes to another Tile at the end of
  // its way.
  const seekingShot = bound === 'moveToMake' && wayLeftHere === 0 && contacts.length > 0 && !hasShot();
  const startedBefore = c.boundStarts.length === 2 ? (c.boundStarts[0] as TilePosition) : null;
  const wayLeftBefore =
    comingNearer && startedBefore !== null ? wayLeft(tileIndex(ground, startedBefore)) : -1;
  if (probing.on) {
    probeEnd('tai.ways', started);
    started = probeStart('tai.paths');
  }

  /**
   * TAI, Sheltered Tiles and Shelter: of the opponents that count for a Tile, i.e. each whose Tile would have it in
   * sight and each at the least distance from it where that distance is at most bounding_overwatch_distance, how many
   * there are, and against how many of them the Tile shelters the Combatant. A Sheltered Tile shelters it against each
   * of them, and at least one counts.
   */
  // Each Tile is counted once a decision, since several Candidate Tile rules and the Tile score ask about it.
  const sheltersKnown = new Map<number, { readonly counted: number; readonly against: number }>();
  const shelterCount = (tile: number): { readonly counted: number; readonly against: number } => {
    const known = sheltersKnown.get(tile);
    if (known !== undefined) {
      return known;
    }
    const x = tile % width;
    const y = (tile - x) / width;
    let least = Infinity;
    for (const opponent of opponents) {
      least = Math.min(least, distanceOf(x - opponent.x, y - opponent.y));
    }
    let counted = 0;
    let against = 0;
    // An opponent further off comes at the Combatant no time soon.
    const nearestCounts = least <= ai.boundingOverwatchDistance;
    for (const opponent of opponents) {
      if (
        (nearestCounts && distanceOf(x - opponent.x, y - opponent.y) === least) ||
        hasSight(ground, opponent.at, tile, opponent.unit.sightRange)
      ) {
        counted += 1;
        if (sheltered(ground, tile, opponent.at)) {
          against += 1;
        }
      }
    }
    const count = { counted, against };
    sheltersKnown.set(tile, count);
    return count;
  };
  /**
   * TAI, Field of fire: that of a Tile against the opponent at the least distance from it, and of several at that
   * distance the first in the order of their side; 0 where there is none.
   */
  const fieldOfFireAt = (tile: number): number => {
    const x = tile % width;
    const y = (tile - x) / width;
    let nearest: Opponent | null = null;
    let least = Infinity;
    for (const opponent of opponents) {
      const distance = distanceOf(x - opponent.x, y - opponent.y);
      if (distance < least) {
        least = distance;
        nearest = opponent;
      }
    }
    return nearest === null ? 0 : fieldOfFire(ground, tile, nearest.at, ai.approachDistance, unit.sightRange);
  };
  // Cover that hides everything serves nobody: whether the Field of fire of a Tile is at least shelter_field_of_fire.
  const seesEnough = (tile: number): boolean =>
    ai.shelterFieldOfFire === 0 || fieldOfFireAt(tile) >= ai.shelterFieldOfFire;
  // Sheltered Tiles: a Tile that shelters the Combatant against each opponent that counts, of which at least one does,
  // and whose Field of fire is at least shelter_field_of_fire.
  const isSheltered = (tile: number): boolean => {
    const { counted, against } = shelterCount(tile);
    return counted > 0 && against === counted && seesEnough(tile);
  };
  // Shelter: Round down to hundredths(shelter_bonus × opponents it is sheltered against / opponents that count), or 0
  // where no opponent counts or the Field of fire is below shelter_field_of_fire.
  const shelterAt = (tile: number): number => {
    const { counted, against } = shelterCount(tile);
    return against === 0 || !seesEnough(tile) ? 0 : floorDiv(ai.shelterBonus * against, counted);
  };

  // Spacing: Round down to hundredths(Σ over each of the others of its side of (spacing_penalty × max(0, 1 −
  // (distance − 1) / spacing_distance))), the distance being that from the Tile to the Tile on which that Combatant
  // stands, or to the Tile that its Go to names when that is less, and counting as 1 where it is 0.
  const rooms = others.map((other) => {
    const to = orderedTo(sim, other);
    return {
      x: other.at % width,
      y: Math.floor(other.at / width),
      to,
      tx: to % width,
      ty: Math.floor(to / width),
    };
  });
  const spacingAt = (tile: number): number => {
    const x = tile % width;
    const y = (tile - x) / width;
    let sum = 0;
    for (const room of rooms) {
      let distance = distanceOf(x - room.x, y - room.y);
      if (room.to >= 0) {
        distance = Math.min(distance, distanceOf(x - room.tx, y - room.ty));
      }
      sum += Math.max(0, ai.spacingDistance - Math.max(distance, 1) + 1);
    }
    return floorDiv(ai.spacingPenalty * sum, ai.spacingDistance);
  };

  // Candidate Tiles: the Tile it stands on, and every other Tile to which a Path of at most reach_time leads, that no
  // Go to of one of the others of its side names, and that, for Holding, lies within hold_radius of the Tile on
  // which it last came to have that Task and is reached through no closed Door, unless it stands in flames. A
  // Combatant that keeps its Tile has no Candidate Tile but the one it stands on, and, while that is no Sheltered
  // Tile for it and it has no Open shot in a Firing position, each Tile with a greater Shelter to which a Path of at
  // most shelter_reach leads.
  const { closed } = tilesInUse(sim, unit);
  const named = new Set(rooms.map((room) => room.to));
  const anchor = c.task === 'holding' ? c.taskTile : null;
  // It does not go straight back: no Path it weighs enters the Tile its last Step left until rethink_time after it
  // left it, so that Tile is no Candidate Tile either.
  const leftTile = tileBehind(sim, unit);
  if (leftTile >= 0) {
    closed[leftTile] = 1;
  }
  const takesCover =
    keepsTile && !isSheltered(unit.at) && !(bound === 'firingPosition' && hasOpenShot(sim, unit, contacts));
  const shelterHere = takesCover || behind ? shelterAt(unit.at) : 0;
  const limit = keepsTile ? (takesCover ? ai.shelterReach : 0) : ai.reachTime;
  const pathLimit = behind ? Math.max(limit, ai.shelterReach) : limit;
  // `wide`, when at least 0, asks for every Tile to which a Path of at most that time leads, which changes no
  // Candidate Tile and no Tile score of one.
  // Burning Tiles, Steps: a Step of a Path goes to a Burning Tile only from a Burning Tile.
  const field = pathField(
    ground,
    stepTimesOf(sim, unit, STEP_TYPE),
    unit.at,
    closed,
    Math.max(pathLimit, wide),
    undefined,
    sim.flames,
  );
  if (probing.on) {
    probeEnd('tai.paths', started);
    probeCount('tai.reachedTiles', field.reached.length);
    started = probeStart('tai.candidates');
  }
  const goingTo = c.order !== null && c.order.kind === 'goTo' ? tileIndex(ground, c.order.tile) : -1;
  const doorsShut = anchor === null || inFlames ? null : pastDoors(ground, field);
  /** TAI, Travel, Exposure of a Step, by the Tile to which it goes, once it was asked for. */
  const stepExposures = new Map<number, number>();
  /** What `underFireTo` gives for each Tile, once it was asked for. */
  const underFire = new Map([[unit.at, 0]]);
  /**
   * TAI, Travel: the sum, over each Step of the Path to a Tile, of Exposure × the time of the Step. The Exposure of a
   * Step is that of the Tile to which it goes, where the Combatant is not Kneeling and has no Lean.
   */
  const underFireTo = (tile: number): number => {
    const path: number[] = [];
    let at = tile;
    let sum = underFire.get(at);
    for (; sum === undefined; sum = underFire.get(at)) {
      path.push(at);
      at = field.from[at] as number;
    }
    for (let place = path.length - 1; place >= 0; place -= 1) {
      const to = path[place] as number;
      const exposed = exposureAt(to, UPRIGHT_BODY);
      stepExposures.set(to, exposed);
      sum += exposed * ((field.time[to] as number) - (field.time[field.from[to] as number] as number));
      underFire.set(to, sum);
    }
    return sum;
  };
  // Harm of a way, for a move of the Bound:
  //
  //     harm = (Σ over each Step of the Path of (Exposure × time of the Step) − Exposure here × time of the Path) / 10
  //
  // is at most bound_harm_share × current health × (1 + time without a Step / bound_patience). Each Exposure, the
  // share, and the health are in hundredths, and both sides are taken 10 × 100 × bound_patience times, so that every
  // number is whole.
  const exposureHere = bound === 'moveToMake' ? exposureAt(unit.at, bodyHeld) : 0;
  const stood = sim.time - (c.lastStep === null ? 0 : c.lastStep.at);
  const bears = TIME_UNIT * ai.boundHarmShare * c.healthHundredths * (ai.boundPatience + stood);
  const isBorne = (tile: number): boolean =>
    bound !== 'moveToMake' ||
    100 * ai.boundPatience * (underFireTo(tile) - exposureHere * (field.time[tile] as number)) <= bears;
  /** Whether a Combatant may be sent to a Tile at all, whatever it is sent there for. */
  const isFree = (tile: number): boolean =>
    // No Burning Tile is a Candidate Tile but the one the Combatant stands on.
    !named.has(tile) &&
    sim.flames[tile] !== 1 &&
    (anchor === null ||
      distanceOf((tile % width) - anchor.x, Math.floor(tile / width) - anchor.y) <= ai.holdRadius) &&
    (doorsShut === null || doorsShut[tile] !== 1);
  /**
   * Candidate Tiles, Behind its own side: whether it is a Tile to which a Combatant behind its own side goes: one
   * within shelter_reach with at least the Shelter of the Tile it stands on and an Offence of at least
   * firing_position_offence.
   */
  const isAside = (tile: number): boolean =>
    (field.time[tile] as number) <= ai.shelterReach &&
    isFree(tile) &&
    shelterAt(tile) >= shelterHere &&
    bodyOn(tile).dealt >= ai.firingPositionOffence;
  /**
   * Whether the rules above leave a Tile other than the one it stands on, but for the harm of the way to it, which
   * takes far more work than any other of them.
   */
  const isOpen = (tile: number): boolean => {
    if ((field.time[tile] as number) > limit || !isFree(tile)) {
      return false;
    }
    if (nearerOnly) {
      const left = wayLeft(tile);
      if (left < 0 || (wayLeftHere === 0 ? left !== 0 : left >= wayLeftHere)) {
        return false;
      }
    }
    if (goingRound) {
      const left = wayLeft(tile);
      if (left < 0 || left >= wayLeftHere) {
        return false;
      }
    }
    if (takesCover && shelterAt(tile) <= shelterHere) {
      return false;
    }
    if (boundWays !== null && boundWays.at(tile) > ai.boundReach) {
      return false;
    }
    if (seekingShot && wayLeft(tile) !== 0) {
      return false;
    }
    if (comingNearer) {
      const left = wayLeft(tile);
      if (
        left < 0 ||
        (left >= wayLeftHere && (left > wayLeftHere + ai.boundDetour || !isSheltered(tile))) ||
        (wayLeftBefore >= 0 && left >= wayLeftBefore)
      ) {
        return false;
      }
    }
    return true;
  };

  // Pull: Round down to hundredths(pull_weight × (way left from its Tile − way left from the Candidate Tile) / 10).
  const pullAt = (tile: number): number => {
    const left = wayLeft(tile);
    return wayLeftHere < 0 || left < 0 ? 0 : floorDiv(ai.pullWeight * (wayLeftHere - left), TIME_UNIT);
  };
  /**
   * TAI, Rough score, the part that takes next to no work: Pull − travel_weight × time of the Path / 10, rounded down
   * to hundredths. The Rough score of the Tile is this − Spacing + Shelter, so it is at most shelter_bonus more.
   */
  const roughlyDrawn = (tile: number): number =>
    pullAt(tile) + floorDiv(-ai.travelWeight * (field.time[tile] as number), TIME_UNIT);

  // Candidate Tiles, the few that are weighed: a Combatant that is not the Team leader of its Fire team, while the Team
  // leader has the same Task, weighs only those of the Tiles that lie at a distance of at most team_radius from the Tile
  // of its Team leader, i.e. the Tile that the Go to of the Team leader names, or the Tile it stands on; all of them
  // where none does.
  const leader = teamLeaderOf(sim, unit);
  const follows = leader !== unit && leader.c.task === c.task;
  const leaderTo = follows ? orderedTo(sim, leader) : -1;
  const around = leaderTo >= 0 ? leaderTo : leader.at;
  const ax = around % width;
  const ay = (around - ax) / width;
  const isNear = (tile: number): boolean => {
    const x = tile % width;
    return distanceOf(x - ax, (tile - x) / width - ay) <= ai.teamRadius;
  };
  // And one that has not made its move of the Bound goes from cover to cover: only to a Sheltered Tile, where one of the
  // Tiles is one. So the Candidate Tiles come from the first of these kinds of which there is one.
  const inTeam = follows ? [isNear, null] : [null];
  const kindsOf = (coveredFirst: boolean) =>
    (coveredFirst ? [isSheltered, null] : [null]).flatMap((covered) =>
      inTeam.map(
        (near) => (tile: number) => (near === null || near(tile)) && (covered === null || covered(tile)),
      ),
    );

  /**
   * Of the Tiles that the rules above leave, those that are Candidate Tiles besides the Tile it stands on, in the order
   * of the time of the Path to each, and among those of the same time, by row and then by column: the Tile that its Go
   * to names, and the most_candidate_tiles others of the greatest Rough score, of several with the same the first in
   * that order.
   *
   * The Tiles are looked at by what their Rough score is at most, the greatest first, so that the Shelter, the Spacing,
   * and the harm of the way are worked out for no Tile that could not come to be one of them.
   */
  const picked = (
    isLeft: (tile: number) => boolean = isOpen,
    kinds = kindsOf(bound === 'moveToMake'),
  ): number[] => {
    const drawn = field.reached
      .filter((tile) => tile !== unit.at && isLeft(tile))
      .map((tile, place) => ({ tile, place, drawn: roughlyDrawn(tile) }))
      .sort((a, b) => b.drawn - a.drawn);
    for (const isKind of kinds) {
      const best: { readonly tile: number; readonly place: number; readonly rough: number }[] = [];
      for (const { tile, place, drawn: most } of drawn) {
        const last = best.length < ai.mostCandidateTiles ? undefined : best[best.length - 1];
        if (last !== undefined && most + ai.shelterBonus < last.rough) {
          break;
        }
        if (tile === goingTo || !isKind(tile)) {
          continue;
        }
        const rough = most - spacingAt(tile) + shelterAt(tile);
        const enters =
          last === undefined || rough > last.rough || (rough === last.rough && place < last.place);
        if (!enters || !isBorne(tile)) {
          continue;
        }
        if (last !== undefined) {
          best.pop();
        }
        const after = best.findIndex(
          (one) => one.rough < rough || (one.rough === rough && one.place > place),
        );
        best.splice(after < 0 ? best.length : after, 0, { tile, place, rough });
      }
      const ordered = drawn.find(({ tile }) => tile === goingTo);
      if (ordered !== undefined && isKind(goingTo) && isBorne(goingTo)) {
        best.push({ ...ordered, rough: 0 });
      }
      if (best.length > 0) {
        return best.sort((a, b) => a.place - b.place).map((one) => one.tile);
      }
    }
    return [];
  };
  // Behind its own side: a Combatant whose shot one of the others of its side stands in the way of goes to a Tile from
  // which it can shoot, where there is one, rather than weigh whether to. One that has its move of the Bound to make
  // makes that first.
  let candidates = behind && bound !== 'moveToMake' ? picked(isAside, kindsOf(false)) : [];
  let goesAside = candidates.length > 0;
  if (!goesAside) {
    candidates = picked();
    if (behind && bound === 'moveToMake' && candidates.length === 0) {
      candidates = picked(isAside, kindsOf(false));
      goesAside = candidates.length > 0;
    }
  }
  // Falling back: where no Path takes it nearer, e.g. since one of the others of its side stands in the only doorway,
  // it weighs the Tiles it reaches instead, so that it makes room.
  const barred = goingBack && wayLeftHere > 0 && candidates.length === 0;
  if (barred) {
    nearerOnly = false;
    candidates = picked();
  }
  const goesBack = barred
    ? others.some(
        (other) => distanceOf((other.at % width) - c.tile.x, Math.floor(other.at / width) - c.tile.y) <= 1,
      )
    : goingBack && wayLeftHere > 0;
  if (
    !(
      (inFlames || goesBack || goingRound || comingNearer || seekingShot || goesAside) &&
      candidates.length > 0
    )
  ) {
    // In flames, Falling back, Flanking, Move of the Bound, and Behind its own side: the Tile it stands on is a
    // Candidate Tile only while there is no other, so that it gets out of the flames whatever the ground around it is
    // worth, and goes whatever lies on the way. One whose way is barred goes only from beside one of the others of its
    // side.
    candidates.unshift(unit.at);
  }
  if (probing.on) {
    probeEnd('tai.candidates', started);
    started = probeStart('tai.weigh');
  }

  // Travel, Time: the time of the Path, the Raise, the Lower when the weapon is raised, the Stand up when the
  // Combatant is Kneeling, and the Lean back when it has a Lean.
  const leadTime =
    c.handling.raise +
    (c.raised ? c.handling.lower : 0) +
    (c.kneeling ? rules.standUpTime : 0) +
    (c.lean === null ? 0 : rules.leanTime);
  const weighedOn = (tile: number): WeighedTile => {
    let travel = 0;
    let pull = 0;
    if (tile !== unit.at) {
      const travelling = probing.on ? probeStart('tai.travel') : 0;
      // Travel: Round down to hundredths((travel_weight × time + route_exposure_weight × Caution × Σ over each Step
      // of (Exposure × time of the Step)) / 10). Each weight, Caution, and Exposure is in hundredths and each time in
      // Ticks, so the sum is over 10⁴ times the Ticks of a Time Unit.
      travel = floorDiv(
        ai.travelWeight * ((field.time[tile] as number) + leadTime) * 10_000 +
          ai.routeExposureWeight * caution * underFireTo(tile),
        10_000 * TIME_UNIT,
      );
      pull = pullAt(tile);
      if (probing.on) {
        probeEnd('tai.travel', travelling);
      }
    }
    let part = probing.on ? probeStart('tai.offence') : 0;
    const { held: body, dealt: offence } = bodyOn(tile);
    if (probing.on) {
      probeEnd('tai.offence', part);
      part = probeStart('tai.exposure');
    }
    const exposure = exposureAt(tile, body);
    if (probing.on) {
      probeEnd('tai.exposure', part);
    }
    const spacing = spacingAt(tile);
    const shelter = shelterAt(tile);
    const fieldOfFire = fieldOfFireAt(tile);
    // Tile score: Round down to hundredths(Offence − Caution × Exposure − Travel + Pull − Spacing + Shelter +
    // field_of_fire_weight × Field of fire).
    const score = floorDiv(
      100 * (offence - travel + pull - spacing + shelter) -
        caution * exposure +
        ai.fieldOfFireWeight * fieldOfFire,
      100,
    );
    return { tile, score, offence, exposure, travel, pull, spacing, shelter, fieldOfFire, body };
  };
  let weighed = candidates.map(weighedOn);
  // Candidate Tiles, In the open: a Combatant that keeps its Tile where nothing shelters it goes to cover from which it
  // can shoot, where one of the others has an Offence of at least firing_position_offence, rather than weigh whether to.
  if (takesCover && shelterHere === 0 && !goesAside) {
    const covers = weighed.filter(
      ({ tile, offence }) => tile !== unit.at && offence >= ai.firingPositionOffence,
    );
    if (covers.length > 0) {
      weighed = covers;
    }
  }
  if (probing.on) {
    probeEnd('tai.weigh', started, weighed.length);
  }

  // Tactical order of a decision: the Combatant keeps its present Tile, i.e. the Tile that its Go to names, or the
  // Tile it stands on, unless that is no Candidate Tile or the greatest Tile score exceeds its Tile score by at least
  // commitment_margin. Then it takes a Candidate Tile with the greatest Tile score, the first of them in their order.
  const present = goingTo >= 0 ? goingTo : unit.at;
  const best = weighed.reduce((most, one) => (one.score > most.score ? one : most));
  const kept = weighed.find((one) => one.tile === present);
  const isCandidate = new Set(weighed.map(({ tile }) => tile));
  const scoring: Scoring = {
    caution,
    bound,
    candidates: weighed,
    others: wide < 0 ? [] : field.reached.filter((tile) => !isCandidate.has(tile)).map(weighedOn),
    present,
    chosen: kept !== undefined && best.score - kept.score < ai.commitmentMargin ? kept : best,
    stepExposure: (tile) => stepExposures.get(tile) ?? exposureAt(tile, UPRIGHT_BODY),
    from: field.from,
    opponents,
    dealtTo,
    isSheltered,
    goal,
  };
  if (probing.on) {
    probeCount('tai.candidateTiles', candidates.length);
    probeEnd('tai.scoreTiles', scored);
  }
  return scoring;
}

/** A Tile as it was weighed, with its position and its body as whoever asks for it reads them. */
function shownTile(ground: Ground, weighed: WeighedTile): TracedTile {
  const { tile, body, ...terms } = weighed;
  const { kneeling, lean } = POSTURES[body] as { kneeling: boolean; lean: Direction | null };
  return { tile: tileAt(ground, tile), ...terms, kneeling, lean };
}

/**
 * TAI, Tactical AI in the Session API: the Tile scores of a Combatant Able to fight, as `getTileScores` returns them,
 * by what its side knows.
 */
export function tileScoresOf(real: Sim, unit: Unit, whole = false): TileScores {
  const sim = pictureOf(real, unit.c.side);
  // The other Tiles returned are those within reach_time, or, where the whole Combat map is asked for, every Tile
  // to which a Path leads at all.
  const scoring = scoreTiles(sim, unit, whole ? UNREACHED - 1 : sim.ai.reachTime);
  const scoreOf = (weighed: WeighedTile): TileScore => ({
    ...shownTile(sim.ground, weighed),
    sheltered: scoring.isSheltered(weighed.tile),
  });
  let goal = scoring.goal;
  if (goal === -2) {
    // Falling back: the Tile of the Starting area of its side at the least way left from the Tile it stands on.
    const ways = concealedWays(
      sim.ground,
      seersOf(sim.ground, sidesOf(sim, unit).foes),
      sim.ai.seenStepWeight,
      [unit.at],
      false,
    );
    let least = UNREACHED;
    for (const tile of areaTiles(sim.ground, unit.c.side)) {
      const way = ways.at(tile);
      if (way < least) {
        least = way;
        goal = tile;
      }
    }
  }
  return {
    combatant: unit.c.id,
    stance: unit.c.stance,
    task: unit.c.task,
    caution: scoring.caution,
    bound: scoring.bound,
    tiles: scoring.candidates.map(scoreOf),
    others: scoring.others.map(scoreOf),
    chosen: tileAt(sim.ground, scoring.chosen.tile),
    goal: goal < 0 ? null : tileAt(sim.ground, goal),
  };
}

/** TAI, Tactical AI in the Session API, `getTacticians`: one Fire team of a side. */
export interface FireTeamOutlook {
  /** Its number, counted from 1. */
  readonly number: number;
  readonly half: FireTeamHalf;
  /** Its Team leader, by its id; null where none of it is Able to fight. */
  readonly leader: string | null;
  /** Its Combatants Able to fight, by their ids, in the order of the side. */
  readonly combatants: readonly string[];
  /** TAI, Flanking, Under fire: the opponents it has Under fire, by their ids, in the order of their side. */
  readonly underFire: readonly string[];
}

/** TAI, Tactical AI in the Session API, `getTacticians`: what a Bound waits for of one Bounding Combatant. */
export interface BoundWait {
  readonly combatant: string;
  /** Whether it has not made its move of the Bound. */
  readonly move: boolean;
  /** Whether it has not its weapon raised. */
  readonly raise: boolean;
}

/** TAI, Tactical AI in the Session API, `getTacticians`: what the Tactician of one side reads. */
export interface TacticianOutlook {
  readonly side: Side;
  readonly fireTeams: readonly FireTeamOutlook[];
  /** TAI, Pull: the Tile to which the way left of its Advancing, Bounding, and Overwatching Combatants leads. */
  readonly goal: TilePosition | null;
  /** TAI, Search: its Search Tile; null while it has a Contact. */
  readonly search: TilePosition | null;
  /**
   * The least distance from one of its Combatants Able to fight to an opponent, in hundredths of a Tile; null while it
   * has no Contact.
   */
  readonly nearest: number | null;
  /** TAI, Bounding overwatch, End of a Bound: the Bounding Combatants the Bound waits for. */
  readonly waits: readonly BoundWait[];
}

/** TAI, Tactical AI in the Session API: what the Tactician of each side reads, by what that side knows. */
export function tacticiansOf(real: Sim): TacticianOutlook[] {
  return SIDES.map((side): TacticianOutlook => {
    const sim = pictureOf(real, side);
    const own = sim.units.filter((unit) => unit.able && unit.c.side === side);
    const foes = sim.units.filter((unit) => unit.able && unit.c.side !== side);
    const known = foes.filter((foe) => !foe.standIn);
    const teams = new Map<number, Unit[]>();
    for (const unit of own) {
      teams.set(unit.c.fireTeam, [...(teams.get(unit.c.fireTeam) ?? []), unit]);
    }
    const fireTeams = [...teams.entries()]
      .sort(([a], [b]) => a - b)
      .map(([team, members]) => ({
        number: team + 1,
        half: halfOf(team),
        leader: members[0]?.c.id ?? null,
        combatants: members.map((unit) => unit.c.id),
        underFire: underFireOf(sim, members, known).map((foe) => foe.c.id),
      }));
    const tactician = sim.tacticians[side];
    const pathfinder = tactician.pathfinder === null ? undefined : sim.byId.get(tactician.pathfinder);
    const drawnTo =
      pathfinder === undefined || !pathfinder.able || foes.length === 0
        ? -1
        : drawnToward(sim.ground, reachOf(pathfinder), foes, pathfinder.at, sim.ai.seenStepWeight).drawnTo;
    let nearest: number | null = null;
    for (const unit of own) {
      for (const foe of known) {
        const distance = Math.floor(100 * tileDistance(unit.c.tile, foe.c.tile));
        nearest = nearest === null ? distance : Math.min(nearest, distance);
      }
    }
    const waits = own
      .filter(
        (unit) =>
          unit.c.task === 'bounding' &&
          decidesFor(sim, unit) &&
          (unit.c.boundFrom !== null || !unit.c.raised),
      )
      .map((unit) => ({ combatant: unit.c.id, move: unit.c.boundFrom !== null, raise: !unit.c.raised }));
    return {
      side,
      fireTeams,
      goal: drawnTo < 0 ? null : tileAt(sim.ground, drawnTo),
      search: tactician.search?.tile ?? null,
      nearest,
      waits,
    };
  });
}

/** TAI, Tactical AI in the Session API: the Exposure of one Combatant on the Tile it stands on, in hundredths. */
export interface CombatantExposure {
  readonly combatant: string;
  readonly exposure: number;
}

/**
 * TAI, Tactical AI in the Session API: the Exposure of each Combatant Able to fight on the Tile it stands on, with the
 * body it has, as `getExposures` returns them, worked out as the Tile scores are, so that it is the Exposure the
 * Tactical AI decides with.
 */
export function exposuresOf(real: Sim): CombatantExposure[] {
  return real.units
    .filter((unit) => unit.able)
    .map((unit) => {
      const sim = pictureOf(real, unit.c.side);
      const { foes, others } = sidesOf(sim, unit);
      return {
        combatant: unit.c.id,
        exposure: exposing(sim, foes, others).exposureAt(unit.at, postureIndex(postureOf(unit))),
      };
    });
}

/**
 * TAI, Tactical order of a decision, own side chance: for each Spread given, the Probability, in thousandths, that a
 * shot of the Combatant at what it sees of its target hits one of the others of its side: the shot is aimed at the Aim
 * point of a shot with that Spread, and each of the others is seen with every other body in the way, that of the target
 * too.
 */
function ownSideChances(sim: Sim, unit: Unit, seen: Seen, spreads: readonly number[]): number[] {
  // Each shot is aimed at the Aim point of a shot with its own Spread.
  const discs = spreads.map((spread) => ({ ...aimOf(seen, spread), spread, radius: spreadRadius(spread) }));
  const chances = spreads.map(() => 0);
  const { x: wx, y: wy } = seen.weapon;
  const forward = { x: seen.forwardX, y: seen.forwardY };
  for (const other of sim.units) {
    if (!other.able || other === unit || other.c.side !== unit.c.side) {
      continue;
    }
    const held = bodyOfUnit(sim, other);
    // Only a body in front of the Weapon voxel that reaches into a Spread can be hit. No Voxel of a body lies farther
    // from the middle of its Tile than the farthest corner of the rectangle of its Voxel columns.
    const reach = Math.hypot(
      Math.max(held.midX - held.x, held.x + held.shape.width - held.midX),
      Math.max(held.midY - held.y, held.y + held.shape.depth - held.midY),
    );
    const ahead = (held.midX - wx) * seen.forwardX + (held.midY - wy) * seen.forwardY;
    const aside = Math.abs((held.midX - wx) * seen.forwardY - (held.midY - wy) * seen.forwardX);
    if (ahead <= -reach) {
      continue;
    }
    let bodies: Body[] | null = null;
    discs.forEach((disc, fire) => {
      if (aside > (Math.abs(disc.a) + disc.radius) * Math.max(ahead, 0) + 2 * reach) {
        return;
      }
      bodies ??= sim.units
        .filter((third) => third.able && !third.standIn && third !== unit && third !== other)
        .map((third) => bodyOfUnit(sim, third));
      const inTheWay = sightOf(sim.ground.fire, seen.weapon, held, bodies, forward, SLICES, disc);
      chances[fire] = (chances[fire] as number) + 1000 * chanceToReach(inTheWay, disc.a, disc.b, disc.spread);
    });
  }
  return chances.map((chance) => Math.min(1000, Math.floor(chance)));
}

/**
 * TAI, Tactical order of a decision, the Tile it stands on, with an Explosive: the Use explosive with the greatest
 * Blast value among each Explosive the Combatant carries whose `delivery` is not `set`, in the order of the Explosives,
 * at each Tile of `targets`, in their order, for which the rules would let the Release start once the Combatant has
 * turned toward that Tile and lowered its weapon, with that Blast value; null where none is above 0. `foes` are its
 * opponents Able to fight, and the targets are the Tiles of some of them and the Tiles beside those.
 *
 *     Blast value = Σ over each opponent of certainty × (damage outcome + stun_weight × Stun + burns + cover) × 10 /
 *                   time
 *     certainty   = 1 for an opponent that is Spotted, and unspotted_weight for any other
 *     burns       = expected_burns × burn_damage for an opponent on a Tile that the Blast would set burning, and 0 for
 *                   any other
 *     cover       = cover_value for an opponent whose Tile shelters it against the Combatant and would no more once the
 *                   Blast breaks what it breaks, and 0 for any other
 *     time        = lower + release_time + raise
 *
 * The time is what the Use explosive takes from its shooting: the Combatant shoots again while the Explosive flies and
 * its fuse burns.
 *
 * The damage outcomes and the Stun are those of the Blast, were the Release to take effect in this Tick and the
 * Explosive to burst in it on the Tile it is sent to, with every Combatant as it stands. An opponent counts for nothing
 * while the middle of its body lies within the `blast_radius` of an Explosive under way that the side of the Combatant
 * sent, from its Blast point, or of the Explosive of a Use explosive that one of the others of that side has, from the
 * middle of the Tile that Use explosive names. A Use explosive whose Blast would harm or stun the Combatant or one of
 * the others of its side, or set burning a Tile on which one of them stands, is not weighed, and neither is a throw at
 * a Tile that would have in sight the Tile of one of them at most the `blast_radius` and the reach of the Throw scatter
 * away. Every Combatant farther than `blast_radius` from the Blast point is left out before any Voxel is read.
 *
 * What a Blast would break takes far longer to work out than the most that its Blast value could be, which reads no
 * Voxel. So the Use explosives are weighed from the one that could be worth the most down, until none that is left
 * could be worth as much as the best so far. That changes no decision.
 */
function useExplosiveOf(
  sim: Sim,
  unit: Unit,
  foes: readonly Unit[],
  targets: readonly number[],
): { readonly order: TacticalOrderRequest; readonly value: number } | null {
  const c = unit.c;
  const ground = sim.ground;
  const burns = sim.ai.expectedBurns * sim.rules.burnDamage;
  // Each Blast that its side has sent to the opponents: that of an Explosive under way, from its Blast point, and that
  // of the Use explosive of one of the others of its side, from the middle of the Tile the Use explosive names.
  const coming: { explosive: Explosive; point: VoxelPoint }[] = [];
  for (const underWay of sim.underWay) {
    const sent = sim.explosives.get(underWay.explosive);
    if (sent !== undefined && sim.byId.get(underWay.by)?.c.side === c.side) {
      coming.push({ explosive: sent, point: underWay.point });
    }
  }
  for (const other of sim.units) {
    if (other === unit || !other.able || other.c.side !== c.side) {
      continue;
    }
    const given = orderOf(sim, other);
    if (given !== null && given.kind === 'bomb') {
      const sent = sim.explosives.get(given.explosive);
      if (sent !== undefined) {
        coming.push({ explosive: sent, point: middleOf(given.tile) });
      }
    }
  }
  // The opponents that count, each with its body and with how much hitting it counts.
  const counted: { unit: Unit; body: Body; certainty: number }[] = [];
  for (const foe of foes) {
    const body = bodyOfUnit(sim, foe);
    if (!coming.some((blast) => inBlast(blast.explosive, blast.point, body))) {
      counted.push({ unit: foe, body, certainty: certaintyOf(sim, foe) / 100 });
    }
  }
  if (counted.length === 0) {
    return null;
  }
  const own = sim.units.filter((other) => other.able && other.c.side === c.side);
  // The cover: each opponent that counts whose Tile shelters it against the Combatant, which cover_value counts for
  // where the Blast would bring down what shelters it, i.e. Pieces beside its Tile.
  const covered =
    sim.ai.coverValue === 0
      ? []
      : counted
          .filter((foe) => sheltered(ground, foe.unit.at, unit.at))
          .map((foe) => ({
            ...foe,
            beside: piecesBeside(ground.fire, foe.unit.c.tile.x, foe.unit.c.tile.y),
          }));
  const worthOfHarm = (certainty: number, { damage, stun }: BlastHarm): number =>
    certainty * (damage + (sim.ai.stunWeight / 100) * stun);
  const worthOfCover = (certainty: number): number => (certainty * sim.ai.coverValue) / 100;
  const valueOf = (worth: number, explosive: Explosive): number =>
    (worth * TIME_UNIT) / (c.handling.lower + explosive.releaseTime + c.handling.raise);

  /** Each Use explosive to weigh, in their order, with the most that its Blast value could be. */
  const choices: {
    nth: number;
    explosive: Explosive;
    tile: TilePosition;
    place: BlastPlace;
    most: number;
  }[] = [];
  for (const explosive of sim.explosives.values()) {
    if (explosive.delivery === 'set' || (c.explosives[explosive.id] ?? 0) < 1) {
      continue;
    }
    const { burnRadius } = explosive;
    for (const target of targets) {
      if (releaseRefusal(sim, unit, explosive, target) !== null) {
        continue;
      }
      const tile = tileAt(ground, target);
      if (explosive.delivery === 'thrown') {
        // Nobody throws exactly, so the Blast may come that much nearer to one of its side.
        const unsafe = explosive.blastRadius / 100 + throwScatterOf(sim, unit, tile);
        if (
          own.some(
            ({ at, c: { tile: from } }) =>
              Math.hypot(from.x - tile.x, from.y - tile.y) <= unsafe &&
              hasSight(ground, target, at, sim.rules.sightRange),
          )
        ) {
          continue;
        }
      }
      const place = blastPlaceOf(sim, unit, explosive, tile, facingOnceTurned(c.tile, c.facing, tile));
      const { point } = place;
      // Each term is at least the one that `worthOf` adds for the same opponent, and they are added in the same order,
      // so that no rounding makes the sum less than that of `worthOf`.
      let most = 0;
      for (const foe of counted) {
        if (inBlast(explosive, point, foe.body)) {
          most += worthOfHarm(foe.certainty, mostBlastHarm(explosive, point, foe.body));
        }
      }
      if (burnRadius !== null) {
        for (const foe of counted) {
          if (mayBurn(foe.unit.c.tile.x, foe.unit.c.tile.y, point, burnRadius)) {
            most += foe.certainty * burns;
          }
        }
      }
      for (const foe of covered) {
        if (foe.beside.some((piece) => mayBreak(piece, point, explosive.breachRadius))) {
          most += worthOfCover(foe.certainty);
        }
      }
      if (most > 0) {
        choices.push({ nth: choices.length, explosive, tile, place, most: valueOf(most, explosive) });
      }
    }
  }

  /** What a Blast is worth, before it is divided by the time; null where it would harm its own side. */
  const worthOf = (explosive: Explosive, { from, point, over }: BlastPlace): number | null => {
    const { burnRadius } = explosive;
    // Harm and flames read the Pieces as the first step of the Blast would leave them.
    const breaking = breakingOf(ground, sim.broken, point, explosive.breachRadius);
    const fire = voxelGroundAfter(ground.fire, breaking.changes);
    const harmTo = (other: Unit): BlastHarm =>
      blastHarm(fire, explosive, point, from, bodyAmong(fire, other));
    if (own.some((other) => inBlast(explosive, point, bodyOfUnit(sim, other)) && harms(harmTo(other)))) {
      return null;
    }
    const burning = burnRadius === null ? [] : burnedTiles(ground, breaking.pieces, over, point, burnRadius);
    if (own.some((other) => burning.includes(other.at))) {
      return null;
    }
    let worth = 0;
    for (const foe of counted) {
      if (inBlast(explosive, point, foe.body)) {
        worth += worthOfHarm(foe.certainty, harmTo(foe.unit));
      }
    }
    for (const foe of counted) {
      if (burning.includes(foe.unit.at)) {
        worth += foe.certainty * burns;
      }
    }
    // Cover: a Piece shelters no more once it falls, so the Tiles shelter as the Pieces that still stand would.
    if (covered.length > 0 && breaking.pieces.some((piece) => piece.fell)) {
      const standing = standingLayout(ground.layout, [], breaking.broken, sim.build.pieces);
      for (const foe of covered) {
        const { x, y } = foe.unit.c.tile;
        if (!shelterOnLine(standing, c.tile.x, c.tile.y, x, y)) {
          worth += worthOfCover(foe.certainty);
        }
      }
    }
    return worth;
  };

  choices.sort((a, b) => b.most - a.most);
  let best: (typeof choices)[number] | null = null;
  let greatest = 0;
  for (const choice of choices) {
    if (choice.most < greatest) {
      break;
    }
    const worth = worthOf(choice.explosive, choice.place);
    if (worth === null) {
      continue;
    }
    const value = valueOf(worth, choice.explosive);
    // Of two with one Blast value the first in their order is taken.
    if (value > greatest || (best !== null && value === greatest && choice.nth < best.nth)) {
      best = choice;
      greatest = value;
    }
  }
  return best === null
    ? null
    : { order: { kind: 'bomb', explosive: best.explosive.id, tile: best.tile }, value: greatest };
}

/**
 * TAI, Tactical order of a decision, with an Explosive: the Tiles at which a Use explosive is weighed against some
 * opponents: the Tile of each, then each Tile beside it in the order of the Facings, each Tile once.
 */
function explosiveTargets(ground: Ground, foes: readonly Unit[]): number[] {
  const { width, height } = ground;
  const targets: number[] = [];
  const marked = new Set<number>();
  const mark = (tile: number): void => {
    if (!marked.has(tile)) {
      marked.add(tile);
      targets.push(tile);
    }
  };
  for (const foe of foes) {
    mark(foe.at);
    const x = foe.at % width;
    const y = (foe.at - x) / width;
    for (const facing of FACINGS) {
      const step = facingStep(facing);
      const bx = x + step.x;
      const by = y + step.y;
      if (bx >= 0 && by >= 0 && bx < width && by < height) {
        mark(by * width + bx);
      }
    }
  }
  return targets;
}

/**
 * Whether the Tactical AI may give a Combatant a Use explosive: whether it carries an Explosive whose `delivery` is
 * not `set`, and, TAI, Explosive tokens, its side holds an Explosive token. A Use explosive that the Tactical AI gave
 * it and that spent one holds that one for it, and each that a decision or a Reaction of this Tick came to spends one
 * before it is given.
 */
function mayUseExplosive(sim: Sim, unit: Unit): boolean {
  const c = unit.c;
  if (
    !Array.from(sim.explosives.values()).some(
      (explosive) => explosive.delivery !== 'set' && (c.explosives[explosive.id] ?? 0) >= 1,
    )
  ) {
    return false;
  }
  const order = c.order;
  const holds = order !== null && order.token === true && !order.fired;
  const held = explosiveTokensHeld(
    sim.ai,
    sim.units.map((each) => each.c),
    c.side,
    sim.tacticians[c.side],
    sim.time,
    holds ? c.id : null,
  );
  return held - sim.tokensSpent[c.side] > 0;
}

/** A Tactical order with what it is worth, in health per Time Unit; 0 for none. */
interface Worth {
  readonly order: TacticalOrderRequest | null;
  readonly value: number;
}

/**
 * TAI, Tactical order of a decision, the Tile it stands on, with an opponent beside it: among the opponents that a
 * Strike of the Combatant reaches, the Strike with the greatest Strike value, and that Strike value:
 *
 *     Strike value = Strike chance × (blow_damage + stun_weight × blow_stun) × 10 / blow_time
 */
function bestStrikeOf(sim: Sim, unit: Unit, foes: readonly Unit[]): Worth & { readonly foe: Unit | null } {
  const { rules, ai, strain } = sim;
  let struck: Unit | null = null;
  let greatest = 0;
  for (const foe of foes) {
    if (strikeReaches(sim, unit, foe.at)) {
      const chance = strikeChance(sim, unit, foe, inFrontOf(sim, foe, unit.c.tile));
      const value =
        ((chance / 1000) * (rules.blowDamage + (ai.stunWeight / 100) * strain.blowStun) * TIME_UNIT) /
        rules.blowTime;
      if (value > greatest) {
        greatest = value;
        struck = foe;
      }
    }
  }
  return {
    foe: struck,
    order: struck === null ? null : { kind: 'strike', target: struck.c.id },
    value: greatest,
  };
}

/**
 * TAI, Tactical order of a decision, the Tile it stands on, with a target: among every opponent to which the
 * Combatant has a Line of fire and every Shot type its Weapon handling offers, the Shoot with the greatest shot value,
 * where that is above 0, and that shot value, as `bestShotAt` gives it; 0 where none is above 0.
 */
function bestShotOf(sim: Sim, unit: Unit, foes: readonly Unit[]): Worth {
  let shoot: TacticalOrderRequest | null = null;
  let greatest = 0;
  for (const foe of foes) {
    const seen = lineOfFire(sim, unit, foe);
    if (!seen.visible) {
      continue;
    }
    const shot = bestShotAt(sim, unit, foe, seen);
    if (shot.value > greatest) {
      greatest = shot.value;
      shoot = { kind: 'shoot', target: foe.c.id, shotType: shot.shotType };
    }
  }
  return { order: shoot, value: greatest };
}

/**
 * TAI, Tactical order of a decision: the Use explosive with the greatest Blast value that the Combatant has from the
 * Tile it stands on, at the Tile of each opponent and at each Tile beside it, where that is above 0, and that Blast
 * value; 0 where none is above 0.
 */
function bestExplosiveOf(sim: Sim, unit: Unit, foes: readonly Unit[]): Worth {
  if (!mayUseExplosive(sim, unit)) {
    return { order: null, value: 0 };
  }
  const weighing = probing.on ? probeStart('tai.useExplosive') : 0;
  const useExplosive = useExplosiveOf(sim, unit, foes, explosiveTargets(sim.ground, foes));
  if (probing.on) {
    probeEnd('tai.useExplosive', weighing);
  }
  return useExplosive ?? { order: null, value: 0 };
}

/** The opponents that a Tactical order may name: those weighed but the one on the Search Tile. */
const namedOf = ({ opponents }: Pick<Standpoint, 'opponents'>): Unit[] =>
  opponents.map((opponent) => opponent.unit).filter((foe) => !foe.standIn);

/**
 * TAI, Tactical order of a decision, shot value: what one Fire at an opponent of which the Combatant sees `seen` adds
 * to it before it is divided by the time, by its Spread and its own side chance, in thousandths:
 *
 *     (hit chance × certainty − friendly_fire_weight × own side chance) / 1000 × effective weapon damage
 *       + suppression_value × Suppression it brings
 */
function fireWorth(sim: Sim, unit: Unit, foe: Unit, seen: Seen): (spread: number, own: number) => number {
  const { ai, strain } = sim;
  const c = unit.c;
  const certainty = certaintyOf(sim, foe) / 100;
  // What is as near to the target as suppression_radius, as a share of the distance to it; and what the Suppression of
  // a shot that passes so near counts for.
  const near = strain.suppressionRadius / 100 / Math.hypot(foe.c.tile.x - c.tile.x, foe.c.tile.y - c.tile.y);
  const pressing = (ai.suppressionValue / 100) * (strain.shotSuppression / 100) * c.weaponDamage * HALF_WAY;
  return (spread, own) => {
    const hits = hitChanceOf(seen, spread) * certainty - (ai.friendlyFireWeight / 100) * own;
    return (hits / 1000) * c.weaponDamage + (pressing === 0 ? 0 : pressing * chanceToPass(spread, near));
  };
}

/**
 * TAI, Held Fire: whether a Combatant holds a Fire at an opponent of which it sees `seen`, with the
 * Spread its shot would have: whether the shot could hit one of the others of its side and the Fire adds nothing above
 * 0 to a shot value.
 */
export function holdsFire(sim: Sim, unit: Unit, foe: Unit, seen: Seen, spread: number): boolean {
  const [own] = ownSideChances(sim, unit, seen, [spread]) as [number];
  return own > 0 && fireWorth(sim, unit, foe, seen)(spread, own) <= 0;
}

/**
 * TAI, Tactical order of a decision, the Tile it stands on, with a target: of the Shot types that the Weapon handling
 * of a Combatant offers, the first with the greatest shot value at a target to which it has the Line of fire `seen`,
 * with that shot value:
 *
 *     shot value = Σ over each Fire of ((hit chance × certainty − friendly_fire_weight × own side chance) / 1000 ×
 *                  effective weapon damage + suppression_value × Suppression it brings) × 10 / time
 *
 * The certainty is 1 for a target that is Spotted, and unspotted_weight for any other. The Suppression it brings is
 * what a shot that passes at half the suppression_radius from a Combatant with a `composure` of 100 adds, times the
 * Probability that the shot passes within the suppression_radius of its Aim point, were nothing in its way. A target
 * that the Shoot of one of the others of its side names counts focus_bonus percent more.
 */
function bestShotAt(
  sim: Sim,
  unit: Unit,
  foe: Unit,
  seen: Seen,
): { readonly shotType: ShotType; readonly value: number } {
  const { rules, ai } = sim;
  const c = unit.c;
  const conditions: AimConditions = {
    accuracy: unit.factors.shootingAccuracy,
    kneeling: c.kneeling,
    settled: c.settled !== null && c.settled.target === foe.c.id ? c.settled.spread : null,
    lastStep: c.lastStep === null ? null : { stepType: c.lastStep.stepType, since: sim.time - c.lastStep.at },
    spreadFactor: spreadFactor(sim, unit),
    unseenAttacker: !inFrontOf(sim, foe, c.tile),
    unspotted: !isSpotted(sim, foe),
  };
  const worthOfFire = fireWorth(sim, unit, foe, seen);
  const focused = sim.units.some((other) => {
    if (other === unit || !other.able || other.c.side !== c.side) {
      return false;
    }
    const order = orderOf(sim, other);
    return order !== null && order.kind === 'shoot' && order.target === foe.c.id;
  });
  let best: { shotType: ShotType; value: number } | null = null;
  for (const shotType of c.handling.shotTypes) {
    const spreads = fireSpreads(rules, c.handling, shotType, conditions);
    const own = ownSideChances(sim, unit, seen, spreads);
    let sum = 0;
    spreads.forEach((spread, fire) => {
      sum += worthOfFire(spread, own[fire] as number);
    });
    const value =
      (sum * TIME_UNIT * (focused ? 1 + ai.focusBonus / 100 : 1)) / shotTime(rules, c.handling, shotType);
    if (best === null || value > best.value) {
      best = { shotType, value };
    }
  }
  return best ?? { shotType: 'snapShot', value: 0 };
}

/**
 * TAI, Reactions: the Tactical order that a Reaction gives a Combatant Able to fight, by the first of these that holds:
 * where a Strike reaches an opponent, the Strike with the greatest Strike value, where the Combatant is Ducking or no
 * shot value at that opponent is as great; otherwise, where it has a Line of fire to an opponent, the Shoot at the
 * nearest such opponent that is Spotted, or, where none is, at the nearest such opponent, and among those at the same
 * distance the first in the order of its side, with the Shot type of the greatest shot value at it, where that shot
 * value is above 0; otherwise, where its Tile would have the Tile of an opponent in sight, the Use explosive with the
 * greatest Blast value at the Tile of the nearest such opponent and at the Tiles beside it, where that is above 0;
 * otherwise, where its Tile would have the Tile of an opponent in sight, a Face that names the Facing nearest to the
 * direction to the nearest such opponent, and the Kneeling and the Lean it has; otherwise none, so that it goes on with
 * the Tactical order it has. It weighs no Tile, and asks for the Hit chances of two opponents at most.
 */
export function reactionOf(sim: Sim, unit: Unit): TacticalOrderRequest | null {
  const c = unit.c;
  const { ground } = sim;
  const { width } = ground;
  const x = unit.at % width;
  const y = (unit.at - x) / width;
  const byDistance: { readonly foe: Unit; readonly distance: number }[] = [];
  for (const other of sim.units) {
    if (other.able && !other.standIn && other.c.side !== c.side) {
      const ox = other.at % width;
      byDistance.push({ foe: other, distance: distanceOf(ox - x, (other.at - ox) / width - y) });
    }
  }
  // The units are in the order of their sides, so a stable sort keeps that order among those at the same distance.
  byDistance.sort((a, b) => a.distance - b.distance);
  const foes = byDistance.map(({ foe }) => foe);
  const strike = bestStrikeOf(sim, unit, foes);
  if (strike.foe !== null) {
    const seen = lineOfFire(sim, unit, strike.foe);
    if (isDucking(c) || !seen.visible || bestShotAt(sim, unit, strike.foe, seen).value < strike.value) {
      return strike.order;
    }
  }
  const inFire = foes.filter((foe) => lineOfFire(sim, unit, foe).visible);
  const target = inFire.find((foe) => isSpotted(sim, foe)) ?? inFire[0];
  if (target !== undefined) {
    const shot = bestShotAt(sim, unit, target, lineOfFire(sim, unit, target));
    if (shot.value > 0) {
      return { kind: 'shoot', target: target.c.id, shotType: shot.shotType };
    }
  }
  for (const foe of foes) {
    if (hasSight(ground, unit.at, foe.at, unit.sightRange)) {
      // Use explosive: the Use explosive with the greatest Blast value above 0 at the Tile of the nearest opponent it sees and at the
      // Tiles beside it, weighed as a decision weighs a Use explosive.
      if (mayUseExplosive(sim, unit)) {
        const useExplosive = useExplosiveOf(sim, unit, foes, explosiveTargets(ground, [foe]));
        if (useExplosive !== null) {
          return useExplosive.order;
        }
      }
      return {
        kind: 'face',
        facing: facingNearest(foe.c.tile.x - c.tile.x, foe.c.tile.y - c.tile.y),
        kneeling: c.kneeling,
        lean: c.lean,
      };
    }
  }
  return null;
}

/**
 * TAI, Tactical order of a decision, the Tile it stands on, without a target: how far the Combatants of a Fire team
 * that searches turn from the direction to the Search Tile, each by its place among those of it Able to fight, in
 * eighths of a whole turn to the right: the first not at all, then one to the right, one to the left, one behind, and
 * so on, and the ninth as the first.
 */
const WATCH_TURNS = [0, 1, 7, 4, 2, 6, 3, 5];

/** How far a Combatant turns from the direction to the opponent it looks toward, as `WATCH_TURNS` says. */
function watchTurnOf(sim: Sim, unit: Unit): number {
  let place = 0;
  for (const other of sim.units) {
    if (other === unit) {
      break;
    }
    if (other.able && other.c.side === unit.c.side && other.c.fireTeam === unit.c.fireTeam) {
      place += 1;
    }
  }
  return WATCH_TURNS[place % WATCH_TURNS.length] as number;
}

/**
 * TAI, Tactical order of a decision, the Tile it stands on: the Strike, the Shoot, or the Use explosive of a Combatant
 * as it stands, at one of `foes`, whichever is worth most; null where none is worth anything.
 */
export function fightingOrder(sim: Sim, unit: Unit, foes: readonly Unit[]): TacticalOrderRequest | null {
  // The Tile it stands on, with an opponent beside it: the Strike with the greatest Strike value, where that is greater
  // than every shot value and no Blast value is greater, or where the Combatant is Ducking, so that it could not aim.
  const strike = bestStrikeOf(sim, unit, foes);
  if (isDucking(unit.c) && strike.order !== null) {
    return strike.order;
  }
  // The Tile it stands on, with a target: among every opponent to which it has a Line of fire and every Shot type its
  // Weapon handling offers, the Shoot with the greatest shot value, where that is above 0 and no Blast value is
  // greater. With an Explosive: the Use explosive with the greatest Blast value, at the Tile of each opponent and at
  // each Tile beside it, where that is above 0 and greater than every shot value.
  const shoot = bestShotOf(sim, unit, foes);
  const useExplosive = bestExplosiveOf(sim, unit, foes);
  if (strike.value > shoot.value && strike.value >= useExplosive.value) {
    return strike.order;
  }
  return useExplosive.value > shoot.value ? useExplosive.order : shoot.order;
}

/** An opponent as a Combatant that keeps its Tile reads it, with the column and the row of its Tile. */
export interface Faced {
  readonly unit: Unit;
  readonly at: number;
  readonly x: number;
  readonly y: number;
}

/** What a Combatant that keeps the Tile it stands on has there: what `stayingOrder` reads. */
export interface Standpoint {
  readonly opponents: readonly Faced[];
  /** The body it takes there, a place in `POSTURES`, and the Offence it has with it. */
  readonly body: number;
  readonly offence: number;
  /** The Damage rate it has with that body against the opponent at a place in `opponents`. */
  readonly dealtTo: (opponent: number) => number;
}

/**
 * TAI, Tactical order of a decision, for a Combatant that keeps the Tile it stands on: a Face that takes the body of
 * the Tile, unless it has an Open shot and shoots first; or a Strike, the Shoot with the greatest shot value, or the
 * Use explosive with the greatest Blast value, whichever is worth most; or a Face toward the opponent at the least
 * distance; or none.
 */
export function stayingOrder(sim: Sim, unit: Unit, standpoint: Standpoint): TacticalOrderRequest | null {
  const { ground } = sim;
  const { width } = ground;
  const c = unit.c;
  const x = unit.at % width;
  const y = (unit.at - x) / width;
  const { opponents } = standpoint;

  // The Tile it stands on, with another body: where the Offence of the Tile is above 0 and the Combatant is not
  // Kneeling as the body of the Tile is, or has not its Lean, a Face that names that body, with the Facing nearest to
  // the direction to the Tile of the opponent against which its Damage rate is greatest, as the Offence counts it. A
  // Combatant that is Ducking takes no other body, and one that has an Open shot and a shot value above 0 as it stands
  // shoots first.
  const { body: held, offence } = standpoint;
  const ducks = isDucking(c);
  const named = namedOf(standpoint);
  const shootsFirst = (): boolean => hasOpenShot(sim, unit, named) && bestShotOf(sim, unit, named).value > 0;
  if (!ducks && offence > 0 && held !== postureIndex(postureOf(unit)) && !shootsFirst()) {
    let against: Faced | undefined;
    let most = 0;
    for (let place = 0; place < opponents.length; place += 1) {
      const rate = standpoint.dealtTo(place);
      if (rate > most) {
        most = rate;
        against = opponents[place];
      }
    }
    if (against !== undefined) {
      const body = POSTURES[held] as { kneeling: boolean; lean: Direction | null };
      return {
        kind: 'face',
        facing: facingNearest(against.x - x, against.y - y),
        kneeling: body.kneeling,
        lean: body.lean,
      };
    }
  }

  const fights = fightingOrder(sim, unit, named);
  if (fights !== null) {
    return fights;
  }

  // The Tile it stands on, without a target: where no shot value and no Blast value is above 0, a Face that names
  // Kneeling, the Facing nearest to the direction to the Tile of the opponent at the least distance, and the Lean with
  // which it looks round a corner: the Lean toward the Tile to which the first Step of the way to the Tile of that
  // opponent goes, where the Tile has that Lean past a corner, and none otherwise.
  let nearest: Faced | null = null;
  let least = Infinity;
  for (const opponent of opponents) {
    const distance = distanceOf(opponent.x - x, opponent.y - y);
    if (distance < least) {
      least = distance;
      nearest = opponent;
    }
  }
  if (nearest === null) {
    return null;
  }
  // While its side searches, its Fire team looks every way, and only the one that looks toward the Search Tile leans.
  const turn = nearest.unit.standIn ? watchTurnOf(sim, unit) : 0;
  const facing = rotatedFacing(facingNearest(nearest.x - x, nearest.y - y), turn);
  // The first Step of the way: the Step after which the least way is left, and of several the first Facing.
  const ways = waysFrom(ground, [nearest.at]);
  const stepTimes = ground.steps[STEP_TYPE];
  let first = -1;
  let shortest = UNREACHED;
  for (let place = 0; turn === 0 && place < FACINGS.length; place += 1) {
    const time = stepTimeAt(ground, stepTimes, unit.at * 8 + place);
    const left = time === 0 ? UNREACHED : ways.at(ground.stepTo[unit.at * 8 + place] as number);
    if (left !== UNREACHED && time + left < shortest) {
      shortest = time + left;
      first = place;
    }
  }
  // A Lean goes toward north, east, south, or west: every second Facing, in the order of the directions.
  const lean =
    first >= 0 && first % 2 === 0 && hasCornerLean(ground, unit.at, first / 2)
      ? (DIRECTIONS[first / 2] as Direction)
      : null;
  // A Combatant that is so already, with a raised weapon, is given no Tactical order, and waits.
  return c.kneeling && c.lean === lean && c.facing === facing && c.raised
    ? null
    : { kind: 'face', facing, kneeling: true, lean };
}

/**
 * TAI, Step type of a Go to: the first of these whose condition holds: the Cautious step where the Path to the Tile has
 * at most cautious_reach Steps, the Task of the Combatant is not Falling back, and no opponent stands on a Tile that
 * its Tile would have in sight; the Sprint step where its side has a Contact and its Task is Bounding, Flanking, or
 * Falling back, or the Exposure of the Tile to which some Step of the Path goes is above 0; and the Standard step.
 */
function stepTypeOfGoTo(sim: Sim, unit: Unit, scoring: Scoring): StepType {
  const task = unit.c.task;
  const named = namedOf(scoring);
  let steps = 0;
  let exposed = false;
  for (let at = scoring.chosen.tile; at !== unit.at && at >= 0; at = scoring.from[at] as number) {
    steps += 1;
    exposed ||= scoring.stepExposure(at) > 0;
  }
  if (
    steps <= sim.ai.cautiousReach &&
    task !== 'fallingBack' &&
    !named.some((foe) => hasSight(sim.ground, unit.at, foe.at, unit.sightRange))
  ) {
    return 'cautious';
  }
  const rushes = task === 'bounding' || task === 'flanking' || task === 'fallingBack';
  return exposed || (rushes && named.length > 0) ? 'sprint' : 'standard';
}

/**
 * TAI, Decision trace: what a decision weighed: how many Candidate Tiles, its present Tile and the Tile score of it, or
 * null where that was no Candidate Tile, the Tile it settled on and why, and the Candidate Tiles of the greatest Tile
 * scores, the greatest first.
 */
export interface Weighed {
  readonly caution: number;
  readonly candidates: number;
  readonly present: TilePosition;
  readonly presentScore: number | null;
  readonly settled: TilePosition;
  readonly settledBy: SettledBy;
  readonly best: readonly TracedTile[];
}

/** TAI, Tactical order of a decision: what a decision comes to. */
export interface Decision {
  /** The Tactical order it gives; null when it gives none. */
  readonly order: TacticalOrderRequest | null;
  /**
   * Whether it has the Combatant keep the Tile it stands on, after which it has made its move of the Bound (TAI,
   * Bounding overwatch).
   */
  readonly keepsTile: boolean;
}

/** TAI, Decisions: what a decision comes to, and what it weighed where the Tactical combat keeps a Decision trace. */
export interface Thought {
  readonly decision: Decision;
  readonly weighed: Weighed | null;
}

/** TAI, Decision trace: the most Candidate Tiles that a decision records the terms of. */
const TRACED_TILES = 5;

/** TAI, Decision trace: what a decision weighed. */
function weighedOf(sim: Sim, scoring: Scoring): Weighed {
  const { candidates, present, chosen } = scoring;
  const presentScore = candidates.find((one) => one.tile === present)?.score ?? null;
  return {
    caution: scoring.caution,
    candidates: candidates.length,
    present: tileAt(sim.ground, present),
    presentScore,
    settled: tileAt(sim.ground, chosen.tile),
    settledBy: chosen.tile === present ? 'kept' : presentScore === null ? 'tookBest' : 'took',
    // The greatest first, and of the same Tile score the first in their order.
    best: [...candidates]
      .sort((a, b) => b.score - a.score)
      .slice(0, TRACED_TILES)
      .map((one) => shownTile(sim.ground, one)),
  };
}

/**
 * TAI, Tactical order of a decision: what a decision for a Combatant that is Able to fight comes to, by the state as it
 * stands: a Go to the Tile it takes, with the Step type that suits it, unless a Use explosive comes first, or, when it
 * keeps the Tile it stands on, a Face, a Strike, a Shoot, or a Use explosive, or none.
 */
function decisionOf(sim: Sim, unit: Unit, scoring: Scoring): Decision {
  const chosen = scoring.chosen.tile;
  if (chosen !== unit.at) {
    // Another Tile than it stands on: a Use explosive comes first where its Blast value is above 0 and greater than every
    // shot value the Combatant has from the Tile it stands on, and the next decision falls due once it ends.
    const named = namedOf(scoring);
    const useExplosive = bestExplosiveOf(sim, unit, named);
    const throwsFirst = useExplosive.value > 0 && useExplosive.value > bestShotOf(sim, unit, named).value;
    const order: TacticalOrderRequest | null = throwsFirst
      ? useExplosive.order
      : { kind: 'goTo', tile: tileAt(sim.ground, chosen), stepType: stepTypeOfGoTo(sim, unit, scoring) };
    return { order, keepsTile: false };
  }
  const started = probing.on ? probeStart('tai.stayingOrder') : 0;
  const { body, offence } = scoring.chosen;
  const order = stayingOrder(sim, unit, {
    opponents: scoring.opponents,
    body,
    offence,
    dealtTo: (place) => scoring.dealtTo(scoring.opponents[place] as Opponent, unit.at, body),
  });
  if (probing.on) {
    probeEnd('tai.stayingOrder', started);
  }
  return { order, keepsTile: true };
}

/** TAI, Decisions: the decision of a Combatant that is Able to fight, by the state as it stands. */
export function think(sim: Sim, unit: Unit): Thought {
  const scoring = scoreTiles(sim, unit);
  return {
    decision: decisionOf(sim, unit, scoring),
    weighed: sim.trace === null ? null : weighedOf(sim, scoring),
  };
}

/** TAI, Tactical order of a decision: what a decision of a Combatant that is Able to fight comes to. */
export const decide = (sim: Sim, unit: Unit): Decision => think(sim, unit).decision;
