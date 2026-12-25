/**
 * CSIM2, Combatants on the Map view: the parts a figure is made of. A figure is the figure of a person: a torso, a
 * head, and two legs and two arms of rigid parts that turn on its joints, and the weapon it holds. What it wears
 * follows from its effective armor, and the shape of its weapon from the `shot` of its Weapon.
 *
 * Each part is modelled once, as the figure stands at rest, in centimetres: +x is its left, +y is up, and +z is ahead
 * of it. `figure-rig.ts` says where each part is in a pose, and the scene in `map-scene.ts` draws them.
 */
import type { BodyBuild, WeaponCarry } from '../../engine/index.ts';
import type { ShotKind } from '../combat-replay.ts';
import {
  IDENTITY,
  ORIGIN,
  Y,
  add,
  mix,
  partBuilder,
  sub,
  turnY,
  turnZ,
  turned,
  type PartBuilder,
  type PartMesh,
  type Vec3,
} from './figure-kit.ts';

// ---------------------------------------------------------------------------------------------------------------
// Materials

/**
 * What a part of a figure is made of, which decides its colour: its clothes, its vest, and its armor are in the
 * colour of its side, and the rest is the same on both sides.
 */
export const FIGURE_MATERIALS = [
  'cloth',
  'vest',
  'armor',
  'gear',
  'skin',
  'hair',
  'visor',
  'metal',
  'furniture',
  'energy',
  'steel',
] as const;
export type FigureMaterial = (typeof FIGURE_MATERIALS)[number];

const made = (material: FigureMaterial): number => FIGURE_MATERIALS.indexOf(material);

// ---------------------------------------------------------------------------------------------------------------
// Builds

/**
 * CSIM2, Combatants on the Map view, Armor: what a figure wears, from the least effective armor to the most: plain
 * clothes and a bare head; a vest and a helmet; plates on its limbs; and a closed helmet. The rules make a body of each,
 * so they are the builds of the bodies.
 */
export type FigureBuild = BodyBuild;

/** How one build differs from another: how much thicker its limbs are for what covers them, and what it wears. */
interface Look {
  readonly leg: number;
  readonly torso: number;
  readonly arm: number;
  readonly boot: number;
  readonly shinGuard: boolean;
  readonly thighPlates: boolean;
  readonly cargo: boolean;
  readonly kneePad: Vec3 | null;
  /** The pouches on the belt, by how far to the left each is. */
  readonly pouches: readonly number[];
  /** The vest: from this height to that, this thick. */
  readonly vest: readonly [number, number, number] | null;
  /** The plate on the chest: rows of height and reach to the side. */
  readonly plate: readonly (readonly [number, number])[];
  readonly collar: readonly [number, number] | null;
  readonly helmet: 'none' | 'open' | 'full';
  readonly goggles: boolean;
  readonly pauldron: Vec3 | null;
  /** Short sleeves, which leave the arms bare. */
  readonly sleeve: boolean;
  readonly armGuards: boolean;
  readonly gloves: boolean;
}

const LOOKS: Readonly<Record<FigureBuild, Look>> = {
  uniform: {
    leg: 1.3,
    torso: 0,
    arm: 0,
    boot: 0,
    shinGuard: false,
    thighPlates: false,
    cargo: true,
    kneePad: null,
    pouches: [-13, 13],
    vest: null,
    plate: [],
    collar: [6.6, 7],
    helmet: 'none',
    goggles: false,
    pauldron: null,
    sleeve: false,
    armGuards: false,
    gloves: false,
  },
  vest: {
    leg: 1.3,
    torso: 0,
    arm: 0,
    boot: 0,
    shinGuard: false,
    thighPlates: false,
    cargo: true,
    kneePad: [5.2, 6.5, 2.6],
    pouches: [],
    vest: [116, 151, 1.6],
    plate: [
      [123, 11.5],
      [136, 13],
      [146, 12.5],
    ],
    collar: null,
    helmet: 'open',
    goggles: false,
    pauldron: null,
    sleeve: true,
    armGuards: false,
    gloves: false,
  },
  plates: {
    leg: 0.6,
    torso: 0.8,
    arm: 0.6,
    boot: 0,
    shinGuard: true,
    thighPlates: true,
    cargo: false,
    kneePad: [5.4, 6.8, 2.8],
    pouches: [-13, -4.5, 4.5, 13],
    vest: [120, 151, 1.5],
    plate: [
      [128, 9],
      [139, 13.5],
      [148, 12.5],
    ],
    collar: [7.2, 7.6],
    helmet: 'open',
    goggles: true,
    pauldron: [9, 6.5, 10],
    sleeve: false,
    armGuards: true,
    gloves: true,
  },
  full: {
    leg: 2.2,
    torso: 3,
    arm: 1.8,
    boot: 1,
    shinGuard: true,
    thighPlates: true,
    cargo: false,
    kneePad: [6.5, 8, 3.2],
    pouches: [-14, -5, 5, 14],
    vest: [113, 152, 2.2],
    plate: [
      [127, 10],
      [139, 15.5],
      [149, 14],
    ],
    collar: [9.5, 10],
    helmet: 'full',
    goggles: false,
    pauldron: [12, 8, 13],
    sleeve: false,
    armGuards: true,
    gloves: true,
  },
};

// ---------------------------------------------------------------------------------------------------------------
// The skeleton

export const SIDES = ['left', 'right'] as const;
export type BodySide = (typeof SIDES)[number];
export type Sided<Value> = Readonly<Record<BodySide, Value>>;

/** +1 for what is on the left of a figure, and -1 for what is on its right. */
export const signOf = (side: BodySide): number => (side === 'left' ? 1 : -1);

/** The length of an upper arm, and of a forearm to the middle of its hand. */
const UPPER_ARM = 32;
const WRIST = 27;
const FOREARM = 30.5;

