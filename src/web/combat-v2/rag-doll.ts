/**
 * CSIM2, Combatants on the Map view, Fallen: a Combatant that ceases to be Able to fight goes limp and falls as a light
 * rag doll: a few points of its body, its joints, kept apart by their bones, under gravity, that slide to rest over the
 * floor and do not pass through a Piece that stands. What left it so throws it: a shot pushes it away from the
 * Combatant that made it, a Blast away from its Blast point and up, the more the nearer that is, each the harder the
 * more health it took, and a burn pushes it nowhere, so it slumps. Its weapon leaves its hands and falls as a body of
 * two points of its own.
 *
 * A fall is worked out once, from the time it starts until the body rests, and kept, so that the figure at a time is
 * read off it: the slider of the replay, a pause, and every Speed show the same fall at the same moment. It starts
 * from the pose the figure had, and a small variation drawn from the Combatant and the time of its fall makes two
 * bodies that fell alike lie apart. Where a body comes to rest acts on nothing.
 *
 * The scene is in metres, east +x, up +y, and south +z, as in `combat-view.ts`, and the time in seconds of a fight at
 * the Speed 1×, 10 Time Units each.
 */
import {
  TILE_VOXELS,
  brokenColumnsOf,
  edgePieceOn,
  hasEdge,
  turnedSize,
  type EdgePosition,
} from '../../engine/index.ts';
import { hash } from '../combat-replay-shots.ts';
import type { FigureLimp, ScenePoint } from './combat-view.ts';
import type { Mat3 } from './figure-kit.ts';
import type { FigureBuild } from './figure-parts.ts';
import {
  DOLL,
  DOLL_BODY_POINTS,
  DOLL_POINTS,
  dollOf,
  type DollBuild,
  type DollPoint,
  type DollStart,
} from './figure-rig.ts';
import {
  VOXEL,
  columnWithin,
  columnsOf,
  edgeVoxel,
  leafColumns,
  objectVoxel,
  standingOf,
  type Burst,
  type Column,
  type MapShown,
} from './map-model.ts';

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

// ---------------------------------------------------------------------------------------------------------------
// The Pieces a body falls among

/** The Voxels of the Pieces that stand around a fall: whether a point of the scene lies in one of them. */
export interface Solids {
  holds(x: number, y: number, z: number): boolean;
}

/** No Piece at all. */
export const NO_SOLIDS: Solids = { holds: () => false };

/**
 * The Voxels of the Pieces that stand as `shown` has them: without the Voxel columns broken, with each Open Door and
 * its leaf, and without the glass that the Blasts `shattered` shattered. The Voxel columns of a Tile are gathered the
 * first time a point in it is asked about, so that the falls that share what stands pay only for the Tiles they reach.
 */
