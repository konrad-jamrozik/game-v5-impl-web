/**
 * CSIM, Combatants on the Map view; TCOMBAT, Bodies, Bodies of a Game build: the bodies of the rules, made from the
 * figure by which a Combatant is drawn, so that a shot hits what is seen. For each figure, i.e. what it wears, as what
 * it holds its weapon, and whether the weapon is lowered, at the hip, or raised, and for each way it holds itself, i.e.
 * standing, Kneeling, kneeling up, or lying low, with each of the 8 Facings, with no Lean or with one of the four, a
 * body is the Voxels whose middle lies
 * in the figure as it stands still in that way, without the weapon. The figure is the same from each quarter turn, so
 * the bodies of two Facings are made, and the engine turns them to the others.
 *
 * `npm run bodies:generate` writes what this makes to `src/engine/mechanics/tactical-combat/generated/bodies.ts`, which
 * the engine reads; the engine never reads the figure. The Map view draws a Combatant in the very poses this takes:
 * `kneelingDrop` and `leanReach` of `combat-model.ts` say how far a figure is down and how far out it leans, here as
 * there. Nothing here reads the page.
 */
import {
  BODY_BUILDS,
  BODY_HOLDS,
  BODY_STANCES,
  DATA_FACINGS,
  DIRECTIONS,
  TILE_VOXELS,
  WEAPON_CARRIES,
  type BodyFigure,
  type BodyHold,
  type BodyStance,
  type Direction,
  type Facing,
} from '../../engine/index.ts';
import type { ShotKind } from '../shots.ts';
import { kneelingDrop, leanReach } from './combat-model.ts';
import { facingTurn, type FigurePose } from './combat-view.ts';
import { figureMesh, weaponMeshKey } from './figure-parts.ts';
import { figureParts } from './figure-rig.ts';
import { VOXEL } from './map-model.ts';

/** The weapon a figure holds while the bodies of a hold are made. Those of one hold put the arms nearly the same. */
const SHOT_OF_HOLD: Readonly<Record<BodyHold, ShotKind>> = {
  pistol: 'light_pistol',
  submachineGun: 'submachine_gun',
  longWeapon: 'rifle',
};

/**
 * CSIM, Combatants on the Map view: a figure as it stands still in one way a Combatant holds itself, on the Tile in
 * column 0 of row 0.
 */
export function bodyPose(
  figure: BodyFigure,
  stance: BodyStance,
  facing: Facing,
  lean: Direction | null,
): FigurePose {
  return {
    id: 'body',
    side: 'agents',
    x: 0,
    y: 0,
    facing: facingTurn(facing),
    ring: null,
    build: figure.build,
    shot: SHOT_OF_HOLD[figure.hold],
    stride: null,
    raised: figure.carry === 'raised' ? 1 : 0,
    hip: figure.carry === 'atHip' ? 1 : 0,
    kick: 0,
    fallen: 0,
    kneel: stance === 'standing' ? 0 : kneelingDrop(stance === 'kneelingUp', stance === 'low'),
    lean: lean === null ? null : leanReach(lean, facing),
    aim: null,
  };
}

/**
 * The line up through the middle of a Voxel column is taken this far east and south of that middle, in Voxels, so that
 * it runs along no edge and through no corner of a triangle of the figure, e.g. on the plane that halves a part.
 */
const ASIDE = { x: 1.37e-7, y: 2.71e-7 } as const;

/** A body reaches no higher than this many Voxels, so that one machine word holds a Voxel column of it. */
const HEIGHT_MOST = 32;

/** The Voxels of one figure: for each Voxel column, by its place toward east and toward south, the heights it fills, as bits. */
type Columns = Map<number, number>;

/** Places of Voxel columns are whole numbers this far around the Tile of the figure, so that one number names one. */
const SPAN = 1024;
const placeOf = (x: number, y: number): number => (y + SPAN / 2) * SPAN + (x + SPAN / 2);