/** How high above the floor an ankle is. */
const ANKLE = 9;
/**
 * A boot: its toe points this many degrees outward; its sole is this wide, this long, and this thick, with its middle
 * this far ahead of the ankle; and the sole of a heavier boot is this much larger for each centimetre the boot is.
 */
const BOOT = { yaw: 10, width: 11.4, length: 30.5, thick: 4.2, middle: 6.75, widens: 1.2 } as const;

/**
 * The joints of a figure that stands at rest, on which its parts turn, and what the rig needs of its build to keep it
 * on the floor and its weapon clear of it.
 */
export interface Skeleton {
  /** The middle of the pelvis: the torso turns on it, and the whole figure with it. */
  readonly root: Vec3;
  /** The foot of the neck: the head turns on it. */
  readonly neck: Vec3;
  readonly hip: Sided<Vec3>;
  readonly knee: Sided<Vec3>;
  readonly ankle: Sided<Vec3>;
  readonly shoulder: Sided<Vec3>;
  readonly upperArm: number;
  readonly forearm: number;
  /** How much thicker than a bare one its torso is, and how thick its vest. */
  readonly girth: number;
  readonly vest: number;
  /**
   * The sole of each boot, around its ankle: its four corners, which are the lowest points of a foot however it is
   * turned.
   */
  readonly sole: Sided<readonly Vec3[]>;
  /** How far above the foot of the neck the head ends, with what is worn on it. */
  readonly crown: number;
  /** How far from its joint the surface of each is, at most. */
  readonly reach: {
    readonly head: number;
    readonly shoulder: number;
    readonly hip: number;
    readonly knee: number;
    readonly elbow: number;
    readonly hand: number;
  };
}

const skeletons = new Map<FigureBuild, Skeleton>();

export function skeletonOf(build: FigureBuild): Skeleton {
  let skeleton = skeletons.get(build);
  if (skeleton === undefined) {
    const look = LOOKS[build];
    const sided = <Value>(at: (sign: number) => Value): Sided<Value> => ({ left: at(1), right: at(-1) });
    const wide = look.boot * BOOT.widens;
    skeleton = {
      root: [0, 91, 0],
      neck: [0, 156, 0],
      hip: sided((s) => [s * (10.5 + look.leg * 0.4), 91, 0]),
      knee: sided((s) => [s * (15.5 + look.leg * 0.6), 51, 2]),
      ankle: sided((s) => [s * (18.5 + look.leg * 0.8), ANKLE, -2.5]),
      shoulder: sided((s) => [s * (22.5 + look.torso), 143, 0]),
      upperArm: UPPER_ARM,
      forearm: FOREARM,
      girth: look.torso,
      vest: look.vest === null ? 0 : look.vest[2],
      sole: sided((s) =>
        [-1, 1].flatMap((across) =>
          [-1, 1].map((along) =>
            add(
              turned(turnY(s * BOOT.yaw), [
                (across * (BOOT.width + wide)) / 2,
                0,
                BOOT.middle + (along * (BOOT.length + wide)) / 2,
              ]),
              [0, -ANKLE, 0],
            ),
          ),
        ),
      ),
      crown: look.helmet === 'full' ? 27 : look.helmet === 'open' ? 29 : 25.5,
      reach: {
        head: look.helmet === 'full' ? 13.5 : look.helmet === 'open' ? 12 : 10.2,
        shoulder: look.pauldron === null ? 7 + look.arm : look.pauldron[0] + 2.5,
        hip: 9.6 + look.leg,
        knee: 6.6 + look.leg + (look.kneePad === null ? 0 : 2),
        elbow: 5.2 + look.arm + (look.armGuards ? 0.5 : 0),
        hand: 4.6,
      },
    };
    skeletons.set(build, skeleton);
  }
  return skeleton;
}

// ---------------------------------------------------------------------------------------------------------------
// The body

export const BODY_PARTS = [
  'torso',
  'head',
  'thighLeft',
  'thighRight',
  'shinLeft',
  'shinRight',
  'footLeft',
  'footRight',
  'upperArmLeft',
  'upperArmRight',
  'forearmLeft',
  'forearmRight',
] as const;
export type BodyPart = (typeof BODY_PARTS)[number];

const named = <Limb extends string>(limb: Limb, side: BodySide): `${Limb}${'Left' | 'Right'}` =>
  `${limb}${side === 'left' ? 'Left' : 'Right'}`;

type Pair = readonly [number, number];
const grow = (reach: Pair, by: number): Pair => [reach[0] + by, reach[1] + by];

const TORSO_EXP = 2.6;
/** The torso of a bare figure: rows of height, reach to the side, reach ahead, and how far ahead its middle is. */
const TORSO: readonly (readonly [number, number, number, number])[] = [
  [82, 4, 4, 0],
  [85, 11, 8, 0],
  [90, 15.5, 10, 0],
  [97, 17, 10.5, 0],
  [105, 15.5, 9.8, 0.3],
  [112, 15, 9.6, 0.5],
  [122, 16.5, 10.5, 0.8],
  [132, 19, 11.6, 1],
  [141, 20.5, 11.6, 0.6],
  [147, 19.5, 10.4, 0],
  [151, 14, 8.5, 0],
  [154, 8, 7, 0],
];