export function solidsOf(shown: MapShown, shattered: readonly Burst[]): Solids {
  const standing = standingOf(shown);
  const { pieces } = shown;
  const { width, height } = standing;
  // The objects by each Tile they stand on.
  const objectsOn = new Map<number, (typeof standing.objects)[number][]>();
  for (const object of standing.objects) {
    const [across, along] = turnedSize(object.kind, object.turns);
    for (let y = object.y; y < object.y + along; y += 1) {
      for (let x = object.x; x < object.x + across; x += 1) {
        const at = y * width + x;
        const on = objectsOn.get(at) ?? [];
        on.push(object);
        objectsOn.set(at, on);
      }
    }
  }
  const isGlass = (material: string): boolean => pieces.material(material)?.breaksAs === 'glass';
  const tiles = new Map<number, (number[] | undefined)[]>();
  /** The runs of each Voxel column of a Tile, from its north-west corner row by row. */
  const tileOf = (tx: number, ty: number): (number[] | undefined)[] => {
    const at = ty * width + tx;
    const cells = tiles.get(at);
    if (cells !== undefined) {
      return cells;
    }
    const built: (number[] | undefined)[] = new Array<number[] | undefined>(TILE_VOXELS * TILE_VOXELS);
    const left = tx * TILE_VOXELS;
    const top = ty * TILE_VOXELS;
    const add = (column: Column): void => {
      const x = column.x - left;
      const z = column.z - top;
      if (x < 0 || z < 0 || x >= TILE_VOXELS || z >= TILE_VOXELS) {
        return;
      }
      const broken =
        shattered.length > 0 &&
        shattered.some((burst) => columnWithin(column.x, column.z, burst, burst.blastRadius));
      for (const [from, to, material] of column.runs) {
        if (broken && isGlass(material)) {
          continue;
        }
        const index = z * TILE_VOXELS + x;
        const runs = built[index] ?? [];
        runs.push(from, to);
        built[index] = runs;
      }
    };
    const edgeColumns = (edge: EdgePosition): void => {
      if (!hasEdge(standing, edge)) {
        return;
      }
      const piece = edgePieceOn(standing, edge);
      if (piece === null) {
        return;
      }
      const gone = new Set(brokenColumnsOf(shown.broken, { edge }));
      for (const column of columnsOf(
        pieces,
        piece.kind,
        piece.variant,
        (number) => !gone.has(number),
        (l, w) => edgeVoxel(edge, l, w),
      )) {
        add(column);
      }
      if (piece.open) {
        for (const column of leafColumns(shown, edge)) {
          add(column);
        }
      }
    };
    // The Edge pieces and the objects of the Tiles around it, whose Voxels may reach into it, e.g. an open leaf.
    const seen = new Set<object>();
    for (let y = ty - 1; y <= ty + 1; y += 1) {
      for (let x = tx - 1; x <= tx + 1; x += 1) {
        edgeColumns({ line: 'west', x, y });
        edgeColumns({ line: 'north', x, y });
        if (x === tx + 1) {
          edgeColumns({ line: 'west', x: x + 1, y });
        }
        if (y === ty + 1) {
          edgeColumns({ line: 'north', x, y: y + 1 });
        }
        if (x < 0 || y < 0 || x >= width || y >= height) {
          continue;
        }
        for (const object of objectsOn.get(y * width + x) ?? []) {
          if (seen.has(object)) {
            continue;
          }
          seen.add(object);
          const gone = new Set(brokenColumnsOf(shown.broken, { tile: object }));
          for (const column of columnsOf(
            pieces,
            object.kind,
            object.variant,
            (number) => !gone.has(number),
            (l, w) => objectVoxel(object, l, w),
          )) {
            add(column);
          }
        }
      }
    }
    tiles.set(at, built);
    return built;
  };
  return {
    holds(x, y, z) {
      const vx = Math.floor(x / VOXEL);
      const vz = Math.floor(z / VOXEL);
      const tx = Math.floor(vx / TILE_VOXELS);
      const ty = Math.floor(vz / TILE_VOXELS);
      if (tx < 0 || ty < 0 || tx >= width || ty >= height) {
        return false;
      }
      const runs = tileOf(tx, ty)[(vz - ty * TILE_VOXELS) * TILE_VOXELS + (vx - tx * TILE_VOXELS)];
      if (runs === undefined) {
        return false;
      }
      const high = y / VOXEL;
      for (let at = 0; at < runs.length; at += 2) {
        if (high >= (runs[at] as number) && high < (runs[at + 1] as number)) {
          return true;
        }
      }
      return false;
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// The rag doll

/** Two points held at a distance from each other, at least `least` and at most `most`, in metres. */
interface Bone {
  readonly a: number;
  readonly b: number;
  readonly least: number;
  readonly most: number;
}

/** How heavy each point is beside the others: the torso most, and a toe least. */
const WEIGHTS: Readonly<Record<DollPoint, number>> = {
  pelvis: 4,
  chest: 4,
  head: 2,
  belly: 4,
  shoulderLeft: 2,
  shoulderRight: 2,
  hipLeft: 2,
  hipRight: 2,
  elbowLeft: 0.8,
  elbowRight: 0.8,
  handLeft: 0.5,
  handRight: 0.5,
  kneeLeft: 1.4,
  kneeRight: 1.4,
  ankleLeft: 0.8,
  ankleRight: 0.8,
  toeLeft: 0.3,
  toeRight: 0.3,
  weaponBack: 1,
  weaponMuzzle: 1,
};

interface Skeleton {
  readonly doll: DollBuild;
  readonly bones: readonly Bone[];
  /** One over the weight of each point. */
  readonly loose: Float64Array;
}

const skeletons = new Map<FigureBuild, Skeleton>();

/**
 * The bones of the rag doll of a build: its torso and its head held as one, a bone for each limb, a foot that bends
 * only so far at its ankle, a knee and an elbow that do not fold flat, and limbs that keep out of the torso and of
 * each other.
 */
function skeletonOf(build: FigureBuild): Skeleton {
  let known = skeletons.get(build);
  if (known !== undefined) {
    return known;
  }
  const doll = dollOf(build);
  const restBetween = (a: DollPoint, b: DollPoint): number => {
    const i = DOLL[a] * 3;
    const j = DOLL[b] * 3;
    return Math.hypot(
      (doll.rest[i] ?? 0) - (doll.rest[j] ?? 0),
      (doll.rest[i + 1] ?? 0) - (doll.rest[j + 1] ?? 0),
      (doll.rest[i + 2] ?? 0) - (doll.rest[j + 2] ?? 0),
    );
  };
  const bones: Bone[] = [];
  const hold = (a: DollPoint, b: DollPoint, least = 1, most = 1): void => {
    const rest = restBetween(a, b);
    bones.push({ a: DOLL[a], b: DOLL[b], least: rest * least, most: rest * most });
  };
  const apart = (a: DollPoint, b: DollPoint, least: number): void => {
    bones.push({ a: DOLL[a], b: DOLL[b], least, most: Infinity });
  };
  const torso: readonly DollPoint[] = [
    'pelvis',
    'chest',
    'belly',
    'shoulderLeft',
    'shoulderRight',
    'hipLeft',
    'hipRight',
  ];
  torso.forEach((a, index) => {
    for (const b of torso.slice(index + 1)) {
      hold(a, b);
    }
  });
  // The head nods and turns only so far on its neck.
  hold('chest', 'head');
  hold('head', 'pelvis', 0.9, 1);
  hold('head', 'shoulderLeft', 0.85, 1.12);
  hold('head', 'shoulderRight', 0.85, 1.12);
  const radius = (point: DollPoint): number => doll.radius[DOLL[point]] ?? 0;
  for (const name of ['Left', 'Right'] as const) {
    const upper = restBetween(`shoulder${name}`, `elbow${name}`);
    const lower = restBetween(`elbow${name}`, `hand${name}`);
    hold(`shoulder${name}`, `elbow${name}`);
    hold(`elbow${name}`, `hand${name}`);
    apart(`shoulder${name}`, `hand${name}`, 0.3 * (upper + lower));
    const thigh = restBetween(`hip${name}`, `knee${name}`);
    const shin = restBetween(`knee${name}`, `ankle${name}`);
    hold(`hip${name}`, `knee${name}`);
    hold(`knee${name}`, `ankle${name}`);
    bones.push({
      a: DOLL[`hip${name}`],
      b: DOLL[`ankle${name}`],
      least: 0.3 * (thigh + shin),
      most: thigh + shin,
    });
    hold(`ankle${name}`, `toe${name}`);
    hold(`knee${name}`, `toe${name}`, 0.88, 1.2);
    // Limbs keep out of the torso.
    for (const limb of [`hand${name}`, `elbow${name}`] as const) {
      for (const body of ['chest', 'belly', 'pelvis'] as const) {
        apart(limb, body, (radius(limb) + radius(body)) * 0.9);
      }
    }
  }
  apart('kneeLeft', 'kneeRight', radius('kneeLeft') + radius('kneeRight'));
  apart('ankleLeft', 'ankleRight', radius('ankleLeft') + radius('ankleRight'));
  apart('toeLeft', 'toeRight', 0.08);
  const loose = new Float64Array(DOLL_POINTS);
  for (const [point, weight] of Object.entries(WEIGHTS)) {
    loose[DOLL[point as DollPoint]] = 1 / weight;
  }
  known = { doll, bones, loose };
  skeletons.set(build, known);
  return known;
}
// ---------------------------------------------------------------------------------------------------------------
// The fall

/** A fall is worked out in steps of this many seconds, and kept as a frame every this many steps. */
const STEP = 1 / 120;
const FRAME_STEPS = 4;
export const FRAME_TIME = STEP * FRAME_STEPS;
/** Times the bones are kept in each step. */
const ROUNDS = 5;
const GRAVITY = 9.81;
/** A point moves at most this far in a step, so that it never passes through a Voxel. */
const MOST_STEP = 0.05;
/** How fast what slides over the floor slows down: so many times the gravity. */
const SLIDING = 0.6;
/** What a point keeps of its speed in each step: a limp body flails little. */
const AIR = 0.995;
/** A joint is turned back toward the way it bends by at most this far in a round, in metres, so that it never snaps. */
const MOST_BEND = 0.004;
/**
 * A body that hardly moves any more settles: once its points go slower than this on average, in metres a second, each
 * step takes this share of their speed, and it rests once they go slower than the least speed for `STILL_STEPS`.
 */
const SETTLING = 0.12;
const SETTLE = 0.1;
const STILL = 0.012;
const STILL_STEPS = 24;
/** A fall lasts this long at least, and at most. */
const LEAST_TIME = 0.5;
const MOST_TIME = 4;

/** What left a Combatant not Able to fight, by which its body is thrown. */
export type FallCause =
  /** A shot from a point to where it hit, which took this share of the effective max health. */
  | {
      readonly kind: 'shot';
      readonly from: ScenePoint;
      readonly at: ScenePoint;
      readonly took: number;
    }
  /** A Blast at its Blast point, which harms within `radius` metres, and took this share of the health. */
  | { readonly kind: 'blast'; readonly point: ScenePoint; readonly radius: number; readonly took: number }
  /** A burn, or nothing known: it slumps. */
  | { readonly kind: 'slump' };

/** CSIM2, Combatants on the Map view, Fallen: what a fall is worked out from. */
export interface FallSetup {
  readonly build: FigureBuild;
  readonly start: DollStart;
  /** How fast the figure went over the floor as it fell, e.g. in a Step, in metres a second. */
  readonly going: { readonly x: number; readonly z: number };
  readonly cause: FallCause;
  /** A number of the Combatant and the time of its fall, from which the variation of its fall is drawn. */
  readonly seed: number;
  readonly solids: Solids;
  /** How large the Combat map is, in Tiles. */
  readonly bounds: { readonly width: number; readonly height: number };
}

/** A shot pushes the part of the body it hits this fast at most, and a Blast the body this fast away and up. */
const SHOT_PUSH = 1.5;
const BLAST_AWAY = 2.6;
const BLAST_UP = 2.4;
/** A body is thrown no faster than this over the floor, so that it rests at most about 2 Tiles from where it fell. */
const MOST_THROW = 2.8;

/** The speed of each point as the fall starts, in metres a second: how it went, and what threw it. */
function throwOf(setup: FallSetup): Float64Array {
  const { start, cause, going } = setup;
  const points = start.points;
  const speeds = new Float64Array(DOLL_POINTS * 3);
  const chance = (salt: number): number => hash(setup.seed, salt);
  const at = (point: number, axis: number): number => points[point * 3 + axis] ?? 0;
  const push = (point: number, x: number, y: number, z: number): void => {
    speeds[point * 3] = (speeds[point * 3] ?? 0) + x;
    speeds[point * 3 + 1] = (speeds[point * 3 + 1] ?? 0) + y;
    speeds[point * 3 + 2] = (speeds[point * 3 + 2] ?? 0) + z;
  };
  for (let point = 0; point < DOLL_POINTS; point += 1) {
    push(point, going.x, 0, going.z);
  }
  // Which way the body faces, on the floor: the side points to its left, and ahead is a quarter turn from it.
  const sideX = at(DOLL.shoulderLeft, 0) - at(DOLL.shoulderRight, 0);
  const sideZ = at(DOLL.shoulderLeft, 2) - at(DOLL.shoulderRight, 2);
  const sideLength = Math.hypot(sideX, sideZ) || 1;
  const aheadX = -sideZ / sideLength;
  const aheadZ = sideX / sideLength;
  // It goes limp: its knees give way forward, and its upper body sways a little.
  for (const knee of [DOLL.kneeLeft, DOLL.kneeRight]) {
    const give = 0.3 + 0.4 * chance(knee);
    push(knee, aheadX * give, 0, aheadZ * give);
  }
  const sway = chance(2) * Math.PI * 2;
  for (const upper of [DOLL.chest, DOLL.head, DOLL.shoulderLeft, DOLL.shoulderRight]) {
    push(upper, Math.cos(sway) * 0.3, 0, Math.sin(sway) * 0.3);
  }
  if (cause.kind === 'shot') {
    // A shot pushes away from where it came from the part of the body it hit, and the rest of it less.
    let dx = cause.at.x - cause.from.x;
    let dz = cause.at.z - cause.from.z;
    const long = Math.hypot(dx, dz) || 1;
    const askew = (chance(3) - 0.5) * 0.5;
    [dx, dz] = [
      (dx / long) * Math.cos(askew) - (dz / long) * Math.sin(askew),
      (dx / long) * Math.sin(askew) + (dz / long) * Math.cos(askew),
    ];
    const hard = SHOT_PUSH * (0.35 + 0.65 * clamp01(cause.took)) * (0.8 + 0.4 * chance(4));
    // One shoulder more than the other, so that it turns as it goes.
    const turning = (chance(5) - 0.5) * 0.8;
    for (let point = 0; point < DOLL_BODY_POINTS; point += 1) {
      const near = Math.exp(-(((at(point, 1) - cause.at.y) / 0.5) ** 2));
      const twist =
        point === DOLL.shoulderLeft ? 1 + turning : point === DOLL.shoulderRight ? 1 - turning : 1;
      push(point, dx * hard * near * twist, 0, dz * hard * near * twist);
    }
  } else if (cause.kind === 'blast') {
    // A Blast throws away from its Blast point, and up the more the nearer that is.
    const pelvisAway = Math.hypot(at(DOLL.pelvis, 0) - cause.point.x, at(DOLL.pelvis, 2) - cause.point.z);
    const near = clamp01(1 - pelvisAway / Math.max(0.1, cause.radius));
    const hard = 0.5 + 0.5 * clamp01(cause.took);
    const away = BLAST_AWAY * (0.3 + 0.7 * near) * hard * (0.85 + 0.3 * chance(6));
    const up = BLAST_UP * near * hard * (0.8 + 0.4 * chance(7));
    const askew = (chance(8) - 0.5) * 0.5;
    const fallback = chance(9) * Math.PI * 2;
    for (let point = 0; point < DOLL_BODY_POINTS; point += 1) {
      let dx = at(point, 0) - cause.point.x;
      let dz = at(point, 2) - cause.point.z;
      const long = Math.hypot(dx, dz);
      if (long < 0.05) {
        dx = Math.cos(fallback);
        dz = Math.sin(fallback);
      } else {
        dx /= long;
        dz /= long;
      }
      const turnedX = dx * Math.cos(askew) - dz * Math.sin(askew);
      const turnedZ = dx * Math.sin(askew) + dz * Math.cos(askew);
      // What is nearer the Blast point is thrown harder, so that the body tumbles.
      const nearer = 1 + 0.3 * clamp01((pelvisAway - long) / 0.8);
      const lower = 1 + 0.35 * clamp01(1 - (at(point, 1) - cause.point.y) / 1.6);
      push(point, turnedX * away * nearer, up * lower, turnedZ * away * nearer);
    }
  }
  // A body is thrown no faster than it may be over the floor.
  let fast = 0;
  for (let point = 0; point < DOLL_BODY_POINTS; point += 1) {
    fast += Math.hypot(speeds[point * 3] ?? 0, speeds[point * 3 + 2] ?? 0) / DOLL_BODY_POINTS;
  }
  if (fast > MOST_THROW) {
    for (let point = 0; point < DOLL_POINTS; point += 1) {
      speeds[point * 3] = (speeds[point * 3] ?? 0) * (MOST_THROW / fast);
      speeds[point * 3 + 2] = (speeds[point * 3 + 2] ?? 0) * (MOST_THROW / fast);
    }
  }
  // The weapon leaves the hands as they go, tossed a little its own way and spinning.
  const hands = [DOLL.handLeft, DOLL.handRight];
  const handSpeed = (axis: number): number =>
    hands.reduce((sum, hand) => sum + (speeds[hand * 3 + axis] ?? 0), 0) / hands.length;
  const spin = (chance(10) - 0.5) * 3;
  const toss = chance(11) * Math.PI * 2;
  const tossed = 0.3 + 0.6 * chance(13);
  const wx = at(DOLL.weaponMuzzle, 0) - at(DOLL.weaponBack, 0);
  const wz = at(DOLL.weaponMuzzle, 2) - at(DOLL.weaponBack, 2);
  const wl = Math.hypot(wx, wz) || 1;
  for (const [end, sign] of [
    [DOLL.weaponBack, -1],
    [DOLL.weaponMuzzle, 1],
  ] as const) {
    speeds[end * 3] = handSpeed(0) - (wz / wl) * spin * sign + Math.cos(toss) * tossed;
    speeds[end * 3 + 1] = handSpeed(1) + 0.5 * chance(12);
    speeds[end * 3 + 2] = handSpeed(2) + (wx / wl) * spin * sign + Math.sin(toss) * tossed;
  }
  return speeds;
}

/** Which way the torso of a rag doll faces: up along its spine, to its left, and ahead. */
interface Axes {
  readonly up: readonly [number, number, number];
  readonly side: readonly [number, number, number];
  readonly ahead: readonly [number, number, number];
}

/**
 * CSIM2, Combatants on the Map view, Fallen: a fall, worked out step by step as far as it is asked for, from its start
 * until the body rests, and kept as a frame every `FRAME_TIME` seconds. Each step moves each point by its speed and
 * gravity, keeps the bones and the joints, keeps each point out of the floor and out of the Pieces, and slows what
 * slides over the floor. What is worked out does not depend on how far it was asked for each time.
 */
export class Fall {
  readonly weaponTurn: Mat3;
  /** The frames worked out so far, the first at the start. */
  readonly frames: Float32Array[] = [];
  /** Whether the body rests, from the last frame on. */
  done = false;

  readonly #setup: FallSetup;
  readonly #skeleton: Skeleton;
  readonly #bones: readonly Bone[];
  readonly #at: Float64Array;
  readonly #was: Float64Array;
  readonly #stepStart: Float64Array;
  #step = 0;
  #still = 0;

  constructor(setup: FallSetup) {
    this.#setup = setup;
    this.weaponTurn = setup.start.weaponTurn;
    this.#skeleton = skeletonOf(setup.build);
    this.#at = Float64Array.from(setup.start.points);
    // The weapon keeps its own length, which its kind of shot gives and the build does not.
    const back = DOLL.weaponBack * 3;
    const muzzle = DOLL.weaponMuzzle * 3;
    const length = Math.hypot(
      (this.#at[muzzle] as number) - (this.#at[back] as number),
      (this.#at[muzzle + 1] as number) - (this.#at[back + 1] as number),
      (this.#at[muzzle + 2] as number) - (this.#at[back + 2] as number),
    );
    this.#bones = [
      ...this.#skeleton.bones,
      { a: DOLL.weaponBack, b: DOLL.weaponMuzzle, least: length, most: length },
    ];
    this.#was = new Float64Array(DOLL_POINTS * 3);
    this.#stepStart = new Float64Array(DOLL_POINTS * 3);
    const speeds = throwOf(setup);
    for (let index = 0; index < this.#at.length; index += 1) {
      this.#was[index] = (this.#at[index] ?? 0) - (speeds[index] ?? 0) * STEP;
    }
    this.frames.push(Float32Array.from(this.#at));
  }

  /** The time from the start of the fall at which the body rests, in seconds, once it does. */
  get rests(): number {
    return (this.frames.length - 1) * FRAME_TIME;
  }

  /** Works the fall out until it has the frames of this many seconds from its start on, or the body rests. */
  advance(seconds: number): void {
    while (!this.done && (this.frames.length - 1) * FRAME_TIME < seconds) {
      for (let step = 0; step < FRAME_STEPS; step += 1) {
        this.#stepOnce();
      }
      this.frames.push(Float32Array.from(this.#at));
      const time = this.#step * STEP;
      if ((this.#still >= STILL_STEPS && time >= LEAST_TIME) || time >= MOST_TIME) {
        this.done = true;
      }
    }
  }

  #axes(): Axes {
    const at = this.#at;
    const p = DOLL.pelvis * 3;
    const c = DOLL.chest * 3;
    const l = DOLL.shoulderLeft * 3;
    const r = DOLL.shoulderRight * 3;
    let ux = (at[c] as number) - (at[p] as number);
    let uy = (at[c + 1] as number) - (at[p + 1] as number);
    let uz = (at[c + 2] as number) - (at[p + 2] as number);
    const ul = Math.hypot(ux, uy, uz) || 1;
    ux /= ul;
    uy /= ul;
    uz /= ul;
    let sx = (at[l] as number) - (at[r] as number);
    let sy = (at[l + 1] as number) - (at[r + 1] as number);
    let sz = (at[l + 2] as number) - (at[r + 2] as number);
    const along = sx * ux + sy * uy + sz * uz;
    sx -= ux * along;
    sy -= uy * along;
    sz -= uz * along;
    const sl = Math.hypot(sx, sy, sz) || 1;
    sx /= sl;
    sy /= sl;
    sz /= sl;
    return {
      up: [ux, uy, uz],
      side: [sx, sy, sz],
      ahead: [sy * uz - sz * uy, sz * ux - sx * uz, sx * uy - sy * ux],
    };
  }

  #move(point: number, x: number, y: number, z: number): void {
    const at = this.#at;
    const i = point * 3;
    at[i] = (at[i] as number) + x;
    at[i + 1] = (at[i + 1] as number) + y;
    at[i + 2] = (at[i + 2] as number) + z;
  }

  /**
   * Moves a point by so much and the points it pushes against the other way, each by its share of the weight, so that
   * the body as a whole goes nowhere by it.
   */
  #push(point: number, against: readonly number[], x: number, y: number, z: number): void {
    const { loose } = this.#skeleton;
    const own = loose[point] as number;
    let others = 0;
    for (const other of against) {
      others += 1 / (loose[other] as number);
    }
    // The point and the points it pushes against, as one weight, share the move as two weights do on a bone.
    const otherLoose = 1 / others;
    const share = 1 / (own + otherLoose);
    this.#move(point, x * own * share, y * own * share, z * own * share);
    for (const other of against) {
      const back = otherLoose * share;
      this.#move(other, -x * back, -y * back, -z * back);
    }
  }

  /** Keeps the distance of two points within its bounds, each moved by its share of the weight. */
  #keepBone(bone: Bone): void {
    const at = this.#at;
    const a = bone.a * 3;
    const b = bone.b * 3;
    const dx = (at[b] as number) - (at[a] as number);
    const dy = (at[b + 1] as number) - (at[a + 1] as number);
    const dz = (at[b + 2] as number) - (at[a + 2] as number);
    const long = Math.hypot(dx, dy, dz);
    if (long < 1e-9) {
      return;
    }
    const wanted = long < bone.least ? bone.least : long > bone.most ? bone.most : long;
    if (wanted === long) {
      return;
    }
    const { loose } = this.#skeleton;
    const wa = loose[bone.a] as number;
    const wb = loose[bone.b] as number;
    const share = (long - wanted) / (long * (wa + wb));
    this.#move(bone.a, dx * share * wa, dy * share * wa, dz * share * wa);
    this.#move(bone.b, -dx * share * wb, -dy * share * wb, -dz * share * wb);
  }

  /**
   * Keeps a joint bent only one way: the middle point of a limb, e.g. a knee, on the side of the line between its ends
   * that `toward` says, at least a little, turning it back there a little in each round.
   */
  #keepHinge(start: number, middle: number, end: number, toward: readonly number[]): void {
    const at = this.#at;
    const s = start * 3;
    const e = end * 3;
    const m = middle * 3;
    let lx = (at[e] as number) - (at[s] as number);
    let ly = (at[e + 1] as number) - (at[s + 1] as number);
    let lz = (at[e + 2] as number) - (at[s + 2] as number);
    const long = Math.hypot(lx, ly, lz);
    if (long < 1e-6) {
      return;
    }
    lx /= long;
    ly /= long;
    lz /= long;
    const [tx = 0, ty = 0, tz = 0] = toward;
    const along = tx * lx + ty * ly + tz * lz;
    let nx = tx - lx * along;
    let ny = ty - ly * along;
    let nz = tz - lz * along;
    const nl = Math.hypot(nx, ny, nz);
    if (nl < 0.25) {
      return;
    }
    nx /= nl;
    ny /= nl;
    nz /= nl;
    const off =
      ((at[m] as number) - (at[s] as number)) * nx +
      ((at[m + 1] as number) - (at[s + 1] as number)) * ny +
      ((at[m + 2] as number) - (at[s + 2] as number)) * nz;
    const least = -0.004;
    if (off < least) {
      const by = Math.min(MOST_BEND, least - off);
      // The ends give the other way, so that the limb turns about itself and the body goes nowhere by it.
      this.#push(middle, [start, end], nx * by, ny * by, nz * by);
    }
  }

  /** Keeps a thigh within how far a hip turns: not far behind the torso, not up into it, and not across the other. */
  #keepHip(hip: number, knee: number, axes: Axes, sign: number): void {
    const at = this.#at;
    const h = hip * 3;
    const k = knee * 3;
    const ux = (at[k] as number) - (at[h] as number);
    const uy = (at[k + 1] as number) - (at[h + 1] as number);
    const uz = (at[k + 2] as number) - (at[h + 2] as number);
    const long = Math.hypot(ux, uy, uz);
    if (long < 1e-6) {
      return;
    }
    const limit = (ax: number, ay: number, az: number, least: number): void => {
      const share = (ux * ax + uy * ay + uz * az) / long;
      if (share < least) {
        const by = Math.min(MOST_BEND * 2, (least - share) * long);
        this.#push(knee, [hip], ax * by, ay * by, az * by);
      }
    };
    limit(axes.ahead[0], axes.ahead[1], axes.ahead[2], -0.45);
    limit(-axes.up[0], -axes.up[1], -axes.up[2], -0.6);
    limit(axes.side[0] * sign, axes.side[1] * sign, axes.side[2] * sign, -0.35);
  }

  #blocked(x: number, y: number, z: number, around: number): boolean {
    const { solids } = this.#setup;
    if (solids.holds(x, y, z)) {
      return true;
    }
    const side = around * 0.7;
    return (
      solids.holds(x + side, y, z) ||
      solids.holds(x - side, y, z) ||
      solids.holds(x, y, z + side) ||
      solids.holds(x, y, z - side) ||
      solids.holds(x, y - side, z)
    );
  }

  #stepOnce(): void {
    this.#step += 1;
    const at = this.#at;
    const was = this.#was;
    const stepStart = this.#stepStart;
    const bones = this.#bones;
    const { radius } = this.#skeleton.doll;
    const { solids, bounds } = this.#setup;
    stepStart.set(at);
    // A body that hardly moves any more settles.
    let going = 0;
    for (let index = 0; index < at.length; index += 3) {
      going += Math.hypot(
        (at[index] as number) - (was[index] as number),
        (at[index + 1] as number) - (was[index + 1] as number),
        (at[index + 2] as number) - (was[index + 2] as number),
      );
    }
    going /= DOLL_POINTS * STEP;
    const keeps = going < SETTLING && this.#step * STEP > LEAST_TIME / 2 ? AIR * (1 - SETTLE) : AIR;
    // Each point goes on as it went, and falls.
    const fall = GRAVITY * STEP * STEP;
    for (let point = 0; point < DOLL_POINTS; point += 1) {
      const i = point * 3;
      let dx = ((at[i] as number) - (was[i] as number)) * keeps;
      let dy = ((at[i + 1] as number) - (was[i + 1] as number)) * keeps - fall;
      let dz = ((at[i + 2] as number) - (was[i + 2] as number)) * keeps;
      const long = Math.hypot(dx, dy, dz);
      if (long > MOST_STEP) {
        dx *= MOST_STEP / long;
        dy *= MOST_STEP / long;
        dz *= MOST_STEP / long;
      }
      was[i] = at[i] as number;
      was[i + 1] = at[i + 1] as number;
      was[i + 2] = at[i + 2] as number;
      this.#move(point, dx, dy, dz);
    }
    // The bones and the joints.
    for (let round = 0; round < ROUNDS; round += 1) {
      for (const bone of bones) {
        this.#keepBone(bone);
      }
      const axes = this.#axes();
      const [ax, ay, az] = axes.ahead;
      const [sx, sy, sz] = axes.side;
      this.#keepHinge(DOLL.hipLeft, DOLL.kneeLeft, DOLL.ankleLeft, axes.ahead);
      this.#keepHinge(DOLL.hipRight, DOLL.kneeRight, DOLL.ankleRight, axes.ahead);
      this.#keepHinge(DOLL.shoulderLeft, DOLL.elbowLeft, DOLL.handLeft, [
        -ax * 0.8 + sx * 0.6,
        -ay * 0.8 + sy * 0.6,
        -az * 0.8 + sz * 0.6,
      ]);
      this.#keepHinge(DOLL.shoulderRight, DOLL.elbowRight, DOLL.handRight, [
        -ax * 0.8 - sx * 0.6,
        -ay * 0.8 - sy * 0.6,
        -az * 0.8 - sz * 0.6,
      ]);
      this.#keepHip(DOLL.hipLeft, DOLL.kneeLeft, axes, 1);
      this.#keepHip(DOLL.hipRight, DOLL.kneeRight, axes, -1);
    }
    // The floor, the rim of the Combat map, and the Pieces: a point that would enter one keeps what it can of its way,
    // and what lies on the floor, or on a Piece, slides and slows down.
    const slide = SLIDING * GRAVITY * STEP * STEP;
    let moved = 0;
    for (let point = 0; point < DOLL_POINTS; point += 1) {
      const i = point * 3;
      const around = radius[point] as number;
      let x = Math.min(bounds.width - around, Math.max(around, at[i] as number));
      let y = Math.max(around, at[i + 1] as number);
      let z = Math.min(bounds.height - around, Math.max(around, at[i + 2] as number));
      if (this.#blocked(x, y, z, around)) {
        const ox = stepStart[i] as number;
        const oy = Math.max(around, stepStart[i + 1] as number);
        const oz = stepStart[i + 2] as number;
        const ways: readonly (readonly [number, number, number])[] = [
          [x, y, oz],
          [ox, y, z],
          [ox, y, oz],
          [ox, oy, oz],
        ];
        // Where it was is free, unless it started inside a Piece, which it may then leave.
        const free = ways.find(([wx, wy, wz]) => !this.#blocked(wx, wy, wz, around));
        if (free !== undefined) {
          [x, y, z] = free;
          // What it hit takes the speed it had toward it.
          if (x === ox) {
            was[i] = x;
          }
          if (z === oz) {
            was[i + 2] = z;
          }
          if (y === oy) {
            was[i + 1] = y;
          }
        }
      }
      if (y <= around + 0.002 || solids.holds(x, y - around - 0.03, z)) {
        const sx = x - (was[i] as number);
        const sz = z - (was[i + 2] as number);
        const fast = Math.hypot(sx, sz);
        const kept = fast <= slide ? 0 : (fast - slide) / fast;
        was[i] = x - sx * kept;
        was[i + 2] = z - sz * kept;
        if ((was[i + 1] as number) < y) {
          was[i + 1] = y;
        }
      }
      at[i] = x;
      at[i + 1] = y;
      at[i + 2] = z;
      moved += Math.hypot(
        x - (stepStart[i] as number),
        y - (stepStart[i + 1] as number),
        z - (stepStart[i + 2] as number),
      );
    }
    this.#still = moved / (DOLL_POINTS * STEP) < STILL ? this.#still + 1 : 0;
  }
}