/**
 * The Voxels whose middle lies in the shapes of one part of a figure. `corners` are the corners of the part in Voxels,
 * as `x` toward east, `y` toward south, and `z` up, one after the other. Each shape is closed, so the line up through
 * the middle of a Voxel column enters and leaves it in turn, and a Voxel is in the shape when its middle lies between
 * an entry and the leaving after it.
 */
function fill(columns: Columns, corners: Float64Array, indices: Uint32Array, shapes: Uint32Array): void {
  for (let shape = 0; shape < shapes.length; shape += 1) {
    const from = shapes[shape] as number;
    const to = shape + 1 < shapes.length ? (shapes[shape + 1] as number) : indices.length;
    const crossed = new Map<number, number[]>();
    for (let at = from; at + 2 < to; at += 3) {
      const a = (indices[at] as number) * 3;
      const b = (indices[at + 1] as number) * 3;
      const c = (indices[at + 2] as number) * 3;
      const [ax, ay, az] = [corners[a] as number, corners[a + 1] as number, corners[a + 2] as number];
      const [bx, by, bz] = [corners[b] as number, corners[b + 1] as number, corners[b + 2] as number];
      const [cx, cy, cz] = [corners[c] as number, corners[c + 1] as number, corners[c + 2] as number];
      const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
      if (area === 0) {
        continue;
      }
      const west = Math.floor(Math.min(ax, bx, cx) - 0.5 - ASIDE.x);
      const east = Math.floor(Math.max(ax, bx, cx) - 0.5 - ASIDE.x);
      const north = Math.floor(Math.min(ay, by, cy) - 0.5 - ASIDE.y);
      const south = Math.floor(Math.max(ay, by, cy) - 0.5 - ASIDE.y);
      for (let y = north; y <= south; y += 1) {
        for (let x = west; x <= east; x += 1) {
          const px = x + 0.5 + ASIDE.x;
          const py = y + 0.5 + ASIDE.y;
          // How far the line is toward b and toward c, as shares of the triangle.
          const u = ((px - ax) * (cy - ay) - (cx - ax) * (py - ay)) / area;
          const v = ((bx - ax) * (py - ay) - (px - ax) * (by - ay)) / area;
          if (u < 0 || v < 0 || u + v > 1) {
            continue;
          }
          const place = placeOf(x, y);
          const heights = crossed.get(place) ?? [];
          heights.push(az + u * (bz - az) + v * (cz - az));
          crossed.set(place, heights);
        }
      }
    }
    for (const [place, heights] of crossed) {
      if (heights.length % 2 !== 0) {
        throw new Error('A shape of the figure is not closed where the line of a Voxel column crosses it');
      }
      heights.sort((one, other) => one - other);
      let filled = columns.get(place) ?? 0;
      for (let pair = 0; pair + 1 < heights.length; pair += 2) {
        const low = heights[pair] as number;
        const high = heights[pair + 1] as number;
        for (let z = Math.max(0, Math.floor(low)); z + 0.5 < high; z += 1) {
          if (z + 0.5 > low) {
            if (z >= HEIGHT_MOST) {
              throw new Error(`The figure reaches higher than ${HEIGHT_MOST} Voxels`);
            }
            filled = (filled | (1 << z)) >>> 0;
          }
        }
      }
      if (filled !== 0) {
        columns.set(place, filled);
      }
    }
  }
}

/**
 * TCOMBAT, Bodies: one body: the Voxels whose middle lies in a figure in a pose, without its weapon, in the form in
 * which `generated/bodies.ts` holds a body: the rectangle of its Voxel columns as `x0,y0,width,depth`, where `x0` and
 * `y0` are in Voxels east and south of the north-west corner of the Tile of the figure, a colon, and its places row by
 * row from the north, each from the west, separated by commas. A place is its runs of Voxels that stand over one
 * another, each as two digits of base 36: the height at which the run starts, and the height at which it ends.
 */