function bodyOf(build: FigureBuild): Record<BodyPart, PartMesh> {
  const look = LOOKS[build];
  const skeleton = skeletonOf(build);
  const { leg: lg, torso: tg, arm: ag, boot: bg } = look;
  const parts: Partial<Record<BodyPart, PartMesh>> = {};

  // Legs and boots.
  for (const side of SIDES) {
    const s = signOf(side);
    const A = skeleton.ankle[side];
    const K = skeleton.knee[side];
    const H = skeleton.hip[side];
    // Trousers bloused over the top of the boot.
    const bloused = look.cargo ? 0.9 : 0;

    const thigh = partBuilder();
    thigh.material(made('cloth'));
    thigh.tube([
      { p: K, r: grow([6, 6.4], lg) },
      { p: mix(K, H, 0.5), r: grow([7.6, 8.2], lg) },
      { p: H, r: grow([9, 9.6], lg) },
      { p: add(H, [-s, 6, 0]), r: grow([8.5, 9], lg) },
    ]);
    // The knee, which fills the joint however far it is bent.
    thigh.ellipsoid(K, [6.2 + lg, 6.6 + lg, 6.6 + lg]);
    if (look.thighPlates) {
      thigh.material(made('armor'));
      thigh.tube(
        [
          { p: add(mix(K, H, 0.25), [0, 0, 7.4 + lg]), r: [5, 1.3] },
          { p: add(mix(K, H, 0.75), [0, 0, 8.8 + lg]), r: [6.2, 1.3] },
        ],
        { exp: 4 },
      );
      thigh.tube(
        [
          { p: add(mix(K, H, 0.25), [s * (7 + lg), 0, 0]), r: [1.3, 5] },
          { p: add(mix(K, H, 0.75), [s * (8.4 + lg), 0, 0]), r: [1.3, 6] },
        ],
        { exp: 4 },
      );
    }
    if (look.cargo) {
      thigh.material(made('cloth'));
      thigh.tube(
        [
          { p: add(mix(K, H, 0.42), [s * (7.4 + lg), 0, 0.5]), r: [1.9, 5.5] },
          { p: add(mix(K, H, 0.8), [s * (8.8 + lg), 0, 0.5]), r: [1.9, 5.5] },
        ],
        { exp: 5 },
      );
    }
    parts[named('thigh', side)] = thigh.build(H);

    // The boot has its own frame: its origin on the floor under the ankle, and +z toward the toe, which points
    // slightly outward.
    const yaw = s * BOOT.yaw;
    const floor: Vec3 = [A[0], 0, A[2]];
    const inBoot = (point: Vec3): Vec3 => turned(turnY(-yaw), sub(point, floor));

    const shin = partBuilder();
    shin.material(made('cloth'));
    shin.tube([
      // The leg starts inside the shaft of the boot.
      { p: add(mix(A, K, 0.36), [0, 0, -0.5]), r: [4.6, 5] },
      { p: add(mix(A, K, 0.47), [0, 0, -0.7]), r: grow([5.5, 6.1], lg + bloused) },
      { p: add(mix(A, K, 0.57), [0, 0, -0.9]), r: grow([5.9, 6.5], lg + bloused * 0.3) },
      { p: add(mix(A, K, 0.7), [0, 0, -1.2]), r: grow([6.2, 6.8], lg) },
      { p: K, r: grow([6, 6.4], lg) },
    ]);
    shin.material(made('gear'));
    shin.frame(turnY(yaw), floor);
    shin.tube([
      { p: [0, 6.5, -0.6], r: grow([4.8, 5.8], bg) },
      { p: add(inBoot(mix(A, K, 0.12)), [0, 0, -0.3]), r: grow([4.7, 5.5], bg) },
      { p: add(inBoot(mix(A, K, 0.3)), [0, 0, -0.5]), r: grow([5.2, 5.9], bg) },
      { p: add(inBoot(mix(A, K, 0.45)), [0, 0, -0.7]), r: grow([5.7, 6.3], bg) },
    ]);
    shin.frame(IDENTITY, ORIGIN);
    shin.material(made('armor'));
    if (look.kneePad !== null) {
      shin.ellipsoid(add(K, [0, 1, 6.2 + lg]), look.kneePad);
    }
    if (look.shinGuard) {
      shin.tube([
        { p: add(mix(A, K, 0.47), [0, 0, -0.7]), r: grow([5.7, 6.3], lg + 1.5) },
        { p: add(mix(A, K, 0.7), [0, 0, -1.2]), r: grow([6.2, 6.8], lg + 1.5) },
        { p: add(mix(A, K, 0.9), [0, 0, -0.4]), r: grow([6.1, 6.6], lg + 1.5) },
      ]);
    }
    parts[named('shin', side)] = shin.build(K);

    const foot = partBuilder();
    foot.material(made('gear'));
    foot.frame(turnY(yaw), floor);
    const wide = bg * BOOT.widens;
    // The sole, from the heel to the toe.
    foot.pad([0, BOOT.thick / 2, BOOT.middle], [BOOT.width + wide, BOOT.thick, BOOT.length + wide], {
      exp: 3,
    });
    // The upper: rows of how far ahead, how high, half its width, and half its height.
    const upper: readonly (readonly [number, number, number, number])[] = [
      [-8.1, 8, 3.6, 4],
      [-5.5, 9, 4.7, 5],
      [0, 9.6, 5, 5.6],
      [6, 8.6, 5.2, 4.6],
      [12, 7.7, 5.3, 3.7],
      [17.5, 7.2, 5.1, 3.2],
      [20.5, 6.6, 4.1, 2.6],
      [21.8, 6, 2.3, 1.6],
    ];
    foot.tube(
      upper.map((row) => ({
        p: [0, row[1] + bg * 0.6, row[0]] as const,
        r: grow([row[2], row[3]], bg * 0.6),
      })),
      { hint: Y, exp: 2.4 },
    );
    // The ankle, which fills the joint.
    foot.ellipsoid([0, 9.5, -0.4], [5 + bg, 5.4 + bg, 6 + bg]);
    parts[named('foot', side)] = foot.build(A);
  }

  // The torso, which grows by what it wears.
  const torso = TORSO.map((row, index): readonly [number, number, number, number] =>
    index === 0 || index === TORSO.length - 1 ? row : [row[0], row[1] + tg, row[2] + tg, row[3]],
  );
  const torsoAt = (y: number): readonly [number, number, number, number] => {
    let index = 0;
    while (index < torso.length - 2 && (torso[index + 1]?.[0] ?? Infinity) < y) {
      index += 1;
    }
    const a = torso[index] ?? [y, 0, 0, 0];
    const b = torso[index + 1] ?? a;
    const share = b[0] === a[0] ? 0 : (y - a[0]) / (b[0] - a[0]);
    return [y, a[1] + (b[1] - a[1]) * share, a[2] + (b[2] - a[2]) * share, a[3] + (b[3] - a[3]) * share];
  };
  /** How far ahead the front of the torso is at a height, this far to the side. */
  const front = (y: number, x: number): number => {
    const row = torsoAt(y);
    return row[2] * Math.max(0, 1 - (Math.abs(x) / row[1]) ** TORSO_EXP) ** (1 / TORSO_EXP) + row[3];
  };
  const trunk = partBuilder();
  /** A layer worn around the torso between two heights. */
  const shell = (from: number, to: number, extra: number): void => {
    const heights = [from, ...torso.map((row) => row[0]).filter((y) => y > from + 0.5 && y < to - 0.5), to];
    trunk.column(
      heights.map((y) => {
        const row = torsoAt(y);
        return [y, row[1] + extra, row[2] + extra, row[3]] as const;
      }),
      { n: 16, exp: TORSO_EXP },
    );
  };
  trunk.material(made('cloth'));
  trunk.column(torso, { n: 16, exp: TORSO_EXP });
  trunk.material(made('gear'));
  shell(103, 108.5, 1.3);
  for (const x of look.pouches) {
    trunk.pad([x, 104.5, front(104.5, x) + 2.5], [6.5, 8, 4]);
  }
  if (look.vest !== null) {
    const [from, to, thick] = look.vest;
    trunk.material(made('vest'));
    shell(from, to, thick);
    trunk.material(made('armor'));
    trunk.column(
      look.plate.map((row) => [row[0], row[1], 1.6, front(row[0], 0) + thick + 0.6] as const),
      { exp: 4 },
    );
  }
  trunk.material(made('skin'));
  trunk.tube([
    { p: [0, 150, 0], r: [5.6, 6] },
    { p: [0, 160, 0.6], r: [5.2, 5.8] },
  ]);
  if (look.collar !== null) {
    trunk.material(made(look.vest === null ? 'cloth' : 'vest'));
    trunk.tube([
      { p: [0, 151.5, 0], r: look.collar },
      { p: [0, 158, 0.3], r: grow(look.collar, -0.6) },
    ]);
  }
  for (const side of SIDES) {
    const s = signOf(side);
    const S = skeleton.shoulder[side];
    trunk.material(made('cloth'));
    trunk.ellipsoid(add(S, [-s, 0.5, 0]), [6.5 + ag, 6.8 + ag, 7 + ag]);
    if (look.pauldron !== null) {
      trunk.material(made('armor'));
      trunk.ellipsoid(add(S, [s * (1.5 + tg * 0.5), 0, 0]), look.pauldron, {
        from: -0.1,
        turn: turnZ(-s * 24),
      });
    }
  }
  parts.torso = trunk.build(skeleton.root);

  // The head, and what is worn on it.
  const head = partBuilder();
  if (look.helmet === 'full') {
    head.material(made('armor'));
    head.ellipsoid([0, 169.5, 0.5], [11, 13.5, 13], { from: -0.8 });
    head.material(made('visor'));
    head.pad([0, 171, 11.6], [16, 4.5, 4], { exp: 4 });
    head.material(made('gear'));
    head.pad([0, 163.5, 10.3], [9, 7, 5], { exp: 3 });
    for (const s of [-1, 1]) {
      head.pad([s * 10.6, 170, -1], [3, 8, 8], { exp: 3 });
    }
  } else {
    head.material(made('skin'));
    head.column([
      [158, 2.5, 3, 3.5],
      [160, 5.2, 6.2, 2.2],
      [163.5, 6.8, 8.2, 1.2],
      [168, 7.5, 9.2, 0.6],
      [173, 7.6, 9.4, 0],
      [177, 6.6, 8.4, 0],
      [179.5, 4.2, 5.5, 0],
      [180.5, 1, 1.5, 0],
    ]);
    if (look.helmet === 'open') {
      head.material(made('armor'));
      head.ellipsoid([0, 173.5, -0.3], [10, 11.5, 12], { from: -0.12 });
      head.material(made('gear'));
      for (const s of [-1, 1]) {
        head.ellipsoid([s * 9, 168.5, -0.5], [2.4, 5, 4.5]);
      }
      if (look.goggles) {
        head.material(made('visor'));
        head.pad([0, 170.8, 9.6], [14.5, 4.6, 3.6], { exp: 4 });
      }
    } else {
      head.material(made('hair'));
      head.ellipsoid([0, 173.4, -1.4], [8.3, 8, 10.4], { from: -0.1 });
    }
  }
  parts.head = head.build(skeleton.neck);

  // The arms: each hangs straight down from its joint, and the rig turns it to where it reaches.
  const sleeve = made(look.sleeve ? 'skin' : 'cloth');
  const elbow: Vec3 = [0, -UPPER_ARM, 0];
  const upperArm = partBuilder();
  upperArm.material(sleeve);
  upperArm.tube([
    { p: [0, 2, 0], r: grow([5.6, 6.2], ag) },
    { p: [0, -UPPER_ARM * 0.45, 0], r: grow([5.3, 5.8], ag) },
    { p: elbow, r: grow([4.4, 4.6], ag) },
  ]);
  upperArm.ellipsoid(elbow, [4.7 + ag, 4.7 + ag, 4.7 + ag]);
  if (look.sleeve) {
    upperArm.material(made('cloth'));
    upperArm.tube([
      { p: [0, 2, 0], r: [6.9, 7.5] },
      { p: [0, -UPPER_ARM * 0.5, 0], r: [6.5, 7] },
    ]);
  }
  if (look.armGuards) {
    upperArm.material(made('armor'));
    upperArm.tube([
      { p: [0, -UPPER_ARM * 0.38, 0], r: grow([5.4, 5.9], ag + 1.3) },
      { p: [0, -UPPER_ARM * 0.8, 0], r: grow([4.8, 5.1], ag + 1.3) },
    ]);
    upperArm.ellipsoid(elbow, [5.2 + ag, 5.2 + ag, 5.2 + ag]);
  }
  const forearm = partBuilder();
  forearm.material(sleeve);
  forearm.tube([
    { p: ORIGIN, r: grow([4.4, 4.6], ag) },
    { p: [0, -WRIST * 0.3, 0], r: grow([4.6, 4.8], ag) },
    { p: [0, -WRIST, 0], r: grow([3.1, 3.3], ag * 0.6) },
  ]);
  if (look.armGuards) {
    forearm.material(made('armor'));
    forearm.tube([
      { p: [0, -WRIST * 0.2, 0], r: grow([4.6, 4.8], ag + 1.3) },
      { p: [0, -WRIST * 0.8, 0], r: grow([3.6, 3.8], ag + 1.3) },
    ]);
  }
  forearm.material(made(look.gloves ? 'gear' : 'skin'));
  forearm.ellipsoid([0, -FOREARM, 0], [3.8, 4.8, 4.4]);
  for (const side of SIDES) {
    parts[named('upperArm', side)] = upperArm.build(ORIGIN);
    parts[named('forearm', side)] = forearm.build(ORIGIN);
  }

  return parts as Record<BodyPart, PartMesh>;
}

