/**
 * CSIM2, Combatants on the Map view: the kit the parts of a figure are modelled with. A part is a set of rounded
 * shapes, each a skin stretched over a row of cross-sections: a tube along a line of points, an upright column, an
 * ellipsoid, a slab with rounded corners, and a box. The kit knows nothing of a figure: `figure-parts.ts` models the
 * body and the weapons with it, and the scene in `map-scene.ts` draws what it builds.
 *
 * A part is modelled in centimetres of the model, see `CENTIMETRE`, with +y up and +z ahead of the figure, and built
 * in metres. Nothing here reads the page, so a part is built and tested without a browser.
 */

export type Vec3 = readonly [number, number, number];
/** A rotation, by its rows. */
export type Mat3 = readonly [Vec3, Vec3, Vec3];

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const times = (a: Vec3, by: number): Vec3 => [a[0] * by, a[1] * by, a[2] * by];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const lengthOf = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
/** The vector of the length 1 along a vector; a vector of no length stays as it is. */
export function unit(a: Vec3): Vec3 {
  const length = lengthOf(a);
  return length < 1e-9 ? a : times(a, 1 / length);
}
/** The point a share of the way from one point to another. */
export const mix = (a: Vec3, b: Vec3, share: number): Vec3 => [
  a[0] + (b[0] - a[0]) * share,
  a[1] + (b[1] - a[1]) * share,
  a[2] + (b[2] - a[2]) * share,
];

export const X: Vec3 = [1, 0, 0];
export const Y: Vec3 = [0, 1, 0];
export const Z: Vec3 = [0, 0, 1];
export const ORIGIN: Vec3 = [0, 0, 0];
export const IDENTITY: Mat3 = [X, Y, Z];

export const turned = (by: Mat3, v: Vec3): Vec3 => [dot(by[0], v), dot(by[1], v), dot(by[2], v)];
/** The rotation that makes the second rotation and then the first. */
export function after(first: Mat3, second: Mat3): Mat3 {
  const column = (index: 0 | 1 | 2): Vec3 => [second[0][index], second[1][index], second[2][index]];
  const columns = [column(0), column(1), column(2)] as const;
  const row = (r: Vec3): Vec3 => [dot(r, columns[0]), dot(r, columns[1]), dot(r, columns[2])];
  return [row(first[0]), row(first[1]), row(first[2])];
}

const radians = (degrees: number): number => (degrees * Math.PI) / 180;
/** A turn around the axis from side to side, in degrees: a positive one brings what points ahead down. */
export function turnX(degrees: number): Mat3 {
  const c = Math.cos(radians(degrees));
  const s = Math.sin(radians(degrees));
  return [
    [1, 0, 0],
    [0, c, -s],
    [0, s, c],
  ];
}
/** A turn around the upright axis, in degrees: a positive one brings what points ahead to the left. */
export function turnY(degrees: number): Mat3 {
  const c = Math.cos(radians(degrees));
  const s = Math.sin(radians(degrees));
  return [
    [c, 0, s],
    [0, 1, 0],
    [-s, 0, c],
  ];
}
/** A turn around the axis from back to front, in degrees: a positive one brings what points left up. */
export function turnZ(degrees: number): Mat3 {
  const c = Math.cos(radians(degrees));
  const s = Math.sin(radians(degrees));
  return [
    [c, -s, 0],
    [s, c, 0],
    [0, 0, 1],
  ];
}
/** The turns of a shape, in degrees around x, y, and z: around z first, then x, then y. */
export const turns = (by: Vec3): Mat3 => after(turnY(by[1]), after(turnX(by[0]), turnZ(by[2])));

/** The shortest turn that brings one direction to another; both have the length 1. */
export function turnFromTo(from: Vec3, to: Vec3): Mat3 {
  const axis = cross(from, to);
  const sin = lengthOf(axis);
  const cos = dot(from, to);
  if (sin < 1e-9) {
    if (cos > 0) {
      return IDENTITY;
    }
    // Straight back: half a turn around any axis square to it.
    const square = unit(cross(from, Math.abs(from[0]) < 0.9 ? X : Y));
    return halfTurn(square);
  }
  const [x, y, z] = times(axis, 1 / sin);
  const t = 1 - cos;
  return [
    [t * x * x + cos, t * x * y - sin * z, t * x * z + sin * y],
    [t * x * y + sin * z, t * y * y + cos, t * y * z - sin * x],
    [t * x * z - sin * y, t * y * z + sin * x, t * z * z + cos],
  ];
}

