/**
 * CSIM2, Combatants on the Map view: where each part of a figure is in a pose. The figure stands on its joints: its
 * hips, knees, ankles, shoulders, and elbows. A pose says what the figure does, and the rig says where its feet and
 * its hands are for it, bends each leg and each arm to reach there, and gives each part its place in the scene:
 *
 * - **Step:** it goes in the gait of the Step type: it walks with bent knees in a Cautious step, jogs in a Standard
 *   step, and runs in a Sprint step. Its legs follow the ground it has covered since it stood, each foot planted on
 *   the floor while the figure passes over it and swinging ahead after.
 * - **Weapon:** its hands hold its weapon, low while it is lowered, level at the shoulder while it is raised, and level
 *   beside the waist while it is at the hip. In a Sprint step one hand carries it, and both arms pump.
 * - **Recover:** its weapon is kicked back along itself with its muzzle up, and its arms give with it.
 * - **Kneeling:** it is down on its right knee, its left foot ahead, as much lower as its pose says.
 * - **Lying low:** it kneels in the same way, but sits on its heel, bent low, with its weapon held across it.
 * - **Lean:** it bends its upper body out, and holds its weapon as far out as its pose says.
 * - **Release:** its left arm throws the Explosive, lifts a tube to its shoulder, or sets the Explosive on the floor,
 *   while its right hand keeps its weapon.
 * - **Fallen:** it is a rag doll, whose points `rag-doll.ts` moves: each part of its body lies between the points of
 *   its joints, and its weapon between the two points of its own.
 *
 * The rig works in centimetres of the model in the frame of the figure, +x to its left, +y up, and +z ahead of it, as
 * `figure-parts.ts` models the parts, and gives each part to the scene in metres, each `CENTIMETRE` long. Nothing here
 * reads the page.
 */
import { BODY_HEIGHTS, type StepType } from '../../engine/index.ts';
import type { ShotKind } from '../combat-replay.ts';
import { explosiveShapes, type BlastShape } from './blast-effects.ts';
import type { FigureLimp, FigurePose, FigureRelease, ScenePoint } from './combat-view.ts';
import {
  CENTIMETRE,
  IDENTITY,
  ORIGIN,
  X,
  Y,
  Z,
  add,
  after,
  cross,
  dot,
  lengthOf,
  mix,
  sub,
  times,
  turnFromTo,
  turnX,
  turnY,
  turnZ,
  turned,
  unit,
  type Mat3,
  type Vec3,
} from './figure-kit.ts';
import {
  BODY_PARTS,
  SIDES,
  bodyMesh,
  bodyMeshKey,
  signOf,
  skeletonOf,
  weaponHold,
  weaponMeshKey,
  type BodyPart,
  type BodySide,
  type ByCarry,
  type FigureBuild,
  type FigureMeshKey,
  type Sided,
  type Skeleton,
  type WeaponHold,
} from './figure-parts.ts';
import { VOXEL } from './map-model.ts';

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));
const lerp = (from: number, to: number, share: number): number => from + (to - from) * share;
/** A share that starts and ends gently. */
const eased = (share: number): number => share * share * (3 - 2 * share);
const degrees = (radians: number): number => (radians * 180) / Math.PI;
const sided = <Value>(of: (side: BodySide) => Value): Sided<Value> => ({
  left: of('left'),
  right: of('right'),
});

/** Where something is in a figure: how it is turned, and where the point it turns on is. */
interface Frame {
  readonly turn: Mat3;
  readonly at: Vec3;
}
const inFrame = (frame: Frame, point: Vec3): Vec3 => add(turned(frame.turn, point), frame.at);

// ---------------------------------------------------------------------------------------------------------------
// Limbs

/**
 * The joint between two bones that run from one point to another: it bends toward `pole`. A point out of reach is
 * brought within it.
 */
function bend(
  from: Vec3,
  to: Vec3,
  first: number,
  second: number,
  pole: Vec3,
): { readonly joint: Vec3; readonly end: Vec3 } {
  const whole = sub(to, from);
  const far = lengthOf(whole);
  const along = far < 1e-6 ? ([0, -1, 0] as const) : times(whole, 1 / far);
  const distance = Math.min(Math.max(far, Math.abs(first - second) + 0.01), (first + second) * 0.999);
  const reach = (first * first - second * second + distance * distance) / (2 * distance);
  let out = sub(pole, times(along, dot(pole, along)));
  out = lengthOf(out) < 1e-6 ? cross(along, X) : out;
  return {
    joint: add(
      add(from, times(along, reach)),
      times(unit(out), Math.sqrt(Math.max(0, first * first - reach * reach))),
    ),
    end: add(from, times(along, distance)),
  };
}

/** A turn between none and another one: this share of the way, by where it brings what points ahead and up. */
function partTurn(turn: Mat3, share: number): Mat3 {
  if (share <= 0) {
    return IDENTITY;
  }
  if (share >= 1) {
    return turn;
  }
  const ahead = unit(mix(Z, turned(turn, Z), share));
  const side = unit(cross(mix(Y, turned(turn, Y), share), ahead));
  const up = cross(ahead, side);
  return [
    [side[0], up[0], ahead[0]],
    [side[1], up[1], ahead[1]],
    [side[2], up[2], ahead[2]],
  ];
}

const DOWN: Vec3 = [0, -1, 0];
/** The top of a head is round: this far around a point this far below where it ends. */
const CROWN = 5;
/** The middle of a head, from the foot of the neck. */
const SKULL: Vec3 = [0, 13.5, 0.5];

/** Where the feet and the hands of a figure are, around the middle of its pelvis, and how its joints bend. */
interface Reach {
  readonly ankle: Sided<Vec3>;
  readonly knee: Sided<Vec3>;
  readonly hand: Sided<Vec3>;
  readonly elbow: Sided<Vec3>;
  /** How far each foot follows its shin, from 0, where it stays level, to 1. */
  readonly loose: number;
  /** How far each foot is pitched, its heel up, in degrees. */
  readonly pitch: Sided<number>;
  /** How far the upper body leans forward on the pelvis, in degrees. */
  readonly lean: number;
  /** Lean: how the upper body is then bent to a side on the pelvis; `IDENTITY` where it is not. */
  readonly tilt: Mat3;
  /** Weapon at the hip: how far the upper body is twisted to the left on the pelvis, in degrees; the head is not. */
  readonly twist: number;
  /** How far the head is bowed, in degrees. */
  readonly bowed: number;
}

/** A figure that leans keeps its head up: the neck takes back this share of the lean. */
const HEAD_UP = 0.6;
/** Lean: the head of a figure whose upper body is bent to a side is bent this share as far. */
const HEAD_TILT = 0.5;

/** The parts of a figure around the middle of its pelvis, and the points of it that may touch the floor. */
interface Body {
  readonly parts: Readonly<Record<BodyPart, Frame>>;
  /** Each a point and how far around it the figure reaches. */
  readonly extent: readonly (readonly [Vec3, number])[];
}

function bodyOf(skeleton: Skeleton, reach: Reach): Body {
  const local = (point: Vec3): Vec3 => sub(point, skeleton.root);
  const parts: Partial<Record<BodyPart, Frame>> = {};
  const extent: (readonly [Vec3, number])[] = [];
  const name = <Limb extends string>(limb: Limb, side: BodySide): `${Limb}${'Left' | 'Right'}` =>
    `${limb}${side === 'left' ? 'Left' : 'Right'}`;

  // The upper body leans on the pelvis, and the hips stay where they are: they lie on the axis it leans on.
  const forward = reach.lean === 0 ? IDENTITY : turnX(reach.lean);
  const bent = reach.tilt === IDENTITY ? forward : after(reach.tilt, forward);
  const torso: Frame = { turn: reach.twist === 0 ? bent : after(bent, turnY(reach.twist)), at: ORIGIN };
  parts.torso = torso;
  const nod = turnX(reach.lean * (1 - HEAD_UP) + reach.bowed);
  const head = {
    turn: reach.tilt === IDENTITY ? nod : after(partTurn(reach.tilt, HEAD_TILT), nod),
    at: inFrame(torso, local(skeleton.neck)),
  };
  parts.head = head;
  extent.push(
    [inFrame(head, SKULL), skeleton.reach.head],
    [inFrame(head, [0, skeleton.crown - CROWN, 0]), CROWN],
    [inFrame(torso, [0, -3, 0]), 6],
    [inFrame(torso, [0, 41, 11 + skeleton.girth + skeleton.vest]), 1],
    [inFrame(torso, [0, 41, -(10.5 + skeleton.girth)]), 1],
  );

  for (const side of SIDES) {
    const hip = local(skeleton.hip[side]);
    const restKnee = local(skeleton.knee[side]);
    const restAnkle = local(skeleton.ankle[side]);
    const leg = bend(
      hip,
      reach.ankle[side],
      lengthOf(sub(restKnee, hip)),
      lengthOf(sub(restAnkle, restKnee)),
      reach.knee[side],
    );
    const shin = turnFromTo(unit(sub(restAnkle, restKnee)), unit(sub(leg.end, leg.joint)));
    const follows = partTurn(shin, reach.loose);
    const pitch = reach.pitch[side];
    const foot = { turn: pitch === 0 ? follows : after(follows, turnX(pitch)), at: leg.end };
    parts[name('thigh', side)] = {
      turn: turnFromTo(unit(sub(restKnee, hip)), unit(sub(leg.joint, hip))),
      at: hip,
    };
    parts[name('shin', side)] = { turn: shin, at: leg.joint };
    parts[name('foot', side)] = foot;
    extent.push([hip, skeleton.reach.hip], [leg.joint, skeleton.reach.knee], [leg.end, 5.5]);
    for (const corner of skeleton.sole[side]) {
      extent.push([inFrame(foot, corner), 0]);
    }

    const shoulder = inFrame(torso, local(skeleton.shoulder[side]));
    const arm = bend(shoulder, reach.hand[side], skeleton.upperArm, skeleton.forearm, reach.elbow[side]);
    parts[name('upperArm', side)] = { turn: turnFromTo(DOWN, unit(sub(arm.joint, shoulder))), at: shoulder };
    parts[name('forearm', side)] = { turn: turnFromTo(DOWN, unit(sub(arm.end, arm.joint))), at: arm.joint };
    extent.push(
      [shoulder, skeleton.reach.shoulder],
      [arm.joint, skeleton.reach.elbow],
      [arm.end, skeleton.reach.hand],
    );
  }
  return { parts: parts as Record<BodyPart, Frame>, extent };
}