// ---------------------------------------------------------------------------------------------------------------
// The weapons

/** How a weapon is held one way: where its frame is in a figure, its turn to the left, and its pitch down, in degrees. */
export interface Carry {
  readonly at: Vec3;
  readonly yaw: number;
  readonly pitch: number;
}

/** One value for each height at which a weapon is held: lowered, at the hip, and raised. */
export type ByCarry<Value> = Readonly<Record<WeaponCarry, Value>>;

/**
 * CSIM2, Combatants on the Map view, Weapon: a weapon and how a figure holds it. The frame of a weapon has +z along
 * its barrel, +y up, and +x to the left of whoever aims it.
 */
export interface WeaponHold {
  /** Where the hand that fires it holds it. */
  readonly grip: Vec3;
  /** Where the other hand holds it at each height of the weapon; null where that hand is free. */
  readonly support: ByCarry<Vec3 | null>;
  /** Where the other hand is while it does not hold the weapon, in the figure: at its side, or up ahead of it. */
  readonly idle: ByCarry<Vec3>;
  /** Which way each elbow bends. */
  readonly poles: ByCarry<Sided<Vec3>>;
  /** Where its shot leaves it. */
  readonly muzzle: Vec3;
  /** Refill: where the other hand is while it takes the Magazine out or puts it in. */
  readonly feed: Vec3;
  /** How far ahead of its frame its middle is. */
  readonly middle: number;
  /** Where it is while it is lowered, at the hip, and raised. */
  readonly carried: ByCarry<Carry>;
  /** At the hip: how far the upper body is twisted to the left on the pelvis, in degrees. */
  readonly twist: number;
  /**
   * Sprint step: how a figure that runs with its arms pumping holds it, in the hand that fires it alone: its turn to
   * the left and its pitch down, in degrees, and how many degrees farther down it pitches while that hand is ahead.
   */
  readonly trail: { readonly yaw: number; readonly pitch: number; readonly swing: number };
  /** Recover: at the Fire it is this far back along itself, with its muzzle this many degrees up. */
  readonly kickBack: number;
  readonly kickPitch: number;
}

