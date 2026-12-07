/**
 * Tests of CSIM2, Combatants on the Map view: the figure of a Combatant as plain values: the kit its parts are
 * modelled with, the parts of each build and each weapon, and where the rig places them in a pose, on the modules that
 * decide them without a browser.
 */
import { describe, expect, it } from 'vite-plus/test';
import { FACINGS, STEP_TYPES, type BlastLook, type Delivery, type StepType } from '../../src/engine/index.ts';
import { shotFamily, type ShotKind } from '../../src/web/combat-replay.ts';
import type { BlastShape } from '../../src/web/combat-v2/blast-effects.ts';
import {
  facingTurn,
  type FigurePose,
  type FigureStride,
  type ScenePoint,
} from '../../src/web/combat-v2/combat-view.ts';
import {
  IDENTITY,
  X,
  Y,
  Z,
  after,
  cross,
  dot,
  lengthOf,
  partBuilder,
  sub,
  turnFromTo,
  CENTIMETRE,
  turnX,
  turnY,
  turnZ,
  turned,
  unit,
  type Mat3,
  type PartMesh,
  type Vec3,
} from '../../src/web/combat-v2/figure-kit.ts';
import {
  BODY_PARTS,
  BUILD_ARMOR,
  FIGURE_BUILDS,
  FIGURE_MATERIALS,
  SHOT_KINDS,
  bodyMesh,
  bodyMeshKey,
  figureBuildOf,
  figureMesh,
  skeletonOf,
  weaponHold,
  weaponLength,
  weaponMesh,
  weaponMeshKey,
  type BodyPart,
  type FigureMaterial,
} from '../../src/web/combat-v2/figure-parts.ts';
import {
  GAITS,
  GAIT_RAMP,
  SHOULDER_HEIGHT,
  chestPoint,
  figureParts,
  heldShapes,
  jointPoint,
  muzzlePoint,
  setDown,
  type PlacedPart,
} from '../../src/web/combat-v2/figure-rig.ts';

/** A fixture figure: it stands on the Tile (3, 4), faces south, wears a vest, and holds a rifle low. */
const poseOf = (values: Partial<FigurePose> = {}): FigurePose => ({
  id: 'figure',
  side: 'agents',
  x: 3,
  y: 4,
  facing: 0,
  selected: false,
  build: 'vest',
  shot: 'rifle',
  stride: null,
  raised: 0,
  kick: 0,
  fallen: 0,
  kneel: 0,
  lean: null,
  aim: null,
  ...values,
});

/**
 * A figure that has covered this much ground since it stood, in Tiles, by Steps of a Step type: one that goes on to
 * another Step, unless `ahead` says how much ground it still covers before it stands.
 */
const strideAt = (
  covered: number,
  stepType: StepType = 'standard',
  ahead: number | null = null,
): FigureStride => ({ stepType, covered, ahead });

/** The ground a figure covers over one cycle of its legs, which is two paces, in Tiles. */
const cycleOf = (stepType: StepType): number => 2 * GAITS[stepType].pace * CENTIMETRE;

/** Ground covered at which a figure is in the whole of its gait. */
const WELL_GOING = 2;

/**
 * A figure in the whole of its gait at each of a number of moments spread evenly over cycles of its legs. It glides
 * south over the ground it covers, as the place of a Combatant that makes a Step does, and holds its weapon as its
 * Step type has it: raised for a Cautious step.
 */
function goingOver(
  stepType: StepType,
  values: Partial<FigurePose> = {},
  cycles = 1,
  moments = 240,
): FigurePose[] {
  return Array.from({ length: moments + 1 }, (_, moment) => {
    const covered = WELL_GOING + (moment / moments) * cycles * cycleOf(stepType);
    return poseOf({
      y: 4 + covered,
      raised: stepType === 'cautious' ? 1 : 0,
      stride: strideAt(covered, stepType),
      ...values,
    });
  });
}

/** A point as a figure has it: how far ahead of, to the left of, and above the middle of its place it is. */
function seenBy(figure: FigurePose, point: ScenePoint): { ahead: number; left: number; up: number } {
  const dx = point.x - (figure.x + 0.5);
  const dz = point.z - (figure.y + 0.5);
  const sin = Math.sin(figure.facing);
  const cos = Math.cos(figure.facing);
  return { ahead: dx * sin + dz * cos, left: dx * cos - dz * sin, up: point.y };
}

/** A point of a part, in metres around the point the part turns on, as a point of the scene. */
function placedPoint(part: PlacedPart, point: Vec3): ScenePoint {
  const m = (index: number): number => part.matrix[index] ?? 0;
  return {
    x: m(0) * point[0] + m(4) * point[1] + m(8) * point[2] + m(12),
    y: m(1) * point[0] + m(5) * point[1] + m(9) * point[2] + m(13),
    z: m(2) * point[0] + m(6) * point[1] + m(10) * point[2] + m(14),
  };
}

/** The corners of a mesh, each as a point in metres. */
function cornersOfMesh(mesh: PartMesh): Vec3[] {
  const corners: Vec3[] = [];
  for (let at = 0; at < mesh.positions.length; at += 3) {
    corners.push([mesh.positions[at] ?? 0, mesh.positions[at + 1] ?? 0, mesh.positions[at + 2] ?? 0]);
  }
  return corners;
}

/** Every corner of a figure as the scene draws it: of its body, of its weapon, or of both. */
function cornersOf(figure: FigurePose, which: 'body' | 'weapon' | 'all' = 'all'): ScenePoint[] {
  return figureParts(figure)
    .filter((part) => which === 'all' || part.mesh.startsWith('weapon/') === (which === 'weapon'))
    .flatMap((part) => cornersOfMesh(figureMesh(part.mesh)).map((corner) => placedPoint(part, corner)));
}

const least = (values: readonly number[]): number => values.reduce((a, b) => Math.min(a, b), Infinity);
const most = (values: readonly number[]): number => values.reduce((a, b) => Math.max(a, b), -Infinity);
const lowestOf = (corners: readonly ScenePoint[]): number => least(corners.map((corner) => corner.y));
const highestOf = (corners: readonly ScenePoint[]): number => most(corners.map((corner) => corner.y));

/** How far the corners of a figure reach out of its Tile, in metres: 0 or less when none does. */
function outOfTile(figure: FigurePose, corners: readonly ScenePoint[]): number {
  return most(
    corners.map((corner) =>
      Math.max(
        figure.x - corner.x,
        corner.x - (figure.x + 1),
        figure.y - corner.z,
        corner.z - (figure.y + 1),
      ),
    ),
  );
}

const partOf = (figure: FigurePose, name: BodyPart | 'weapon'): PlacedPart => {
  const part = figureParts(figure).find((item) =>
    name === 'weapon' ? item.mesh.startsWith('weapon/') : item.mesh === bodyMeshKey(figure.build, name),
  );
  if (part === undefined) {
    throw new Error(`The figure has no ${name}.`);
  }
  return part;
};

/** Which way the barrel of the weapon of a figure points, as the figure has it. */
function barrelOf(figure: FigurePose): { ahead: number; left: number; up: number } {
  const weapon = partOf(figure, 'weapon');
  const from = placedPoint(weapon, [0, 0, 0]);
  const to = placedPoint(weapon, [0, 0, 1]);
  const [a, b] = [seenBy(figure, from), seenBy(figure, to)];
  return { ahead: b.ahead - a.ahead, left: b.left - a.left, up: b.up - a.up };
}

/** The middle of a hand of a figure: the end of its forearm. */
function handOf(figure: FigurePose, side: 'Left' | 'Right'): ScenePoint {
  return placedPoint(partOf(figure, `forearm${side}`), [
    0,
    -skeletonOf(figure.build).forearm * CENTIMETRE,
    0,
  ]);
}

/** A point of the weapon of a figure, given in centimetres in the frame of the weapon, as a point of the scene. */
function onWeapon(figure: FigurePose, point: Vec3): ScenePoint {
  return placedPoint(partOf(figure, 'weapon'), [
    point[0] * CENTIMETRE,
    point[1] * CENTIMETRE,
    point[2] * CENTIMETRE,
  ]);
}