export function bodyOfPose(pose: FigurePose): string {
  const columns: Columns = new Map();
  const weapon = weaponMeshKey(pose.shot);
  const perMetre = 1 / VOXEL;
  for (const part of figureParts(pose)) {
    if (part.mesh === weapon) {
      continue;
    }
    const mesh = figureMesh(part.mesh);
    const m = part.matrix;
    const corners = new Float64Array(mesh.positions.length);
    for (let at = 0; at < mesh.positions.length; at += 3) {
      const [x, y, z] = [
        mesh.positions[at] as number,
        mesh.positions[at + 1] as number,
        mesh.positions[at + 2] as number,
      ];
      // The scene has east as +x, up as +y, and south as +z, in metres; a Tile is `TILE_VOXELS` Voxels wide.
      const east = (m[0] as number) * x + (m[4] as number) * y + (m[8] as number) * z + (m[12] as number);
      const up = (m[1] as number) * x + (m[5] as number) * y + (m[9] as number) * z + (m[13] as number);
      const south = (m[2] as number) * x + (m[6] as number) * y + (m[10] as number) * z + (m[14] as number);
      corners[at] = (east - pose.x) * TILE_VOXELS;
      corners[at + 1] = (south - pose.y) * TILE_VOXELS;
      corners[at + 2] = up * perMetre;
    }
    fill(columns, corners, mesh.indices, mesh.shapes);
  }
  let [west, east, north, south] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const place of columns.keys()) {
    const x = (place % SPAN) - SPAN / 2;
    const y = Math.floor(place / SPAN) - SPAN / 2;
    west = Math.min(west, x);
    east = Math.max(east, x);
    north = Math.min(north, y);
    south = Math.max(south, y);
  }
  if (columns.size === 0) {
    throw new Error('The figure fills no Voxel');
  }
  const places: string[] = [];
  for (let y = north; y <= south; y += 1) {
    for (let x = west; x <= east; x += 1) {
      const filled = columns.get(placeOf(x, y)) ?? 0;
      let runs = '';
      let from = -1;
      for (let z = 0; z <= HEIGHT_MOST; z += 1) {
        const here = z < HEIGHT_MOST && ((filled >>> z) & 1) === 1;
        if (here && from < 0) {
          from = z;
        } else if (!here && from >= 0) {
          runs += from.toString(36) + z.toString(36);
          from = -1;
        }
      }
      places.push(runs);
    }
  }
  return `${west},${north},${east - west + 1},${south - north + 1}:${places.join(',')}`;
}

/**
 * TCOMBAT, Bodies, Bodies of a Game build: the bodies the engine reads, in the order in which it finds one: each build;
 * within each, each hold; within each, the weapon lowered, at the hip, and raised; within each, standing, Kneeling,
 * kneeling up, and lying low; within each the Facings of `DATA_FACINGS`; and within each of those no Lean, and then a
 * Lean toward north, east, south, and west.
 */
export function bodyData(): string[] {
  const figures = BODY_BUILDS.flatMap((build) =>
    BODY_HOLDS.flatMap((hold) => WEAPON_CARRIES.map((carry): BodyFigure => ({ build, hold, carry }))),
  );
  return figures.flatMap((figure) =>
    BODY_STANCES.flatMap((stance) =>
      DATA_FACINGS.flatMap((facing) =>
        [null, ...DIRECTIONS].map((lean) => bodyOfPose(bodyPose(figure, stance, facing, lean))),
      ),
    ),
  );
}

/** The text of `src/engine/mechanics/tactical-combat/generated/bodies.ts` that holds some bodies. */
export function bodiesFileText(bodies: readonly string[]): string {
  return [
    '/**',
    ' * TCOMBAT, Bodies, Bodies of a Game build: the bodies, as `npm run bodies:generate` makes them from the figure by',
    ' * which a Combatant is drawn; see `src/web/tactical-combat/body-voxels.ts`. Never edit this file by hand.',
    ' *',
    ' * Each text is one body: the rectangle of its Voxel columns as `x0,y0,width,depth`, a colon, and its places row by',
    ' * row from the north, each from the west, separated by commas. A place is its runs of Voxels that stand over one',
    ' * another, each as two digits of base 36: the height at which the run starts, and the height at which it ends.',
    ' */',
    'export const BODY_DATA: readonly string[] = [',
    ...bodies.map((body) => `  '${body}',`),
    '];',
    '',
  ].join('\n');
}