/** The weapon has rolled onto its side by this many seconds after the fall starts. */
const ROLL_TIME = 0.8;
/** The figure darkens over this many seconds from the start of its fall, by which nearly every body lies. */
const DARKENS = 1.2;

const restingLimps = new WeakMap<Fall, FigureLimp>();

/**
 * CSIM2, Combatants on the Map view, Fallen: the rag doll of a fall this many seconds after it started, and how far
 * the figure has fallen, from 0 as it starts to 1 once it lies, by which it darkens.
 */
export function limpAt(fall: Fall, seconds: number): { readonly limp: FigureLimp; readonly fallen: number } {
  fall.advance(seconds + FRAME_TIME);
  const fallen = clamp01(seconds / DARKENS);
  const last = fall.frames.length - 1;
  if (fall.done && seconds >= fall.rests) {
    let rests = restingLimps.get(fall);
    if (rests === undefined) {
      rests = { points: fall.frames[last] as Float32Array, weaponTurn: fall.weaponTurn, roll: 1 };
      restingLimps.set(fall, rests);
    }
    return { limp: rests, fallen };
  }
  const place = Math.max(0, seconds) / FRAME_TIME;
  const first = fall.frames[Math.min(last, Math.floor(place))] as Float32Array;
  const second = fall.frames[Math.min(last, Math.floor(place) + 1)] as Float32Array;
  const share = place - Math.floor(place);
  const points = new Float32Array(first.length);
  for (let index = 0; index < first.length; index += 1) {
    const a = first[index] as number;
    points[index] = a + ((second[index] as number) - a) * share;
  }
  return { limp: { points, weaponTurn: fall.weaponTurn, roll: clamp01(seconds / ROLL_TIME) }, fallen };
}