// ---------------------------------------------------------------------------------------------------------------
// Step

/**
 * CSIM2, Combatants on the Map view, Step: the gait of a Step type. Two paces make one cycle of the legs, in which
 * each foot is planted once, and each length is in centimetres.
 */
export interface Gait {
  /** The length of one pace. */
  readonly pace: number;
  /** The share of a cycle over which a foot is planted. */
  readonly planted: number;
  /** The share of the floor a planted foot passes under the figure that lies ahead of the hips. */
  readonly front: number;
  /** How high a foot rises as it swings ahead. */
  readonly lift: number;
  /** How far a foot that swings ahead reaches past an even glide. */
  readonly reach: number;
  /** How far a foot pitches, its heel up, as it swings ahead, in degrees. */
  readonly kick: number;
  /** How far the upper body leans forward, in degrees. */
  readonly lean: number;
  /** How far the hips are lowered, for bent knees. */
  readonly sink: number;
  /** How far the hips rise and fall with the paces. */
  readonly bob: number;
  /**
   * Whether both feet are off the floor between two paces. The hips of a figure that walks are highest over a
   * planted foot, and those of one that runs are lowest there.
   */
  readonly runs: boolean;
  /** How far a hand that holds nothing swings ahead and back, against the foot of its side. */
  readonly swing: number;
  /** How far a lowered weapon rises and falls against the bounce of the hips. */
  readonly ride: number;
  /** Whether the hand that fires the weapon carries it alone, so that both arms pump. */
  readonly pumps: boolean;
}

/** How wide a Tile is, in centimetres of the model. */
const TILE = 1 / CENTIMETRE;

/**
 * CSIM2, Combatants on the Map view, Step: the gait that tells each Step type. In a Cautious step a figure walks with
 * its knees bent and its upper body still, in a Standard step it jogs, leaning forward, and in a Sprint step it runs,
 * leaning far forward, with its arms pumping. One pace of a Standard step is as long as a Tile is wide.
 */
export const GAITS: Readonly<Record<StepType, Gait>> = {
  cautious: {
    pace: (2 * TILE) / 3,
    planted: 0.62,
    front: 0.5,
    lift: 7,
    reach: 0,
    kick: 11.5,
    lean: 5,
    sink: 8,
    bob: 1.5,
    runs: false,
    swing: 5,
    ride: 0,
    pumps: false,
  },
  standard: {
    pace: TILE,
    planted: 0.38,
    front: 0.42,
    lift: 19,
    reach: 9,
    kick: 46,
    lean: 9,
    sink: 7,
    bob: 3,
    runs: true,
    swing: 16,
    ride: 2.5,
    pumps: false,
  },
  sprint: {
    pace: (4 * TILE) / 3,
    planted: 0.3,
    front: 0.38,
    lift: 31,
    reach: 20,
    kick: 69,
    lean: 20,
    sink: 8,
    bob: 3.5,
    runs: true,
    swing: 23,
    ride: 0,
    pumps: true,
  },
};

/** A figure comes into its gait over this much ground from where it stood, and out of it over as much, in Tiles. */
export const GAIT_RAMP = 0.25;

/** A figure that goes sets each foot this far outside its hip, where one that stands has its feet farther apart. */
const TRACK = 1.5;
/** A leg reaches this share of its length, so that its knee stays bent. */
const LEG_REACH = 0.998;
/** A heel lifts no farther than this, in degrees. */
const HEEL_MOST = 80;

/** Sprint step: where the hands of a figure whose arms pump are, around the middle of its pelvis. */
const PUMP = {
  /** Each hand is this far outside its shoulder, this high, and this far ahead, in the middle of its swing. */
  out: 2.5,
  up: 12,
  ahead: 5,
  /** A hand rises this far as it swings ahead, and falls as far as it swings back. */
  rise: 10,
  /** Both elbows bend back. */
  poles: { right: [-0.35, -0.3, -1], left: [0.35, -0.3, -1] },
} as const;

/** A foot in a gait: where its ankle is, from where it is at rest, and how far the foot is pitched, its heel up. */
interface Footing {
  readonly at: Vec3;
  readonly pitch: number;
}

/** How a figure goes: where its gait has its feet and its hips, and what its upper body does for it. */
interface Going {
  readonly gait: Gait;
  /** How far it is in its gait: 0 while it stands, and 1 in the whole of it. */
  readonly strength: number;
  readonly feet: Sided<Footing>;
  /** How high the middle of its pelvis is. */
  readonly hips: number;
  /** How far its upper body leans forward, in degrees. */
  readonly lean: number;
  /** 1 as its left foot is set down ahead, and -1 as its right foot is, with what lies between. */
  readonly beat: number;
  /** 1 as it passes over a planted foot, and -1 halfway between two of them: the hips rise and fall with it. */
  readonly wave: number;
}

const FLAT: Footing = { at: ORIGIN, pitch: 0 };

/**
 * CSIM2, Combatants on the Map view, Step: how a figure goes, by the gait of its Step type and the ground it has
 * covered since it stood. A planted foot stays where it is on the floor while the figure passes over it, so the legs
 * follow the ground and no pace need end with a Step.
 */