function halfTurn(axis: Vec3): Mat3 {
  const [x, y, z] = axis;
  return [
    [2 * x * x - 1, 2 * x * y, 2 * x * z],
    [2 * x * y, 2 * y * y - 1, 2 * y * z],
    [2 * x * z, 2 * y * z, 2 * z * z - 1],
  ];
}

// ---------------------------------------------------------------------------------------------------------------
// Parts

/**
 * One part of a figure as it is drawn: its corners, which way its surface faces at each, what each is made of, as
 * the place of its material in a list the modeller keeps, and its triangles, three corners each, counter-clockwise as
 * seen from outside. In metres, around the point the part turns on.
 */
export interface PartMesh {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly materials: Uint8Array;
  readonly indices: Uint32Array;
  /**
   * Where the triangles of each shape of the part start among `indices`, in the order the shapes were made. Each shape
   * is a skin closed at both ends, so a point lies in the part when it lies within the triangles of one of them.
   */
  readonly shapes: Uint32Array;
}

/**
 * CSIM2, Symbols, Combatant outlines: for each corner of a part, the mean of the normals of all the corners at its
 * point, so that a part grown along them stays whole where two of its faces meet at an edge.
 */
export function outwardNormals(mesh: Pick<PartMesh, 'positions' | 'normals'>): Float32Array {
  const { positions, normals } = mesh;
  const places = Array.from({ length: positions.length / 3 }, (_, corner) =>
    [0, 1, 2].map((axis) => Math.round((positions[corner * 3 + axis] ?? 0) * 1e5)).join(','),
  );
  const sums = new Map<string, [number, number, number]>();
  places.forEach((place, corner) => {
    const sum = sums.get(place) ?? [0, 0, 0];
    for (const axis of [0, 1, 2] as const) {
      sum[axis] += normals[corner * 3 + axis] ?? 0;
    }
    sums.set(place, sum);
  });
  const outward = new Float32Array(normals.length);
  places.forEach((place, corner) => {
    outward.set(unit(sums.get(place) ?? ORIGIN), corner * 3);
  });
  return outward;
}

/** One cross-section of a skin: its middle, its two axes, and how far it reaches along each. */
export interface Station {
  readonly c: Vec3;
  readonly u: Vec3;
  readonly v: Vec3;
  readonly ru: number;
  readonly rv: number;
}

/**
 * How a skin is made: `n` corners to a cross-section; `exp` 2 makes each an ellipse, more makes it a rounded
 * rectangle, and Infinity with 4 corners a rectangle; `phase` turns the corners around the middle; and `flat` gives
 * each face its own direction, as a box has, where a rounded shape is smooth.
 */
export interface SkinLook {
  readonly n?: number;
  readonly exp?: number;
  readonly phase?: number;
  readonly flat?: boolean;
}

/** A point of a tube: where it passes and how far it reaches to its two sides. */
export interface TubePoint {
  readonly p: Vec3;
  readonly r: readonly [number, number];
}

export interface PartBuilder {
  /** What the shapes made from now on are made of. */
  material(index: number): void;
  /** The shapes made from now on are placed in this frame: turned, and then moved. */
  frame(turn: Mat3, origin: Vec3): void;
  /** A skin stretched over a row of cross-sections, closed at both ends. */
  skin(stations: readonly Station[], look?: SkinLook): void;
  /** A tube through points; each cross-section is square to the way the tube runs, with `hint` across it. */
  tube(points: readonly TubePoint[], look?: SkinLook & { readonly hint?: Vec3 }): void;
  /** An upright shape from rows of height, reach to the side, reach ahead, and how far ahead its middle is. */
  column(profile: readonly (readonly [number, number, number, number?])[], look?: SkinLook): void;
  /** An ellipsoid, or the part of it between two heights, each from -1 at its bottom to 1 at its top. */
  ellipsoid(
    centre: Vec3,
    reach: Vec3,
    look?: SkinLook & { readonly from?: number; readonly to?: number; readonly turn?: Mat3 },
  ): void;
  /** A slab with rounded corners, by its middle and its size. */
  pad(centre: Vec3, size: Vec3, look?: { readonly exp?: number; readonly turns?: Vec3 }): void;
  /** A box, by its middle, its size, and its turns. */
  box(centre: Vec3, size: Vec3, by?: Vec3): void;
  /** The part, around the point it turns on. */
  build(pivot: Vec3): PartMesh;
}