/** A weapon as it is modelled: its shapes, and what the rig needs to hold it. */
interface WeaponModel {
  readonly model: (part: PartBuilder) => void;
  readonly grip: Vec3;
  readonly support: { readonly lowered: Vec3 | null; readonly raised: Vec3 | null };
  readonly muzzle: Vec3;
  /** How a figure carries it: a long one in both hands, a short one in one hand, and a blade. */
  readonly carry: 'long' | 'short' | 'blade';
  /** A long one: how far behind its frame its butt is, which lies against the shoulder while it is raised. */
  readonly butt: number;
}

/** A round length of a weapon along its barrel, this high above its frame. */
const round = (part: PartBuilder, from: number, to: number, reach: number, up: number): void => {
  part.tube(
    [
      { p: [0, up, from], r: [reach, reach] },
      { p: [0, up, to], r: [reach, reach] },
    ],
    { hint: Y, n: 8 },
  );
};
/** A length of a weapon with rounded corners along its barrel: this wide and this high, around this height. */
const body = (part: PartBuilder, from: number, to: number, wide: number, high: number, up: number): void => {
  part.tube(
    [
      { p: [0, up, from], r: [wide / 2, high / 2] },
      { p: [0, up, to], r: [wide / 2, high / 2] },
    ],
    { hint: Y, exp: 5 },
  );
};
/** The grip of a gun, raked back. */
const gripOf = (part: PartBuilder, at: Vec3, size: Vec3): void => {
  part.material(made('furniture'));
  part.box(at, size, [-14, 0, 0]);
};
/** A sight with lenses, on its mount. */
const scope = (part: PartBuilder, from: number, to: number, up: number): void => {
  part.material(made('furniture'));
  part.box([0, up - 3.4, (from + to) / 2], [2.4, 2.4, (to - from) * 0.4]);
  const rows: readonly Pair[] = [
    [from, 2.5],
    [from + 4, 2.5],
    [from + 5, 1.8],
    [to - 7, 1.8],
    [to - 6, 2.9],
    [to, 2.9],
  ];
  part.tube(
    rows.map((row) => ({ p: [0, up, row[0]] as const, r: [row[1], row[1]] as const })),
    { hint: Y, n: 8 },
  );
};

const LONG_GRIP: Vec3 = [0, -6.5, -9];
/** Refill: a long weapon is fed from under its middle, ahead of its grip, and a short one through its grip. */
const FEED: Readonly<Record<'long' | 'short', Vec3>> = { long: [0, -12, 3], short: [0, -11, -2] };