function goingOf(pose: FigurePose, skeleton: Skeleton): Going {
  const { stride } = pose;
  const rest = skeleton.root[1];
  if (stride === null) {
    return {
      gait: GAITS.standard,
      strength: 0,
      feet: { left: FLAT, right: FLAT },
      hips: rest,
      lean: 0,
      beat: 0,
      wave: 0,
    };
  }
  const gait = GAITS[stride.stepType];
  const covered = Math.max(0, stride.covered);
  const strength =
    eased(clamp01(covered / GAIT_RAMP)) *
    (stride.ahead === null ? 1 : eased(clamp01(stride.ahead / GAIT_RAMP)));
  const phase = ((covered * TILE) / (2 * gait.pace)) % 1;
  // The floor a planted foot passes under the figure: from this far ahead of the hips to this far behind them.
  const sweep = 2 * gait.pace * gait.planted;
  const front = sweep * gait.front;
  const back = front - sweep;
  // The hips: lowered for bent knees, and rising and falling with the paces in one smooth wave. Nothing limits them
  // by how far a leg reaches, which would move them at once as a foot leaves the floor: a leg that is too short
  // lifts its heel.
  const wave = Math.cos(4 * Math.PI * (phase - gait.planted / 2));
  const hips = rest - strength * (gait.sink + (gait.runs ? gait.bob : -gait.bob) * wave);
  const thigh = lengthOf(sub(skeleton.knee.left, skeleton.hip.left));
  const shin = lengthOf(sub(skeleton.ankle.left, skeleton.knee.left));
  const leg = (thigh + shin) * LEG_REACH;
  const foot = (side: BodySide): Footing => {
    const at = (phase + (side === 'left' ? 0 : 0.5)) % 1;
    const inward = skeleton.hip[side][0] + signOf(side) * TRACK - skeleton.ankle[side][0];
    let level: Vec3;
    let kicked = 0;
    if (at < gait.planted) {
      // It is planted: the figure passes over it.
      level = [inward, 0, front + (back - front) * (at / gait.planted)];
    } else {
      // It swings ahead: lifted, a little late at first and past an even glide after, with its heel up.
      const swung = (at - gait.planted) / (1 - gait.planted);
      const risen = Math.sin(Math.PI * swung ** 0.75);
      const along =
        back +
        (front - back) * (0.5 - 0.5 * Math.cos(Math.PI * swung)) -
        gait.reach * Math.sin(2 * Math.PI * swung);
      level = [inward, gait.lift * risen, along];
      kicked = gait.kick * risen * (1 - swung);
    }
    const hip: Vec3 = [skeleton.hip[side][0], hips, skeleton.hip[side][2]];
    const ankle = add(skeleton.ankle[side], times(level, strength));
    const pitch = kicked * strength;
    if (lengthOf(sub(ankle, hip)) <= leg) {
      return { at: sub(ankle, skeleton.ankle[side]), pitch };
    }
    // Its leg is too short for it: its heel lifts, the foot turning on its toe, until the ankle is within reach. A
    // foot that has just left the floor does the same, so that it leaves it as it stood on it.
    const toe = Math.max(...skeleton.sole[side].map((corner) => corner[2]));
    const fromToe: Vec3 = [0, skeleton.ankle[side][1], -toe];
    const lifted = (by: number): Vec3 => add(sub(ankle, fromToe), turned(turnX(by), fromToe));
    let low = 0;
    let high = HEEL_MOST;
    for (let step = 0; step < 24; step += 1) {
      const middle = (low + high) / 2;
      if (lengthOf(sub(lifted(middle), hip)) <= leg) {
        high = middle;
      } else {
        low = middle;
      }
    }
    return { at: sub(lifted(high), skeleton.ankle[side]), pitch: Math.max(pitch, high) };
  };
  return {
    gait,
    strength,
    feet: sided(foot),
    hips,
    lean: gait.lean * strength,
    beat: Math.cos(2 * Math.PI * phase),
    wave,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Weapon

/** How a weapon is turned: to the left, down, and onto its side, in degrees. */
interface Carried {
  readonly at: Vec3;
  readonly yaw: number;
  readonly pitch: number;
  readonly roll: number;
}
const frameOf = (carried: Carried): Frame => ({
  turn: after(turnY(carried.yaw), after(turnX(carried.pitch), turnZ(carried.roll))),
  at: carried.at,
});

/**
 * A hand holds a weapon within this share of the length of its arm, so that the arm stays bent. Where the weapon is
 * held farther out than that, the hand holds it nearer along its barrel, by up to this many centimetres.
 */
const ARM_REACH = 0.985;
const HAND_SLIDE = 16;

/**
 * CSIM2, Combatants on the Map view, Blow: how a figure strikes as its Blow takes effect: its weapon is this far ahead
 * along its barrel, its upper body bows this far, and, while it stands, its pelvis and its left foot are this far
 * ahead. Lengths are in centimetres, and the angle is in degrees.
 */
const STRIKING = { reach: 26, bow: 13, hips: 15, foot: 32 } as const;

/** How far a weapon is at each of its heights: the three add up to 1. */
type Shares = ByCarry<number>;
const mixed = (of: ByCarry<number>, { lowered, atHip, raised }: Shares): number =>
  of.lowered * lowered + of.atHip * atHip + of.raised * raised;
const mixedPoint = (of: ByCarry<Vec3>, { lowered, atHip, raised }: Shares): Vec3 =>
  atHip === 0
    ? mix(of.lowered, of.raised, raised)
    : add(add(times(of.lowered, lowered), times(of.atHip, atHip)), times(of.raised, raised));

/** The weapon as a figure that stands holds it: this far at each height, kicked this far, and thrust this far ahead. */
function carriedBy(
  { carried, kickBack, kickPitch }: WeaponHold,
  shares: Shares,
  kick: number,
  thrust: number,
): Carried {
  const { lowered, atHip, raised } = carried;
  const yaw = mixed({ lowered: lowered.yaw, atHip: atHip.yaw, raised: raised.yaw }, shares);
  const pitch =
    mixed({ lowered: lowered.pitch, atHip: atHip.pitch, raised: raised.pitch }, shares) - kickPitch * kick;
  const along = turned(after(turnY(yaw), turnX(pitch)), Z);
  return {
    at: add(
      mixedPoint({ lowered: lowered.at, atHip: atHip.at, raised: raised.at }, shares),
      times(along, STRIKING.reach * thrust - kickBack * kick),
    ),
    yaw,
    pitch,
    roll: 0,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Kneeling and Lean

/**
 * CSIM2, Combatants on the Map view, Kneeling and Lean: how a figure kneels: down on its right knee, with the foot of
 * that leg behind it on its toes, its left foot set ahead, and its pelvis back over its heel. Lengths are in
 * centimetres.
 */
const KNEELING = {
  /** Its pelvis sinks no further than this: a figure that is lower than that bows its upper body forward. */
  deepest: 60,
  /** How far ahead of the middle of its place its right knee lies on the floor. */
  knee: 6,
  /** How far the foot behind it is turned over, its heel up, in degrees: it stands on its toes. */
  pitch: 105,
  /** How far ahead its left foot is set, and which way the knee over it bends. */
  ahead: 24.5,
  pole: [0, 0.3, 1],
  /** A lowered weapon comes down no further than this, so that it lies over the thigh of the leg ahead. */
  rests: 42,
} as const;

/**
 * CSIM2, Combatants on the Map view, Kneeling and Lean: how a figure that is Lying low is down: on its right knee, as it
 * kneels, but sitting on the heel behind it, with its left foot closer to it and out to its side, so that the knee over
 * that foot stands beside its chest and not in it, and with its upper body bent low and its head tucked. From its heel to
 * its head it is short enough to stay clear of an Edge piece, which reaches one Voxel into its Tile, ahead of it or
 * behind it; a longer pose would have its head or its boot in the Piece it hides behind. Lengths are in centimetres
 * around the middle of its place, and angles in degrees.
 */
const LYING = {
  /** It goes over from Kneeling to this while it is this much to this much lower than a figure that stands. */
  from: ((BODY_HEIGHTS.standing - BODY_HEIGHTS.kneeling) * VOXEL) / CENTIMETRE,
  to: ((BODY_HEIGHTS.standing - BODY_HEIGHTS.low) * VOXEL) / CENTIMETRE,
  /** Its pelvis sinks this far. */
  sinks: 66,
  /** Its head is bowed this much farther than its upper body has it. */
  bowed: 22,
  /** Where its left foot stands, and which way the knee over it bends. */
  foot: { aside: 25, ahead: 12 },
  pole: [0.5, 1, 0.2],
  /** Where the middle of a long weapon is, which it holds in both hands, and where a short one is, in its right hand. */
  long: { at: [0, 34, 25], yaw: 84, pitch: -14 },
  short: { at: [-10, 28, 27], yaw: 60, pitch: 0 },
  /** Where its left hand lies on the floor while it holds no weapon. */
  palm: [17, 5, 30],
  /** Its elbows bend back, along its sides. */
  poles: { right: [-0.4, 0.4, -1], left: [0.4, 0.4, -1] },
} as const;

/** How a figure kneels: where its pelvis and the leg behind it are, around the middle of its place. */
interface Knelt {
  /** How much lower than a figure that stands it is, of which its pelvis has sunk this far. */
  readonly lower: number;
  readonly sunk: number;
  /** How far ahead of the middle of its place its pelvis is. */
  readonly ahead: number;
  /** How far its upper body bows forward, in degrees, to be as low as it is. */
  readonly bow: number;
  /** How far its head is bowed beside that, in degrees. */
  readonly bowed: number;
  /** How far it is down: 0 while it stands, and 1 from when its knee is on the floor. */
  readonly down: number;
  /** Its right knee on the floor, and the ankle behind it. */
  readonly knee: Vec3;
  readonly ankle: Vec3;
  /** How far the foot behind it is turned over, in degrees, and how high its ankle is at least, so that it clears the floor. */
  readonly pitch: number;
  readonly clear: number;
  /** How far it has gone over from Kneeling to Lying low, from 0 to 1. */
  readonly low: number;
}

/**
 * How high above its pelvis the head of a figure ends, whose upper body leans this far forward and whose head is bowed
 * this far beside that, in degrees. The back of a head that is bowed far is higher than its crown.
 */
function crownOver(skeleton: Skeleton, lean: number, bowed: number): number {
  const neck = turned(turnX(lean), sub(skeleton.neck, skeleton.root));
  const nod = turnX(lean * (1 - HEAD_UP) + bowed);
  const crown = turned(nod, [0, skeleton.crown - CROWN, 0])[1] + CROWN;
  return neck[1] + (bowed > 0 ? Math.max(crown, turned(nod, SKULL)[1] + skeleton.reach.head) : crown);
}

/**
 * How far the upper body of a figure bows forward, in degrees, for its head, which is bowed this far beside that, to
 * end this much lower.
 */
function bowFor(skeleton: Skeleton, lower: number, bowed: number): number {
  if (lower <= 0) {
    return 0;
  }
  const upright = crownOver(skeleton, 0, 0);
  let low = 0;
  let high = 80;
  for (let step = 0; step < 24; step += 1) {
    const middle = (low + high) / 2;
    if (upright - crownOver(skeleton, middle, bowed) < lower) {
      low = middle;
    } else {
      high = middle;
    }
  }
  return (low + high) / 2;
}

const boots = new Map<FigureBuild, readonly Vec3[]>();

/**
 * The corners of the boot of the right foot of a build, around its ankle, in centimetres. A foot that is turned over
 * lies on the top of its boot, so its sole is not the lowest of it then.
 */
function bootOf(build: FigureBuild): readonly Vec3[] {
  let corners = boots.get(build);
  if (corners === undefined) {
    const { positions } = bodyMesh(build, 'footRight');
    const found: Vec3[] = [];
    for (let at = 0; at < positions.length; at += 3) {
      found.push([
        (positions[at] ?? 0) / CENTIMETRE,
        (positions[at + 1] ?? 0) / CENTIMETRE,
        (positions[at + 2] ?? 0) / CENTIMETRE,
      ]);
    }
    corners = found;
    boots.set(build, corners);
  }
  return corners;
}

/**
 * CSIM2, Combatants on the Map view, Kneeling and Lean: how a figure kneels that is `lower` centimetres lower than one
 * that stands, whose pelvis is `hips` high while it stands; null for one that is no lower. Its pelvis sinks, and its
 * right knee comes to the floor under it. From then on the knee stays where it is, and the pelvis goes back over the
 * heel as it sinks further, also while one that is lower than a Kneeling one goes over to `LYING`. `boot` is the corners
 * of the boot of its right foot, see `bootOf`.
 */
function kneelingOf(skeleton: Skeleton, boot: readonly Vec3[], hips: number, lower: number): Knelt | null {
  if (lower <= 0) {
    return null;
  }
  const hip = skeleton.hip.right;
  const thigh = lengthOf(sub(skeleton.knee.right, hip));
  const shin = lengthOf(sub(skeleton.ankle.right, skeleton.knee.right));
  const kneeX = skeleton.knee.right[0];
  const kneeY = skeleton.reach.knee;
  // Seen from its side, the thigh is this long.
  const hang = Math.sqrt(thigh * thigh - (kneeX - hip[0]) ** 2);
  const sunk = Math.min(lower, KNEELING.deepest);
  const down = eased(clamp01(sunk / (hips - kneeY - hang)));
  const low = eased(clamp01((lower - LYING.from) / (LYING.to - LYING.from)));
  const sinks = lerp(sunk, LYING.sinks, low);
  const rise = hips - sinks - kneeY;
  const back = rise >= hang ? 0 : Math.sqrt(hang * hang - rise * rise);
  const pitch = KNEELING.pitch * down;
  // How high the ankle of a foot is that is turned this far over and touches the floor.
  const clearOf = (turn: number): number => {
    const over = turnX(turn);
    return boot.reduce((least, corner) => Math.max(least, -turned(over, corner)[1]), 0);
  };
  // Behind its knee its ankle is as high as its foot stands on its toes.
  const high = Math.min(clearOf(KNEELING.pitch), kneeY + shin * 0.9);
  return {
    lower,
    sunk: sinks,
    ahead: KNEELING.knee * down - back - hip[2],
    bow: bowFor(skeleton, lower - sinks, LYING.bowed * low),
    bowed: LYING.bowed * low,
    down,
    knee: [kneeX, kneeY, KNEELING.knee],
    ankle: [kneeX, high, KNEELING.knee - Math.sqrt(shin * shin - (high - kneeY) ** 2)],
    pitch,
    clear: clearOf(pitch),
    low,
  };
}

/**
 * CSIM2, Combatants on the Map view, Kneeling and Lean: how a figure leans: of how far out it holds its weapon, its
 * feet go this share, its pelvis this share, and its shoulders this share, so that its legs and its upper body bend
 * out and its arms reach for the rest. Its pelvis sinks by `sink` of that length, so that its legs reach the floor.
 */
const LEANING = { feet: 0.32, hips: 0.6, chest: 0.85, sink: 0.065 } as const;

/** Lean: how the upper body of a figure is bent on its pelvis for its shoulders to be this far out. */
function tiltFor(skeleton: Skeleton, out: Vec3): Mat3 {
  const high = skeleton.shoulder.left[1] - skeleton.root[1];
  const far = Math.min(lengthOf(out), high * 0.9);
  if (far <= 0) {
    return IDENTITY;
  }
  const toward = times(unit(out), far);
  return turnFromTo(Y, unit([toward[0], Math.sqrt(high * high - far * far), toward[2]]));
}

// ---------------------------------------------------------------------------------------------------------------
// Release

/**
 * CSIM2, Combatants on the Map view, Release: what the left arm of a figure does over a Release, while its right hand
 * keeps its weapon. Each point is in centimetres, from its left shoulder for a throw and a launch, and over the floor
 * of the middle of its place for an Explosive it sets down.
 */
const RELEASING = {
  thrown: {
    /** Its hand is drawn back behind its shoulder, swings over it, and lets the Explosive go ahead of it. */
    wound: [7, 12, -30],
    over: [5, 36, 2],
    let: [2, 20, 46],
    pole: [0.6, -0.4, -0.7],
    /** It has drawn its hand back by this share of the Release, and swings it from this share on. */
    winds: 0.25,
    swings: 0.7,
  },
  launched: {
    /** Its hand lifts the tube from beside its hip onto its shoulder, by this share of the Release. */
    low: [7, -42, 10],
    high: [-1, 4, 22],
    pole: [0.5, -1, 0.1],
    lifts: 0.55,
    /** The tube points this far down while it is low, in degrees, and level on the shoulder. */
    tilt: 65,
    /** The tube: how long and how wide it is, and how far above the hand and ahead of it its middle is. */
    tube: { long: 84, wide: 11, over: 6, ahead: 4 },
  },
  set: {
    /** Its hand reaches the floor ahead of the knee it kneels on, from this share of the Release to this one. */
    at: [1, 10, 13],
    pole: [0.6, 0.2, 0.4],
    reaches: [0.15, 0.5],
    /** The Explosive is on the floor from this share on, and its hand is back by this one. */
    placed: 0.7,
    back: 0.92,
  },
} as const;

/** What the left arm of a figure does at one moment of a Release. */
interface Releasing {
  /** Where its hand is: a point of its upper body as it is at rest, or, with `floor`, a point over the floor. */
  readonly at: Vec3;
  readonly floor: boolean;
  readonly pole: Vec3;
  /** How far the hand has left where it otherwise is, from 0 to 1. */
  readonly weight: number;
  /** Which way the tube it lifts points, in the frame of the figure; null where it lifts none. */
  readonly axis: Vec3 | null;
  /** Whether the Explosive is in its hand. */
  readonly held: boolean;
}

/**
 * CSIM2, Combatants on the Map view, Release: what the left arm of a figure does over its Release, by the `delivery`
 * of the Explosive: it throws with one arm, it lifts a tube to its shoulder, or it reaches down and sets the
 * Explosive on the floor. Once the Release took effect, the arm comes back to where it otherwise is.
 */
function releasingOf(skeleton: Skeleton, release: FigureRelease): Releasing {
  const shoulder = skeleton.shoulder.left;
  const share = clamp01(release.share);
  const settled = clamp01(release.settled);
  if (release.delivery === 'thrown') {
    const { wound, over, pole, winds, swings } = RELEASING.thrown;
    // It swings faster and faster, and lets go as the Release takes effect.
    const swung = clamp01((share - swings) / (1 - swings)) ** 2;
    return {
      at: add(shoulder, mix(mix(wound, over, swung), mix(over, RELEASING.thrown.let, swung), swung)),
      floor: false,
      pole,
      weight: settled > 0 ? 1 - eased(settled) : eased(clamp01(share / winds)),
      axis: null,
      held: settled <= 0 && share < 1,
    };
  }
  if (release.delivery === 'launched') {
    const { low, high, pole, lifts, tilt } = RELEASING.launched;
    // It lifts the tube, launches from its shoulder, lowers the tube, and takes its weapon again.
    const lifted = settled > 0 ? 1 - eased(clamp01(settled / 0.6)) : eased(clamp01(share / lifts));
    return {
      at: add(shoulder, mix(low, high, lifted)),
      floor: false,
      pole,
      weight: settled > 0 ? 1 - eased(clamp01((settled - 0.6) / 0.4)) : eased(clamp01(share / 0.15)),
      axis: turned(turnX(lerp(tilt, 0, lifted)), Z),
      held: false,
    };
  }
  const { at, pole, reaches, placed, back } = RELEASING.set;
  return {
    at,
    floor: true,
    pole,
    weight:
      settled > 0
        ? 0
        : share < placed
          ? eased(clamp01((share - reaches[0]) / (reaches[1] - reaches[0])))
          : 1 - eased(clamp01((share - placed) / (back - placed))),
    axis: null,
    held: settled <= 0 && share < placed,
  };
}

/**
 * CSIM2, Combatants on the Map view, Release: how far down a figure is over the Release of an Explosive it sets on the
 * floor, from 0 to 1: it goes down as the Release starts, stays down, and comes up once the Release took effect.
 */
export function setDown(release: Pick<FigureRelease, 'share' | 'settled'>): number {
  return release.settled > 0
    ? 1 - eased(clamp01(release.settled))
    : eased(clamp01(release.share / RELEASING.set.reaches[1]));
}

// ---------------------------------------------------------------------------------------------------------------
// Refill

/**
 * CSIM2, Combatants on the Map view, Refill: what the left hand of a figure does over a Refill, by shares of it: it goes
 * to where the Magazine is and takes that to its belt, comes back with a full one, puts it in, and takes hold of the
 * weapon again. The figure looks down at that. Lengths are in centimetres, and angles in degrees.
 */
const REFILLING = {
  /** It is at the Magazine from the first share on until the second, at its belt between the next two, and back by the last. */
  takes: [0.12, 0.2],
  belt: [0.4, 0.52],
  puts: [0.76, 0.88],
  /** Where its belt is: from its left hip, on a figure that stands at rest. */
  at: [5, 12, 9],
  /** Its elbow bends out and back, and its head is bowed this much. */
  pole: [0.9, -0.2, -0.8],
  bowed: 24,
} as const;

/** What the left arm of a figure does at one moment of a Refill: how far it has left its weapon, and is at the belt. */
function refillingOf(share: number): { readonly away: number; readonly atBelt: number } {
  const { takes, belt, puts } = REFILLING;
  const between = (from: number, to: number): number => eased(clamp01((share - from) / (to - from)));
  return {
    away: Math.min(between(0, takes[0]), 1 - between(puts[1], 1)),
    atBelt: Math.min(between(takes[1], belt[0]), 1 - between(belt[1], puts[0])),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// The whole figure

/** A figure in a pose: the frame of each part of its body and of its weapon, in the frame of the figure. */
interface Posed {
  readonly parts: Readonly<Record<BodyPart, Frame>>;
  readonly weapon: Frame;
  readonly muzzle: Vec3;
  readonly chest: Vec3;
  readonly extent: readonly (readonly [Vec3, number])[];
  /** Release: where its left hand is, which way the tube it lifts points, and whether the Explosive is in that hand. */
  readonly holds: { readonly hand: Vec3; readonly axis: Vec3 | null; readonly held: boolean } | null;
}

const posed = new WeakMap<FigurePose, Posed>();

function posedOf(pose: FigurePose): Posed {
  const known = posed.get(pose);
  if (known !== undefined) {
    return known;
  }
  const skeleton = skeletonOf(pose.build);
  const hold = weaponHold(pose.shot, pose.build);
  const raised = eased(clamp01(pose.raised));
  const atHip = eased(clamp01(pose.hip ?? 0));
  // What is neither at the shoulder nor at the hip of it is low.
  const shares: Shares = { lowered: Math.max(0, 1 - raised - atHip), atHip, raised };
  const kick = clamp01(pose.kick);
  const thrust = Math.min(1, Math.max(-1, pose.thrust ?? 0));

  // As it stands or goes: its feet and its hips where its gait has them, and its hands on its weapon.
  const going = goingOf(pose, skeleton);
  const { gait, strength, beat } = going;
  const knelt = kneelingOf(skeleton, bootOf(pose.build), going.hips, Math.max(0, pose.kneel) / CENTIMETRE);
  const down = knelt === null ? 0 : knelt.down;
  const lying = knelt === null ? 0 : knelt.low;
  // How far out it holds its weapon, in its own frame.
  const out: Vec3 =
    pose.lean === null
      ? ORIGIN
      : times(turned(turnY(-degrees(pose.facing)), [pose.lean.x, 0, pose.lean.z]), 1 / CENTIMETRE);
  const far = lengthOf(out);
  const plain = knelt === null && far <= 0;
  // Its pelvis: lowered and back while it kneels, and out and a little lower while it leans. A Blow takes it ahead.
  const standing: Vec3 = plain
    ? [0, going.hips, STRIKING.hips * thrust]
    : [
        out[0] * LEANING.hips,
        going.hips - (knelt === null ? 0 : knelt.sunk) - far * LEANING.sink * (1 - down),
        out[2] * LEANING.hips + (knelt === null ? 0 : knelt.ahead),
      ];
  const local = (point: Vec3): Vec3 => sub(point, standing);
  // Where a point of the upper body is, given as it is on a figure that stands at rest: it leans on the pelvis.
  const leans = going.lean + STRIKING.bow * thrust;
  const lean = turnX(leans);
  const atRest = plain && thrust === 0 && leans === 0 && going.hips === skeleton.root[1];
  const borne = (point: Vec3): Vec3 =>
    atRest ? point : add(standing, turned(lean, sub(point, skeleton.root)));
  // A Kneeling figure bows forward, and one that leans bends to the side it leans to, unless it is Lying low.
  const bow = leans + (knelt === null ? 0 : knelt.bow);
  const tilt =
    far <= 0 ? IDENTITY : tiltFor(skeleton, times(out, (LEANING.chest - LEANING.hips) * (1 - lying)));
  // At the hip: its upper body is twisted on its pelvis, so that its other hand reaches the weapon beside its waist.
  const twist = hold.twist * atHip * (1 - lying);
  const untwisted = plain ? lean : after(tilt, turnX(bow));
  const bent = twist === 0 ? untwisted : after(untwisted, turnY(twist));
  const upper = (point: Vec3): Vec3 =>
    plain && twist === 0 ? borne(point) : add(standing, turned(bent, sub(point, skeleton.root)));
  // Its weapon goes with its upper body, and a lowered one rides against the bounce of its hips. Kneeling brings it
  // down as far as the figure is lower, a lowered one only onto the thigh, and a Lean brings it as far out as the
  // pose says, whatever the upper body does for it. One at the hip goes with the pelvis alone.
  const stood = carriedBy(hold, shares, kick, thrust);
  const chest: Vec3 = [0, skeleton.shoulder.left[1] - skeleton.root[1], 0];
  const lower = knelt === null ? 0 : knelt.lower;
  const aloft = 1 - atHip;
  const carry: Vec3 = plain
    ? ORIGIN
    : [
        out[0] * (1 - LEANING.hips) * aloft,
        (going.hips - standing[1]) * aloft -
          Math.min(lower, KNEELING.rests) * shares.lowered -
          lower * shares.raised,
        (out[2] * (1 - LEANING.hips) + turned(turnX(bow), chest)[2] - turned(lean, chest)[2]) * aloft,
      ];
  const ridden: Carried = {
    ...stood,
    at: add(add(borne(stood.at), [0, strength * shares.lowered * gait.ride * going.wave, 0]), carry),
  };
  // Sprint step: its arms pump, each hand against the foot of its side, and the one that fires its weapon carries it.
  const pumps = gait.pumps ? strength * shares.lowered : 0;
  const pumped = (side: BodySide): Vec3 =>
    upper(
      add(skeleton.root, [
        signOf(side) * (skeleton.shoulder.left[0] + PUMP.out),
        PUMP.up - signOf(side) * PUMP.rise * beat,
        PUMP.ahead - signOf(side) * gait.swing * beat,
      ]),
    );
  let held = ridden;
  if (pumps > 0) {
    const yaw = hold.trail.yaw;
    const pitch = hold.trail.pitch + hold.trail.swing * beat;
    const trailed = sub(pumped('right'), turned(after(turnY(yaw), turnX(pitch)), hold.grip));
    held = {
      at: mix(ridden.at, trailed, pumps),
      yaw: lerp(ridden.yaw, yaw, pumps),
      pitch: lerp(ridden.pitch, pitch, pumps),
      roll: 0,
    };
  }
  // Lying low: whether its weapon was raised or not, it holds it across itself under its chest, off the floor.
  const isLong = hold.support.lowered !== null;
  if (lying > 0) {
    const { at, yaw, pitch } = isLong ? LYING.long : LYING.short;
    const middle = turned(after(turnY(yaw), turnX(pitch)), [0, 0, isLong ? hold.middle : 0]);
    held = {
      at: mix(held.at, sub(add(at, times(out, LEANING.hips)), middle), lying),
      yaw: lerp(held.yaw, yaw, lying),
      pitch: lerp(held.pitch, pitch, lying),
      roll: 0,
    };
  }
  const grip = frameOf(held);
  const free = mixedPoint(hold.idle, shares);
  // A hand that holds nothing swings against the foot of its side.
  const swung = add(upper(free), [0, 0, -strength * gait.swing * beat]);
  // The other hand holds the weapon where its arm reaches: no farther along it than that.
  const shoulder = upper(skeleton.shoulder.left);
  const arm = (skeleton.upperArm + skeleton.forearm) * ARM_REACH;
  const along = turned(grip.turn, Z);
  const supported = (point: Vec3 | null): Vec3 => {
    if (point === null) {
      return swung;
    }
    const at = inFrame(grip, point);
    const out = sub(at, shoulder);
    const beyond = dot(out, out) - arm * arm;
    if (beyond <= 0) {
      return at;
    }
    const ahead = dot(out, along);
    const back = ahead - Math.sqrt(Math.max(0, ahead * ahead - beyond));
    return sub(at, times(along, Math.min(HAND_SLIDE, Math.max(0, back))));
  };
  const low = supported(hold.support.lowered);
  const taken = mixedPoint(
    { lowered: low, atHip: supported(hold.support.atHip), raised: supported(hold.support.raised) },
    shares,
  );
  const other =
    lying > 0 ? mix(taken, isLong ? low : add(LYING.palm, times(out, LEANING.hips)), lying) : taken;
  // Release: its left arm throws the Explosive, lifts the tube, or sets the Explosive down, and its right hand keeps
  // its weapon.
  const release = pose.release ?? null;
  const releasing = release === null ? null : releasingOf(skeleton, release);
  // Refill: its left hand goes from its weapon to its belt and back.
  const refilling = pose.refill === undefined ? null : refillingOf(clamp01(pose.refill));
  const holding = pumps > 0 ? mix(other, pumped('left'), pumps) : other;
  const usual =
    refilling === null
      ? holding
      : mix(
          holding,
          mix(
            inFrame(grip, hold.feed),
            upper(add(skeleton.hip.left, add(REFILLING.at, [0, 0, skeleton.girth]))),
            refilling.atBelt,
          ),
          refilling.away,
        );
  const leftHand =
    releasing === null
      ? usual
      : mix(usual, releasing.floor ? releasing.at : upper(releasing.at), releasing.weight);
  // Its feet: where its gait has them, and out with a Lean. Kneeling sets the left one ahead, and brings the right one
  // back behind its knee and over onto its top, lifted as it turns so that its toe clears the floor.
  const ankle = (side: BodySide): Vec3 => {
    const stands = add(skeleton.ankle[side], going.feet[side].at);
    if (plain) {
      // Blow: it steps into it with its left foot.
      return side === 'left' && thrust > 0 ? add(stands, [0, 0, STRIKING.foot * thrust]) : stands;
    }
    const leant = add(stands, times(out, LEANING.feet));
    if (knelt === null) {
      return leant;
    }
    if (side === 'left') {
      const { aside, ahead } = LYING.foot;
      const kneels = add(leant, [0, 0, KNEELING.ahead * down]);
      return mix(kneels, add([aside, stands[1], ahead], times(out, LEANING.feet)), lying);
    }
    const at = mix(leant, add(knelt.ankle, times(out, LEANING.hips)), down);
    return [at[0], Math.max(at[1], knelt.clear), at[2]];
  };
  const upright: Reach = {
    ankle: sided((side) => local(ankle(side))),
    knee: sided((side) => {
      // A knee bends the way it is bent at rest.
      const hip = skeleton.hip[side];
      const leg = unit(sub(skeleton.ankle[side], hip));
      const knee = sub(skeleton.knee[side], hip);
      const rest = sub(knee, times(leg, dot(knee, leg)));
      if (knelt === null) {
        return rest;
      }
      // Kneeling: the knee ahead bends up, and the one behind is on the floor.
      const kneels: Vec3 =
        side === 'left'
          ? mix(unit(KNEELING.pole), unit(LYING.pole), lying)
          : sub(knelt.knee, [hip[0], going.hips - knelt.sunk, knelt.ahead + hip[2]]);
      return mix(unit(rest), unit(kneels), down);
    }),
    hand: {
      left: local(leftHand),
      right: local(inFrame(grip, hold.grip)),
    },
    elbow: sided((side) => {
      const { poles } = hold;
      const held = mixedPoint(
        { lowered: poles.lowered[side], atHip: poles.atHip[side], raised: poles.raised[side] },
        shares,
      );
      const pole = mix(pumps > 0 ? mix(held, PUMP.poles[side], pumps) : held, LYING.poles[side], lying);
      if (side === 'left' && refilling !== null) {
        return mix(pole, REFILLING.pole, refilling.atBelt);
      }
      return side === 'left' && releasing !== null ? mix(pole, releasing.pole, releasing.weight) : pole;
    }),
    loose: 0,
    pitch: sided((side) =>
      knelt !== null && side === 'right'
        ? knelt.pitch + going.feet[side].pitch * (1 - down)
        : going.feet[side].pitch,
    ),
    lean: bow,
    tilt,
    twist,
    bowed:
      (knelt === null ? 0 : knelt.bowed) +
      (refilling === null ? 0 : REFILLING.bowed * refilling.away * (1 - lying)),
  };
  const body = bodyOf(skeleton, upright);

  // A figure that stands or goes is where its feet and its hips have it, and one that runs leaves the floor between
  // two paces.
  const placed = (frame: Frame): Frame => ({ turn: frame.turn, at: add(standing, frame.at) });
  const parts = Object.fromEntries(
    Object.entries(body.parts).map(([part, frame]) => [part, placed(frame)]),
  ) as Record<BodyPart, Frame>;
  const weapon = frameOf(held);

  const result: Posed = {
    parts,
    weapon,
    muzzle: inFrame(weapon, hold.muzzle),
    chest: add(
      standing,
      plain
        ? [0, CHEST - skeleton.root[1], 0]
        : turned(body.parts.torso.turn, [0, CHEST - skeleton.root[1], 0]),
    ),
    extent: body.extent.map(([point, around]) => [add(standing, point), around] as const),
    holds: releasing === null ? null : { hand: leftHand, axis: releasing.axis, held: releasing.held },
  };
  posed.set(pose, result);
  return result;
}

/** Where a shot lands on a figure that stands: this high above the middle of its place, in centimetres. */
const CHEST = 132;

/** CSIM2, Sight: the Sight lines run between figures at the height of their shoulders, in metres. */
export const SHOULDER_HEIGHT = 143 * CENTIMETRE;

// ---------------------------------------------------------------------------------------------------------------
// In the scene

/** A point of a figure as a point of the scene: the figure stands on the middle of its place and faces its Facing. */
function scenePoint(pose: FigurePose, point: Vec3): ScenePoint {
  const at = turned(turnY(degrees(pose.facing)), point);
  return {
    x: pose.x + 0.5 + at[0] * CENTIMETRE,
    y: at[1] * CENTIMETRE,
    z: pose.y + 0.5 + at[2] * CENTIMETRE,
  };
}

/** One part of a figure as it is drawn: which mesh, and where, as the 16 numbers of a matrix, column by column. */
export interface PlacedPart {
  readonly mesh: FigureMeshKey;
  readonly matrix: readonly number[];
}

/** A turn and a place in the scene as the 16 numbers of a matrix, column by column. */
function matrixOf(turn: Mat3, at: ScenePoint): number[] {
  return [
    turn[0][0],
    turn[1][0],
    turn[2][0],
    0,
    turn[0][1],
    turn[1][1],
    turn[2][1],
    0,
    turn[0][2],
    turn[1][2],
    turn[2][2],
    0,
    at.x,
    at.y,
    at.z,
    1,
  ];
}

function placedPart(pose: FigurePose, mesh: FigureMeshKey, frame: Frame): PlacedPart {
  return {
    mesh,
    matrix: matrixOf(after(turnY(degrees(pose.facing)), frame.turn), scenePoint(pose, frame.at)),
  };
}

/**
 * CSIM2, Combatants on the Map view: the parts of a figure in its pose, each where it is drawn: the parts of its
 * body, and then its weapon.
 */
export function figureParts(pose: FigurePose): PlacedPart[] {
  const limp = pose.limp ?? null;
  if (limp !== null) {
    // Fallen: each part of its rag doll, where it is in the scene.
    const frames = framesOfLimp(pose.build, pose.shot, limp);
    const inScene = (mesh: FigureMeshKey, frame: Frame): PlacedPart => ({
      mesh,
      matrix: matrixOf(frame.turn, { x: frame.at[0], y: frame.at[1], z: frame.at[2] }),
    });
    return [
      ...BODY_PARTS.map((part) => inScene(bodyMeshKey(pose.build, part), frames[part])),
      inScene(weaponMeshKey(pose.shot), frames.weapon),
    ];
  }
  const figure = posedOf(pose);
  return [
    ...Object.entries(figure.parts).map(([part, frame]) =>
      placedPart(pose, bodyMeshKey(pose.build, part as BodyPart), frame),
    ),
    placedPart(pose, weaponMeshKey(pose.shot), figure.weapon),
  ];
}

/**
 * CSIM2, Combatants on the Map view, Fire: the muzzle of the weapon of a figure, where its shot leaves it and its aim
 * line starts.
 */
export function muzzlePoint(pose: FigurePose): ScenePoint {
  const limp = pose.limp ?? null;
  if (limp !== null) {
    const [x, y, z] = pointOf(limp.points, 'weaponMuzzle');
    return { x, y, z };
  }
  return scenePoint(pose, posedOf(pose).muzzle);
}

/**
 * CSIM2, Combatants on the Map view, Release: what a figure holds over its Release beside its weapon: the Explosive in
 * its hand until it leaves it, the tube it launches from, or the Explosive it has set on the floor of its Tile.
 */
export function heldShapes(pose: FigurePose): BlastShape[] {
  const release = pose.release ?? null;
  const { holds } = posedOf(pose);
  if (release === null || holds === null) {
    return [];
  }
  const ahead: ScenePoint = { x: Math.sin(pose.facing), y: 0, z: Math.cos(pose.facing) };
  if (holds.axis !== null) {
    const { tube } = RELEASING.launched;
    const middle = add(holds.hand, add([0, tube.over, 0], times(holds.axis, tube.ahead)));
    return [
      {
        shape: 'cylinder',
        from: scenePoint(pose, sub(middle, times(holds.axis, tube.long / 2))),
        to: scenePoint(pose, add(middle, times(holds.axis, tube.long / 2))),
        width: tube.wide * CENTIMETRE,
        colour: 'tube',
      },
    ];
  }
  if (holds.held) {
    const hand = scenePoint(pose, holds.hand);
    return explosiveShapes(release.look, { x: hand.x, y: hand.y - HELD_UNDER, z: hand.z }, ahead);
  }
  // Once it has set the Explosive down, that lies on the floor of its Tile, where it bursts.
  return release.delivery === 'set' && release.settled <= 0 && release.share < 1
    ? explosiveShapes(release.look, { x: pose.x + 0.5, y: 0, z: pose.y + 0.5 }, ahead)
    : [];
}

/** Release: the Explosive in a hand rests this far under the middle of that hand, in metres. */
const HELD_UNDER = 0.06;

/** The points of a figure that reach farthest, each with how far around it the figure reaches, in metres. */
export function figureExtent(pose: FigurePose): { readonly at: ScenePoint; readonly around: number }[] {
  const limp = pose.limp ?? null;
  if (limp !== null) {
    const { radius } = dollOf(pose.build);
    return Array.from({ length: DOLL_BODY_POINTS }, (_, index) => ({
      at: {
        x: limp.points[index * 3] ?? 0,
        y: limp.points[index * 3 + 1] ?? 0,
        z: limp.points[index * 3 + 2] ?? 0,
      },
      around: radius[index] ?? 0,
    }));
  }
  return posedOf(pose).extent.map(([point, around]) => ({
    at: scenePoint(pose, point),
    around: around * CENTIMETRE,
  }));
}

// ---------------------------------------------------------------------------------------------------------------
// Fallen: the rag doll

/**
 * CSIM2, Combatants on the Map view, Fallen: the points of the rag doll of a figure, by their place among its points:
 * the joints of its body, the middle of its head, a point of its belly and one at the toe of each boot, and the two
 * ends of its weapon, which falls from its hands as a body of its own.
 */
export const DOLL = {
  pelvis: 0,
  chest: 1,
  head: 2,
  belly: 3,
  shoulderLeft: 4,
  shoulderRight: 5,
  hipLeft: 6,
  hipRight: 7,
  elbowLeft: 8,
  elbowRight: 9,
  handLeft: 10,
  handRight: 11,
  kneeLeft: 12,
  kneeRight: 13,
  ankleLeft: 14,
  ankleRight: 15,
  toeLeft: 16,
  toeRight: 17,
  weaponBack: 18,
  weaponMuzzle: 19,
} as const;
export type DollPoint = keyof typeof DOLL;
export const DOLL_POINTS = 20;
/** The points of the body: those before the two of the weapon. */
export const DOLL_BODY_POINTS = 18;

/** The point of the belly lies this far above the middle of the pelvis, in centimetres. */
const BELLY = 32;
/** The point at the toe of a boot lies this far above its sole and behind its tip, in centimetres. */
const TOE_IN = 3;

/**
 * Fallen: the rag doll of a build as a figure that stands holds it, in metres in the frame of the figure, each point
 * with how far around it the figure reaches, and the length of each bone between two of them.
 */
export interface DollBuild {
  /** Each point, three numbers each, of a figure that stands at rest with its arms hanging. */
  readonly rest: Float64Array;
  /** How far around each point the figure reaches, in metres: no part of it comes nearer to a floor or a Piece. */
  readonly radius: Float64Array;
}

const dolls = new Map<FigureBuild, DollBuild>();

/** The middle of the toe of the boot of a side, around its ankle, in centimetres. */
function toeOf(skeleton: Skeleton, side: BodySide): Vec3 {
  const corners = skeleton.sole[side];
  const ahead = Math.max(...corners.map((corner) => corner[2]));
  const front = corners.filter((corner) => corner[2] >= ahead - 1e-6);
  const across = front.reduce((sum, corner) => sum + corner[0], 0) / Math.max(1, front.length);
  return [across, (corners[0]?.[1] ?? 0) + TOE_IN, ahead - TOE_IN];
}

export function dollOf(build: FigureBuild): DollBuild {
  let doll = dolls.get(build);
  if (doll === undefined) {
    const skeleton = skeletonOf(build);
    const rest = new Float64Array(DOLL_POINTS * 3);
    const radius = new Float64Array(DOLL_POINTS);
    const put = (point: DollPoint, at: Vec3, around: number): void => {
      const index = DOLL[point];
      rest[index * 3] = at[0] * CENTIMETRE;
      rest[index * 3 + 1] = at[1] * CENTIMETRE;
      rest[index * 3 + 2] = at[2] * CENTIMETRE;
      radius[index] = around * CENTIMETRE;
    };
    const { reach } = skeleton;
    const deep = 10 + skeleton.girth + skeleton.vest;
    put('pelvis', skeleton.root, 10 + skeleton.girth);
    put('chest', skeleton.neck, deep);
    put('head', add(skeleton.neck, SKULL), reach.head);
    put('belly', add(skeleton.root, [0, BELLY, 0]), deep);
    for (const side of SIDES) {
      const name = side === 'left' ? 'Left' : 'Right';
      const shoulder = skeleton.shoulder[side];
      const elbow = add(shoulder, [0, -skeleton.upperArm, 0]);
      put(`shoulder${name}`, shoulder, reach.shoulder);
      put(`hip${name}`, skeleton.hip[side], reach.hip * 0.9);
      put(`elbow${name}`, elbow, reach.elbow);
      put(`hand${name}`, add(elbow, [0, -skeleton.forearm, 0]), reach.hand);
      put(`knee${name}`, skeleton.knee[side], reach.knee);
      put(`ankle${name}`, skeleton.ankle[side], 5.5);
      put(`toe${name}`, add(skeleton.ankle[side], toeOf(skeleton, side)), TOE_IN);
    }
    radius[DOLL.weaponBack] = 3 * CENTIMETRE;
    radius[DOLL.weaponMuzzle] = 3 * CENTIMETRE;
    doll = { rest, radius };
    dolls.set(build, doll);
  }
  return doll;
}

/** Fallen: where the rag doll of a figure starts its fall, in metres of the scene, and how its weapon is turned then. */
export interface DollStart {
  readonly points: Float64Array;
  readonly weaponTurn: Mat3;
}

/** The ends of a weapon along its barrel, in centimetres of its frame: its back, and its muzzle. */
function weaponEnds(hold: WeaponHold): readonly [Vec3, Vec3] {
  return [[hold.muzzle[0], hold.muzzle[1], hold.muzzle[2] - 2 * hold.middle], hold.muzzle];
}

/**
 * Fallen: the rag doll of a figure as it stands in a pose, e.g. Kneeling, with a Lean, or in a Step, from which it
 * falls: each point where the figure has the joint, and the weapon where its hands hold it.
 */
export function dollStart(pose: FigurePose): DollStart {
  const figure = posedOf(pose);
  const skeleton = skeletonOf(pose.build);
  const hold = weaponHold(pose.shot, pose.build);
  const points = new Float64Array(DOLL_POINTS * 3);
  const put = (point: DollPoint, at: Vec3): void => {
    const scene = scenePoint(pose, at);
    const index = DOLL[point];
    points[index * 3] = scene.x;
    points[index * 3 + 1] = scene.y;
    points[index * 3 + 2] = scene.z;
  };
  const { parts } = figure;
  put('pelvis', parts.torso.at);
  put('chest', parts.head.at);
  put('head', inFrame(parts.head, SKULL));
  put('belly', inFrame(parts.torso, [0, BELLY, 0]));
  for (const side of SIDES) {
    const name = side === 'left' ? 'Left' : 'Right';
    const forearm = parts[`forearm${name}`];
    const foot = parts[`foot${name}`];
    put(`shoulder${name}`, parts[`upperArm${name}`].at);
    put(`hip${name}`, parts[`thigh${name}`].at);
    put(`elbow${name}`, forearm.at);
    put(`hand${name}`, inFrame(forearm, [0, -skeleton.forearm, 0]));
    put(`knee${name}`, parts[`shin${name}`].at);
    put(`ankle${name}`, foot.at);
    put(`toe${name}`, inFrame(foot, toeOf(skeleton, side)));
  }
  const [back, muzzle] = weaponEnds(hold);
  put('weaponBack', inFrame(figure.weapon, back));
  put('weaponMuzzle', inFrame(figure.weapon, muzzle));
  return { points, weaponTurn: after(turnY(degrees(pose.facing)), figure.weapon.turn) };
}

const pointOf = (points: ArrayLike<number>, point: DollPoint): Vec3 => {
  const index = DOLL[point] * 3;
  return [points[index] ?? 0, points[index + 1] ?? 0, points[index + 2] ?? 0];
};

/** The point of a rest pose of a doll in centimetres, as the skeleton gives it. */
const restOf = (doll: DollBuild, point: DollPoint): Vec3 => times(pointOf(doll.rest, point), 1 / CENTIMETRE);

/**
 * The turn that brings two directions of a part as it rests onto two of it as it is: the first exactly, and the second
 * as near as it can.
 */
function turnOfPair(restFirst: Vec3, restSecond: Vec3, first: Vec3, second: Vec3): Mat3 {
  const basis = (a: Vec3, b: Vec3): Mat3 => {
    const one = unit(a);
    let two = sub(b, times(one, dot(b, one)));
    two = lengthOf(two) < 1e-9 ? unit(cross(one, Math.abs(one[0]) < 0.9 ? X : Y)) : unit(two);
    return [one, two, cross(one, two)];
  };
  // Each basis holds its three directions as rows; the turn takes the rows of the one at rest to those of the other.
  const from = basis(restFirst, restSecond);
  const to = basis(first, second);
  const turn: number[][] = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (let row = 0; row < 3; row += 1) {
    for (let column = 0; column < 3; column += 1) {
      let sum = 0;
      for (let k = 0; k < 3; k += 1) {
        sum += (to[k]?.[row] ?? 0) * (from[k]?.[column] ?? 0);
      }
      (turn[row] as number[])[column] = sum;
    }
  }
  return turn as unknown as Mat3;
}

/** A turn by this many radians around an axis of length 1. */
function turnAround(axis: Vec3, angle: number): Mat3 {
  const [x, y, z] = axis;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const t = 1 - cos;
  return [
    [t * x * x + cos, t * x * y - sin * z, t * x * z + sin * y],
    [t * x * y + sin * z, t * y * y + cos, t * y * z - sin * x],
    [t * x * z - sin * y, t * y * z + sin * x, t * z * z + cos],
  ];
}

/** A part of a rag doll in the scene: how it is turned, and where its joint is, in metres. */
type DollFrames = Readonly<Record<BodyPart, Frame>> & { readonly weapon: Frame };

const limpFrames = new WeakMap<object, DollFrames>();

/**
 * CSIM2, Combatants on the Map view, Fallen: each part of the figure of a rag doll, in the scene: the torso as its
 * pelvis, its chest, and its shoulders have it, and each other part from its joint toward the next point, turned with
 * the part it hangs on. The weapon lies between its two points, and rolls onto its side as it falls.
 */
function framesOfLimp(build: FigureBuild, shot: ShotKind, limp: FigureLimp): DollFrames {
  const known = limpFrames.get(limp.points);
  if (known !== undefined) {
    return known;
  }
  const doll = dollOf(build);
  const skeleton = skeletonOf(build);
  const at = (point: DollPoint): Vec3 => pointOf(limp.points, point);
  const pelvis = at('pelvis');
  const torsoTurn = turnOfPair(Y, X, sub(at('chest'), pelvis), sub(at('shoulderLeft'), at('shoulderRight')));
  const onTorso = (point: Vec3): Vec3 =>
    add(pelvis, times(turned(torsoTurn, sub(point, skeleton.root)), CENTIMETRE));
  const parts: Partial<Record<BodyPart, Frame>> = {};
  parts.torso = { turn: torsoTurn, at: pelvis };
  const neck = onTorso(skeleton.neck);
  parts.head = {
    turn: after(turnFromTo(turned(torsoTurn, unit(SKULL)), unit(sub(at('head'), neck))), torsoTurn),
    at: neck,
  };
  /** A bone from its joint toward a point: turned from how it rests on the part it hangs on, and where it ends. */
  const bone = (
    from: Vec3,
    toward: Vec3,
    resting: Vec3,
    long: number,
    on: Mat3,
  ): { readonly frame: Frame; readonly end: Vec3 } => {
    const way = sub(toward, from);
    const along = lengthOf(way) < 1e-9 ? turned(on, resting) : unit(way);
    return {
      frame: { turn: after(turnFromTo(turned(on, resting), along), on), at: from },
      end: add(from, times(along, long * CENTIMETRE)),
    };
  };
  for (const side of SIDES) {
    const name = side === 'left' ? 'Left' : 'Right';
    const hip = skeleton.hip[side];
    const knee = skeleton.knee[side];
    const ankle = skeleton.ankle[side];
    const thigh = bone(
      onTorso(hip),
      at(`knee${name}`),
      unit(sub(knee, hip)),
      lengthOf(sub(knee, hip)),
      torsoTurn,
    );
    const shin = bone(
      thigh.end,
      at(`ankle${name}`),
      unit(sub(ankle, knee)),
      lengthOf(sub(ankle, knee)),
      thigh.frame.turn,
    );
    const toe = sub(restOf(doll, `toe${name}`), restOf(doll, `ankle${name}`));
    parts[`thigh${name}`] = thigh.frame;
    parts[`shin${name}`] = shin.frame;
    parts[`foot${name}`] = {
      turn: turnOfPair(
        unit(toe),
        unit(sub(ankle, knee)),
        sub(at(`toe${name}`), shin.end),
        sub(shin.end, thigh.end),
      ),
      at: shin.end,
    };
    const upper = bone(
      onTorso(skeleton.shoulder[side]),
      at(`elbow${name}`),
      DOWN,
      skeleton.upperArm,
      torsoTurn,
    );
    const lower = bone(upper.end, at(`hand${name}`), DOWN, skeleton.forearm, upper.frame.turn);
    parts[`upperArm${name}`] = upper.frame;
    parts[`forearm${name}`] = lower.frame;
  }
  // The weapon: along the line between its two points, turned as it was in the hands, and rolled onto its side.
  const hold = weaponHold(shot, build);
  const [back, muzzle] = weaponEnds(hold);
  const length = sub(muzzle, back);
  const from = turned(limp.weaponTurn, unit(length));
  const along = unit(sub(at('weaponMuzzle'), at('weaponBack')));
  let turn = after(turnFromTo(from, along), limp.weaponTurn);
  if (limp.roll > 0) {
    const up = turned(turn, Y);
    const level = cross(along, Y);
    if (lengthOf(level) > 1e-6) {
      const side = unit(level);
      let angle = Math.atan2(dot(cross(up, side), along), dot(up, side));
      angle = angle > Math.PI / 2 ? angle - Math.PI : angle < -Math.PI / 2 ? angle + Math.PI : angle;
      turn = after(turnAround(along, angle * clamp01(limp.roll)), turn);
    }
  }
  const frames = {
    ...(parts as Record<BodyPart, Frame>),
    weapon: { turn, at: sub(at('weaponBack'), times(turned(turn, back), CENTIMETRE)) },
  };
  limpFrames.set(limp.points, frames);
  return frames;
}
