/**
 * TAI: the Tactical AI, the same rules and numbers for both sides. A decision gives each Candidate Tile of a Combatant
 * a Tile score, settles the Tile the Combatant keeps or takes, and gives the Tactical order that follows: a Go to
 * another Tile, a Shoot from the Tile it stands on, or a Face toward the nearest opponent. It knows what the state
 * holds, which hides nothing. Every number it decides with is a value of TacticalAiParameters, held in the state.
 *
 * A Tile score and each of its terms is a Decimal quantity in health per Time Unit, held in hundredths. Each is
 * evaluated exactly, in whole numbers, and rounded once, as its formula says.
 */
import { COVER_BESIDE, COVER_CASE, facingNearest, inCone } from './geometry.ts';
import {
  UNREACHED,
  areaTiles,
  coverPlace,
  distanceField,
  hasSight,
  pathField,
  tileAt,
  tileIndex,
  tilesOf,
  type Ground,
} from './ground.ts';
import type { TilePosition } from './map.ts';
import type { StepType } from './movement.ts';
import {
  EXACT,
  TIME_UNIT,
  coverCounts,
  distanceOf,
  floorDiv,
  hitChanceOfShot,
  shotCycle,
  type ShotRules,
  type ShotType,
  type SkillSquares,
  type WeaponHandling,
} from './shots.ts';
import { orderOf, orderedTo, skillOf, tileBehind, tilesInUse, type Sim, type Unit } from './tactical-sim.ts';
import type { Stance, TacticalAiRules, TacticalOrderRequest, Task } from './tactical-state.ts';

/**
 * TAI: every Path and every way of these rules is made of Standard steps, and every Go to that a decision gives names
 * the Standard step.
 */
const STEP_TYPE: StepType = 'standard';

/** TAI, Tile score: one Candidate Tile with its Tile score and each term of it, each in hundredths. */
export interface TileScore {
  readonly tile: TilePosition;
  /** Round down to hundredths(Offence − Caution × Exposure − Travel + Pull − Spacing + Shelter). */
  readonly score: number;
  readonly offence: number;
  readonly exposure: number;
  readonly travel: number;
  readonly pull: number;
  readonly spacing: number;
  readonly shelter: number;
}

/** TAI, Tactical AI in the Session API: the Tile scores of a Combatant, and the Tile a decision would settle on. */
export interface TileScores {
  readonly combatant: string;
  readonly stance: Stance;
  readonly task: Task;
  /** The Caution of the Combatant, in hundredths. */
  readonly caution: number;
  /** TAI, Bounding overwatch: whether it has not made its move of the Bound, keeps its Tile, or neither. */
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
}

/**
 * TAI, Bounding overwatch: whether a Combatant has not made its move of the Bound or keeps its Tile; null for one that is Holding or
 * Falling back, and for every Combatant of a side that is not in Bounding overwatch.
 */
export type BoundState = 'moveToMake' | 'keepsTile' | null;

/**
 * TAI, Damage rate, in hundredths: the greatest that a Shot type of the Weapon handling of the shooter gives,
 *
 *     Round down to hundredths(hit chance / 1000 × effective weapon damage × 10 / (aim_again + recover + 1))
 *
 * with the Hit chance of a shot whose unseen factor, shooter factor, and target factor are each taken as 1. The time
 * is in hundredths here, so the Damage rate in hundredths is Round down(10 × hit chance × effective weapon damage /
 * time).
 */
export function damageRate(
  rules: ShotRules,
  handling: WeaponHandling,
  weaponDamage: number,
  squares: SkillSquares,
  distance: number,
  coverFactorHundredths: number,
): number {
  const standard = handling.standardShot;
  const hit = hitChanceOfShot(rules, squares, standard, distance, coverFactorHundredths, false, false, false);
  const rate = floorDiv(hit * weaponDamage, shotCycle(handling, standard));
  const aimed = handling.aimedShot;
  if (aimed === null) {
    return rate;
  }
  const aimedHit = hitChanceOfShot(
    rules,
    squares,
    aimed,
    distance,
    coverFactorHundredths,
    false,
    false,
    false,
  );
  return Math.max(rate, floorDiv(aimedHit * weaponDamage, shotCycle(handling, aimed)));
}

/**
 * TAI, Caution, in hundredths:
 *
 *     Round down to hundredths(caution × (1 + wounded_caution × (1 − current health / effective max health))
 *                              × Task factor)
 */