const apart = (a: ScenePoint, b: ScenePoint): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** The front of the sole of a foot of a figure, under the middle of the foot. */
function toeOf(figure: FigurePose, side: 'Left' | 'Right'): ScenePoint {
  const skeleton = skeletonOf(figure.build);
  const key = side === 'Left' ? 'left' : 'right';
  const front = most(skeleton.sole[key].map((corner) => corner[2]));
  return placedPoint(partOf(figure, `foot${side}`), [
    0,
    -skeleton.ankle[key][1] * CENTIMETRE,
    front * CENTIMETRE,
  ]);
}

/** How far ahead of the middle of its pelvis the neck of a figure is: the more, the more it leans forward. */
const leanOf = (figure: FigurePose): number =>
  seenBy(figure, jointPoint(figure, 'head')).ahead - seenBy(figure, jointPoint(figure, 'torso')).ahead;

/** The places among a number of values, in order: values no farther apart than a micrometre are one place. */
function placesOf(values: readonly number[]): number[] {
  const places: number[] = [];
  for (const value of values.toSorted((a, b) => a - b)) {
    if (places.length === 0 || value - places.at(-1)! > 1e-6) {
      places.push(value);
    }
  }
  return places;
}

/** Whether a number of values, in the order they are given, never fall. */
const rising = (values: readonly number[]): boolean =>
  values.every((value, index) => index === 0 || value >= values[index - 1]!);

function expectVector(vector: Vec3, expected: Vec3): void {
  expect(vector[0]).toBeCloseTo(expected[0], 9);
  expect(vector[1]).toBeCloseTo(expected[1], 9);
  expect(vector[2]).toBeCloseTo(expected[2], 9);
}

/** Two figures are drawn alike: the same parts, each at the same place and turned the same way. */
function expectSameParts(figure: FigurePose, other: FigurePose): void {
  const [parts, others] = [figureParts(figure), figureParts(other)];
  expect(parts.map((part) => part.mesh)).toEqual(others.map((part) => part.mesh));
  parts.forEach((part, index) => {
    part.matrix.forEach((value, at) => {
      expect(value).toBeCloseTo(others[index]?.matrix[at] ?? Number.NaN, 9);
    });
  });
}

const madeOf = (mesh: PartMesh): Set<FigureMaterial> =>
  new Set([...mesh.materials].map((index) => FIGURE_MATERIALS[index]!));

/** The direction a triangle of a mesh faces, by the order of its corners, and the mean of what its corners say. */
function trianglesOf(mesh: PartMesh): { facing: Vec3; said: Vec3; middle: Vec3 }[] {
  const corners = cornersOfMesh(mesh);
  const normals = cornersOfMesh({ ...mesh, positions: mesh.normals });
  const triangles: { facing: Vec3; said: Vec3; middle: Vec3 }[] = [];
  for (let at = 0; at < mesh.indices.length; at += 3) {
    const [a, b, c] = [mesh.indices[at]!, mesh.indices[at + 1]!, mesh.indices[at + 2]!];
    const [pa, pb, pc] = [corners[a]!, corners[b]!, corners[c]!];
    const [na, nb, nc] = [normals[a]!, normals[b]!, normals[c]!];
    triangles.push({
      facing: cross(sub(pb, pa), sub(pc, pa)),
      said: [na[0] + nb[0] + nc[0], na[1] + nb[1] + nc[1], na[2] + nb[2] + nc[2]],
      middle: [(pa[0] + pb[0] + pc[0]) / 3, (pa[1] + pb[1] + pc[1]) / 3, (pa[2] + pb[2] + pc[2]) / 3],
    });
  }
  return triangles;
}

/** The turn of a part: its matrix without where it is, by its rows. */
function turnOf(part: PlacedPart): Mat3 {
  const m = (index: number): number => part.matrix[index] ?? 0;
  return [
    [m(0), m(4), m(8)],
    [m(1), m(5), m(9)],
    [m(2), m(6), m(10)],
  ];
}

describe('CSIM2: Combatants on the Map view, the kit a figure is modelled with', () => {
  it('turns what points ahead down and to the left, and what points left up', () => {
    expectVector(turned(turnX(90), Z), [0, -1, 0]);
    expectVector(turned(turnY(90), Z), [1, 0, 0]);
    expectVector(turned(turnZ(90), X), [0, 1, 0]);
    expectVector(turned(IDENTITY, [1, 2, 3]), [1, 2, 3]);
    // `after` makes its second turn first.
    expectVector(turned(after(turnX(90), turnY(90)), Z), [1, 0, 0]);
    expectVector(turned(after(turnY(90), turnX(90)), Z), [0, -1, 0]);
  });

  it('finds the shortest turn from one direction to another, also straight back', () => {
    const directions: Vec3[] = [X, Y, Z, [0, -1, 0], unit([1, 2, -3]), unit([-2, 0.5, 1])];
    for (const from of directions) {
      for (const to of directions) {
        const turn = turnFromTo(from, to);
        expectVector(turned(turn, from), to);
        // A turn keeps lengths and angles, and mirrors nothing.
        expect(lengthOf(turned(turn, [3, -4, 12]))).toBeCloseTo(13, 9);
        expectVector(cross(turned(turn, X), turned(turn, Y)), turned(turn, Z));
      }
    }
    expect(turnFromTo(Z, Z)).toEqual(IDENTITY);
  });

  it('builds a box of flat faces that face away from its middle, each centimetre of the model `CENTIMETRE` long, around the point it turns on', () => {
    const part = partBuilder();
    part.material(3);
    part.box([0, 10, 0], [20, 30, 40]);
    const mesh = part.build([0, 10, 0]);
    const corners = cornersOfMesh(mesh);
    expect(least(corners.map((corner) => corner[0]))).toBeCloseTo(-10 * CENTIMETRE, 6);
    expect(most(corners.map((corner) => corner[0]))).toBeCloseTo(10 * CENTIMETRE, 6);
    expect(least(corners.map((corner) => corner[1]))).toBeCloseTo(-15 * CENTIMETRE, 6);
    expect(most(corners.map((corner) => corner[1]))).toBeCloseTo(15 * CENTIMETRE, 6);
    expect(least(corners.map((corner) => corner[2]))).toBeCloseTo(-20 * CENTIMETRE, 6);
    expect(most(corners.map((corner) => corner[2]))).toBeCloseTo(20 * CENTIMETRE, 6);
    expect([...mesh.materials].every((material) => material === 3)).toBe(true);
    // Each of its six faces is two triangles or more, and each corner of a face says the direction of that face.
    const triangles = trianglesOf(mesh);
    expect(triangles.length).toBeGreaterThanOrEqual(12);
    const faces = new Set<string>();
    for (const triangle of triangles) {
      const facing = unit(triangle.facing);
      expect(dot(facing, triangle.middle)).toBeGreaterThan(0);
      expectVector(unit(triangle.said), facing);
      faces.add(facing.map((value) => Math.round(value)).join(','));
    }
    expect([...faces].toSorted()).toEqual(['-1,0,0', '0,-1,0', '0,0,-1', '0,0,1', '0,1,0', '1,0,0']);
    // Around another point it is as far from it.
    const moved = partBuilder();
    moved.box([0, 10, 0], [20, 30, 40]);
    expect(least(cornersOfMesh(moved.build([0, -5, 0])).map((corner) => corner[1]))).toBeCloseTo(0);
  });

  it('builds a rounded shape whose surface is smooth, and places a shape in the frame it is given', () => {
    const part = partBuilder();
    part.ellipsoid([0, 0, 0], [10, 20, 10]);
    const mesh = part.build([0, 0, 0]);
    const corners = cornersOfMesh(mesh);
    const normals = cornersOfMesh({ ...mesh, positions: mesh.normals });
    expect(most(corners.map((corner) => corner[1]))).toBeCloseTo(20 * CENTIMETRE, 6);
    expect(most(corners.map((corner) => corner[0]))).toBeCloseTo(10 * CENTIMETRE, 6);
    corners.forEach((corner, index) => {
      // Each corner says a direction of the length 1, away from the middle.
      expect(lengthOf(normals[index]!)).toBeCloseTo(1, 5);
      expect(dot(normals[index]!, corner)).toBeGreaterThan(0);
    });
    // Its side shares its corners between its triangles, where a box gives each face its own.
    expect(mesh.indices.length).toBeGreaterThan(corners.length * 3);

    // A box 40 long ahead, turned to the left and moved 100 to the left, is 40 long from side to side there.
    const framed = partBuilder();
    framed.frame(turnY(90), [100, 0, 0]);
    framed.box([0, 0, 0], [20, 30, 40]);
    const placed = cornersOfMesh(framed.build([0, 0, 0]));
    expect(least(placed.map((corner) => corner[0]))).toBeCloseTo(80 * CENTIMETRE, 6);
    expect(most(placed.map((corner) => corner[0]))).toBeCloseTo(120 * CENTIMETRE, 6);
    expect(most(placed.map((corner) => corner[2]))).toBeCloseTo(10 * CENTIMETRE, 6);
  });
});

