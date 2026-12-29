/**
 * TAI, How a Combatant does their Job: what a Combatant of a side whose Tactical AI is on could do to the opponents from
 * the Tile on which they stand: what a shot with each Shot type of their weapon is worth, which Strike, and which Use
 * explosive. Where they stand, and which of these they do, is up to how they do their Job (`tactical-ai/play.ts`). It knows what
 * the side of the Combatant knows: what decides here is handed the Tactical combat as that side knows it (`pictureOf`),
 * so nothing in this file asks what is hidden. Every number it decides with is a value of TacticalAiParameters, held in
 * the state.
 *
 * A Damage rate is held in hundredths of health per Time Unit and rounded once, as its formula says. It reads the
 * Estimated Hit chance, in thousandths, from the tables of `tactical-ai/estimate.ts`, and only a shot value reads the Hit chance
 * itself.
 */
import { exp2, hypot } from '../../../../kernel/index.ts';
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
} from '../blast.ts';
import {
  BODY_HEIGHTS,
  BODY_REACH,
  TILE_VOXELS,
  WEAPON_VOXELS,
  mayStandInTheWay,
  stanceOf,
  type Body,
  type LookingStance,
  type VoxelPoint,
} from '../bodies.ts';
import { estimateOf, openChance, spreadPlace } from './estimate.ts';
import { standingLayout, type Explosive } from '../explosives.ts';
import {
  SLICES,
  aimOf,
  chanceToPass,
  chanceToReach,
  hitChanceOf,
  sightOf,
  spreadRadius,
  widestAside,
  type Seen,
} from '../fire.ts';
import { FACINGS, facingStep, shelterOnLine } from '../geometry.ts';
import { POSTURES, hasSight, kneelsUpAt, postureIndex, sheltered, tileAt, type Ground } from '../ground.ts';
import type { TilePosition } from '../map.ts';
import { probeEnd, probeStart, probing } from '../probes.ts';
import { pressOfHit, spreadFactor } from '../strain.ts';
import { strikeChance, strikeReaches } from '../strikes.ts';
import {
  PLAIN_SHOT,
  TIME_UNIT,
  aimPace,
  aimTime,
  bestSpread,
  blowDamageOf,
  carryOfShot,
  carryTime,
  fireSpreads,
  floorDiv,
  isFromHip,
  kicked,
  mayShoot,
  shotSpread,
  shotTime,
  startSpread,
  type AimConditions,
  type ShotRules,
  type ShotType,
  type SpreadOfShot,
  type WeaponHandling,
} from '../shots.ts';
import {
  bodyOfUnit,
  inFrontOf,
  isSpotted,
  leanTileOf,
  lineOfFire,
  pictureOf,
  postureOf,
  type Sim,
  type Unit,
} from '../tactical-sim.ts';
import { explosiveTokensHeld, isDucking, type TacticalOrderRequest } from '../tactical-state.ts';
import { piecesBeside, voxelGroundAfter } from '../voxels.ts';

/**
 * TAI, Tactical order of a decision, shot value: the share of its whole Composure damage that a shot does which passes
 * at half the composure_damage_radius.
 */
const HALF_WAY = 0.5;

/**
 * TAI, Damage rate: one Shot type as a shooter makes it: its time, and for each of its Fires the part that the Spread
 * of its shot gives of the place in an Open Hit chance table, to which the length of the line adds its own part; see
 * `spreadPlace`.
 */
export interface ShotPlan {
  /** Whether it is made from the hip, i.e. from lower down than every other shot. */
  readonly fromHip: boolean;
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
  /** ATTR, Level factor: that of their Shooting accuracy with the wounds they have, to the nearest twentieth. */
  readonly cone: number;
  readonly damage: number;
  /** What tells how they shoot from how others do: their Weapon, how quickly they handle it, their cone, and damage. */
  readonly who: string;
  /** What the Blows of somebody do who has nothing to shoot with, and so no plan for a shot; null for any other. */
  readonly strikes: StrikePlan | null;
}