const WEAPONS: Readonly<Record<ShotKind, WeaponModel>> = {
  blade: {
    carry: 'blade',
    butt: 0,
    grip: ORIGIN,
    support: { lowered: null, raised: null },
    muzzle: [0, 0.6, 31],
    model(part) {
      part.material(made('furniture'));
      part.tube(
        [
          { p: [0, 0, -6.5], r: [1.5, 1.9] },
          { p: [0, 0, 6], r: [1.5, 1.9] },
        ],
        { hint: Y, n: 8 },
      );
      part.material(made('metal'));
      part.box([0, 0, 6.8], [1.8, 7, 1.4]);
      part.material(made('steel'));
      part.tube(
        [
          { p: [0, 0, 7.5], r: [0.45, 2.5] },
          { p: [0, 0.3, 24], r: [0.45, 2.6] },
          { p: [0, 1.4, 31], r: [0.2, 0.5] },
        ],
        { hint: Y, n: 4, exp: Infinity, phase: Math.PI / 4, flat: true },
      );
    },
  },
  light_pistol: {
    carry: 'short',
    butt: 0,
    grip: [0, -3.6, -1.4],
    support: { lowered: null, raised: [2.4, -4.6, -0.6] },
    muzzle: [0, 2.2, 13.5],
    model(part) {
      part.material(made('metal'));
      part.box([0, 2.2, 5], [2.8, 3.4, 17]);
      part.material(made('furniture'));
      part.box([0, 0, 3], [2.6, 1.6, 11]);
      gripOf(part, [0, -4.6, -1.6], [2.8, 9, 4.4]);
    },
  },
  heavy_pistol: {
    carry: 'short',
    butt: 0,
    grip: [0, -3.8, -1.4],
    support: { lowered: null, raised: [2.6, -4.8, -0.6] },
    muzzle: [0, 2.6, 21.5],
    model(part) {
      part.material(made('metal'));
      part.box([0, 2.6, 7], [3.4, 4.2, 22]);
      part.material(made('furniture'));
      part.box([0, 2.6, 19.5], [3.9, 4.9, 4]);
      part.box([0, -0.2, 4], [3, 1.8, 13]);
      gripOf(part, [0, -5, -1.6], [3.2, 10, 5]);
    },
  },
  laser_pistol: {
    carry: 'short',
    butt: 0,
    grip: [0, -3.6, -1.4],
    support: { lowered: null, raised: [2.4, -4.6, -0.6] },
    muzzle: [0, 2, 16.5],
    model(part) {
      part.material(made('metal'));
      body(part, -4.5, 12, 3.8, 4.8, 2);
      round(part, 12, 15, 1.7, 2);
      part.material(made('energy'));
      part.box([0, -1, 7], [2.6, 2.4, 7]);
      round(part, 12.6, 14, 2.7, 2);
      round(part, 15, 16.5, 1.4, 2);
      gripOf(part, [0, -4.6, -1.6], [2.8, 9, 4.4]);
    },
  },
  rifle: {
    carry: 'long',
    butt: 30.2,
    grip: LONG_GRIP,
    support: { lowered: [0, -2.4, 17], raised: [0, -2.4, 12] },
    muzzle: [0, 1.8, 46.5],
    model(part) {
      part.material(made('furniture'));
      part.box([0, -1, -21], [4, 7, 14]);
      part.box([0, -1.5, -29], [4.6, 10, 2.4]);
      part.box([0, 1.8, 17.5], [5, 5.6, 24]);
      part.box([0, -9.5, 3], [3.2, 13, 5.6], [8, 0, 0]);
      part.box([0, 6, -3], [3, 1.6, 8]);
      part.box([0, 8.4, -3], [3.4, 3.6, 4.6]);
      part.material(made('metal'));
      part.box([0, 1, -4.5], [4.8, 8, 20]);
      round(part, 29.5, 42, 1.1, 1.8);
      round(part, 41, 46.5, 1.7, 1.8);
      gripOf(part, [0, -6.5, -9.5], [3, 8, 3.6]);
    },
  },
  sighted_rifle: {
    carry: 'long',
    butt: 32.2,
    grip: LONG_GRIP,
    support: { lowered: [0, -2.6, 18], raised: [0, -2.6, 13] },
    muzzle: [0, 1.5, 50],
    model(part) {
      part.material(made('furniture'));
      part.box([0, -1.5, -22], [4, 8, 16]);
      part.box([0, 3.3, -21], [3.4, 2, 11]);
      part.box([0, -2, -31], [4.6, 11, 2.4]);
      part.box([0, 1.5, 18], [4.6, 5, 26]);
      part.box([0, -7.5, 2], [3.2, 9, 6.5]);
      part.material(made('metal'));
      part.box([0, 1, -4.5], [4.8, 8, 20]);
      round(part, 31, 46, 1.2, 1.5);
      round(part, 44.5, 50, 1.9, 1.5);
      scope(part, -15, 13, 10.6);
      gripOf(part, [0, -6.5, -9.5], [3, 8, 3.6]);
    },
  },
  machine_gun: {
    carry: 'long',
    butt: 30.2,
    grip: LONG_GRIP,
    support: { lowered: [0, -3.4, 20], raised: [0, -3.4, 16] },
    muzzle: [0, 1.5, 51],
    model(part) {
      part.material(made('furniture'));
      part.box([0, -1, -21], [4.4, 8, 14]);
      part.box([0, -1.5, -29], [5, 11, 2.4]);
      // The box of its belt, on its left.
      part.box([3.6, -7, 3], [8, 9, 11]);
      part.box([0, 8.2, 1], [1.8, 2, 13]);
      part.material(made('metal'));
      part.box([0, 1.5, -3], [6, 10, 24]);
      round(part, 9, 35, 2.7, 1.5);
      round(part, 35, 47, 1.4, 1.5);
      round(part, 46, 51, 2.1, 1.5);
      // Its two legs, folded under its barrel.
      for (const s of [-1, 1]) {
        part.box([s * 1.7, -2.4, 26], [1, 1, 16]);
      }
      gripOf(part, [0, -6.5, -9.5], [3.2, 8, 3.8]);
    },
  },
  submachine_gun: {
    carry: 'long',
    butt: 23.2,
    grip: LONG_GRIP,
    support: { lowered: [0, -3.4, 12], raised: [0, -3.4, 10] },
    muzzle: [0, 1.6, 27],
    model(part) {
      part.material(made('metal'));
      // Its short body, and its short barrel in a shroud.
      part.box([0, 1.2, -1.5], [4.4, 7, 21]);
      round(part, 9, 22, 2.3, 1.6);
      round(part, 22, 27, 1.1, 1.6);
      // Its stock of two rods, with a plate that lies against the shoulder.
      for (const up of [3.4, -1.4]) {
        part.box([0, up, -17], [1.2, 1.2, 11]);
      }
      part.box([0, 0.4, -22.4], [3.4, 8.6, 1.6]);
      part.material(made('furniture'));
      // The long magazine it is fed from, straight down ahead of its grip, and its sight.
      part.box([0, -9.5, 4.5], [2.6, 15, 4.2]);
      part.box([0, 5.6, -2], [1.6, 1.6, 9]);
      gripOf(part, [0, -6.5, -9.5], [3, 8, 3.6]);
    },
  },
  shotgun: {
    carry: 'long',
    butt: 30.2,
    grip: LONG_GRIP,
    support: { lowered: [0, -4.4, 21], raised: [0, -4.4, 17] },
    muzzle: [0, 2.4, 50],
    model(part) {
      part.material(made('furniture'));
      // Its stock, and the fore-end that is pumped, around the tube under its barrel.
      part.box([0, -1.5, -21], [4.2, 7.5, 15]);
      part.box([0, -2, -29], [4.8, 10.5, 2.4]);
      body(part, 11, 27, 5.4, 5.2, -1.6);
      part.material(made('metal'));
      part.box([0, 1, -4], [4.6, 7.6, 20]);
      // Its wide barrel, over the tube it is fed from, and the band that holds the two together.
      round(part, 6, 50, 2, 2.4);
      round(part, 6, 44, 1.5, -1.6);
      part.box([0, 0.4, 42], [1.6, 4.6, 1.6]);
      gripOf(part, [0, -6.5, -9.5], [3, 8, 3.6]);
    },
  },
  laser_rifle: {
    carry: 'long',
    butt: 28.2,
    grip: LONG_GRIP,
    support: { lowered: [0, -4.2, 15], raised: [0, -4.2, 11] },
    muzzle: [0, 1.5, 41.5],
    model(part) {
      part.material(made('furniture'));
      part.box([0, -1, -20.5], [4, 6, 13]);
      part.box([0, -1.5, -27], [4.6, 9, 2.4]);
      part.box([0, 7.3, 3], [1.6, 2.4, 14]);
      part.material(made('metal'));
      body(part, -12, 24, 6, 9, 1.5);
      round(part, 24, 40, 2.4, 1.5);
      part.material(made('energy'));
      part.box([0, -5.6, 3], [3.4, 5, 9]);
      round(part, 27, 28.6, 3.4, 1.5);
      round(part, 33, 34.6, 3.4, 1.5);
      round(part, 40, 41.5, 2, 1.5);
      gripOf(part, [0, -6.5, -9.5], [3, 8, 3.6]);
    },
  },
  focused_laser_rifle: {
    carry: 'long',
    butt: 30.2,
    grip: LONG_GRIP,
    support: { lowered: [0, -4.2, 16], raised: [0, -4.2, 12] },
    muzzle: [0, 1.5, 51],
    model(part) {
      part.material(made('furniture'));
      part.box([0, -1.5, -21.5], [4, 7, 15]);
      part.box([0, -2, -29], [4.6, 10, 2.4]);
      part.material(made('metal'));
      body(part, -12, 24, 6, 9, 1.5);
      round(part, 24, 49, 2, 1.5);
      part.material(made('energy'));
      part.box([0, -5.6, 3], [3.4, 5, 9]);
      for (const at of [27, 32.5, 38, 43.5]) {
        round(part, at, at + 1.5, 3.2, 1.5);
      }
      round(part, 49, 51, 2.7, 1.5);
      scope(part, -13, 11, 10.8);
      gripOf(part, [0, -6.5, -9.5], [3, 8, 3.6]);
    },
  },
};