describe('CSIM2: Combatants on the Map view, the parts of a figure', () => {
  const meshes = [
    ...FIGURE_BUILDS.flatMap((build) =>
      BODY_PARTS.map((part) => ({ name: bodyMeshKey(build, part), mesh: bodyMesh(build, part) })),
    ),
    ...SHOT_KINDS.map((shot) => ({ name: weaponMeshKey(shot), mesh: weaponMesh(shot) })),
  ];

  it('every part is a sound mesh: whole triangles that face outward, of known materials', () => {
    expect(meshes).toHaveLength(FIGURE_BUILDS.length * BODY_PARTS.length + SHOT_KINDS.length);
    for (const { name, mesh } of meshes) {
      const corners = mesh.positions.length / 3;
      expect(corners, name).toBeGreaterThan(0);
      expect(mesh.normals.length, name).toBe(mesh.positions.length);
      expect(mesh.materials.length, name).toBe(corners);
      expect(mesh.indices.length % 3, name).toBe(0);
      expect(mesh.indices.length, name).toBeGreaterThan(0);
      expect(
        mesh.positions.every((value) => Number.isFinite(value)),
        name,
      ).toBe(true);
      expect(
        mesh.indices.every((index) => index < corners),
        name,
      ).toBe(true);
      expect(
        mesh.materials.every((material) => material < FIGURE_MATERIALS.length),
        name,
      ).toBe(true);
      for (const normal of cornersOfMesh({ ...mesh, positions: mesh.normals })) {
        expect(lengthOf(normal), name).toBeCloseTo(1, 4);
      }
      // No part is larger than a person, so each was built in metres.
      expect(most(cornersOfMesh(mesh).map(lengthOf)), name).toBeLessThan(1);
      // The order of the corners of a triangle and what its corners say agree on which way it faces.
      for (const triangle of trianglesOf(mesh)) {
        expect(dot(triangle.facing, triangle.said), name).toBeGreaterThan(0);
      }
    }
    // The key of a mesh names it.
    expect(figureMesh('plates/head')).toBe(bodyMesh('plates', 'head'));
    expect(figureMesh('weapon/machine_gun')).toBe(weaponMesh('machine_gun'));
  });

  it('Armor: a figure wears the more, the more effective armor it has', () => {
    expect(FIGURE_BUILDS.map((build) => BUILD_ARMOR[build])).toEqual(
      FIGURE_BUILDS.map((build) => BUILD_ARMOR[build]).toSorted((a, b) => a - b),
    );
    expect(BUILD_ARMOR.uniform).toBe(0);
    for (const build of FIGURE_BUILDS) {
      expect(figureBuildOf(BUILD_ARMOR[build])).toBe(build);
    }
    expect(figureBuildOf(-5)).toBe('uniform');
    expect(figureBuildOf(BUILD_ARMOR.vest - 1)).toBe('uniform');
    expect(figureBuildOf(BUILD_ARMOR.plates - 1)).toBe('vest');
    expect(figureBuildOf(BUILD_ARMOR.full - 1)).toBe('plates');
    expect(figureBuildOf(BUILD_ARMOR.full + 100)).toBe('full');

    const wears = (build: (typeof FIGURE_BUILDS)[number], part: BodyPart): Set<FigureMaterial> =>
      madeOf(bodyMesh(build, part));
    // Plain clothes and a bare head.
    expect(wears('uniform', 'head')).toEqual(new Set(['skin', 'hair']));
    expect(wears('uniform', 'torso').has('vest')).toBe(false);
    expect(wears('uniform', 'torso').has('armor')).toBe(false);
    expect(wears('uniform', 'thighLeft')).toEqual(new Set(['cloth']));
    // A vest and a helmet, which leaves its face bare.
    expect(wears('vest', 'torso').has('vest')).toBe(true);
    expect(wears('vest', 'head').has('armor')).toBe(true);
    expect(wears('vest', 'head').has('skin')).toBe(true);
    expect(wears('vest', 'thighLeft').has('armor')).toBe(false);
    expect(wears('vest', 'forearmRight').has('armor')).toBe(false);
    // Plates on its limbs.
    for (const part of [
      'thighLeft',
      'thighRight',
      'upperArmLeft',
      'upperArmRight',
      'forearmLeft',
      'forearmRight',
    ] as const) {
      expect(wears('plates', part).has('armor'), part).toBe(true);
      expect(wears('full', part).has('armor'), part).toBe(true);
    }
    expect(wears('plates', 'head').has('skin')).toBe(true);
    // A closed helmet, which shows no face.
    expect(wears('full', 'head').has('skin')).toBe(false);
    expect(wears('full', 'head').has('hair')).toBe(false);
    expect(wears('full', 'head').has('visor')).toBe(true);
    // Every build has boots, and its clothes show on each.
    for (const build of FIGURE_BUILDS) {
      expect(wears(build, 'footLeft')).toEqual(new Set(['gear']));
      expect(wears(build, 'torso').has('cloth')).toBe(true);
    }
  });

  it('a figure has the size of a person, and its left side mirrors its right side', () => {
    for (const build of FIGURE_BUILDS) {
      const figure = poseOf({ build });
      const corners = cornersOf(figure, 'body');
      expect(highestOf(corners), build).toBeGreaterThan(1.75);
      expect(highestOf(corners), build).toBeLessThan(1.9);
      const across = corners.map((corner) => seenBy(figure, corner).left);
      expect(most(across) - least(across), build).toBeLessThan(0.95);
      const skeleton = skeletonOf(build);
      for (const joint of ['hip', 'knee', 'ankle', 'shoulder'] as const) {
        expect(skeleton[joint].left[0], joint).toBeGreaterThan(0);
        expect(skeleton[joint].right).toEqual([
          -skeleton[joint].left[0],
          skeleton[joint].left[1],
          skeleton[joint].left[2],
        ]);
      }
      // Its head is above its shoulders, those above its hips, those above its knees, and those above its ankles.
      const heights = [skeleton.ankle, skeleton.knee, skeleton.hip, skeleton.shoulder].map(
        (joint) => joint.left[1],
      );
      expect(heights.toSorted((a, b) => a - b)).toEqual(heights);
      expect(skeleton.neck[1]).toBeGreaterThan(skeleton.shoulder.left[1]);
    }
  });

  it('Weapon shape: each `shot` has a weapon of its own shape, a short one shorter than a long one', () => {
    const known: ShotKind[] = [
      'blade',
      'light_pistol',
      'heavy_pistol',
      'laser_pistol',
      'rifle',
      'sighted_rifle',
      'machine_gun',
      'submachine_gun',
      'shotgun',
      'laser_rifle',
      'focused_laser_rifle',
    ];
    expect(SHOT_KINDS.toSorted()).toEqual(known.toSorted());
    const short: ShotKind[] = ['blade', 'light_pistol', 'heavy_pistol', 'laser_pistol'];
    for (const shot of SHOT_KINDS) {
      const corners = cornersOfMesh(weaponMesh(shot));
      const along = corners.map((corner) => corner[2]);
      // It is as long as it is said to be, and its shot leaves it at its far end, on its middle line.
      expect(most(along) - least(along), shot).toBeCloseTo(weaponLength(shot), 1);
      const { muzzle } = weaponHold(shot, 'vest');
      expect(muzzle[0], shot).toBe(0);
      expect(muzzle[2] * CENTIMETRE, shot).toBeCloseTo(most(along), 2);
      expect(weaponLength(shot), shot).toBeGreaterThan(0.1);
      expect(weaponLength(shot), shot).toBeLessThan(1);
      for (const long of SHOT_KINDS.filter((other) => !short.includes(other))) {
        if (short.includes(shot)) {
          expect(weaponLength(shot), `${shot} and ${long}`).toBeLessThan(weaponLength(long));
        }
      }
      // A weapon of light has parts that glow, and one of bullets has none.
      expect(madeOf(weaponMesh(shot)).has('energy'), shot).toBe(shotFamily(shot) === 'energy');
    }
    expect(weaponLength('light_pistol')).toBeLessThan(weaponLength('heavy_pistol'));
    expect(weaponLength('rifle')).toBeLessThan(weaponLength('sighted_rifle'));
    // No two weapons have the same shape.
    const shapeOf = (shot: ShotKind): string => weaponMesh(shot).positions.join(',');
    expect(new Set(SHOT_KINDS.map(shapeOf)).size).toBe(SHOT_KINDS.length);
    // A submachine gun is a long weapon shorter than a rifle, and a shotgun is about as long as a rifle.
    expect(weaponLength('submachine_gun')).toBeLessThan(weaponLength('rifle'));
    expect(weaponLength('submachine_gun')).toBeLessThan(weaponLength('machine_gun'));
    expect(Math.abs(weaponLength('shotgun') - weaponLength('rifle'))).toBeLessThan(0.15);
  });
});