/** What one Blow does that hits, in health, with what its Stun counts for, and how long it takes, in Ticks. */
export interface StrikePlan {
  readonly damage: number;
  readonly time: number;
}

/** TAI, Tactical order of a decision, Strike value: what one Blow of a Combatant does that hits. */
const strikePlanOf = ({ rules, ai, strain }: Sim, { c }: Unit): StrikePlan => ({
  damage: blowDamageOf(rules, c.handling) + (ai.stunWeight / 100) * strain.blowStun,
  time: rules.blowTime,
});

/**
 * TAI, Damage rate, Hit chance: the Firing cones of the Fires of a Shot type for a shot that starts anew and that nothing
 * disturbs: the weapon is settled on no target when the Aim starts, the target makes no Step, the Unsteadiness of the
 * shooter is 1, they have no Composure damage, and they count as no Unseen attacker. The Aim narrows the Spread at one
 * pace throughout, so what its Ticks come to is formed at once.
 */
function planOf(
  rules: ShotRules,
  handling: WeaponHandling,
  shotType: ShotType,
  cone: number,
  kneeling: boolean,
): ShotPlan {
  const start = startSpread(handling);
  const best = bestSpread(handling);
  const pace = aimPace(rules, handling, kneeling, 0);
  const aim = aimTime(rules, handling, shotType);
  const fires = rules.shotTypes[shotType].fires;
  const places = new Float64Array(fires);
  let spread = best + (start - best) * exp2((-aim * pace) / handling.aimHalfTime);
  for (let fire = 0; fire < fires; fire += 1) {
    places[fire] = spreadPlace(shotSpread(rules, handling, spread, 1, { ...PLAIN_SHOT, cone }).spread);
    spread = kicked(rules, handling, spread, start, kneeling);
  }
  return { fromHip: isFromHip(shotType), time: shotTime(rules, handling, shotType), places };
}

/** The plans of each Weapon handling, by the rules they were formed by and by the cone of the shooter. */
const plansKept = new WeakMap<
  WeaponHandling,
  { readonly rules: ShotRules; readonly byCone: Map<number, HandlingPlans> }
>();

/** The plans of whoever has no shot to make. */
const NO_SHOTS: readonly ShotPlan[] = [];

/** TAI, Damage rate: what the Damage rates of a Combatant of the side as a shooter are formed from, as they are now. */
export const plansOf = (sim: Sim, unit: Unit): ShooterPlans => plansWith(sim, unit, mayShoot(unit.c));

/** The same for an opponent, by their Weapon alone: nobody can tell how many rounds another has left. */
export const plansSeenOf = (sim: Sim, unit: Unit): ShooterPlans =>
  plansWith(sim, unit, unit.c.handling.shotTypes.length > 0);

function plansWith(sim: Sim, unit: Unit, shoots: boolean): ShooterPlans {
  const { handling, weaponDamage } = unit.c;
  // Every wound widens a cone by a little, for which what is kept for each need not be formed anew.
  const cone = unit.stats.cone === 0 ? 0 : Math.max(1, Math.round(20 * unit.stats.cone)) / 20;
  if (!shoots) {
    const strikes = strikePlanOf(sim, unit);
    return {
      cone,
      damage: 0,
      who: `strikes ${strikes.damage} ${strikes.time}`,
      standing: NO_SHOTS,
      kneeling: NO_SHOTS,
      strikes,
    };
  }
  let kept = plansKept.get(handling);
  if (kept === undefined || kept.rules !== sim.rules) {
    kept = { rules: sim.rules, byCone: new Map() };
    plansKept.set(handling, kept);
  }
  let plans = kept.byCone.get(cone);
  if (plans === undefined) {
    const plan = (kneeling: boolean): ShotPlan[] =>
      handling.shotTypes.map((shotType) => planOf(sim.rules, handling, shotType, cone, kneeling));
    plans = { standing: plan(false), kneeling: plan(true) };
    kept.byCone.set(cone, plans);
  }
  return {
    cone,
    damage: weaponDamage,
    who: `${handling.weapon} ${unit.stats.quickness} ${cone} ${weaponDamage}`,
    standing: plans.standing,
    kneeling: plans.kneeling,
    strikes: null,
  };
}