// ---------------------------------------------------------------------------------------------------------------
// Falls kept

/** The falls started, by their key, the oldest first; at most this many are kept. */
const falls = new Map<string, Fall>();
const FALLS_KEPT = 1000;

/** CSIM2, Combatants on the Map view, Fallen: the fall of a key, if one was started. */
export const knownFall = (key: string): Fall | null => falls.get(key) ?? null;

/**
 * CSIM2, Combatants on the Map view, Fallen: the fall of a key, started once from what `setup` gives and kept, so that
 * whatever happens after it starts, e.g. a Piece that breaks later, moves no body that lies.
 */
export function fallOf(key: string, setup: () => FallSetup): Fall {
  let fall = falls.get(key);
  if (fall === undefined) {
    fall = new Fall(setup());
    if (falls.size >= FALLS_KEPT) {
      const oldest = falls.keys().next().value;
      if (oldest !== undefined) {
        falls.delete(oldest);
      }
    }
    falls.set(key, fall);
  }
  return fall;
}

/** A number of a text, e.g. of the identifier of a Combatant, from which a variation is drawn. */
export function numberOf(text: string): number {
  let number = 7;
  for (let index = 0; index < text.length; index += 1) {
    number = (number * 31 + text.charCodeAt(index)) % 1_000_003;
  }
  return number;
}