export function cautionOf(ai: TacticalAiRules, unit: Unit): number {
  const c = unit.c;
  const taskFactor =
    c.task === 'holding'
      ? ai.holdPositionCaution
      : c.task === 'fallingBack'
        ? ai.fallBackCaution
        : ai.advanceCaution;
  // With the health in hundredths h and the effective max health m, 1 − h / (100 × m) is (100 × m − h) / (100 × m),
  // so the Caution in hundredths is caution × Task factor × (10⁴ × m + wounded_caution × (100 × m − h)) / (10⁶ × m).
  const max = BigInt(c.maxHealth);
  const lost = 100n * max - BigInt(c.healthHundredths);
  return Number(
    (BigInt(ai.caution) * BigInt(taskFactor) * (10_000n * max + BigInt(ai.woundedCaution) * lost)) /
      (1_000_000n * max),
  );
}

/**
 * TAI, Pull: the Tiles a Combatant can stand on that have Line of sight to one of the Tiles `foes` at a distance of at
 * most `range`, i.e. those from which a Combatant with that range would see an opponent in range.
 */
function tilesWithinReach(ground: Ground, foes: readonly number[], range: number): number[] {
  const { width, height, open } = ground;
  const marked = new Uint8Array(ground.size);
  const tiles: number[] = [];
  // The distance between two Tiles is rounded down, so it is at most the range below the square of range + 1.
  const beyond = (range + 1) * (range + 1);
  for (const foe of foes) {
    const fx = foe % width;
    const fy = (foe - fx) / width;
    for (let y = Math.max(0, fy - range); y <= Math.min(height - 1, fy + range); y += 1) {
      for (let x = Math.max(0, fx - range); x <= Math.min(width - 1, fx + range); x += 1) {
        const tile = y * width + x;
        if (
          marked[tile] === 0 &&
          open[tile] === 1 &&
          (x - fx) * (x - fx) + (y - fy) * (y - fy) < beyond &&
          hasSight(ground, foe, tile)
        ) {
          marked[tile] = 1;
          tiles.push(tile);
        }
      }
    }
  }
  return tiles;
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

/** An opponent as the Tile scores of one Combatant read it. */
interface Opponent {
  readonly unit: Unit;
  readonly at: number;
  readonly x: number;
  readonly y: number;
  /** A² and A² + D² for a shot of the Combatant at it, and for a shot of it at the Combatant. */
  readonly against: SkillSquares;
  readonly from: SkillSquares;
  /** 1 + the number of the others of the side of the Combatant to whose Tile its Tile has Line of sight. */
  readonly shared: number;
  /** Its part of the common denominator of an Exposure: that denominator / `shared`. */
  weight: number;
  /** The Damage rates worked out so far, by cover and distance: of the Combatant against it, and of it. */
  readonly dealt: Float64Array;
  readonly taken: Float64Array;
}

/** The Tile scores of a Combatant, by the index of each Tile, each in hundredths. */
interface Scoring {
  readonly caution: number;
  readonly bound: BoundState;
  /** The Candidate Tiles: the Tile it stands on, then the others in the order of the time of the Path to each. */
  readonly candidates: readonly number[];
  /** Where they are asked for: every other Tile to which a Path of at most reach_time leads, scored all the same. */
  readonly others: readonly number[];
  readonly score: Float64Array;
  readonly offence: Float64Array;
  readonly exposure: Float64Array;
  readonly travel: Float64Array;
  readonly pull: Float64Array;
  readonly spacing: Float64Array;
  readonly shelter: Float64Array;
  /** The Tile the Combatant keeps or takes. */
  readonly chosen: number;
  readonly opponents: readonly Opponent[];
}

/**
 * TAI, Tile score: the Tile score of every Candidate Tile of a Combatant that is Able to fight, and the Tile a decision
 * settles on. It reads the state as it stands and changes nothing. `getTileScores` shows what it returns and `decide`
 * decides by it, so what is shown is what the Tactical AI decides with.
 */
function scoreTiles(sim: Sim, unit: Unit, wide = -1): Scoring {
  const { ground, ai, rules } = sim;
  const { size, width } = ground;
  const c = unit.c;
  const foes: Unit[] = [];
  const others: Unit[] = [];
  for (const other of sim.units) {
    if (other.able && other !== unit) {
      (other.c.side === c.side ? others : foes).push(other);
    }
  }
  const caution = cautionOf(ai, unit);

  const span = distanceOf(ground.width, ground.height) + 2;
  const counts = coverCounts(rules);
  const coverFactors = counts.map((lost) => 100 - lost);
  const opponents = foes.map((foe): Opponent => {
    let seen = 0;
    for (const other of others) {
      if (hasSight(ground, foe.at, other.at)) {
        seen += 1;
      }
    }
    return {
      unit: foe,
      at: foe.at,
      x: foe.at % width,
      y: Math.floor(foe.at / width),
      against: skillOf(sim, unit, foe),
      from: skillOf(sim, foe, unit),
      shared: 1 + seen,
      weight: 1,
      dealt: new Float64Array(5 * span).fill(-1),
      taken: new Float64Array(5 * span).fill(-1),
    };
  });

  // Exposure: the sum of each Damage rate / (1 + others seen) is formed over the least common denominator, in whole
  // numbers. Where that sum would leave the numbers a machine holds exactly, e.g. with sides of many dozens, it is
  // formed in whole numbers of any size instead.
  let common = 1;
  let exact = true;
  for (const opponent of opponents) {
    common = (common / gcd(common, opponent.shared)) * opponent.shared;
    if (common > 2 ** 31) {
      exact = false;
      break;
    }
  }
  if (exact) {
    // No Damage rate in hundredths is above 999 × effective weapon damage / recover, the greatest Hit chance over
    // less than the least time between two shots.
    let most = 0;
    for (const opponent of opponents) {
      const { handling, weaponDamage } = opponent.unit.c;
      opponent.weight = common / opponent.shared;
      most += (floorDiv(999 * weaponDamage, handling.recover) + 1) * opponent.weight;
    }
    exact = most < EXACT;
  }

  /** The Damage rate of an opponent against the Combatant on a Tile that the Tile of the opponent sees. */
  const takenFrom = (opponent: Opponent, tile: number, x: number, y: number): number => {
    const cover = coverPlace(ground, counts, tile, opponent.at) & COVER_CASE;
    const memo = cover * span + distanceOf(x - opponent.x, y - opponent.y);
    let rate = opponent.taken[memo] as number;
    if (rate < 0) {
      const { handling, weaponDamage } = opponent.unit.c;
      rate = damageRate(
        rules,
        handling,
        weaponDamage,
        opponent.from,
        memo - cover * span,
        coverFactors[cover] as number,
      );
      opponent.taken[memo] = rate;
    }
    return rate;
  };

  /** TAI, Offence and Exposure, Exposure: Round down to hundredths(Σ Damage rate / (1 + others seen)). */
  const exposureAt = (tile: number): number => {
    const x = tile % width;
    const y = (tile - x) / width;
    if (exact) {
      let sum = 0;
      for (const opponent of opponents) {
        if (hasSight(ground, opponent.at, tile)) {
          sum += takenFrom(opponent, tile, x, y) * opponent.weight;
        }
      }
      return floorDiv(sum, common);
    }
    let over = 0n;
    let under = 1n;
    for (const opponent of opponents) {
      if (hasSight(ground, opponent.at, tile)) {
        const shared = BigInt(opponent.shared);
        over = over * shared + BigInt(takenFrom(opponent, tile, x, y)) * under;
        under *= shared;
      }
    }
    return Number(over / under);
  };

  /** TAI, Offence and Exposure, Offence: the greatest Damage rate of the Combatant, on the Tile, against an opponent. */
  const offenceAt = (tile: number): number => {
    const x = tile % width;
    const y = (tile - x) / width;
    let best = 0;
    for (const opponent of opponents) {
      if (!hasSight(ground, opponent.at, tile)) {
        continue;
      }
      const cover = coverPlace(ground, counts, opponent.at, tile) & COVER_CASE;
      const memo = cover * span + distanceOf(x - opponent.x, y - opponent.y);
      let rate = opponent.dealt[memo] as number;
      if (rate < 0) {
        rate = damageRate(
          rules,
          c.handling,
          c.weaponDamage,
          opponent.against,
          memo - cover * span,
          coverFactors[cover] as number,
        );
        opponent.dealt[memo] = rate;
      }
      if (rate > best) {
        best = rate;
      }
    }
    return best;
  };

  // Pull: the way left from each Tile, which follows from the Task. A way ignores every Combatant, so it is read
  // from the least times over the ground alone.
  const tactician = sim.tacticians[c.side];
  const forward = c.task === 'advancing' || c.task === 'bounding' || c.task === 'overwatching';
  let ways: Int32Array | null = null;
  /** Advancing, Bounding, and Overwatching: 1 for each Tile from which the Combatant would see an opponent in range. */
  let inRange: Uint8Array | null = null;
  if (forward && foes.length > 0) {
    // Advancing, Bounding, and Overwatching: 0 from a Tile from which the Combatant would see an opponent in range, i.e. one that has Line of
    // sight to the Tile of an opponent at a distance of at most the range of its Standard shot. From every other Tile
    // it is the way to one such Tile: the one at the least way from the Tile on which the Pathfinder of its side
    // stands, and of several at that way the northernmost, and of those the westernmost, i.e. the one of the least
    // index. A Combatant whose side has no Pathfinder takes the Tile it stands on in place of that of the Pathfinder.
    const range = c.handling.standardShot.range;
    const foeTiles = foes.map((foe) => foe.at).sort((a, b) => a - b);
    const seeing = tilesOf(ground, `in range ${range} of ${foeTiles.join(',')}`, () =>
      tilesWithinReach(ground, foeTiles, range),
    );
    const pathfinder = tactician.pathfinder === null ? undefined : sim.byId.get(tactician.pathfinder);
    const from = distanceField(ground, STEP_TYPE, [
      pathfinder !== undefined && pathfinder.able ? pathfinder.at : unit.at,
    ]);
    let drawnTo = -1;
    let least = UNREACHED;
    for (const tile of seeing) {
      const way = from[tile] as number;
      if (way < least || (way === least && way !== UNREACHED && tile < drawnTo)) {
        least = way;
        drawnTo = tile;
      }
    }
    if (drawnTo >= 0) {
      ways = distanceField(ground, STEP_TYPE, [drawnTo]);
      inRange = new Uint8Array(size);
      for (const tile of seeing) {
        inRange[tile] = 1;
      }
    }
  } else if (c.task === 'fallingBack') {
    // Falling back: the least way to a Tile of the Starting area of its side.
    ways = distanceField(ground, STEP_TYPE, areaTiles(ground, c.side));
  }
  const wayLeft = (tile: number): number => {
    if (inRange !== null && inRange[tile] === 1) {
      return 0;
    }
    const way = ways === null ? UNREACHED : (ways[tile] as number);
    return way === UNREACHED ? -1 : way;
  };
  const wayLeftHere = wayLeft(unit.at);
  // Falling back: a Combatant that is not yet on a Tile of the Starting area of its side weighs only Tiles from which
  // the way left is less than from its own, and one that is there only Tiles of that Starting area, so that it goes
  // back whatever lies on the way, by the best of the Tiles that take it there.
  const goingBack = c.task === 'fallingBack' && wayLeftHere >= 0;

  // Bounding overwatch: in a side that is in Bounding overwatch, a Bounding Combatant has not made its move of the Bound, from the Tile on
  // which it stood when the Bound started, or it keeps its Tile, as a Overwatching one does. One that is
  // Holding or Falling back takes no part.
  const boundFrom = c.boundFrom === null ? -1 : tileIndex(ground, c.boundFrom);
  const bound: BoundState =
    tactician.bounding === null || !forward ? null : boundFrom >= 0 ? 'moveToMake' : 'keepsTile';
  // Candidate Tiles, move of the Bound: the way to the Tile from the Tile on which it stood when the Bound started
  // is at most bound_reach, and, when the way left from the Tile it stands on is more than 0, the way left from the
  // Tile is less than that.
  const boundWays = bound === 'moveToMake' ? distanceField(ground, STEP_TYPE, [boundFrom]) : null;
  const comingNearer = bound === 'moveToMake' && wayLeftHere > 0;

  /**
   * TAI, Sheltered Tiles and Shelter: of the opponents that count for a Tile, i.e. each whose Tile has Line of sight
   * to it and each at the least distance from it, how many there are, and against the Tile of how many of them the
   * Tile has Half cover or Full cover. A Sheltered Tile has cover against each of them.
   */
  const coverCount = (tile: number): { readonly counted: number; readonly covered: number } => {
    const x = tile % width;
    const y = (tile - x) / width;
    let least = Infinity;
    for (const opponent of opponents) {
      least = Math.min(least, distanceOf(x - opponent.x, y - opponent.y));
    }
    let counted = 0;
    let covered = 0;
    for (const opponent of opponents) {
      if (distanceOf(x - opponent.x, y - opponent.y) === least || hasSight(ground, opponent.at, tile)) {
        counted += 1;
        // Sheltered Tiles: a Piece beside the Tile counts against the Tile of the opponent.
        if ((coverPlace(ground, counts, tile, opponent.at) & COVER_BESIDE) !== 0) {
          covered += 1;
        }
      }
    }
    return { counted, covered };
  };
  const isSheltered = (tile: number): boolean => {
    const { counted, covered } = coverCount(tile);
    return covered === counted;
  };
  // Shelter: Round down to hundredths(shelter_bonus × opponents it has cover against / opponents that count).
  const shelterAt = (tile: number): number => {
    const { counted, covered } = coverCount(tile);
    return counted === 0 ? 0 : floorDiv(ai.shelterBonus * covered, counted);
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
  // which it last came to have that Task. A Combatant that keeps its Tile has no Candidate Tile but the one it stands
  // on, and, while that is no Sheltered Tile for it, the Sheltered Tiles to which a Path of at most shelter_reach leads.
  const { closed } = tilesInUse(sim, unit);
  const named = new Uint8Array(size);
  for (const other of others) {
    const to = orderedTo(sim, other);
    if (to >= 0) {
      named[to] = 1;
    }
  }
  const anchor = c.task === 'holding' ? c.taskTile : null;
  // It does not go straight back: no Path it weighs enters the Tile its last Step left until rethink_time after it
  // left it, so that Tile is no Candidate Tile either.
  const behind = tileBehind(sim, unit);
  if (behind >= 0) {
    closed[behind] = 1;
  }
  const takesCover = bound === 'keepsTile' && !isSheltered(unit.at);
  const limit = bound === 'keepsTile' ? (takesCover ? ai.shelterReach : 0) : ai.reachTime;
  // `wide`, when at least 0, asks for every Tile to which a Path of at most that time leads, which changes no
  // Candidate Tile and no Tile score of one.
  const field = pathField(ground, STEP_TYPE, unit.at, closed, wide < 0 ? limit : Math.max(limit, wide));
  /** Whether a Tile other than the one it stands on, reached at a time, is a Candidate Tile by what is said above. */
  const isOpen = (tile: number, time: number): boolean => {
    if (named[tile] === 1 || time > limit) {
      return false;
    }
    if (
      anchor !== null &&
      distanceOf((tile % width) - anchor.x, Math.floor(tile / width) - anchor.y) > ai.holdRadius
    ) {
      return false;
    }
    if (goingBack) {
      const left = wayLeft(tile);
      if (left < 0 || (wayLeftHere === 0 ? left !== 0 : left >= wayLeftHere)) {
        return false;
      }
    }
    if (takesCover && !isSheltered(tile)) {
      return false;
    }
    if (boundWays !== null && (boundWays[tile] as number) > ai.boundReach) {
      return false;
    }
    if (comingNearer) {
      const left = wayLeft(tile);
      if (left < 0 || left >= wayLeftHere) {
        return false;
      }
    }
    return true;
  };

  const score = new Float64Array(size);
  const offence = new Float64Array(size);
  const exposure = new Float64Array(size);
  const travel = new Float64Array(size);
  const pull = new Float64Array(size);
  const spacing = new Float64Array(size);
  const shelter = new Float64Array(size);
  /** For each reached Tile: the sum, over each Step of the Path to it, of Exposure × the time of the Step. */
  const underFire = new Float64Array(size);
  const isCandidate = new Uint8Array(size);
  let candidates: number[] = [];
  const handlingTime = c.handling.raise + (c.raised ? c.handling.lower : 0);
  for (const tile of field.reached) {
    const time = field.time[tile] as number;
    const from = field.from[tile] as number;
    const exposed = exposureAt(tile);
    exposure[tile] = exposed;
    if (from >= 0) {
      underFire[tile] = (underFire[from] as number) + exposed * (time - (field.time[from] as number));
    }
    const open = tile === unit.at || isOpen(tile, time);
    if (!open && wide < 0) {
      continue;
    }
    if (tile !== unit.at) {
      // Travel: Round down to hundredths((travel_weight × time + route_exposure_weight × Caution × Σ over each Step
      // of (Exposure × time of the Step)), the time being that of the Path, the Raise, and the Lower when the weapon
      // is raised. Each weight, Caution, and Exposure is in hundredths and each time in Ticks, so the sum is over
      // 10⁴ times the Ticks of a Time Unit.
      travel[tile] = floorDiv(
        ai.travelWeight * (time + handlingTime) * 10_000 +
          ai.routeExposureWeight * caution * (underFire[tile] as number),
        10_000 * TIME_UNIT,
      );
      // Pull: Round down to hundredths(pull_weight × (way left from its Tile − way left from the Candidate Tile) / 10).
      const left = wayLeft(tile);
      pull[tile] =
        wayLeftHere < 0 || left < 0 ? 0 : floorDiv(ai.pullWeight * (wayLeftHere - left), TIME_UNIT);
    }
    if (open) {
      candidates.push(tile);
      isCandidate[tile] = 1;
    }
    offence[tile] = offenceAt(tile);
    spacing[tile] = spacingAt(tile);
    shelter[tile] = shelterAt(tile);
    // Tile score: Round down to hundredths(Offence − Caution × Exposure − Travel + Pull − Spacing + Shelter).
    score[tile] = floorDiv(
      100 *
        (offence[tile] - (travel[tile] as number) + (pull[tile] as number) - spacing[tile] + shelter[tile]) -
        caution * exposed,
      100,
    );
  }

  // Candidate Tiles: a Combatant that has not made its move of the Bound goes from cover to cover: when at least one of the Tiles
  // other than the one it stands on is a Sheltered Tile for it, only the Sheltered Tiles among them are Candidate
  // Tiles.
  if (bound === 'moveToMake') {
    const kept = candidates.filter((tile) => tile === unit.at || isSheltered(tile));
    if (kept.length > 1) {
      for (const tile of candidates) {
        isCandidate[tile] = 0;
      }
      for (const tile of kept) {
        isCandidate[tile] = 1;
      }
      candidates = kept;
    }
  }

  // Tactical order of a decision: the Combatant keeps its present Tile, i.e. the Tile that its Go to names, or the
  // Tile it stands on, unless that is no Candidate Tile or the greatest Tile score exceeds its Tile score by at least
  // commitment_margin. Then it takes a Candidate Tile with the greatest Tile score, the first of them in their order.
  if (((goingBack && wayLeftHere > 0) || comingNearer) && candidates.length > 1) {
    // Falling back, and Move of the Bound: the Tile it stands on is none of them while another Tile
    // takes it nearer, so that it goes whatever lies on the way.
    candidates.shift();
    isCandidate[unit.at] = 0;
  }
  let best = candidates[0] ?? unit.at;
  for (const tile of candidates) {
    if ((score[tile] as number) > (score[best] as number)) {
      best = tile;
    }
  }
  const present = c.order !== null && c.order.kind === 'goTo' ? tileIndex(ground, c.order.tile) : unit.at;
  const keeps =
    isCandidate[present] === 1 && (score[best] as number) - (score[present] as number) < ai.commitmentMargin;
  return {
    caution,
    bound,
    candidates,
    others: wide < 0 ? [] : field.reached.filter((tile) => isCandidate[tile] === 0),
    score,
    offence,
    exposure,
    travel,
    pull,
    spacing,
    shelter,
    chosen: keeps ? present : best,
    opponents,
  };
}

/** TAI, Tactical AI in the Session API: the Tile scores of a Combatant Able to fight, as `getTileScores` returns them. */
export function tileScoresOf(sim: Sim, unit: Unit, whole = false): TileScores {
  // The other Tiles returned are those within reach_time, or, where the whole Combat map is asked for, every Tile
  // to which a Path leads at all.
  const scoring = scoreTiles(sim, unit, whole ? UNREACHED - 1 : sim.ai.reachTime);
  const scoreOf = (tile: number): TileScore => ({
    tile: tileAt(sim.ground, tile),
    score: scoring.score[tile] as number,
    offence: scoring.offence[tile] as number,
    exposure: scoring.exposure[tile] as number,
    travel: scoring.travel[tile] as number,
    pull: scoring.pull[tile] as number,
    spacing: scoring.spacing[tile] as number,
    shelter: scoring.shelter[tile] as number,
  });
  return {
    combatant: unit.c.id,
    stance: unit.c.stance,
    task: unit.c.task,
    caution: scoring.caution,
    bound: scoring.bound,
    tiles: scoring.candidates.map(scoreOf),
    others: scoring.others.map(scoreOf),
    chosen: tileAt(sim.ground, scoring.chosen),
  };
}

/** TAI, Tactical AI in the Session API: the Exposure of one Combatant on the Tile it stands on, in hundredths. */
export interface CombatantExposure {
  readonly combatant: string;
  readonly exposure: number;
}

/**
 * TAI, Tactical AI in the Session API: the Exposure of each Combatant Able to fight on the Tile it stands on, as
 * `getExposures` returns them, worked out as the Tile scores are, so that it is the Exposure the Tactical AI
 * decides with.
 */
export function exposuresOf(sim: Sim): CombatantExposure[] {
  return sim.units
    .filter((unit) => unit.able)
    .map((unit) => ({
      combatant: unit.c.id,
      exposure: scoreTiles(sim, unit).exposure[unit.at] as number,
    }));
}

/**
 * TAI, Tactical order of a decision, for a Combatant that keeps the Tile it stands on. With a target, i.e. an opponent
 * whose Tile has Line of sight to its Tile, a Shoot at the target against which it has the greatest Damage rate, where
 * that of a target that the Shoot of one of the others of its side names counts focus_bonus percent more. Without
 * one, a Face toward the opponent at the least distance, and no Tactical order when it has that Facing and a raised
 * weapon.
 */
function stayingOrder(sim: Sim, unit: Unit, opponents: readonly Opponent[]): TacticalOrderRequest | null {
  const { ground, rules, ai } = sim;
  const c = unit.c;
  const x = unit.at % ground.width;
  const y = Math.floor(unit.at / ground.width);
  const counts = coverCounts(rules);
  const coverFactors = counts.map((lost) => 100 - lost);
  let target: Opponent | null = null;
  let most = -1;
  let watched = false;
  let nearest: Opponent | null = null;
  let least = Infinity;
  for (const opponent of opponents) {
    const distance = distanceOf(opponent.x - x, opponent.y - y);
    if (distance < least) {
      least = distance;
      nearest = opponent;
    }
    if (!hasSight(ground, opponent.at, unit.at)) {
      continue;
    }
    const foe = opponent.unit.c;
    watched ||= inCone(foe.tile, foe.facing, c.tile);
    const cover = coverFactors[coverPlace(ground, counts, opponent.at, unit.at) & COVER_CASE] as number;
    const rate = damageRate(rules, c.handling, c.weaponDamage, opponent.against, distance, cover);
    const focused = sim.units.some((other) => {
      if (other === unit || !other.able || other.c.side !== c.side) {
        return false;
      }
      const order = orderOf(sim, other);
      return order !== null && order.kind === 'shoot' && order.target === foe.id;
    });
    const counted = rate * (focused ? 100 + ai.focusBonus : 100);
    if (counted > most) {
      most = counted;
      target = opponent;
    }
  }
  if (target !== null) {
    // The Aimed shot when its Weapon handling offers one and no opponent has both Line of sight from its Tile to the
    // Tile of the Combatant and that Tile in its Cone; otherwise the Standard shot.
    const shotType: ShotType = c.handling.aimedShot !== null && !watched ? 'aimed' : 'standard';
    return { kind: 'shoot', target: target.unit.c.id, shotType };
  }
  if (nearest === null) {
    return null;
  }
  const facing = facingNearest(nearest.x - x, nearest.y - y);
  return c.facing === facing && c.raised ? null : { kind: 'face', facing };
}

/** TAI, Tactical order of a decision: what a decision comes to. */
export interface Decision {
  /** The Tactical order it gives; null when it gives none. */
  readonly order: TacticalOrderRequest | null;
  /** Whether it has the Combatant keep the Tile it stands on, after which it has made its move of the Bound (TAI, Bounding overwatch). */
  readonly keepsTile: boolean;
}

/**
 * TAI, Tactical order of a decision: the Tactical order a decision gives a Combatant that is Able to fight: a Go to
 * the Tile it takes, or, when it keeps the Tile it stands on, a Shoot or a Face, or none.
 */
export function decide(sim: Sim, unit: Unit): Decision {
  const scoring = scoreTiles(sim, unit);
  if (scoring.chosen !== unit.at) {
    return {
      order: { kind: 'goTo', tile: tileAt(sim.ground, scoring.chosen), stepType: STEP_TYPE },
      keepsTile: false,
    };
  }
  return { order: stayingOrder(sim, unit, scoring.opponents), keepsTile: true };
}
