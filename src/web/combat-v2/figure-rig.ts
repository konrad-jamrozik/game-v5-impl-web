/**
 * CSIM2, Combatants on the Map view: where each part of a figure is in a pose. The figure stands on its joints: its
 * hips, knees, ankles, shoulders, and elbows. A pose says what the figure does, and the rig says where its feet and
 * its hands are for it, bends each leg and each arm to reach there, and gives each part its place in the scene:
 *
 * - **Step:** its feet stride, two paces to a Step, each planted on the floor while the other swings ahead.
 * - **Weapon:** its hands hold its weapon, low while it is lowered and level at the shoulder while it is raised.
 * - **Recover:** its weapon is kicked back along itself with its muzzle up, and its arms give with it.
 * - **Fallen:** it sinks onto its left side and curls up, lets go of its weapon, and lies on the floor of its Tile.
 *
 * The rig works in centimetres in the frame of the figure, +x to its left, +y up, and +z ahead of it, as
 * `figure-parts.ts` models the parts, and gives each part to the scene in metres. Nothing here reads the page.
 */
import type { FigurePose, ScenePoint } from './combat-view.ts';
import {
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
  SIDES,
  bodyMeshKey,
  skeletonOf,
  weaponHold,
  weaponMeshKey,
  type BodyPart,
  type BodySide,
  type FigureBuild,
  type FigureMeshKey,
  type Sided,
  type Skeleton,
  type WeaponHold,
} from './figure-parts.ts';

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