/** A cross-section has this many corners unless it says otherwise, and an ellipsoid this many rings. */
const CORNERS = 12;
const RINGS = 6;

/**
 * CSIM2, Drawing of the Pieces: a figure is as high as the 27 Voxels of a standing body, i.e. 1.8 metres. A figure in
 * a vest and a helmet is modelled 185 centimetres high, so a centimetre of the model is built this many metres long,
 * and everything of a figure and its weapon keeps its proportions.
 */
export const CENTIMETRE = 1.8 / 185;

export function partBuilder(): PartBuilder {
  const positions: number[] = [];
  const normals: number[] = [];
  const materials: number[] = [];
  const indices: number[] = [];
  const shapes: number[] = [];
  let made = 0;
  let turn: Mat3 = IDENTITY;
  let origin: Vec3 = ORIGIN;

  const placed = (point: Vec3): Vec3 => add(turned(turn, point), origin);
  const corner = (at: Vec3): number => {
    positions.push(at[0], at[1], at[2]);
    normals.push(0, 0, 0);
    materials.push(made);
    return positions.length / 3 - 1;
  };
  const cornerAt = (index: number): Vec3 => [
    positions[index * 3] ?? 0,
    positions[index * 3 + 1] ?? 0,
    positions[index * 3 + 2] ?? 0,
  ];
  /**
   * A triangle that faces away from a point inside its shape. Its direction, the larger the triangle the stronger,
   * is added to each of its corners, so that a corner several triangles share faces the way they do together.
   */
  const triangle = (a: number, b: number, c: number, inside: Vec3): void => {
    const [pa, pb, pc] = [cornerAt(a), cornerAt(b), cornerAt(c)];
    let facing = cross(sub(pb, pa), sub(pc, pa));
    if (lengthOf(facing) < 1e-9) {
      return;
    }
    const middle = times(add(add(pa, pb), pc), 1 / 3);
    let order: readonly [number, number, number] = [a, b, c];
    if (dot(facing, sub(middle, inside)) < 0) {
      facing = times(facing, -1);
      order = [a, c, b];
    }
    indices.push(...order);
    for (const index of order) {
      normals[index * 3] = (normals[index * 3] ?? 0) + facing[0];
      normals[index * 3 + 1] = (normals[index * 3 + 1] ?? 0) + facing[1];
      normals[index * 3 + 2] = (normals[index * 3 + 2] ?? 0) + facing[2];
    }
  };

  const skin = (stations: readonly Station[], look: SkinLook = {}): void => {
    shapes.push(indices.length);
    const n = look.n ?? CORNERS;
    const exp = look.exp ?? 2;
    const phase = look.phase ?? 0;
    const power = 2 / exp;
    const shaped = (value: number): number => Math.sign(value) * Math.abs(value) ** power;
    const rings = stations.map((station) =>
      Array.from({ length: n }, (_, k): Vec3 => {
        const angle = phase + (2 * Math.PI * k) / n;
        return placed(
          add(
            station.c,
            add(
              times(station.u, station.ru * shaped(Math.cos(angle))),
              times(station.v, station.rv * shaped(Math.sin(angle))),
            ),
          ),
        );
      }),
    );
    const middles = stations.map((station) => placed(station.c));
    const first = rings[0];
    const last = rings.at(-1);
    const firstMiddle = middles[0];
    const lastMiddle = middles.at(-1);
    if (first === undefined || last === undefined || firstMiddle === undefined || lastMiddle === undefined) {
      return;
    }
    // The side: smooth around a rounded shape, and one flat face to each side of a box.
    const shared = look.flat === true ? [] : rings.map((ring) => ring.map(corner));
    for (let i = 0; i + 1 < rings.length; i += 1) {
      const lower = rings[i];
      const upper = rings[i + 1];
      const from = middles[i];
      const to = middles[i + 1];
      if (lower === undefined || upper === undefined || from === undefined || to === undefined) {
        continue;
      }
      const inside = mix(from, to, 0.5);
      for (let k = 0; k < n; k += 1) {
        const next = (k + 1) % n;
        const quad =
          look.flat === true
            ? [lower[k], lower[next], upper[next], upper[k]].map((at) => corner(at ?? inside))
            : [shared[i]?.[k], shared[i]?.[next], shared[i + 1]?.[next], shared[i + 1]?.[k]];
        const [a, b, c, d] = quad;
        if (a === undefined || b === undefined || c === undefined || d === undefined) {
          continue;
        }
        triangle(a, b, c, inside);
        triangle(a, c, d, inside);
      }
    }
    // The two ends, each flat.
    const end = (ring: readonly Vec3[], middle: Vec3, inside: Vec3): void => {
      const centre = corner(middle);
      const around = ring.map(corner);
      for (let k = 0; k < n; k += 1) {
        const a = around[k];
        const b = around[(k + 1) % n];
        if (a !== undefined && b !== undefined) {
          triangle(centre, a, b, inside);
        }
      }
    };
    end(first, firstMiddle, middles[1] ?? lastMiddle);
    end(last, lastMiddle, middles.at(-2) ?? firstMiddle);
  };

  const builder: PartBuilder = {
    material(index) {
      made = index;
    },
    frame(by, at) {
      turn = by;
      origin = at;
    },
    skin,
    tube(points, look = {}) {
      const hint = look.hint ?? Z;
      skin(
        points.map((point, index): Station => {
          const before = points[Math.max(0, index - 1)] ?? point;
          const behind = points[Math.min(points.length - 1, index + 1)] ?? point;
          const along = unit(sub(behind.p, before.p));
          const u = unit(cross(along, hint));
          return { c: point.p, u, v: cross(u, along), ru: point.r[0], rv: point.r[1] };
        }),
        look,
      );
    },
    column(profile, look = {}) {
      skin(
        profile.map((row): Station => ({ c: [0, row[0], row[3] ?? 0], u: X, v: Z, ru: row[1], rv: row[2] })),
        look,
      );
    },
    ellipsoid(centre, reach, look = {}) {
      const from = Math.asin(look.from ?? -1);
      const to = Math.asin(look.to ?? 1);
      const by = look.turn ?? IDENTITY;
      const rings = RINGS;
      skin(
        Array.from({ length: rings + 1 }, (_, ring): Station => {
          const angle = from + ((to - from) * ring) / rings;
          const width = Math.max(0.03, Math.cos(angle));
          return {
            c: add(centre, turned(by, [0, reach[1] * Math.sin(angle), 0])),
            u: turned(by, X),
            v: turned(by, Z),
            ru: reach[0] * width,
            rv: reach[2] * width,
          };
        }),
        look,
      );
    },
    pad(centre, size, look = {}) {
      const exp = look.exp ?? 5;
      const by = look.turns === undefined ? IDENTITY : turns(look.turns);
      const stations = [-1, 1].map((side): Station => ({
        c: add(centre, turned(by, [0, (side * size[1]) / 2, 0])),
        u: turned(by, X),
        v: turned(by, Z),
        ru: size[0] / 2,
        rv: size[2] / 2,
      }));
      skin(stations, exp === Infinity ? { n: 4, exp, phase: Math.PI / 4, flat: true } : { n: 16, exp });
    },
    box(centre, size, by) {
      builder.pad(centre, size, by === undefined ? { exp: Infinity } : { exp: Infinity, turns: by });
    },
    build(pivot) {
      const facing = new Float32Array(normals.length);
      for (let at = 0; at < normals.length; at += 3) {
        const direction = unit([normals[at] ?? 0, normals[at + 1] ?? 0, normals[at + 2] ?? 0]);
        facing.set(direction, at);
      }
      return {
        positions: Float32Array.from(
          positions,
          (value, index) => (value - (pivot[index % 3] ?? 0)) * CENTIMETRE,
        ),
        normals: facing,
        materials: Uint8Array.from(materials),
        indices: Uint32Array.from(indices),
        shapes: Uint32Array.from(shapes),
      };
    },
  };
  return builder;
}
