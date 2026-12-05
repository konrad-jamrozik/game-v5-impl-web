/**
 * Tests of CSIM2, Combatants on the Map view: the figure of a Combatant as plain values: the kit its parts are
 * modelled with, the parts of each build and each weapon, and where the rig places them in a pose, on the modules that
 * decide them without a browser.
 */
import { describe, expect, it } from 'vite-plus/test';
import { FACINGS } from '../../src/engine/index.ts';
import { shotFamily, type ShotKind } from '../../src/web/combat-replay.ts';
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
  SHOULDER_HEIGHT,
  STRIDE,
  chestPoint,
  figureParts,
  jointPoint,
  muzzlePoint,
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
  aim: null,
  ...values,
});

/** A Step this far along: one of a row of Steps, unless `values` say that it starts or ends at rest. */
const strideAt = (share: number, values: Partial<FigureStride> = {}): FigureStride => ({
  share,
  length: 1,
  fromRest: false,
  toRest: false,
  ...values,
});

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
  return placedPoint(partOf(figure, `forearm${side}`), [0, -skeletonOf(figure.build).forearm / 100, 0]);
}

/** A point of the weapon of a figure, given in centimetres in the frame of the weapon, as a point of the scene. */
function onWeapon(figure: FigurePose, point: Vec3): ScenePoint {
  return placedPoint(partOf(figure, 'weapon'), [point[0] / 100, point[1] / 100, point[2] / 100]);
}

const apart = (a: ScenePoint, b: ScenePoint): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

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

  it('builds a box of flat faces that face away from its middle, in metres around the point it turns on', () => {
    const part = partBuilder();
    part.material(3);
    part.box([0, 10, 0], [20, 30, 40]);
    const mesh = part.build([0, 10, 0]);
    const corners = cornersOfMesh(mesh);
    expect(least(corners.map((corner) => corner[0]))).toBeCloseTo(-0.1);
    expect(most(corners.map((corner) => corner[0]))).toBeCloseTo(0.1);
    expect(least(corners.map((corner) => corner[1]))).toBeCloseTo(-0.15);
    expect(most(corners.map((corner) => corner[1]))).toBeCloseTo(0.15);
    expect(least(corners.map((corner) => corner[2]))).toBeCloseTo(-0.2);
    expect(most(corners.map((corner) => corner[2]))).toBeCloseTo(0.2);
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
    expect(most(corners.map((corner) => corner[1]))).toBeCloseTo(0.2);
    expect(most(corners.map((corner) => corner[0]))).toBeCloseTo(0.1);
    corners.forEach((corner, index) => {
      // Each corner says a direction of the length 1, away from the middle.
      expect(lengthOf(normals[index]!)).toBeCloseTo(1, 5);
      expect(dot(normals[index]!, corner)).toBeGreaterThan(0);
    });
    // Its side shares its corners between its triangles, where a box gives each face its own.
    expect(mesh.indices.length).toBeGreaterThan(corners.length * 3);

    // A box 40 long ahead, turned to the left and moved a metre to the left, is 40 long from side to side there.
    const framed = partBuilder();
    framed.frame(turnY(90), [100, 0, 0]);
    framed.box([0, 0, 0], [20, 30, 40]);
    const placed = cornersOfMesh(framed.build([0, 0, 0]));
    expect(least(placed.map((corner) => corner[0]))).toBeCloseTo(0.8);
    expect(most(placed.map((corner) => corner[0]))).toBeCloseTo(1.2);
    expect(most(placed.map((corner) => corner[2]))).toBeCloseTo(0.1);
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
      expect(muzzle[2] / 100, shot).toBeCloseTo(most(along), 2);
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
    const shapes = new Set(SHOT_KINDS.map((shot) => weaponMesh(shot).positions.join(',')));
    expect(shapes.size).toBe(SHOT_KINDS.length);
  });
});