/** Where the feet and the hands of a figure are, around the middle of its pelvis, and how its joints bend. */
interface Reach {
  readonly ankle: Sided<Vec3>;
  readonly knee: Sided<Vec3>;
  readonly hand: Sided<Vec3>;
  readonly elbow: Sided<Vec3>;
  /** How far each foot follows its shin, from 0, where it stays level, to 1. */
  readonly loose: number;
  /** How far the head is bowed, in degrees. */
  readonly bowed: number;
}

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

  parts.torso = { turn: IDENTITY, at: ORIGIN };
  const neck = local(skeleton.neck);
  const head = { turn: turnX(reach.bowed), at: neck };
  parts.head = head;
  extent.push(
    [inFrame(head, [0, 13.5, 0.5]), skeleton.reach.head],
    [inFrame(head, [0, skeleton.crown - CROWN, 0]), CROWN],
    [[0, -3, 0], 6],
    [[0, 41, 11 + skeleton.girth + skeleton.vest], 1],
    [[0, 41, -(10.5 + skeleton.girth)], 1],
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
    const foot = { turn: partTurn(shin, reach.loose), at: leg.end };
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

    const shoulder = local(skeleton.shoulder[side]);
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

/** CSIM2, Combatants on the Map view, Step: how the legs of a figure stride over a Step. */
export const STRIDE = {
  /** A foot that swings ahead is lifted this high, in centimetres. */
  lift: 9,
  /** A figure that walks sets its feet this share of the way from where they stand to under its hips. */
  narrow: 0.85,
  /** It walks upright: its hips sink no more than this, in centimetres, and its rear heel lifts for the rest. */
  sink: 4.5,
  /** It comes into its stride and out of it over this share of a Step. */
  ramp: 0.25,
  /** A hand that holds nothing swings this share as far as the foot of its side, the other way. */
  swing: 0.5,
} as const;

/** Where each foot is, ahead of and above where it stands at rest, and how far the hips sink for it. */
function strideOf(
  pose: FigurePose,
  skeleton: Skeleton,
): { readonly feet: Sided<Vec3>; readonly sink: number } {
  const { stride } = pose;
  if (stride === null) {
    return { feet: { left: ORIGIN, right: ORIGIN }, sink: 0 };
  }
  const share = clamp01(stride.share);
  const strength =
    (stride.fromRest ? eased(clamp01(share / STRIDE.ramp)) : 1) *
    (stride.toRest ? eased(clamp01((1 - share) / STRIDE.ramp)) : 1);
  // Two paces to a Step: each foot is planted for half of it, a quarter of its length ahead to a quarter behind.
  const far = ((stride.length * 100) / 4) * strength;
  // A figure that walks sets its feet under its hips, where one that stands has them apart.
  const apart = skeleton.ankle.left[0] - skeleton.hip.left[0];
  const foot = (side: BodySide): Vec3 => {
    const inward = (side === 'left' ? -1 : 1) * apart * STRIDE.narrow * strength;
    const phase = (share + (side === 'left' ? 0.25 : 0.75)) % 1;
    if (phase < 0.5) {
      return [inward, 0, far * (1 - 4 * phase)];
    }
    const swung = (phase - 0.5) * 2;
    return [inward, STRIDE.lift * strength * Math.sin(Math.PI * swung), -far * Math.cos(Math.PI * swung)];
  };
  // The hips sink until the foot farthest from under them is within the reach of its leg, so they rise and sink
  // with each pace.
  const feet = sided(foot);
  const hip = skeleton.hip.left;
  const knee = skeleton.knee.left;
  const ankle = skeleton.ankle.left;
  const leg = (lengthOf(sub(knee, hip)) + lengthOf(sub(ankle, knee))) * 0.997;
  const behind = Math.max(Math.abs(feet.left[2]), Math.abs(feet.right[2])) + (hip[2] - ankle[2]);
  const high = hip[1] - ankle[1];
  const aside = apart * (1 - STRIDE.narrow * strength);
  const within = Math.sqrt(Math.max(0, leg * leg - aside * aside - behind * behind));
  return { feet, sink: Math.min(STRIDE.sink, Math.max(0, high - within)) };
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

/** The weapon as a figure that stands holds it: raised this far, and kicked this far. */
function carriedBy(hold: WeaponHold, raised: number, kick: number): Carried {
  const yaw = lerp(hold.lowered.yaw, hold.raised.yaw, raised);
  const pitch = lerp(hold.lowered.pitch, hold.raised.pitch, raised) - hold.kickPitch * kick;
  const along = turned(after(turnY(yaw), turnX(pitch)), Z);
  return {
    at: sub(mix(hold.lowered.at, hold.raised.at, raised), times(along, hold.kickBack * kick)),
    yaw,
    pitch,
    roll: 0,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Fallen

/** CSIM2, Combatants on the Map view, Fallen: how a figure lies: on its left side, its legs and its arms drawn up. */
const LYING = {
  /** How far each hip and each knee is bent, in degrees: the leg underneath, and the one on top. */
  hip: { left: 120, right: 138 },
  knee: { left: 146, right: 150 },
  /** How far toward the floor each foot is from its hip. */
  drop: { left: 2, right: 12 },
  bowed: 30,
  /** The weapon lies on its side this far above the floor, this far ahead of the spine. */
  weapon: { up: 3, ahead: 26, along: 38 },
} as const;

/** Where the feet and the hands of a figure that lies are, around the middle of its pelvis. */
function lyingReach(skeleton: Skeleton): Reach {
  const local = (point: Vec3): Vec3 => sub(point, skeleton.root);
  const ankle = (side: BodySide): Vec3 => {
    const hip = local(skeleton.hip[side]);
    const thigh = lengthOf(sub(skeleton.knee[side], skeleton.hip[side]));
    const shin = lengthOf(sub(skeleton.ankle[side], skeleton.knee[side]));
    const up = (LYING.hip[side] * Math.PI) / 180;
    const back = ((LYING.hip[side] - LYING.knee[side]) * Math.PI) / 180;
    return [
      hip[0] + LYING.drop[side],
      hip[1] - thigh * Math.cos(up) - shin * Math.cos(back),
      hip[2] + thigh * Math.sin(up) + shin * Math.sin(back),
    ];
  };
  return {
    ankle: sided(ankle),
    knee: { left: [0, 0.5, 1], right: [0, 0.5, 1] },
    hand: { left: [26 + skeleton.girth, 60, 36], right: [10, 40, 36] },
    elbow: { left: [0, -1, -0.2], right: [0.3, -1, 0.2] },
    loose: 1,
    bowed: LYING.bowed,
  };
}

/** A figure that lies, before it is turned on the floor: +x along its spine toward its head, and +y up. */
const laid = (point: Vec3): Vec3 => turned(turnZ(-90), point);

interface Lying {
  readonly reach: Reach;
  /** The turn around the upright axis, in degrees, at which it takes the least room of its Tile. */
  readonly turn: number;
  /** The middle of the room it takes, as it lies before that turn. */
  readonly middle: Vec3;
}

const lyings = new Map<FigureBuild, Lying>();

/**
 * Fallen: how a figure of a build lies so that it takes the least room of its Tile: a body is longer than a Tile is
 * wide, so it lies from corner to corner, about the middle of the Tile.
 */
function lyingOf(build: FigureBuild): Lying {
  let lying = lyings.get(build);
  if (lying === undefined) {
    const skeleton = skeletonOf(build);
    const reach = lyingReach(skeleton);
    const extent = bodyOf(skeleton, reach).extent.map(([point, around]) => [laid(point), around] as const);
    let best = { room: Infinity, turn: 0, middle: ORIGIN };
    for (let turn = 0; turn < 90; turn += 1) {
      const by = turnY(turn);
      let [west, east, north, south] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const [point, around] of extent) {
        const at = turned(by, point);
        west = Math.min(west, at[0] - around);
        east = Math.max(east, at[0] + around);
        north = Math.min(north, at[2] - around);
        south = Math.max(south, at[2] + around);
      }
      const room = Math.max(east - west, south - north);
      if (room < best.room) {
        best = { room, turn, middle: turned(turnY(-turn), [(west + east) / 2, 0, (north + south) / 2]) };
      }
    }
    lying = { reach, turn: best.turn, middle: best.middle };
    lyings.set(build, lying);
  }
  return lying;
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
  const kick = clamp01(pose.kick);
  const fallen = clamp01(pose.fallen);

  // As it stands: its feet where its stride has them, and its hands on its weapon.
  const stride = strideOf(pose, skeleton);
  const standing: Vec3 = [0, skeleton.root[1] - stride.sink, 0];
  const local = (point: Vec3): Vec3 => sub(point, standing);
  const held = carriedBy(hold, raised, kick);
  const grip = frameOf(held);
  const free = mix(hold.idle.lowered, hold.idle.raised, raised);
  // A hand that holds nothing swings against the foot of its side.
  const swung = add(free, [0, 0, -STRIDE.swing * stride.feet.left[2]]);
  // The other hand holds the weapon where its arm reaches: no farther along it than that.
  const shoulder = sub(skeleton.shoulder.left, [0, stride.sink, 0]);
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
  const high = supported(hold.support.raised);
  const upright: Reach = {
    ankle: sided((side) => local(add(skeleton.ankle[side], stride.feet[side]))),
    knee: sided((side) => {
      // A knee bends the way it is bent at rest.
      const hip = skeleton.hip[side];
      const leg = unit(sub(skeleton.ankle[side], hip));
      const knee = sub(skeleton.knee[side], hip);
      return sub(knee, times(leg, dot(knee, leg)));
    }),
    hand: { left: local(mix(low, high, raised)), right: local(inFrame(grip, hold.grip)) },
    elbow: sided((side) => mix(hold.poles.lowered[side], hold.poles.raised[side], raised)),
    loose: 0,
    bowed: 0,
  };

  // Fallen: it lets go of its weapon first, curls up as it sinks, and comes to lie about the middle of its Tile.
  const lying = lyingOf(pose.build);
  const curled = eased(fallen);
  const loosed = eased(clamp01(fallen * 2));
  const reach: Reach =
    fallen <= 0
      ? upright
      : {
          ankle: sided((side) => mix(upright.ankle[side], lying.reach.ankle[side], curled)),
          knee: sided((side) => mix(unit(upright.knee[side]), lying.reach.knee[side], curled)),
          hand: sided((side) => mix(upright.hand[side], lying.reach.hand[side], loosed)),
          elbow: sided((side) => mix(unit(upright.elbow[side]), lying.reach.elbow[side], loosed)),
          loose: curled,
          bowed: LYING.bowed * curled,
        };
  // It lies at the turn nearest to its Facing of those at which it takes the least room.
  const facing = degrees(pose.facing);
  const settled = lying.turn + Math.round((facing - lying.turn) / 90) * 90 - facing;
  const turn = after(turnY(settled * fallen), turnZ(-90 * fallen));
  const rest = turned(turnY(settled), times(lying.middle, -1));
  const body = bodyOf(skeleton, reach);

  // It stays on the floor: the lowest point of it touches the floor.
  const loose: Frame = { turn, at: mix(standing, rest, fallen) };
  let lowest = Infinity;
  for (const [point, around] of body.extent) {
    lowest = Math.min(lowest, inFrame(loose, point)[1] - around);
  }
  const root: Frame = { turn, at: [loose.at[0], loose.at[1] - lowest, loose.at[2]] };
  const placed = (frame: Frame): Frame => ({
    turn: after(root.turn, frame.turn),
    at: inFrame(root, frame.at),
  });
  const parts = Object.fromEntries(
    Object.entries(body.parts).map(([part, frame]) => [part, placed(frame)]),
  ) as Record<BodyPart, Frame>;

  // Its weapon falls from its hands to the floor, ahead of its chest and along its spine.
  const dropped = eased(clamp01(fallen * 1.5));
  const onFloor: Carried = {
    at: turned(
      turnY(settled),
      sub([LYING.weapon.along - hold.middle, LYING.weapon.up, LYING.weapon.ahead], lying.middle),
    ),
    yaw: settled + 90,
    pitch: 0,
    roll: 90,
  };
  const weapon = frameOf(
    fallen <= 0
      ? held
      : {
          at: mix(held.at, [onFloor.at[0], LYING.weapon.up, onFloor.at[2]], dropped),
          yaw: lerp(held.yaw, onFloor.yaw, dropped),
          pitch: lerp(held.pitch, onFloor.pitch, dropped),
          roll: lerp(held.roll, onFloor.roll, dropped),
        },
  );

  const result: Posed = {
    parts,
    weapon,
    muzzle: inFrame(weapon, hold.muzzle),
    chest: inFrame(root, [0, CHEST - skeleton.root[1], 0]),
    extent: body.extent.map(([point, around]) => [inFrame(root, point), around] as const),
  };
  posed.set(pose, result);
  return result;
}

/** Where a shot lands on a figure that stands: this high above the middle of its place, in centimetres. */
const CHEST = 132;

/** CSIM2, Sight: the Sight lines run between figures at the height of their shoulders, in metres. */
export const SHOULDER_HEIGHT = 1.43;

// ---------------------------------------------------------------------------------------------------------------
// In the scene

const CENTIMETRE = 0.01;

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

function placedPart(pose: FigurePose, mesh: FigureMeshKey, frame: Frame): PlacedPart {
  const turn = after(turnY(degrees(pose.facing)), frame.turn);
  const at = scenePoint(pose, frame.at);
  return {
    mesh,
    matrix: [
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
    ],
  };
}

/**
 * CSIM2, Combatants on the Map view: the parts of a figure in its pose, each where it is drawn: the parts of its
 * body, and then its weapon.
 */
export function figureParts(pose: FigurePose): PlacedPart[] {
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
  return scenePoint(pose, posedOf(pose).muzzle);
}

/** CSIM2, Combatants on the Map view, Fire: where a shot at a figure is aimed and lands: the middle of its chest. */
export function chestPoint(pose: FigurePose): ScenePoint {
  return scenePoint(pose, posedOf(pose).chest);
}

/** The points of a figure that reach farthest, each with how far around it the figure reaches, in metres. */
export function figureExtent(pose: FigurePose): { readonly at: ScenePoint; readonly around: number }[] {
  return posedOf(pose).extent.map(([point, around]) => ({
    at: scenePoint(pose, point),
    around: around * CENTIMETRE,
  }));
}

/** Where the middle of one part of the body of a figure turns, e.g. the ankle of a foot, as a point of the scene. */
export function jointPoint(pose: FigurePose, part: BodyPart): ScenePoint {
  return scenePoint(pose, posedOf(pose).parts[part].at);
}