export const SHOT_KINDS = Object.keys(WEAPONS) as ShotKind[];

/** How far behind its frame a weapon ends: at its butt, or at the end of its grip. */
function weaponBack(shot: ShotKind): number {
  const weapon = WEAPONS[shot];
  return weapon.carry === 'long' ? weapon.butt : weapon.carry === 'blade' ? 6.5 : 4;
}

const holds = new Map<string, WeaponHold>();

/**
 * How high above the floor the frame of a weapon is while a figure that stands holds it at the hip, in centimetres: its
 * barrel is then as high as the Weapon voxel of a Hip shot.
 */
const HIP_HEIGHT = 100;

/**
 * CSIM2, Combatants on the Map view, Weapon: how a figure of a build holds a weapon. While it is lowered a long one
 * is held low across the body in both hands, and a short one or a blade low at the right side in one hand. While it
 * is raised it is level and points along the Facing: a long one with its butt against the right shoulder, and a short
 * one in both hands ahead of the chest. A blade is held out ahead, its point up. At the hip it is level beside the right
 * side of the waist, its elbow drawn back: a long one with its butt under the forearm and the upper body twisted, its
 * left shoulder ahead, so that the other hand reaches it, and a short one in one hand. In a Sprint step the hand that
 * fires it carries it alone, so that both arms pump.
 */