describe('CSIM2: Combatants on the Map view, a figure in its pose', () => {
  it('a figure is the parts of its body and then its weapon, each turned and placed', () => {
    for (const build of FIGURE_BUILDS) {
      for (const shot of ['rifle', 'laser_pistol'] as const) {
        for (const values of [
          {},
          { raised: 1, kick: 0.5 },
          ...STEP_TYPES.map((stepType) => ({ stride: strideAt(2.3, stepType) })),
          { raised: 1, stride: strideAt(0.1, 'cautious', 0.4) },
          { fallen: 0.6 },
          { fallen: 1 },
        ]) {
          const parts = figureParts(poseOf({ build, shot, facing: 0.7, ...values }));
          // Each part of its body once, and its weapon last.
          expect(
            parts
              .slice(0, -1)
              .map((part) => part.mesh)
              .toSorted(),
          ).toEqual(BODY_PARTS.map((part) => bodyMeshKey(build, part)).toSorted());
          expect(parts.at(-1)?.mesh).toBe(weaponMeshKey(shot));
          for (const part of parts) {
            expect(part.matrix).toHaveLength(16);
            expect([part.matrix[3], part.matrix[7], part.matrix[11], part.matrix[15]]).toEqual([0, 0, 0, 1]);
            // It is turned and moved, and neither stretched nor mirrored.
            const turn = turnOf(part);
            for (const axis of [X, Y, Z]) {
              expect(lengthOf(turned(turn, axis))).toBeCloseTo(1, 9);
            }
            expectVector(cross(turned(turn, X), turned(turn, Y)), turned(turn, Z));
          }
        }
      }
    }
  });

  it('a figure stands on the floor on the middle of its place, whichever its Facing', () => {
    for (const facing of FACINGS) {
      for (const build of FIGURE_BUILDS) {
        // A place between two Tiles, as during a Step.
        const figure = poseOf({ x: 2.5, y: 7, facing: facingTurn(facing), build, side: 'enemies' });
        expect(lowestOf(cornersOf(figure, 'body'))).toBeCloseTo(0, 3);
        const hips = seenBy(figure, jointPoint(figure, 'torso'));
        expect(hips.ahead).toBeCloseTo(0, 9);
        expect(hips.left).toBeCloseTo(0, 9);
        expect(hips.up).toBeCloseTo(skeletonOf(build).root[1] * CENTIMETRE, 9);
        const neck = seenBy(figure, jointPoint(figure, 'head'));
        expect(neck.ahead).toBeCloseTo(0, 9);
        expect(neck.left).toBeCloseTo(0, 9);
        expect(neck.up).toBeGreaterThan(hips.up);
        // Its feet are as far to its two sides, level with each other.
        const [left, right] = [
          seenBy(figure, jointPoint(figure, 'footLeft')),
          seenBy(figure, jointPoint(figure, 'footRight')),
        ];
        expect(left.left).toBeGreaterThan(0.1);
        expect(right.left).toBeCloseTo(-left.left, 9);
        expect(right.ahead).toBeCloseTo(left.ahead, 9);
        expect(right.up).toBeCloseTo(left.up, 9);
        // Its shoulders are where the Sight lines run.
        expect(jointPoint(figure, 'upperArmLeft').y).toBeCloseTo(SHOULDER_HEIGHT, 9);
      }
    }
    // A figure that faces south has its left side to the east.
    const south = poseOf();
    expect(jointPoint(south, 'footLeft').x).toBeGreaterThan(jointPoint(south, 'footRight').x);
    expect(jointPoint(south, 'upperArmLeft').x).toBeGreaterThan(south.x + 0.5);
  });

  it('Weapon: a lowered weapon is held low, a long one across the body and a short one at the side', () => {
    for (const build of FIGURE_BUILDS) {
      for (const shot of SHOT_KINDS) {
        const figure = poseOf({ build, shot, facing: facingTurn('northEast') });
        const barrel = barrelOf(figure);
        const muzzle = seenBy(figure, muzzlePoint(figure));
        const name = `${shot} of ${build}`;
        // It points down, and its muzzle is below the shoulders.
        expect(barrel.up, name).toBeLessThan(-0.3);
        expect(muzzle.up, name).toBeLessThan(SHOULDER_HEIGHT - 0.3);
        expect(muzzle.up, name).toBeGreaterThan(0.4);
        if (weaponHold(shot, build).support.lowered === null) {
          // A short one hangs in the right hand at the right side, and points more down than anywhere else.
          expect(muzzle.left, name).toBeLessThan(-0.2);
          expect(barrel.up, name).toBeLessThan(-0.8);
        } else {
          // A long one lies across the body, from the right hand to the left side, in both hands.
          expect(barrel.left, name).toBeGreaterThan(0.7);
          expect(muzzle.left, name).toBeGreaterThan(0.2);
          expect(
            apart(handOf(figure, 'Left'), onWeapon(figure, weaponHold(shot, build).support.lowered!)),
            name,
          ).toBeLessThan(0.005);
        }
        expect(
          apart(handOf(figure, 'Right'), onWeapon(figure, weaponHold(shot, build).grip)),
          name,
        ).toBeLessThan(0.005);
      }
    }
  });

  it('Weapon: a raised weapon is level at the height of the shoulders and points along the Facing', () => {
    for (const build of FIGURE_BUILDS) {
      for (const shot of SHOT_KINDS) {
        const figure = poseOf({ build, shot, raised: 1, facing: facingTurn('west') });
        const hold = weaponHold(shot, build);
        const muzzle = seenBy(figure, muzzlePoint(figure));
        const name = `${shot} of ${build}`;
        expect(Math.abs(muzzle.up - SHOULDER_HEIGHT), name).toBeLessThan(0.12);
        expect(muzzle.ahead, name).toBeGreaterThan(0.5);
        // No weapon reaches the middle of the Tile ahead.
        expect(muzzle.ahead, name).toBeLessThan(1);
        if (shot !== 'blade') {
          const barrel = barrelOf(figure);
          expect(barrel.ahead, name).toBeCloseTo(1, 9);
          expect(barrel.left, name).toBeCloseTo(0, 9);
          expect(barrel.up, name).toBeCloseTo(0, 9);
        }
        // Its hands hold it: the right one where it is fired, and the left one where it is held, on a long one no
        // farther along its barrel than the arm reaches.
        expect(apart(handOf(figure, 'Right'), onWeapon(figure, hold.grip)), name).toBeLessThan(0.005);
        if (hold.support.raised !== null) {
          const hand = handOf(figure, 'Left');
          const [x, y, z] = hold.support.raised;
          const nearest = Array.from({ length: 161 }, (_, step) =>
            apart(hand, onWeapon(figure, [x, y, z - step / 10])),
          );
          expect(least(nearest), name).toBeLessThan(0.005);
        }
      }
    }
    // A long one lies against the right shoulder, and a short one is ahead of the middle of the chest.
    expect(seenBy(poseOf({ raised: 1 }), muzzlePoint(poseOf({ raised: 1 }))).left).toBeLessThan(-0.08);
    const pistol = poseOf({ raised: 1, shot: 'light_pistol' });
    expect(Math.abs(seenBy(pistol, muzzlePoint(pistol)).left)).toBeLessThan(0.05);
  });

  it('Weapon: the weapon swings up over a Raise, its muzzle higher and farther ahead all the way', () => {
    for (const shot of SHOT_KINDS) {
      const muzzles = [0, 0.25, 0.5, 0.75, 1].map((raised) => {
        const figure = poseOf({ shot, raised });
        return seenBy(figure, muzzlePoint(figure));
      });
      const heights = muzzles.map((muzzle) => muzzle.up);
      expect(
        heights.toSorted((a, b) => a - b),
        shot,
      ).toEqual(heights);
      expect(new Set(heights).size, shot).toBe(heights.length);
      expect(muzzles.at(-1)!.ahead, shot).toBeGreaterThan(muzzles[0]!.ahead + 0.2);
    }
    // A weapon is no more than raised, and no less than lowered.
    expectSameParts(poseOf({ raised: 3 }), poseOf({ raised: 1 }));
    expectSameParts(poseOf({ raised: -1 }), poseOf({ raised: 0 }));
  });

  it('Recover: a kicked weapon is back along itself with its muzzle up, the more the harder the kick', () => {
    for (const shot of SHOT_KINDS) {
      const kicks = [0, 0.5, 1].map((kick) => {
        const figure = poseOf({ shot, raised: 1, kick });
        // Its hand stays on it.
        expect(
          apart(handOf(figure, 'Right'), onWeapon(figure, weaponHold(shot, 'vest').grip)),
          shot,
        ).toBeLessThan(0.005);
        return {
          muzzle: seenBy(figure, muzzlePoint(figure)),
          barrel: barrelOf(figure),
          back: seenBy(figure, onWeapon(figure, [0, 0, 0])),
        };
      });
      const ups = kicks.map((kick) => kick.barrel.up);
      expect(
        ups.toSorted((a, b) => a - b),
        shot,
      ).toEqual(ups);
      expect(new Set(ups).size, shot).toBe(3);
      // The muzzle of a gun, which was level, is higher for it.
      if (shot !== 'blade') {
        expect(kicks[2]!.muzzle.up, shot).toBeGreaterThan(kicks[0]!.muzzle.up + 0.02);
      }
      const aheads = kicks.map((kick) => kick.back.ahead);
      expect(
        aheads.toSorted((a, b) => b - a),
        shot,
      ).toEqual(aheads);
      expect(new Set(aheads).size, shot).toBe(3);
      expect(kicks[2]!.barrel.up, shot).toBeGreaterThan(kicks[0]!.barrel.up + 0.1);
      // At the Fire it is the whole kick back, and the whole angle up.
      const hold = weaponHold(shot, 'vest');
      const moved = Math.hypot(
        kicks[2]!.back.ahead - kicks[0]!.back.ahead,
        kicks[2]!.back.up - kicks[0]!.back.up,
      );
      expect(moved, shot).toBeCloseTo(hold.kickBack * CENTIMETRE, 2);
    }
    expectSameParts(poseOf({ raised: 1, kick: 4 }), poseOf({ raised: 1, kick: 1 }));
    expectSameParts(poseOf({ raised: 1, kick: -2 }), poseOf({ raised: 1, kick: 0 }));
  });

  it('Kneeling: a figure is down on one knee, as much lower as it kneels, with a raised weapon as much lower', () => {
    for (const build of FIGURE_BUILDS) {
      const standing = poseOf({ build, raised: 1 });
      const top = highestOf(cornersOf(standing, 'body'));
      for (const kneel of [0.3, 0.65, 1.1]) {
        const figure = poseOf({ build, raised: 1, kneel });
        const corners = cornersOf(figure, 'body');
        const name = `${build}, ${kneel} m lower`;
        // Its head is as much lower as it kneels, and nothing of it is a centimetre under the floor.
        expect(Math.abs(highestOf(corners) - (top - kneel)), name).toBeLessThan(0.03);
        expect(lowestOf(corners), name).toBeGreaterThan(-0.01);
        // A raised weapon is as much lower, still level and along the Facing, in both hands.
        expect(muzzlePoint(standing).y - muzzlePoint(figure).y, name).toBeCloseTo(kneel, 2);
        const barrel = barrelOf(figure);
        expect(barrel.ahead, name).toBeCloseTo(1, 9);
        expect(barrel.up, name).toBeCloseTo(0, 9);
        expect(
          apart(handOf(figure, 'Right'), onWeapon(figure, weaponHold('rifle', build).grip)),
          name,
        ).toBeLessThan(0.005);
      }
      // One knee is on the floor with its foot behind it, and the other is up, with its foot on the floor ahead.
      const knelt = poseOf({ build, raised: 1, kneel: 0.65 });
      const down = seenBy(knelt, jointPoint(knelt, 'shinRight'));
      const up = seenBy(knelt, jointPoint(knelt, 'shinLeft'));
      expect(down.up, build).toBeLessThan(0.15);
      expect(up.up, build).toBeGreaterThan(down.up + 0.2);
      expect(up.ahead, build).toBeGreaterThan(down.ahead);
      expect(seenBy(knelt, jointPoint(knelt, 'footRight')).ahead, build).toBeLessThan(down.ahead - 0.2);
      const ahead = seenBy(knelt, jointPoint(knelt, 'footLeft'));
      expect(ahead.ahead, build).toBeGreaterThan(down.ahead);
      expect(ahead.up, build).toBeCloseTo(skeletonOf(build).ankle.left[1] * CENTIMETRE, 2);
      // It stays on its Tile.
      expect(outOfTile(knelt, cornersOf(knelt, 'body')), build).toBeLessThanOrEqual(0);
    }
    // It goes down all the way over a Kneel: the more it kneels, the lower it is.
    const tops = [0, 0.2, 0.4, 0.65].map((kneel) => highestOf(cornersOf(poseOf({ kneel }), 'body')));
    expect(tops.toSorted((a, b) => b - a)).toEqual(tops);
    expect(new Set(tops).size).toBe(tops.length);
    // A lowered weapon comes down with it, and stays off the floor.
    const low = poseOf({ kneel: 0.65 });
    expect(muzzlePoint(low).y).toBeLessThan(muzzlePoint(poseOf()).y);
    expect(lowestOf(cornersOf(low, 'weapon'))).toBeGreaterThan(0.05);
    // A figure kneels no less than not at all, and one that lies does not kneel.
    expectSameParts(poseOf({ kneel: -1 }), poseOf({ kneel: 0 }));
    expectSameParts(poseOf({ kneel: 0.65, fallen: 1 }), poseOf({ fallen: 1 }));
  });

  it('Lean: a figure bends its upper body and its weapon out, its weapon as far as it leans', () => {
    const leans = [
      { x: 5 / 7, z: 2 / 7 },
      { x: -5 / 7, z: 0 },
      { x: 2 / 7, z: -5 / 7 },
    ];
    for (const build of FIGURE_BUILDS) {
      for (const facing of [facingTurn('south'), facingTurn('east'), facingTurn('northWest')]) {
        for (const lean of leans) {
          for (const raised of [0, 1]) {
            const upright = poseOf({ build, facing, raised });
            const figure = poseOf({ build, facing, raised, lean });
            const name = `${build} facing ${facing}, leaning (${lean.x}, ${lean.z}), raised ${raised}`;
            // Its weapon is as far out as it leans, as high as it was, and points where it pointed.
            const [from, to] = [muzzlePoint(upright), muzzlePoint(figure)];
            expect(to.x - from.x, name).toBeCloseTo(lean.x, 2);
            expect(to.z - from.z, name).toBeCloseTo(lean.z, 2);
            expect(to.y, name).toBeCloseTo(from.y, 2);
            const [was, is] = [barrelOf(upright), barrelOf(figure)];
            expect(is.ahead, name).toBeCloseTo(was.ahead, 9);
            expect(is.left, name).toBeCloseTo(was.left, 9);
            expect(is.up, name).toBeCloseTo(was.up, 9);
            expect(
              apart(handOf(figure, 'Right'), onWeapon(figure, weaponHold('rifle', build).grip)),
              name,
            ).toBeLessThan(0.005);
            // It bends: its feet are out the least, its hips farther, and its shoulders farther still.
            const far = Math.hypot(lean.x, lean.z);
            const out = (part: BodyPart): number => {
              const [a, b] = [jointPoint(upright, part), jointPoint(figure, part)];
              return ((b.x - a.x) * lean.x + (b.z - a.z) * lean.z) / far;
            };
            const feet = (out('footLeft') + out('footRight')) / 2;
            const shoulders = (out('upperArmLeft') + out('upperArmRight')) / 2;
            expect(feet, name).toBeGreaterThan(0);
            expect(out('torso'), name).toBeGreaterThan(feet + 0.05);
            expect(shoulders, name).toBeGreaterThan(out('torso') + 0.05);
            expect(shoulders, name).toBeLessThan(far);
            // It stands on the floor.
            const lowest = lowestOf(cornersOf(figure, 'body'));
            expect(lowest, name).toBeGreaterThan(-0.005);
            expect(lowest, name).toBeLessThan(0.02);
          }
        }
      }
    }
    // It bends out all the way over a Lean out: the farther it leans, the farther out its weapon is.
    const reaches = [0, 0.25, 0.5, 1].map(
      (share) => muzzlePoint(poseOf({ raised: 1, lean: { x: (5 / 7) * share, z: 0 } })).x,
    );
    expect(reaches.toSorted((a, b) => a - b)).toEqual(reaches);
    expect(new Set(reaches).size).toBe(reaches.length);
    // A Lean of no length is none, and a Kneeling figure leans as one that stands: its weapon is as far out.
    expectSameParts(poseOf({ lean: { x: 0, z: 0 } }), poseOf());
    const kneeling = poseOf({ raised: 1, kneel: 0.65 });
    const both = poseOf({ raised: 1, kneel: 0.65, lean: leans[0]! });
    expect(muzzlePoint(both).x - muzzlePoint(kneeling).x).toBeCloseTo(leans[0]!.x, 2);
    expect(muzzlePoint(both).z - muzzlePoint(kneeling).z).toBeCloseTo(leans[0]!.z, 2);
    expect(muzzlePoint(both).y).toBeCloseTo(muzzlePoint(kneeling).y, 2);
    expect(lowestOf(cornersOf(both, 'body'))).toBeGreaterThan(-0.005);
  });

  it('Step: a foot is planted on the floor while the figure passes over it, and swings ahead off the floor after', () => {
    for (const stepType of STEP_TYPES) {
      const gait = GAITS[stepType];
      // Two cycles of the legs, over which the figure glides south.
      const figures = goingOver(stepType, {}, 2, 480);
      const setDown = (side: 'Left' | 'Right'): number[] => {
        const name = `${side} foot, ${stepType}`;
        const toes = figures.map((figure) => toeOf(figure, side));
        const planted = toes.filter((toe) => toe.y < 1e-6);
        // It is on the floor for the share of a cycle that its gait has it planted for, and never under the floor.
        expect(Math.abs(planted.length / toes.length - gait.planted), name).toBeLessThan(0.02);
        expect(least(toes.map((toe) => toe.y)), name).toBeGreaterThan(-1e-6);
        // Planted, it stays where it is while the figure moves on, and it is set down once a cycle, two paces on.
        const spots = placesOf(planted.map((toe) => toe.z));
        expect(spots.length, name).toBeGreaterThanOrEqual(2);
        expect(spots.length, name).toBeLessThanOrEqual(3);
        spots.slice(1).forEach((spot, index) => {
          expect(spot - spots[index]!, name).toBeCloseTo(cycleOf(stepType), 6);
        });
        // Swinging, its ankle rises as far as its gait lifts it.
        const ankle = skeletonOf('vest').ankle.left[1] * CENTIMETRE;
        const heights = figures.map((figure) => jointPoint(figure, `foot${side}`).y);
        expect(most(heights) - ankle, name).toBeCloseTo(gait.lift * CENTIMETRE, 2);
        return spots;
      };
      // The two feet are set down in turn, a pace apart.
      const spots = [...setDown('Left'), ...setDown('Right')].toSorted((a, b) => a - b);
      spots.slice(1).forEach((spot, index) => {
        expect(spot - spots[index]!, stepType).toBeCloseTo(gait.pace * CENTIMETRE, 6);
      });
    }
  });

  it('Step: a Cautious step keeps a foot on the floor, and a Standard step and a Sprint step leave it between paces', () => {
    for (const stepType of STEP_TYPES) {
      const gait = GAITS[stepType];
      for (const build of FIGURE_BUILDS) {
        const name = `${stepType} of ${build}`;
        const moments = 120;
        const figures = goingOver(stepType, { build }, 1, moments);
        const lowest = figures.map((figure) => lowestOf(cornersOf(figure, 'body')));
        // No figure goes under the floor, and each is on it at some time of a cycle.
        expect(least(lowest), name).toBeCloseTo(0, 3);
        if (stepType === 'cautious') {
          expect(most(lowest), name).toBeLessThan(0.002);
        } else {
          expect(most(lowest), name).toBeGreaterThan(0.01);
        }
        // Its hips are lowered for bent knees, and rise and fall with the paces in one smooth wave.
        const rest = jointPoint(poseOf({ build }), 'torso').y;
        const hips = figures.map((figure) => jointPoint(figure, 'torso').y);
        expect(most(hips), name).toBeLessThanOrEqual(rest - (gait.sink - gait.bob) * CENTIMETRE + 1e-9);
        expect(least(hips), name).toBeGreaterThanOrEqual(rest - (gait.sink + gait.bob) * CENTIMETRE - 1e-9);
        expect(most(hips) - least(hips), name).toBeCloseTo(2 * gait.bob * CENTIMETRE, 3);
        // Between two moments they move no farther than the steepest of such a wave does: nothing jolts them.
        const steepest = (gait.bob * CENTIMETRE * 4 * Math.PI) / moments;
        hips.slice(1).forEach((height, index) => {
          expect(Math.abs(height - hips[index]!), name).toBeLessThanOrEqual(steepest + 1e-9);
        });
      }
    }
  });

  it('Step: the gait tells the Step type: the figure leans the more the faster it goes, and holds its weapon by it', () => {
    const going = (stepType: StepType): FigurePose => goingOver(stepType)[0]!;
    expect(leanOf(poseOf())).toBeCloseTo(0, 9);
    expect(leanOf(going('cautious'))).toBeGreaterThan(0.02);
    expect(leanOf(going('standard'))).toBeGreaterThan(leanOf(going('cautious')) + 0.02);
    expect(leanOf(going('sprint'))).toBeGreaterThan(leanOf(going('standard')) + 0.05);

    for (const shot of SHOT_KINDS) {
      const hold = weaponHold(shot, 'vest');
      // Cautious step: its weapon is raised and level and points along its Facing, and its upper body is still: the
      // weapon rises and falls with its hips alone.
      const careful = goingOver('cautious', { shot });
      for (const figure of careful.filter((_, moment) => moment % 20 === 0)) {
        if (shot !== 'blade') {
          const barrel = barrelOf(figure);
          expect(barrel.ahead, shot).toBeCloseTo(1, 9);
          expect(barrel.up, shot).toBeCloseTo(0, 9);
        }
        expect(apart(handOf(figure, 'Right'), onWeapon(figure, hold.grip)), shot).toBeLessThan(0.005);
      }
      const muzzles = careful.map((figure) => muzzlePoint(figure).y);
      expect(most(muzzles) - least(muzzles), shot).toBeLessThanOrEqual(
        2 * GAITS.cautious.bob * CENTIMETRE + 1e-9,
      );
      // Standard step and Sprint step: its weapon is lowered, and the hand that fires it holds it.
      for (const stepType of ['standard', 'sprint'] as const) {
        for (const figure of goingOver(stepType, { shot }).filter((_, moment) => moment % 20 === 0)) {
          const name = `${shot}, ${stepType}`;
          expect(muzzlePoint(figure).y, name).toBeLessThan(SHOULDER_HEIGHT - 0.2);
          expect(barrelOf(figure).up, name).toBeLessThan(0);
          expect(apart(handOf(figure, 'Right'), onWeapon(figure, hold.grip)), name).toBeLessThan(0.005);
        }
      }
    }

    // Standard step: a long weapon is in both hands.
    const support = weaponHold('rifle', 'vest').support.lowered!;
    for (const figure of goingOver('standard').filter((_, moment) => moment % 20 === 0)) {
      const hand = handOf(figure, 'Left');
      const [x, y, z] = support;
      const nearest = Array.from({ length: 161 }, (_, step) =>
        apart(hand, onWeapon(figure, [x, y, z - step / 10])),
      );
      expect(least(nearest)).toBeLessThan(0.005);
    }
    // Sprint step: a long weapon is in the right hand alone, and the arms pump, each hand against the foot of its side.
    const sprinting = goingOver('sprint');
    const swings = sprinting.map((figure) => {
      expect(apart(handOf(figure, 'Left'), onWeapon(figure, support))).toBeGreaterThan(0.15);
      return {
        handLeft: seenBy(figure, handOf(figure, 'Left')).ahead,
        handRight: seenBy(figure, handOf(figure, 'Right')).ahead,
        footLeft: seenBy(figure, jointPoint(figure, 'footLeft')).ahead,
        footRight: seenBy(figure, jointPoint(figure, 'footRight')).ahead,
      };
    });
    const farthest = (foot: 'footLeft' | 'footRight') =>
      swings.reduce((best, swing) => (swing[foot] > best[foot] ? swing : best));
    expect(farthest('footLeft').handLeft).toBeLessThan(farthest('footLeft').handRight - 0.15);
    expect(farthest('footRight').handRight).toBeLessThan(farthest('footRight').handLeft - 0.15);
    for (const hand of ['handLeft', 'handRight'] as const) {
      const aheads = swings.map((swing) => swing[hand]);
      expect(most(aheads) - least(aheads), hand).toBeGreaterThan(0.3);
    }
  });

  it('Step: a figure comes into its gait from where it stood and out of it to where it stands, and keeps it between', () => {
    const standing = poseOf();
    for (const stepType of STEP_TYPES) {
      const inGait = poseOf({ stride: strideAt(WELL_GOING, stepType) });
      // It stands as it sets out and as it arrives.
      expectSameParts(poseOf({ stride: strideAt(0, stepType) }), standing);
      expectSameParts(poseOf({ stride: strideAt(0, stepType, 3) }), standing);
      expectSameParts(poseOf({ stride: strideAt(3, stepType, 0) }), standing);
      expectSameParts(poseOf({ stride: strideAt(-0.5, stepType) }), standing);
      // Past the ramp it is in the whole of its gait, however far it still goes.
      expectSameParts(poseOf({ stride: strideAt(WELL_GOING, stepType, GAIT_RAMP) }), inGait);
      expectSameParts(poseOf({ stride: strideAt(WELL_GOING, stepType, 5) }), inGait);
      // Its legs follow the ground it has covered: a cycle on, it is as it was.
      expectSameParts(poseOf({ stride: strideAt(WELL_GOING + cycleOf(stepType), stepType) }), inGait);
      // It comes into its gait gently, and out of it: it leans the more, the farther into the ramp it is.
      const ramp = [0, 0.2, 0.4, 0.6, 0.8, 1].map((share) => share * GAIT_RAMP);
      const into = ramp.map((covered) => leanOf(poseOf({ stride: strideAt(covered, stepType) })));
      const outOf = ramp.map((ahead) => leanOf(poseOf({ stride: strideAt(WELL_GOING, stepType, ahead) })));
      for (const leans of [into, outOf]) {
        expect(rising(leans), stepType).toBe(true);
        expect(new Set(leans).size, stepType).toBe(leans.length);
        expect(leans[0], stepType).toBeCloseTo(0, 9);
        expect(leans.at(-1), stepType).toBeCloseTo(leanOf(inGait), 9);
      }
    }
    // Standard step: one pace to a Tile, so a Tile on its two feet have changed places.
    const [here, next] = [poseOf({ stride: strideAt(2.3) }), poseOf({ stride: strideAt(3.3) })];
    for (const [foot, other] of [
      ['footLeft', 'footRight'],
      ['footRight', 'footLeft'],
    ] as const) {
      expect(seenBy(here, jointPoint(here, foot)).ahead).toBeCloseTo(
        seenBy(next, jointPoint(next, other)).ahead,
        9,
      );
      expect(jointPoint(here, foot).y).toBeCloseTo(jointPoint(next, other).y, 9);
    }
    expect(seenBy(here, jointPoint(here, 'footLeft')).ahead).not.toBeCloseTo(
      seenBy(here, jointPoint(here, 'footRight')).ahead,
      2,
    );
    // A figure that falls makes no Step.
    expectSameParts(poseOf({ fallen: 0.5, stride: strideAt(2.3, 'sprint') }), poseOf({ fallen: 0.5 }));
  });

  it('Fallen: a figure lies curled on the floor of its Tile, with its weapon beside it', () => {
    for (const build of FIGURE_BUILDS) {
      const tall = highestOf(cornersOf(poseOf({ build }), 'body'));
      for (const facing of FACINGS) {
        for (const shot of SHOT_KINDS) {
          const lying = poseOf({ build, shot, fallen: 1, facing: facingTurn(facing), raised: 1 });
          const name = `${build} with ${shot} facing ${facing}`;
          const body = cornersOf(lying, 'body');
          const weapon = cornersOf(lying, 'weapon');
          // The whole of it is on its Tile, to within the width of a finger.
          expect(outOfTile(lying, body), name).toBeLessThan(0.01);
          expect(outOfTile(lying, weapon), name).toBeLessThan(0.02);
          // It is on the floor and low: less than half as high as it stands.
          expect(lowestOf(body), name).toBeGreaterThan(-0.01);
          expect(lowestOf(body), name).toBeLessThan(0.02);
          expect(highestOf(body), name).toBeLessThan(tall / 2);
          // Its weapon lies flat on the floor.
          expect(lowestOf(weapon), name).toBeGreaterThan(-0.01);
          expect(highestOf(weapon), name).toBeLessThan(0.15);
          expect(Math.abs(barrelOf(lying).up), name).toBeLessThan(1e-9);
        }
      }
    }
    // A figure is no more than fallen.
    expectSameParts(poseOf({ fallen: 2 }), poseOf({ fallen: 1 }));
    expectSameParts(poseOf({ fallen: -1 }), poseOf({ fallen: 0 }));
  });

  it('Fallen: a figure collapses to the floor, lower all the way, and stays on the floor as it does', () => {
    for (const build of FIGURE_BUILDS) {
      const shares = Array.from({ length: 21 }, (_, step) => step / 20);
      const heights = shares.map((fallen) => {
        const corners = cornersOf(
          poseOf({ build, fallen, raised: 1, facing: facingTurn('southWest') }),
          'body',
        );
        // The lowest of it is on the floor, to within the thickness of a sole.
        expect(lowestOf(corners), `${build} at ${fallen}`).toBeGreaterThan(-0.01);
        expect(lowestOf(corners), `${build} at ${fallen}`).toBeLessThan(0.04);
        return highestOf(corners);
      });
      // As it tips over the edge of its foot it is no higher than a finger above where it stood, and from then on it
      // sinks, to within a finger as it settles onto its shoulder.
      heights.forEach((height, index) => {
        expect(height, `${build} at ${shares[index]}`).toBeLessThan(heights[0]! + 0.02);
        if (index >= 3) {
          expect(height, `${build} at ${shares[index]}`).toBeLessThanOrEqual(heights[index - 1]! + 0.015);
        }
      });
      expect(heights.at(-1)).toBeLessThan(heights[0]! / 2);
      // It lets go of its weapon, which is on the floor before the figure is.
      const half = poseOf({ build, fallen: 0.5, raised: 1 });
      expect(apart(handOf(half, 'Right'), onWeapon(half, weaponHold('rifle', build).grip))).toBeGreaterThan(
        0.1,
      );
      const late = poseOf({ build, fallen: 0.7, raised: 1 });
      expect(highestOf(cornersOf(late, 'weapon'))).toBeLessThan(0.2);
      expect(highestOf(cornersOf(late, 'body'))).toBeGreaterThan(0.6);
    }
  });

  it('Fire: a shot at a figure lands on the middle of its chest, and on its chest where it lies', () => {
    for (const build of FIGURE_BUILDS) {
      const standing = poseOf({ build, facing: facingTurn('west') });
      const chest = seenBy(standing, chestPoint(standing));
      expect(chest.left).toBeCloseTo(0, 9);
      expect(chest.ahead).toBeCloseTo(0, 9);
      // Below the shoulders and above the hips.
      expect(chest.up).toBeLessThan(SHOULDER_HEIGHT);
      expect(chest.up).toBeGreaterThan(jointPoint(standing, 'torso').y + 0.25);
      for (const facing of FACINGS) {
        const lying = poseOf({ build, fallen: 1, facing: facingTurn(facing) });
        const at = chestPoint(lying);
        expect(outOfTile(lying, [at])).toBeLessThan(0);
        expect(at.y).toBeGreaterThan(0.1);
        expect(at.y).toBeLessThan(0.5);
        // It is within the torso as it lies.
        const torso = figureParts(lying)
          .filter((part) => part.mesh === bodyMeshKey(build, 'torso'))
          .flatMap((part) => cornersOfMesh(figureMesh(part.mesh)).map((corner) => placedPoint(part, corner)));
        expect(at.x).toBeGreaterThan(least(torso.map((corner) => corner.x)));
        expect(at.x).toBeLessThan(most(torso.map((corner) => corner.x)));
        expect(at.z).toBeGreaterThan(least(torso.map((corner) => corner.z)));
        expect(at.z).toBeLessThan(most(torso.map((corner) => corner.z)));
        expect(at.y).toBeLessThan(highestOf(torso));
      }
    }
  });
});