/**
 * TAI, Damage rate, in hundredths: the greatest that a Shot type offered by the Weapon handling of the shooter gives,
 *
 *     Round down to hundredths(Σ over each Fire of (hit chance) / 1000 × effective weapon damage × 10 / time)
 *
 * The time is in Ticks, of which a Time Unit has 10, so the Damage rate in hundredths is Round down(Σ hit chance ×
 * effective weapon damage / time). The hit chance of each Fire is its Estimated Hit chance, Round down(Open Hit
 * chance × shown share × clear weapon): the Open Hit chance is what `table` gives at the place of the Fire, to which
 * the length of the line adds `length`, and the shown share times the clear weapon is `shown`, in hundredths, or
 * `hipShown` for a Hip shot.
 */
export function damageRateOf(
  plans: readonly ShotPlan[],
  damage: number,
  table: Uint16Array,
  length: number,
  shown: number,
  hipShown = shown,
): number {
  if (shown === 0) {
    return 0;
  }
  let best = 0;
  for (const plan of plans) {
    const { places } = plan;
    const sees = plan.fromHip ? hipShown : shown;
    if (sees === 0) {
      continue;
    }
    let hits = 0;
    for (let fire = 0; fire < places.length; fire += 1) {
      hits += floorDiv(openChance(table, (places[fire] as number) + length) * sees, 100);
    }
    const rate = floorDiv(hits * damage, plan.time);
    if (rate > best) {
      best = rate;
    }
  }
  return best;
}

/** Whether one of some Shot types is a Hip shot. */
export const haveHipShot = (plans: readonly ShotPlan[]): boolean => plans.some(({ fromHip }) => fromHip);

/**
 * TAI, Damage rate, in hundredths, of a Combatant who stands on a Tile with a body against another who stands on another
 * Tile with a body, each body a place in `POSTURES`, by Estimated Hit chances. It is that of their Weapon, whether or not
 * they have a round for it left.
 */