export function weaponHold(shot: ShotKind, build: FigureBuild): WeaponHold {
  const key = `${shot}/${build}`;
  let hold = holds.get(key);
  if (hold === undefined) {
    const weapon = WEAPONS[shot];
    const { girth, vest, shoulder } = skeletonOf(build);
    // A hand that holds nothing hangs at its side.
    const hangs: Vec3 = add(shoulder.left, [3, -59, 4]);
    const held = {
      grip: weapon.grip,
      // At the hip the other hand holds a long one where it holds it raised, or as near to that as its arm reaches.
      support: { ...weapon.support, atHip: weapon.carry === 'long' ? weapon.support.raised : null },
      muzzle: weapon.muzzle,
      feed: weapon.carry === 'long' ? FEED.long : FEED.short,
      middle: (weapon.muzzle[2] - weaponBack(shot)) / 2,
    };
    if (weapon.carry === 'long') {
      hold = {
        ...held,
        idle: { lowered: hangs, atHip: hangs, raised: hangs },
        // Lowered, both elbows are out and back; raised, the firing elbow is out and the other one down; at the hip, the
        // firing elbow is back, and the other one down.
        poles: {
          lowered: { right: [-1, -0.35, -0.45], left: [1, -0.35, -0.3] },
          atHip: { right: [-0.6, 0.1, -1], left: [0.5, -1, 0.1] },
          raised: { right: [-1, -0.75, -0.1], left: [0.35, -1, 0.1] },
        },
        carried: {
          lowered: { at: [-2, 114, 19 + girth + vest * 0.6], yaw: 68, pitch: 26 },
          atHip: { at: [-(20 + girth), HIP_HEIGHT, weapon.butt - 12], yaw: 0, pitch: 0 },
          raised: { at: [-(12 + 0.6 * girth), 150.5, 8 + weapon.butt + girth + vest], yaw: 0, pitch: 0 },
        },
        twist: -28,
        // It trails ahead of the hand, its muzzle a little down and toward the middle.
        trail: { yaw: 6, pitch: 11, swing: 6.5 },
        kickBack: 6,
        kickPitch: 7,
      };
    } else if (weapon.carry === 'short') {
      hold = {
        ...held,
        idle: { lowered: hangs, atHip: hangs, raised: hangs },
        poles: {
          lowered: { right: [-0.4, 0, -1], left: [0.4, 0, -1] },
          atHip: { right: [-0.4, 0, -1], left: [0.4, 0, -1] },
          raised: { right: [-0.8, -1, 0], left: [0.8, -1, 0] },
        },
        carried: {
          lowered: { at: [-(25.5 + girth), 88, 8], yaw: 0, pitch: 72 },
          atHip: { at: [-(25.5 + girth), HIP_HEIGHT, 17], yaw: 0, pitch: 0 },
          raised: { at: [-3, 149, 46 + girth * 0.5], yaw: 0, pitch: 0 },
        },
        twist: 0,
        // It goes with the forearm: nearly level while the hand is ahead, and down while it is back.
        trail: { yaw: 0, pitch: 30, swing: -25 },
        kickBack: 4,
        kickPitch: 16,
      };
    } else {
      hold = {
        ...held,
        // Raised, the empty hand is up ahead of the chest. Nobody shoots with a blade, so none is held at the hip.
        idle: { lowered: hangs, atHip: hangs, raised: [16, 120, 26 + girth] },
        poles: {
          lowered: { right: [-0.4, 0, -1], left: [0.4, 0, -1] },
          atHip: { right: [-0.4, 0, -1], left: [0.4, 0, -1] },
          raised: { right: [-0.8, -1, 0], left: [0.8, -1, 0] },
        },
        carried: {
          lowered: { at: [-(26 + girth), 86, 6], yaw: 0, pitch: 55 },
          atHip: { at: [-(26 + girth), 86, 6], yaw: 0, pitch: 55 },
          raised: { at: [-16, 122, 36 + girth * 0.5], yaw: 12, pitch: -25 },
        },
        twist: 0,
        trail: { yaw: 0, pitch: 35, swing: -20 },
        kickBack: 10,
        kickPitch: 20,
      };
    }
    holds.set(key, hold);
  }
  return hold;
}

// ---------------------------------------------------------------------------------------------------------------
// The meshes

/** Which mesh a part of a figure is drawn with: a part of the body of a build, or a weapon. */
export type FigureMeshKey = `${FigureBuild}/${BodyPart}` | `weapon/${ShotKind}`;

export const bodyMeshKey = (build: FigureBuild, part: BodyPart): FigureMeshKey => `${build}/${part}`;
export const weaponMeshKey = (shot: ShotKind): FigureMeshKey => `weapon/${shot}`;

const bodies = new Map<FigureBuild, Record<BodyPart, PartMesh>>();
const weapons = new Map<ShotKind, PartMesh>();

/** A part of the body of a build, around the joint it turns on. Each build is modelled once, when first drawn. */
export function bodyMesh(build: FigureBuild, part: BodyPart): PartMesh {
  let parts = bodies.get(build);
  if (parts === undefined) {
    parts = bodyOf(build);
    bodies.set(build, parts);
  }
  return parts[part];
}

/** A weapon, around the origin of its frame. */
export function weaponMesh(shot: ShotKind): PartMesh {
  let mesh = weapons.get(shot);
  if (mesh === undefined) {
    const part = partBuilder();
    WEAPONS[shot].model(part);
    mesh = part.build(ORIGIN);
    weapons.set(shot, mesh);
  }
  return mesh;
}

/** The mesh a key names. */
export function figureMesh(key: FigureMeshKey): PartMesh {
  const [kind, name] = key.split('/') as [FigureBuild | 'weapon', string];
  return kind === 'weapon' ? weaponMesh(name as ShotKind) : bodyMesh(kind, name as BodyPart);
}