describe('CSIM2: Combatants on the Map view, Release', () => {
  /** A figure this far into the Release of an Explosive, or this far back from it once it took effect. */
  const releasing = (
    delivery: Delivery,
    look: BlastLook,
    share: number,
    settled = 0,
    values: Partial<FigurePose> = {},
  ): FigurePose => poseOf({ release: { delivery, look, share, settled }, ...values });
  const middleOf = (shape: BlastShape): ScenePoint => ({
    x: (shape.from.x + shape.to.x) / 2,
    y: (shape.from.y + shape.to.y) / 2,
    z: (shape.from.z + shape.to.z) / 2,
  });

  it('thrown: it draws one hand back, swings it over its shoulder, and lets the Explosive go ahead of it', () => {
    const rest = poseOf();
    const shoulder = seenBy(rest, jointPoint(rest, 'upperArmLeft'));
    // Drawn back: its hand is behind its shoulder, with the Explosive in it.
    const wound = releasing('thrown', 'frag', 0.6);
    const back = seenBy(wound, handOf(wound, 'Left'));
    expect(back.ahead).toBeLessThan(shoulder.ahead - 0.1);
    // As the Release takes effect: its hand is ahead of its shoulder and above it.
    const letGo = releasing('thrown', 'frag', 0.999);
    const ahead = seenBy(letGo, handOf(letGo, 'Left'));
    expect(ahead.ahead).toBeGreaterThan(shoulder.ahead + 0.25);
    expect(ahead.up).toBeGreaterThan(shoulder.up);
    // The hand swings forward all the way from where it was drawn back.
    const swing = [0.7, 0.8, 0.9, 0.999].map(
      (share) => seenBy(rest, handOf(releasing('thrown', 'frag', share), 'Left')).ahead,
    );
    expect(rising(swing)).toBe(true);
    // Its other hand keeps its weapon where it holds it.
    for (const figure of [wound, letGo]) {
      expect(apart(handOf(figure, 'Right'), handOf(rest, 'Right'))).toBeLessThan(1e-9);
      expect(apart(muzzlePoint(figure), muzzlePoint(rest))).toBeLessThan(1e-9);
    }
    // The Explosive is in its hand until it lets go: a small dark ball, or a small can.
    const [ball] = heldShapes(wound);
    expect(heldShapes(wound)).toHaveLength(1);
    expect(ball).toMatchObject({ shape: 'ball', colour: 'frag' });
    expect(apart(middleOf(ball!), handOf(wound, 'Left'))).toBeLessThan(0.2);
    expect(heldShapes(releasing('thrown', 'incendiary', 0.6))).toMatchObject([
      { shape: 'cylinder', colour: 'can' },
    ]);
    expect(heldShapes(releasing('thrown', 'frag', 1))).toEqual([]);
    expect(heldShapes(releasing('thrown', 'frag', 1, 0.4))).toEqual([]);
    // It comes back to how it holds itself once the Release took effect.
    expectSameParts(releasing('thrown', 'frag', 1, 1), rest);
    expectSameParts(releasing('thrown', 'frag', 0), rest);
  });

  it('launched: it lifts a tube to its shoulder and launches from it', () => {
    const rest = poseOf({ facing: facingTurn('east') });
    const tubeOf = (share: number, settled = 0): BlastShape => {
      const shapes = heldShapes(releasing('launched', 'rocket', share, settled, { facing: rest.facing }));
      expect(shapes).toHaveLength(1);
      expect(shapes[0]).toMatchObject({ shape: 'cylinder', colour: 'tube' });
      return shapes[0]!;
    };
    const lengthOfTube = (tube: BlastShape): number => apart(tube.from, tube.to);
    // As it starts, the tube is beside its hip and points down.
    const low = tubeOf(0.05);
    expect(middleOf(low).y).toBeLessThan(SHOULDER_HEIGHT - 0.25);
    expect(Math.abs(low.to.y - low.from.y)).toBeGreaterThan(0.5);
    // Lifted, it lies level on its shoulder and points along its Facing, to the east.
    const high = tubeOf(0.8);
    expect(Math.abs(high.to.y - high.from.y)).toBeLessThan(0.01);
    expect(middleOf(high).y).toBeGreaterThan(SHOULDER_HEIGHT - 0.05);
    expect(high.to.x - high.from.x).toBeCloseTo(lengthOfTube(high), 6);
    expect(lengthOfTube(high)).toBeCloseTo(84 * CENTIMETRE, 9);
    // The tube rises all the way as it is lifted.
    expect(rising([0.05, 0.2, 0.35, 0.5, 0.55].map((share) => middleOf(tubeOf(share)).y))).toBe(true);
    // Once it has launched, it lowers the tube again.
    expect(middleOf(tubeOf(1, 0.5)).y).toBeLessThan(middleOf(high).y - 0.2);
    // Its other hand keeps its weapon where it holds it.
    const lifted = releasing('launched', 'rocket', 0.8, 0, { facing: rest.facing });
    expect(apart(handOf(lifted, 'Right'), handOf(rest, 'Right'))).toBeLessThan(1e-9);
  });

  it('set: it goes down and sets the Explosive on the floor of its Tile', () => {
    // How far down it is: it goes down as the Release starts, stays down, and comes up once it took effect.
    expect(setDown({ share: 0, settled: 0 })).toBe(0);
    expect(setDown({ share: 0.5, settled: 0 })).toBe(1);
    expect(setDown({ share: 1, settled: 0 })).toBe(1);
    expect(setDown({ share: 1, settled: 1 })).toBe(0);
    expect(rising([0, 0.1, 0.2, 0.3, 0.4, 0.5].map((share) => setDown({ share, settled: 0 })))).toBe(true);
    expect(rising([1, 0.75, 0.5, 0.25, 0.01].map((settled) => setDown({ share: 1, settled })))).toBe(true);
    // Down, with the Explosive in its hand: the hand reaches down toward the floor ahead of it, as far as it can.
    const down = releasing('set', 'charge', 0.6, 0, { kneel: 0.6 });
    const kneeling = poseOf({ kneel: 0.6 });
    const hand = seenBy(down, handOf(down, 'Left'));
    expect(hand.up).toBeLessThan(0.4);
    expect(hand.up).toBeLessThan(seenBy(kneeling, handOf(kneeling, 'Left')).up);
    expect(hand.ahead).toBeGreaterThan(0);
    const [held] = heldShapes(down);
    expect(heldShapes(down)).toHaveLength(1);
    expect(held).toMatchObject({ shape: 'box', colour: 'pack' });
    expect(apart(middleOf(held!), handOf(down, 'Left'))).toBeLessThan(0.25);
    // Set down: the Explosive lies on the floor at the middle of its Tile, where it bursts.
    const [lying] = heldShapes(releasing('set', 'charge', 0.8, 0, { kneel: 0.6 }));
    expect(lying).toMatchObject({ shape: 'box', colour: 'pack' });
    expect(middleOf(lying!).x).toBeCloseTo(3.5, 9);
    expect(middleOf(lying!).z).toBeCloseTo(4.5, 9);
    expect(middleOf(lying!).y).toBeGreaterThan(0);
    expect(middleOf(lying!).y).toBeLessThan(0.2);
    // From the moment its Release takes effect, the Explosive is drawn as one under way, and not with the figure.
    expect(heldShapes(releasing('set', 'charge', 1))).toEqual([]);
    expect(heldShapes(releasing('set', 'charge', 1, 0.5))).toEqual([]);
  });

  it('a figure that makes no Release, or that lies, holds nothing beside its weapon', () => {
    expect(heldShapes(poseOf())).toEqual([]);
    expect(heldShapes(poseOf({ release: null }))).toEqual([]);
    expect(heldShapes(releasing('thrown', 'frag', 0.6, 0, { fallen: 1 }))).toEqual([]);
    expectSameParts(releasing('thrown', 'frag', 0.6, 0, { fallen: 1 }), poseOf({ fallen: 1 }));
  });
});