describe('CSIM2: Combatants on the Map view, a figure in its pose', () => {
  it('a figure is the parts of its body and then its weapon, each turned and placed', () => {
    for (const build of FIGURE_BUILDS) {
      for (const shot of ['rifle', 'laser_pistol'] as const) {
        for (const values of [
          {},
          { raised: 1, kick: 0.5 },
          { stride: strideAt(0.4) },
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
        expect(hips.up).toBeCloseTo(skeletonOf(build).root[1] / 100, 9);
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
      expect(moved, shot).toBeCloseTo(hold.kickBack / 100, 2);
    }
    expectSameParts(poseOf({ raised: 1, kick: 4 }), poseOf({ raised: 1, kick: 1 }));
    expectSameParts(poseOf({ raised: 1, kick: -2 }), poseOf({ raised: 1, kick: 0 }));
  });

  it('Step: a figure makes two paces to a Step, each foot planted on the floor while the other swings ahead', () => {
    const ankle = skeletonOf('vest').ankle.left[1] / 100;
    // The figure glides one Tile south over the Step, as the place of a Combatant that makes a Step does.
    const walking = (share: number, values: Partial<FigureStride> = {}): FigurePose =>
      poseOf({ y: 4 + share, stride: strideAt(share, values) });
    const shares = Array.from({ length: 41 }, (_, step) => step / 40);
    for (const side of ['Left', 'Right'] as const) {
      const foot = `foot${side}` as const;
      const places = shares.map((share) => jointPoint(walking(share), foot));
      // Planted, it stays where it is on the floor while the figure moves on; swinging, it is off the floor.
      const planted = places.filter((place) => place.y < ankle + 1e-6);
      const swinging = places.filter((place) => place.y >= ankle + 1e-6);
      expect(planted.length, side).toBeGreaterThanOrEqual(19);
      expect(swinging.length, side).toBeGreaterThanOrEqual(19);
      // One stretch on the floor and one off it, so each foot makes one pace, and the two make two.
      const changes = places.filter(
        (place, index) => index > 0 && place.y < ankle + 1e-6 !== places[index - 1]!.y < ankle + 1e-6,
      );
      expect(changes.length, side).toBeLessThanOrEqual(2);
      const spots = new Set(planted.map((place) => place.z.toFixed(6)));
      expect(spots.size, side).toBeLessThanOrEqual(2);
      expect(most(swinging.map((place) => place.y)) - ankle, side).toBeCloseTo(STRIDE.lift / 100, 2);
      // It never goes back over the floor.
      const ahead = places.map((place) => place.z);
      ahead.slice(1).forEach((z, index) => {
        expect(z, side).toBeGreaterThanOrEqual(ahead[index]! - 1e-9);
      });
    }
    // The feet are farthest apart twice: half the length of the Step, once with each foot ahead.
    const gap = (share: number, length = 1): number => {
      const figure = poseOf({ stride: strideAt(share, { length }) });
      return jointPoint(figure, 'footRight').z - jointPoint(figure, 'footLeft').z;
    };
    expect(gap(0.25)).toBeCloseTo(0.5, 9);
    expect(gap(0.75)).toBeCloseTo(-0.5, 9);
    expect(gap(0)).toBeCloseTo(0, 9);
    expect(gap(0.5)).toBeCloseTo(0, 9);
    // A Step to a Tile that touches at a corner is longer, and so are its paces, to within the lift of the rear heel.
    expect(gap(0.25, Math.SQRT2)).toBeGreaterThan(0.6);
    expect(Math.abs(gap(0.25, Math.SQRT2) - Math.SQRT2 / 2)).toBeLessThan(0.03);
    for (const build of FIGURE_BUILDS) {
      for (const share of shares) {
        const figure = poseOf({ build, stride: strideAt(share) });
        // It stays on the floor and walks upright: its hips sink, by no more than a few centimetres.
        expect(lowestOf(cornersOf(figure, 'body')), `${build} at ${share}`).toBeCloseTo(0, 3);
        expect(jointPoint(figure, 'torso').y, `${build} at ${share}`).toBeLessThanOrEqual(
          jointPoint(poseOf({ build }), 'torso').y + 1e-9,
        );
        expect(jointPoint(figure, 'torso').y, `${build} at ${share}`).toBeGreaterThanOrEqual(
          jointPoint(poseOf({ build }), 'torso').y - STRIDE.sink / 100 - 1e-9,
        );
      }
    }
  });

  it('Step: a figure comes into its stride from rest and out of it to rest, and keeps it from Step to Step', () => {
    const standing = poseOf();
    expectSameParts(poseOf({ stride: strideAt(0, { fromRest: true }) }), standing);
    expectSameParts(poseOf({ stride: strideAt(1, { toRest: true }) }), standing);
    expectSameParts(poseOf({ stride: strideAt(0, { fromRest: true, toRest: true }) }), standing);
    // In the middle of a Step it strides as far whether it started at rest or not.
    expectSameParts(
      poseOf({ stride: strideAt(0.5, { fromRest: true, toRest: true }) }),
      poseOf({ stride: strideAt(0.5) }),
    );
    // Between two Steps of a row it does not stand: the end of one is the start of the next.
    expectSameParts(poseOf({ stride: strideAt(1) }), poseOf({ stride: strideAt(0) }));
    expect(jointPoint(poseOf({ stride: strideAt(0) }), 'footRight').y).toBeGreaterThan(
      jointPoint(standing, 'footRight').y + 0.05,
    );
    // It comes into its stride gently: its feet are the farther apart the farther into the ramp it is.
    const gaps = [0, 0.05, 0.1, 0.15, 0.2, 0.25].map((share) => {
      const figure = poseOf({ stride: strideAt(share, { fromRest: true }) });
      return Math.abs(jointPoint(figure, 'footRight').z - jointPoint(figure, 'footLeft').z);
    });
    expect(gaps.toSorted((a, b) => a - b)).toEqual(gaps);
    expect(gaps[0]).toBeCloseTo(0, 9);
    expect(gaps.at(-1)).toBeCloseTo(0.5, 9);
    // A share out of a Step is the nearest end of it.
    expectSameParts(poseOf({ stride: strideAt(-0.5, { fromRest: true }) }), standing);
    expectSameParts(poseOf({ stride: strideAt(1.5, { toRest: true }) }), standing);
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