export function damageRate(
  sim: Sim,
  shooter: Unit,
  from: number,
  fromPosture: number,
  to: number,
  toPosture: number,
): number {
  if (from === to) {
    // A Tile that an opponent is leaving by a Step: no two bodies stand on one Tile, so none shoots at the other.
    return 0;
  }
  const plans = plansSeenOf(sim, shooter);
  const { table, length, shown, hipShown } = estimateOf(
    sim.ground,
    from,
    fromPosture,
    to,
    toPosture,
    'shooter',
    shooter.sightRange,
  );
  return damageRateOf(
    (POSTURES[fromPosture] as { kneeling: boolean }).kneeling ? plans.kneeling : plans.standing,
    plans.damage,
    table,
    length,
    shown,
    hipShown,
  );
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
function heightOver(width: number, by: InTheWay, from: number, to: number, height: number): number {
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
 * TAI, Decisions, Masked opponents: whether an opponent that was Masked for a Combatant, which stands as it stood, is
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

/** TAI, Tactical order of a decision: how much hitting an opponent counts, in hundredths. */
const certaintyOf = (sim: Sim, foe: Unit): number => (isSpotted(sim, foe) ? 100 : sim.ai.unspottedWeight);

/** TAI, Tactical AI in the Session API: the Exposure of one Combatant on the Tile it stands on, in hundredths. */
export interface CombatantExposure {
  readonly combatant: string;
  readonly exposure: number;
}

/**
 * TAI, Tactical AI in the Session API: the Exposure of each Combatant Able to fight, on the Tile it stands on and with
 * the body it has:
 *
 *     Exposure = Round down to hundredths(Σ over each opponent of Damage rate of the opponent / (1 + others seen))
 *
 * The opponents are those that its side knows of and that are not Ducking, since one that is shoots at nobody, and the
 * others seen are those of its side whose Tile that of the opponent would have in sight. Nothing decides by it: it is
 * for whoever looks on.
 */
export function exposuresOf(real: Sim): CombatantExposure[] {
  return real.units
    .filter((unit) => unit.able)
    .map((unit) => {
      const sim = pictureOf(real, unit.c.side);
      const others = sim.units.filter(
        (other) => other.able && other.c.side === unit.c.side && other.c.id !== unit.c.id,
      );
      const body = postureIndex(postureOf(unit));
      let sum = 0;
      for (const foe of sim.units) {
        if (!foe.able || foe.standIn || foe.c.side === unit.c.side || isDucking(foe.c)) {
          continue;
        }
        const rate = damageRate(sim, foe, foe.at, postureIndex(postureOf(foe)), unit.at, body);
        if (rate > 0) {
          const seen = others.filter((other) =>
            hasSight(sim.ground, foe.at, other.at, foe.sightRange),
          ).length;
          sum += rate / (1 + seen);
        }
      }
      return { combatant: unit.c.id, exposure: Math.floor(sum) };
    });
}

/**
 * TAI, Tactical order of a decision, own side chance: for each shot given, by its Spreads, the Probability, in
 * thousandths, that a shot of the Combatant at what it sees of its target hits one of the others of its side: the shot is
 * aimed at its Aim point, and each of the others is seen with every other body in the way, that of the target too.
 */
function ownSideChances(sim: Sim, unit: Unit, seen: Seen, shots: readonly SpreadOfShot[]): number[] {
  const chances = shots.map(() => 0);
  const { x: wx, y: wy } = seen.weapon;
  const forward = { x: seen.forwardX, y: seen.forwardY };
  const widest = widestAside(
    seen,
    shots.map(({ spread }) => spread),
  );
  // Each shot is aimed at the Aim point of a shot with its own Spread, which takes long to tell, so it is asked only
  // where one of the others stands about where a shot may go.
  let discs: { a: number; b: number; spread: number; radius: number }[] | null = null;
  for (const other of sim.units) {
    if (!other.able || other === unit || other.c.side !== unit.c.side) {
      continue;
    }
    // Only a body in front of the Weapon voxel that reaches into a Spread can be hit. No Voxel of a body lies farther
    // from the middle of its Tile than the farthest corner of the rectangle of its Voxel columns, and no body reaches
    // farther than `BODY_REACH`, by which most of the others are left out before their body is formed.
    const midX = other.c.tile.x * TILE_VOXELS + TILE_VOXELS / 2;
    const midY = other.c.tile.y * TILE_VOXELS + TILE_VOXELS / 2;
    const ahead = (midX - wx) * seen.forwardX + (midY - wy) * seen.forwardY;
    const aside = Math.abs((midX - wx) * seen.forwardY - (midY - wy) * seen.forwardX);
    if (ahead <= -BODY_REACH || aside > widest * Math.max(ahead, 0) + 2 * BODY_REACH) {
      continue;
    }
    discs ??= shots.map(({ spread, trained }) => ({
      ...aimOf(seen, trained),
      spread,
      radius: spreadRadius(spread),
    }));
    const held = bodyOfUnit(sim, other);
    const reach = hypot(
      Math.max(midX - held.x, held.x + held.shape.width - midX),
      Math.max(midY - held.y, held.y + held.shape.depth - midY),
    );
    if (ahead <= -reach) {
      continue;
    }
    let bodies: Body[] | null = null;
    discs.forEach((disc, fire) => {
      if (aside > (Math.abs(disc.a) + disc.radius) * Math.max(ahead, 0) + 2 * reach) {
        return;
      }
      bodies ??= sim.units
        .filter(
          (third) =>
            third.able &&
            !third.standIn &&
            third !== unit &&
            third !== other &&
            mayStandInTheWay(seen.weapon, other.c.tile, third.c.tile),
        )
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
    const given = other.c.order;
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
              hypot(from.x - tile.x, from.y - tile.y) <= unsafe &&
              hasSight(ground, target, at, ground.sightRange),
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
 * it and that spent one holds that one for it, and each that a decision of this Tick came to spends one
 * before it is given. In a Turn-based Tactical combat there are none, and only its own last Release keeps it from one.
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
  if (sim.turnBased) {
    return c.released !== true;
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
 *
 * where the `blow_damage` is that of their Weapon if it has one of its own.
 */
export function bestStrikeOf(
  sim: Sim,
  unit: Unit,
  foes: readonly Unit[],
): Worth & { readonly foe: Unit | null } {
  const { damage, time } = strikePlanOf(sim, unit);
  let struck: Unit | null = null;
  let greatest = 0;
  for (const foe of foes) {
    if (strikeReaches(sim, unit, foe.at)) {
      const chance = strikeChance(sim, unit, foe, inFrontOf(sim, foe, unit.c.tile));
      const value = ((chance / 1000) * damage * TIME_UNIT) / time;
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
 * TAI, Tactical order of a decision: the Use explosive with the greatest Blast value that the Combatant has from the
 * Tile it stands on, at the Tile of each opponent and at each Tile beside it, where that is above 0, and that Blast
 * value; 0 where none is above 0.
 */
export function bestExplosiveOf(sim: Sim, unit: Unit, foes: readonly Unit[]): Worth {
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

/**
 * TAI, Tactical order of a decision, shot value: what one Fire at an opponent of which the Combatant sees `seen` adds
 * to it before it is divided by the time, by its Spread and its own side chance, in thousandths:
 *
 *     (hit chance × certainty − friendly_fire_weight × own side chance) / 1000 × effective weapon damage
 *       + ducking_value × Composure damage it does, as a share of the Ducking threshold
 */
function fireWorth(
  sim: Sim,
  unit: Unit,
  foe: Unit,
  seen: Seen,
  presses = true,
): (shot: SpreadOfShot, own: number) => number {
  const { ai, strain } = sim;
  const c = unit.c;
  const certainty = certaintyOf(sim, foe) / 100;
  // What is as near to the target as composure_damage_radius, as a share of the distance to it; and what the Composure
  // damage of a shot that passes so near counts for.
  const near = strain.composureDamageRadius / 100 / hypot(foe.c.tile.x - c.tile.x, foe.c.tile.y - c.tile.y);
  const pressing = presses ? (ai.duckingValue / 100) * pressOfHit(sim, foe) * HALF_WAY : 0;
  return ({ spread, trained }, own) => {
    const hits = hitChanceOf(seen, spread, trained) * certainty - (ai.friendlyFireWeight / 100) * own;
    return (hits / 1000) * c.weaponDamage + (pressing === 0 ? 0 : pressing * chanceToPass(spread, near));
  };
}

/**
 * TAI, Held Fire: whether a Combatant holds a Fire at an opponent of which it sees `seen`, with the
 * Spreads its shot would have: whether the shot could hit one of the others of its side and the Fire adds nothing above
 * 0 to a shot value.
 */
export function holdsFire(sim: Sim, unit: Unit, foe: Unit, seen: Seen, shot: SpreadOfShot): boolean {
  const [own] = ownSideChances(sim, unit, seen, [shot]) as [number];
  return own > 0 && fireWorth(sim, unit, foe, seen)(shot, own) <= 0;
}

/** One Shot type that a Combatant may make at an opponent from where it stands. */
export interface ShotChoice {
  readonly shotType: ShotType;
  /** The Line of fire with which it is made: that of a Hip shot is another than that of every other Shot type. */
  readonly seen: Seen;
  /** What its Fires add to its shot value together, before it is divided by the time. */
  readonly worth: number;
  /**
   * What it takes: its Shot cost in a Turn-based Tactical combat, and otherwise the time that brings the weapon to where
   * the Shot type needs it, and that of the Aim, the Fires, and the Recover.
   */
  readonly time: number;
  /** The Firing cones of the shot of its first Fire. */
  readonly first: SpreadOfShot;
  /** The own side chances of its Fires, added up, in thousandths. */
  readonly own: number;
}

/**
 * TAI, Tactical order of a decision, shot value: each Shot type that the Weapon handling of a Combatant offers and with
 * which they have a Line of fire to a target, in the order the Weapon handling names them, with what its Fires would add
 * together to a shot value. So a Combatant who is Kneeling behind a Half-wall has every one but the Hip shot. The
 * Composure damage that the Fires do counts only where `presses` says so.
 */
export function shotChoices(sim: Sim, unit: Unit, foe: Unit, presses = true): ShotChoice[] {
  const { rules } = sim;
  const { handling, carry: carried } = unit.c;
  return shotsAt(sim, unit, foe).map(({ shotType, seen, spreads }) => {
    const own = ownSideChances(sim, unit, seen, spreads);
    const worthOfFire = fireWorth(sim, unit, foe, seen, presses);
    let worth = 0;
    spreads.forEach((shot, fire) => {
      worth += worthOfFire(shot, own[fire] as number);
    });
    return {
      shotType,
      seen,
      worth,
      time:
        shotTime(rules, handling, shotType) +
        (sim.turnBased ? 0 : carryTime(rules, handling, carried, carryOfShot(shotType))),
      first: spreads[0] as SpreadOfShot,
      own: sumOf(own),
    };
  });
}

const sumOf = (chances: readonly number[]): number => chances.reduce((sum, chance) => sum + chance, 0);

/** The same Shot types, each with its own side chance alone, which takes far less time to tell than what it is worth. */
export const ownChancesOf = (sim: Sim, unit: Unit, foe: Unit): Map<ShotType, number> =>
  new Map(
    shotsAt(sim, unit, foe).map(({ shotType, seen, spreads }) => [
      shotType,
      sumOf(ownSideChances(sim, unit, seen, spreads)),
    ]),
  );

/** The same Shot types, each with the Line of fire and the Firing cones of its Fires. */
function shotsAt(
  sim: Sim,
  unit: Unit,
  foe: Unit,
): { readonly shotType: ShotType; readonly seen: Seen; readonly spreads: readonly SpreadOfShot[] }[] {
  const { rules } = sim;
  const c = unit.c;
  const { handling } = c;
  const offered = handling.shotTypes
    .map((shotType) => ({ shotType, seen: lineOfFire(sim, unit, foe, isFromHip(shotType)) }))
    .filter(({ seen }) => seen.visible);
  if (offered.length === 0) {
    return [];
  }
  const settled = c.settled !== null && c.settled.target === foe.c.id ? c.settled.spread : null;
  const conditions: AimConditions = {
    cone: unit.stats.cone,
    kneeling: c.kneeling,
    settled: null,
    lastStep: c.lastStep === null ? null : { stepType: c.lastStep.stepType, since: sim.time - c.lastStep.at },
    spreadFactor: spreadFactor(sim, unit),
    unseenAttacker: !inFrontOf(sim, foe, c.tile),
    unspotted: !isSpotted(sim, foe),
  };
  return offered.map(({ shotType, seen }) => ({
    shotType,
    seen,
    spreads: fireSpreads(rules, handling, shotType, {
      ...conditions,
      // A weapon that has to be brought to another height first is settled on nobody.
      settled: c.carry === carryOfShot(shotType) ? settled : null,
    }),
  }));
}
