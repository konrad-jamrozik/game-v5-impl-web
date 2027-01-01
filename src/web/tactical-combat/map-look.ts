/**
 * CSIM, Drawing of the Pieces, Textured: what the Map view draws of a Combat map in the textured look, as plain
 * numbers, so that it is decided without a browser; the scene in `look-scene.ts` only hands them to the graphics
 * hardware. East is +x, south is +z, and up is +y, in metres, as in `map-model.ts`.
 *
 * Nothing here names a kind of Piece, a PieceMaterial, or a pattern. A Piece is the parts of its PieceKind, each drawn
 * in its shape: a `box` with flat sides, and a `cylinder` and an `ellipsoid` round. So a new kind of Piece needs no
 * code, and neither does a new PieceMaterial; a new `pattern` needs its drawing in `patterns.ts` alone.
 *
 * The shapes of the Pieces of a Combat map are made once, by `lookGeometry`. What a Tactical combat changes is held
 * beside them, in a few numbers that the graphics hardware reads while it draws: for each Piece whether it is gone or
 * cut down (`pieceStates`), and for each Voxel column of the Combat map which Pieces have it broken and what the
 * Blasts did there (`columnTexels`, `sootTexels`). Only the few faces that a change adds are made anew
 * (`changedGeometry`): the flat faces along which a broken Piece is cut, the tops of the stubs of the Pieces cut down,
 * and the leaves of the Open Doors.
 */
import {
  TILE_VOXELS,
  edgePieceOn,
  openedDoor,
  shownMaterial,
  type BrokenPiece,
  type CombatMapRoof,
  type EdgePiece,
  type EdgePosition,
  type PieceCatalog,
  type PieceKind,
  type PieceMaterial,
  type PiecePart,
  type TileObject,
} from '../../engine/index.ts';
import type { ScenePoint } from './combat-view.ts';
import {
  STUB_HEIGHT,
  VOXEL,
  boxesOf,
  columnsOf,
  crownMaterialsOf,
  cutAt,
  cutDownOf,
  edgeVoxel,
  edgesOf,
  isCrown,
  leafColumns,
  objectVoxel,
  standingOf,
  brokenColumnsAt,
  brokenPlace,
  columnsLeft,
  type Box,
  type Burst,
  type Column,
  type DrawOptions,
  type MapShown,
} from './map-model.ts';
import { PATTERNS, PATTERN_SIZE, SEEN_THROUGH, hasFlatTexels, materialTexels } from './patterns.ts';
import type { ShotLine } from './voxel-holes.ts';

// ---------------------------------------------------------------------------------------------------------------
// Layers: the texels of each PieceMaterial

/** The layer that is white all over, which shows a colour as it is. */
export const WHITE_LAYER = 0;
/** The layer of a PieceMaterial that the Game build does not have, so that what is of it is still seen. */
const UNKNOWN_LAYER = 1;

/**
 * The texels of every PieceMaterial of the Game build, as layers of one picture: one layer for what a face of it that
 * stands shows, and one more where a face that lies flat shows something else.
 */
interface LookLayers {
  /** How many layers there are, each `PATTERN_SIZE` texels on a side. */
  readonly count: number;
  /** The layer of a face of a PieceMaterial, by its identifier: of one that stands, or of one that lies flat. */
  layerOf(material: string, flat: boolean): number;
  /** The texels of all layers, one after the other: for each texel its red, green, blue, and how much of it is seen. */
  texels(): Uint8Array<ArrayBuffer>;
}

const layersKept = new WeakMap<PieceCatalog, LookLayers>();

/** The layers of the PieceMaterials of a Game build, made once for it. */
export function lookLayers(pieces: PieceCatalog): LookLayers {
  const kept = layersKept.get(pieces);
  if (kept !== undefined) {
    return kept;
  }
  const standing = new Map<string, number>();
  const flat = new Map<string, number>();
  const drawn: { readonly material: PieceMaterial; readonly flat: boolean }[] = [];
  let count = 2;
  for (const material of pieces.materials) {
    standing.set(material.id, count);
    drawn.push({ material, flat: false });
    count += 1;
    if (hasFlatTexels(material)) {
      flat.set(material.id, count);
      drawn.push({ material, flat: true });
      count += 1;
    }
  }
  const layers: LookLayers = {
    count,
    layerOf: (material, lies) =>
      (lies ? flat.get(material) : undefined) ?? standing.get(material) ?? UNKNOWN_LAYER,
    texels: () => {
      const size = PATTERN_SIZE * PATTERN_SIZE * 4;
      const texels = new Uint8Array(count * size);
      texels.fill(255, 0, size);
      for (let at = size; at < size * 2; at += 4) {
        texels[at] = 255;
        texels[at + 1] = 0;
        texels[at + 2] = 255;
        texels[at + 3] = 255;
      }
      drawn.forEach((layer, index) => {
        texels.set(materialTexels(layer.material, layer.flat), (index + 2) * size);
      });
      return texels;
    },
  };
  layersKept.set(pieces, layers);
  return layers;
}

// ---------------------------------------------------------------------------------------------------------------
// Meshes

/**
 * Faces as the graphics hardware takes them. For each corner: where it is, in metres; which way its face looks; where
 * of its pattern it shows; and `looks`, four numbers: the layer of its PieceMaterial, the class of its Piece, the
 * number of its Piece, and what it is (`LOOK_FLAGS`). `indices` names the corners of each triangle.
 */
export interface LookMesh {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly looks: Float32Array;
  readonly indices: Uint32Array;
}

/**
 * What a face is, as a sum of these: `glass`, of a PieceMaterial whose `breaks_as` is `glass`, which is drawn no more
 * within the `blast_radius` of a Blast; `roof`, of a roof, which is drawn no more within the `breach_radius` of one;
 * `soot`, a face along which a broken Piece is cut, which is dark; and `crown`, of a Crown, which is drawn only while
 * the Crowns are shown.
 */
const LOOK_FLAGS = { glass: 2, roof: 4, soot: 8, crown: 16 } as const;

/**
 * The state of a Piece, as a sum of these: `gone`, nothing of it is drawn, e.g. a Piece that fell, and the closed form
 * of an Open Door; `cut`, it is drawn cut down to a stub (CSIM, Walls cut down).
 */
const PIECE_STATES = { gone: 1, cut: 2 } as const;

/** The number of a Piece that is always drawn whole, e.g. a roof. */
const NO_PIECE = 0;

class MeshMaker {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly uvs: number[] = [];
  readonly looks: number[] = [];
  readonly indices: number[] = [];

  get corners(): number {
    return this.positions.length / 3;
  }

  corner(
    at: readonly [number, number, number],
    normal: readonly [number, number, number],
    u: number,
    v: number,
    look: FaceLook,
    layer: number,
  ): number {
    const index = this.corners;
    this.positions.push(at[0], at[1], at[2]);
    this.normals.push(normal[0], normal[1], normal[2]);
    this.uvs.push(u, v);
    this.looks.push(layer, look.cls, look.piece, look.flags);
    return index;
  }

  /** A flat face with four corners, given around it, which looks along `normal`. */
  quad(
    corners: readonly (readonly [number, number, number])[],
    normal: readonly [number, number, number],
    uvs: readonly (readonly [number, number])[],
    look: FaceLook,
    layer: number,
  ): void {
    const first = this.corners;
    corners.forEach((corner, index) => {
      const uv = uvs[index] ?? [0, 0];
      this.corner(corner, normal, uv[0], uv[1], look, layer);
    });
    const [a, b, c] = corners as [Vec, Vec, Vec];
    // The corners run around the face so that it is seen from the side it looks to.
    const seen =
      dot(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]), normal) >=
      0;
    if (seen) {
      this.indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
    } else {
      this.indices.push(first, first + 2, first + 1, first, first + 3, first + 2);
    }
  }

  /** The faces `part` holds, after those made so far. */
  append(part: MeshMaker): void {
    const first = this.corners;
    for (const value of part.positions) {
      this.positions.push(value);
    }
    for (const value of part.normals) {
      this.normals.push(value);
    }
    for (const value of part.uvs) {
      this.uvs.push(value);
    }
    for (const value of part.looks) {
      this.looks.push(value);
    }
    for (const index of part.indices) {
      this.indices.push(first + index);
    }
  }

  done(): LookMesh {
    return {
      positions: new Float32Array(this.positions),
      normals: new Float32Array(this.normals),
      uvs: new Float32Array(this.uvs),
      looks: new Float32Array(this.looks),
      indices: new Uint32Array(this.indices),
    };
  }
}

type Vec = readonly [number, number, number];

const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec): Vec => {
  const length = Math.hypot(a[0], a[1], a[2]);
  return length > 0 ? [a[0] / length, a[1] / length, a[2] / length] : [0, 1, 0];
};

/** What every face of one part, or of one box, shares. */
interface FaceLook {
  /** The class of its Piece (`classOfEdge`, `classOfObject`), the number of its Piece, and what it is. */
  readonly cls: number;
  readonly piece: number;
  readonly flags: number;
}

/** How a PieceMaterial is drawn: its layers, and how its pattern lies on a face. */
interface MaterialLook {
  readonly standing: number;
  readonly flat: number;
  /** How many metres of a face show the pattern once: along the face, and up. */
  readonly repeat: readonly [number, number];
  /** Whether the pattern is stretched over each face, as whole pictures, in place of repeating by the metre. */
  readonly fitted: boolean;
  readonly seen: boolean;
  readonly glass: boolean;
}

function materialLook(pieces: PieceCatalog, layers: LookLayers, id: string): MaterialLook {
  const material = pieces.material(id);
  const drawing = material === null ? PATTERNS.plain : PATTERNS[material.pattern];
  return {
    standing: layers.layerOf(id, false),
    flat: layers.layerOf(id, true),
    repeat: drawing.repeat,
    fitted: drawing.fitted === true,
    seen: material !== null && SEEN_THROUGH.has(material.pattern),
    glass: material?.breaksAs === 'glass',
  };
}

/** How often a fitted pattern is shown over a face this long, in metres: at least once, in whole pictures. */
const fits = (length: number, repeat: number): number => Math.max(1, Math.round(length / repeat));

// ---------------------------------------------------------------------------------------------------------------
// The parts of a kind

/**
 * Where the frame of a Piece lies on the Combat map: the point (`l`, `w`) of the frame of its kind, in Voxels, lies
 * `ox + xl × l + xw × w` Voxels east and `oz + zl × l + zw × w` Voxels south of the north-west corner of the Combat
 * map.
 */
interface Frame {
  readonly ox: number;
  readonly oz: number;
  readonly xl: number;
  readonly xw: number;
  readonly zl: number;
  readonly zw: number;
}

/** The frame of a Piece on an Edge: along its Edge, and across it. */
const edgeFrame = (edge: EdgePosition): Frame =>
  edge.line === 'north'
    ? { ox: edge.x * TILE_VOXELS, oz: edge.y * TILE_VOXELS, xl: 1, xw: 0, zl: 0, zw: 1 }
    : { ox: edge.x * TILE_VOXELS, oz: edge.y * TILE_VOXELS, xl: 0, xw: 1, zl: 1, zw: 0 };

/** The frame of a Tile object as it is turned, as `turnedPlace` of the rules turns its Voxel columns. */
function objectFrame(object: Pick<TileObject, 'kind' | 'x' | 'y' | 'turns'>): Frame {
  const [width, depth] = object.kind.size ?? [1, 1];
  const lengthL = width * TILE_VOXELS;
  const lengthW = depth * TILE_VOXELS;
  const ox = object.x * TILE_VOXELS;
  const oz = object.y * TILE_VOXELS;
  switch (object.turns) {
    case 1:
      return { ox: ox + lengthW, oz, xl: 0, xw: -1, zl: 1, zw: 0 };
    case 2:
      return { ox: ox + lengthL, oz: oz + lengthW, xl: -1, xw: 0, zl: 0, zw: -1 };
    case 3:
      return { ox, oz: oz + lengthL, xl: 0, xw: 1, zl: -1, zw: 0 };
    default:
      return { ox, oz, xl: 1, xw: 0, zl: 0, zw: 1 };
  }
}

/**
 * By how much a part is drawn larger than it is, in Voxels, for each class of its Piece and for each part before it in
 * its kind. So no two faces lie in one another: where two Pieces meet, e.g. two Walls at a corner, one is seen, and
 * where two parts of a kind overlap, the last of them is seen, as its Voxels are the last one's.
 */
const SWELL = { cls: 0.009, part: 0.0012 } as const;

/** One face of a part, or its round side, as points of the cube from −1 to 1 that bounds every part. */
interface Patch {
  /** How many steps it has along each of its two directions. */
  readonly stepsS: number;
  readonly stepsT: number;
  /** The point at (`s`, `t`), each from 0 to 1, and which way the face looks there, both in that cube. */
  at(s: number, t: number): Vec;
  normal(s: number, t: number): Vec;
  /** A flat face looks along `l`, `y`, or `w`; a round one has its pattern laid around it. */
  readonly faces: 'l' | 'y' | 'w' | 'round';
  /** For a round one: how long it is along `s` and along `t`, in Voxels. */
  readonly lengthS: number;
  readonly lengthT: number;
}

const FULL_TURN = Math.PI * 2;

/** How many flat steps a round side this long around has, in Voxels: enough for it to be seen round. */
const stepsAround = (around: number): number => Math.min(28, Math.max(12, Math.round(around / 3)));

/** The six faces of a `box`; the one at the bottom only where it does not stand on the floor. */
function boxPatches(part: PiecePart): Patch[] {
  const side = (faces: 'l' | 'w', sign: number): Patch => ({
    stepsS: 1,
    stepsT: 1,
    at: (s, t) => (faces === 'l' ? [sign, 1 - 2 * t, 2 * s - 1] : [2 * s - 1, 1 - 2 * t, sign]),
    normal: () => (faces === 'l' ? [sign, 0, 0] : [0, 0, sign]),
    faces,
    lengthS: 0,
    lengthT: 0,
  });
  const lying = (sign: number): Patch => ({
    stepsS: 1,
    stepsT: 1,
    at: (s, t) => [2 * s - 1, sign, 2 * t - 1],
    normal: () => [0, sign, 0],
    faces: 'y',
    lengthS: 0,
    lengthT: 0,
  });
  return [
    side('l', 1),
    side('l', -1),
    side('w', 1),
    side('w', -1),
    lying(1),
    ...(part.from[1] > 0 ? [lying(-1)] : []),
  ];
}

/** The round side of a `cylinder` and its two flat ends. */
function cylinderPatches(part: PiecePart): Patch[] {
  const lengthL = part.to[0] - part.from[0];
  const lengthY = part.to[1] - part.from[1];
  const lengthW = part.to[2] - part.from[2];
  const axis = part.axis ?? 'y';
  // The two directions across the axis, and the direction along it.
  const [across, along] =
    axis === 'y'
      ? [[lengthL, lengthW] as const, lengthY]
      : axis === 'l'
        ? [[lengthY, lengthW] as const, lengthL]
        : [[lengthL, lengthY] as const, lengthW];
  const around = (Math.PI * (across[0] + across[1])) / 2;
  const steps = stepsAround(around);
  /** The point of the cube at an angle around the axis, `out` of the way from the axis, `far` along the axis. */
  const point = (angle: number, out: number, far: number): Vec => {
    const first = Math.cos(angle) * out;
    const second = Math.sin(angle) * out;
    return axis === 'y' ? [first, far, second] : axis === 'l' ? [far, first, second] : [first, second, far];
  };
  const round: Patch = {
    stepsS: steps,
    stepsT: 1,
    at: (s, t) => point(s * FULL_TURN, 1, 1 - 2 * t),
    normal: (s) => point(s * FULL_TURN, 1, 0),
    faces: 'round',
    lengthS: around,
    lengthT: along,
  };
  const end = (sign: number): Patch => ({
    stepsS: steps,
    stepsT: 1,
    at: (s, t) => point(s * FULL_TURN, t, sign),
    normal: () => point(0, 0, sign),
    faces: axis,
    lengthS: 0,
    lengthT: 0,
  });
  return [round, end(1), ...(axis === 'y' && part.from[1] <= 0 ? [] : [end(-1)])];
}

/** The round surface of an `ellipsoid`. */
function ellipsoidPatches(part: PiecePart): Patch[] {
  const lengthL = part.to[0] - part.from[0];
  const lengthY = part.to[1] - part.from[1];
  const lengthW = part.to[2] - part.from[2];
  const around = (Math.PI * (lengthL + lengthW)) / 2;
  const steps = stepsAround(around);
  const point = (s: number, t: number): Vec => {
    const out = Math.sin(Math.PI * t);
    return [Math.cos(s * FULL_TURN) * out, Math.cos(Math.PI * t), Math.sin(s * FULL_TURN) * out];
  };
  return [
    {
      stepsS: steps,
      stepsT: Math.max(6, Math.round(steps / 2)),
      at: point,
      normal: point,
      faces: 'round',
      lengthS: around,
      lengthT: (Math.PI * lengthY) / 2,
    },
  ];
}

/**
 * The faces of one part of a kind, for a Piece whose frame lies at `frame`. A part with a `taper` narrows evenly from
 * its bottom to its top, as `inPart` of the rules has it, so the shape drawn is the shape whose Voxels the rules read.
 */
function addPart(
  mesh: MeshMaker,
  part: PiecePart,
  frame: Frame,
  material: MaterialLook,
  look: FaceLook,
  swell: number,
): void {
  const midL = (part.from[0] + part.to[0]) / 2;
  const midY = (part.from[1] + part.to[1]) / 2;
  const midW = (part.from[2] + part.to[2]) / 2;
  const halfL = (part.to[0] - part.from[0]) / 2;
  const halfY = (part.to[1] - part.from[1]) / 2;
  const halfW = (part.to[2] - part.from[2]) / 2;
  const keepL = part.taper === null ? 1 : part.taper[0];
  const keepW = part.taper === null ? 1 : part.taper[1];
  /** How wide the part is at a height of the cube, along `l` and along `w`, in Voxels from its middle. */
  const widthAt = (b: number): readonly [number, number] => {
    const up = (b + 1) / 2;
    return [halfL * (1 - up * (1 - keepL)), halfW * (1 - up * (1 - keepW))];
  };
  const place = (l: number, y: number, w: number): Vec => [
    (frame.ox + frame.xl * l + frame.xw * w) * VOXEL,
    y * VOXEL,
    (frame.oz + frame.zl * l + frame.zw * w) * VOXEL,
  ];
  const pointOf = ([a, b, c]: Vec): Vec => {
    const [wideL, wideW] = widthAt(b);
    return place(midL + a * (wideL + swell), midY + b * (halfY + swell), midW + c * (wideW + swell));
  };
  const normalOf = ([a, b, c]: Vec, [na, nb, nc]: Vec): Vec => {
    const [wideL, wideW] = widthAt(b);
    const safeL = Math.max(wideL + swell, 1e-6);
    const safeW = Math.max(wideW + swell, 1e-6);
    const safeY = Math.max(halfY, 1e-6);
    const nl = na / safeL;
    const nw = nc / safeW;
    // A side that leans inward toward the top looks upward a little.
    const ny =
      nb / safeY +
      (na * a * halfL * (1 - keepL)) / (2 * safeY * safeL) +
      (nc * c * halfW * (1 - keepW)) / (2 * safeY * safeW);
    return unit([frame.xl * nl + frame.xw * nw, ny, frame.zl * nl + frame.zw * nw]);
  };
  const [repeatAlong, repeatUp] = material.repeat;
  const patches =
    part.shape === 'box'
      ? boxPatches(part)
      : part.shape === 'cylinder'
        ? cylinderPatches(part)
        : ellipsoidPatches(part);
  for (const patch of patches) {
    const lies = patch.faces === 'y';
    const layer = lies ? material.flat : material.standing;
    /** Where of its pattern a corner shows. */
    const uvOf = (s: number, t: number, [a, b, c]: Vec, [x, y, z]: Vec): readonly [number, number] => {
      if (patch.faces === 'round') {
        return [s * fits(patch.lengthS * VOXEL, repeatAlong), t * fits(patch.lengthT * VOXEL, repeatUp)];
      }
      if (lies) {
        return material.fitted
          ? [
              ((a + 1) / 2) * fits(halfL * 2 * VOXEL, repeatAlong),
              ((c + 1) / 2) * fits(halfW * 2 * VOXEL, repeatUp),
            ]
          : [x / repeatAlong, z / repeatUp];
      }
      // A face that stands: its pattern runs along the floor, and from its top down.
      const acrossL = patch.faces === 'w';
      if (material.fitted) {
        return [
          (((acrossL ? a : c) + 1) / 2) * fits((acrossL ? halfL : halfW) * 2 * VOXEL, repeatAlong),
          ((1 - b) / 2) * fits(halfY * 2 * VOXEL, repeatUp),
        ];
      }
      const alongX = acrossL ? frame.xl !== 0 : frame.xw !== 0;
      return [(alongX ? x : z) / repeatAlong, -y / repeatUp];
    };
    const first = mesh.corners;
    const across = patch.stepsS + 1;
    for (let stepT = 0; stepT <= patch.stepsT; stepT += 1) {
      for (let stepS = 0; stepS <= patch.stepsS; stepS += 1) {
        const s = stepS / patch.stepsS;
        const t = stepT / patch.stepsT;
        const inCube = patch.at(s, t);
        const point = pointOf(inCube);
        const [u, v] = uvOf(s, t, inCube, point);
        mesh.corner(point, normalOf(inCube, patch.normal(s, t)), u, v, look, layer);
      }
    }
    // The corners of each triangle run so that it is seen from the side the face looks to.
    let seen = true;
    search: for (let stepT = 0; stepT < patch.stepsT; stepT += 1) {
      for (let stepS = 0; stepS < patch.stepsS; stepS += 1) {
        const a = pointOf(patch.at(stepS / patch.stepsS, stepT / patch.stepsT));
        const b = pointOf(patch.at((stepS + 1) / patch.stepsS, stepT / patch.stepsT));
        const c = pointOf(patch.at((stepS + 1) / patch.stepsS, (stepT + 1) / patch.stepsT));
        const d = pointOf(patch.at(stepS / patch.stepsS, (stepT + 1) / patch.stepsT));
        const toC: Vec = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const firstHalf = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], toC);
        // Where two corners of a step are one point, e.g. at the middle of the flat end of a `cylinder`, its other
        // half tells which way the step looks.
        const lookTo =
          Math.hypot(firstHalf[0], firstHalf[1], firstHalf[2]) > 1e-12
            ? firstHalf
            : cross(toC, [d[0] - a[0], d[1] - a[1], d[2] - a[2]]);
        if (Math.hypot(lookTo[0], lookTo[1], lookTo[2]) > 1e-12) {
          const middle = patch.at((stepS + 0.5) / patch.stepsS, (stepT + 0.5) / patch.stepsT);
          seen =
            dot(
              lookTo,
              normalOf(middle, patch.normal((stepS + 0.5) / patch.stepsS, (stepT + 0.5) / patch.stepsT)),
            ) >= 0;
          break search;
        }
      }
    }
    for (let stepT = 0; stepT < patch.stepsT; stepT += 1) {
      for (let stepS = 0; stepS < patch.stepsS; stepS += 1) {
        const a = first + stepT * across + stepS;
        const b = a + 1;
        const c = a + across + 1;
        const d = a + across;
        if (seen) {
          mesh.indices.push(a, b, c, a, c, d);
        } else {
          mesh.indices.push(a, c, b, a, d, c);
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The Pieces of a Combat map

/**
 * The class of a Piece: Pieces whose Voxel columns may stand in one place are of different classes, so that the
 * broken Voxel columns of each are told apart there (`columnTexels`), and so that their faces do not lie in one
 * another. Edge pieces that follow each other on a line alternate, those on the north lines apart from those on the
 * west lines, and Tile objects apart from both.
 */
const classOfEdge = (edge: EdgePosition): number => (edge.line === 'north' ? edge.x & 1 : 2 + (edge.y & 1));
const classOfObject = (object: Pick<TileObject, 'x' | 'y'>): number =>
  4 + (object.x & 1) + 2 * (object.y & 1);

/** An Edge piece of a Combat map as the textured look draws it. */
interface LookEdge {
  readonly edge: EdgePosition;
  readonly piece: EdgePiece;
  /** The number of the Piece as the Combat map has it, and, for a Door, of the Piece it is once opened, else 0. */
  readonly id: number;
  readonly openedId: number;
  readonly cls: number;
}

/** A Tile object of a Combat map as the textured look draws it. */
interface LookObject {
  readonly object: TileObject;
  readonly id: number;
  readonly cls: number;
}

/** A roof as it is drawn: over which Voxels it lies, how high, and how it slopes. */
interface LookRoof {
  readonly roof: CombatMapRoof;
  /** The Voxels it covers with its eaves, toward east and toward south. */
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
  /** How high the top of the walls under it is, in Voxels. */
  readonly base: number;
  /** For a `gable` roof: whether its ridge runs from west to east, and how high it rises over `base`, in Voxels. */
  readonly ridgeAlongX: boolean;
  readonly rise: number;
}

/** The shapes of the Pieces and of the roofs of a Combat map, which no Tactical combat changes. */
export interface LookGeometry {
  readonly edges: readonly LookEdge[];
  readonly objects: readonly LookObject[];
  /** One more than the greatest number of a Piece. */
  readonly pieces: number;
  /** The faces that hide what is behind them, and those that are seen through. */
  readonly solid: LookMesh;
  readonly seen: LookMesh;
  readonly roofs: readonly LookRoof[];
  readonly roofMesh: LookMesh;
}

/** CSIM, Drawing of the Pieces, Roof: how a roof is built, in Voxels. */
const ROOF = {
  /** How high a Wall is, on which most roofs lie. */
  base: 38,
  /** A `flat` roof: how thick its slab is, how far it reaches past its Tiles, and how high and thick its rim is. */
  slab: 2,
  over: 2,
  rim: 3,
  rimThick: 2,
  /** A `gable` roof: how far its eaves reach past its Tiles, how steep it is, and how high its ridge rises at most. */
  eaves: 3,
  pitch: 0.5,
  riseMost: 24,
} as const;

/**
 * How high the walls that carry a roof are, in Voxels: the lowest of its sides that have one, since a low wing leans
 * against the High wall of a hall. A roof that has a wall along one of its sides alone, e.g. a canopy, lies as high as
 * a Wall is. A roof with no wall along its sides lies on top of the highest Edge piece under it.
 */
function roofBase(shown: MapShown, { x, y, width, depth }: CombatMapRoof): number {
  const heights = (count: number, edgeAt: (k: number) => EdgePosition): number =>
    Math.max(
      0,
      ...Array.from({ length: count }, (_, k) => {
        const piece = edgePieceOn(shown.layout, edgeAt(k));
        return piece === null ? 0 : shown.pieces.form(piece.kind.id).voxels.height;
      }),
    );
  /** The highest Edge piece along each line under the roof, from its first side to the opposite one. */
  const across = Array.from({ length: depth + 1 }, (_, down) =>
    heights(width, (k) => ({ line: 'north', x: x + k, y: y + down })),
  );
  const along = Array.from({ length: width + 1 }, (_, right) =>
    heights(depth, (k) => ({ line: 'west', x: x + right, y: y + k })),
  );
  const walls = [across[0], across[depth], along[0], along[width]].filter(
    (high): high is number => high !== undefined && high >= ROOF.base,
  );
  if (walls.length > 0) {
    return walls.length === 1 ? ROOF.base : Math.min(...walls);
  }
  const highest = Math.max(...across, ...along);
  return highest > 0 ? highest : ROOF.base;
}

/** How a roof lies on a Combat map: on top of the walls that carry it. */
function lookRoof(shown: MapShown, roof: CombatMapRoof): LookRoof {
  const over = roof.shape === 'gable' ? ROOF.eaves : ROOF.over;
  const ridgeAlongX = roof.width >= roof.depth;
  const half = ((ridgeAlongX ? roof.depth : roof.width) * TILE_VOXELS) / 2 + over;
  return {
    roof,
    x0: roof.x * TILE_VOXELS - over,
    x1: (roof.x + roof.width) * TILE_VOXELS + over,
    z0: roof.y * TILE_VOXELS - over,
    z1: (roof.y + roof.depth) * TILE_VOXELS + over,
    base: roofBase(shown, roof),
    ridgeAlongX,
    rise: roof.shape === 'gable' ? Math.min(ROOF.riseMost, half * ROOF.pitch) : 0,
  };
}

/** How high the top of a roof is over a point, in Voxels: of its slab, or of its slope there. */
function roofTopAt(roof: LookRoof, x: number, z: number): number {
  if (roof.roof.shape !== 'gable') {
    return roof.base + ROOF.slab;
  }
  const [from, to, at] = roof.ridgeAlongX ? [roof.z0, roof.z1, z] : [roof.x0, roof.x1, x];
  const half = (to - from) / 2;
  return roof.base + roof.rise * Math.max(0, 1 - Math.abs(at - (from + to) / 2) / half);
}

/** A box with its sides along east, up, and south, from one corner to the opposite one, in metres. */
interface Block {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
  readonly z0: number;
  readonly z1: number;
}

/** The faces of a box: its four sides and its top, and its bottom where `under` asks for it. */
function addBlock(
  mesh: MeshMaker,
  block: Block,
  material: MaterialLook,
  look: FaceLook,
  under = false,
): void {
  const { x0, x1, y0, y1, z0, z1 } = block;
  const [repeatAlong, repeatUp] = material.repeat;
  const high = y1 - y0;
  /** A side: from (`ax`, `az`) to (`bx`, `bz`) along the floor, which looks along `normal`. */
  const side = (ax: number, az: number, bx: number, bz: number, normal: Vec): void => {
    const long = Math.hypot(bx - ax, bz - az);
    const alongX = Math.abs(bx - ax) > Math.abs(bz - az);
    const uvs: readonly (readonly [number, number])[] = material.fitted
      ? [
          [0, 0],
          [fits(long, repeatAlong), 0],
          [fits(long, repeatAlong), fits(high, repeatUp)],
          [0, fits(high, repeatUp)],
        ]
      : [
          [(alongX ? ax : az) / repeatAlong, -y1 / repeatUp],
          [(alongX ? bx : bz) / repeatAlong, -y1 / repeatUp],
          [(alongX ? bx : bz) / repeatAlong, -y0 / repeatUp],
          [(alongX ? ax : az) / repeatAlong, -y0 / repeatUp],
        ];
    mesh.quad(
      [
        [ax, y1, az],
        [bx, y1, bz],
        [bx, y0, bz],
        [ax, y0, az],
      ],
      normal,
      uvs,
      look,
      material.standing,
    );
  };
  side(x0, z1, x1, z1, [0, 0, 1]);
  side(x0, z0, x1, z0, [0, 0, -1]);
  side(x1, z0, x1, z1, [1, 0, 0]);
  side(x0, z0, x0, z1, [-1, 0, 0]);
  const lying = (y: number, normal: Vec): void => {
    const uvs: readonly (readonly [number, number])[] = material.fitted
      ? [
          [0, 0],
          [fits(x1 - x0, repeatAlong), 0],
          [fits(x1 - x0, repeatAlong), fits(z1 - z0, repeatUp)],
          [0, fits(z1 - z0, repeatUp)],
        ]
      : [
          [x0 / repeatAlong, z0 / repeatUp],
          [x1 / repeatAlong, z0 / repeatUp],
          [x1 / repeatAlong, z1 / repeatUp],
          [x0 / repeatAlong, z1 / repeatUp],
        ];
    mesh.quad(
      [
        [x0, y, z0],
        [x1, y, z0],
        [x1, y, z1],
        [x0, y, z1],
      ],
      normal,
      uvs,
      look,
      material.flat,
    );
  };
  lying(y1, [0, 1, 0]);
  if (under) {
    lying(y0, [0, -1, 0]);
  }
}

/** The faces of a roof: a slab with a low rim, or two slopes that meet in a ridge, with the walls under its ends. */
function addRoof(mesh: MeshMaker, roof: LookRoof, material: MaterialLook): void {
  const look: FaceLook = { cls: 0, piece: NO_PIECE, flags: LOOK_FLAGS.roof };
  const metres = (voxels: number): number => voxels * VOXEL;
  const x0 = metres(roof.x0);
  const x1 = metres(roof.x1);
  const z0 = metres(roof.z0);
  const z1 = metres(roof.z1);
  const base = metres(roof.base);
  if (roof.roof.shape !== 'gable') {
    const top = base + metres(ROOF.slab);
    const rim = top + metres(ROOF.rim);
    const thick = metres(ROOF.rimThick);
    addBlock(mesh, { x0, x1, y0: base, y1: top, z0, z1 }, material, look, true);
    addBlock(mesh, { x0, x1, y0: top, y1: rim, z0, z1: z0 + thick }, material, look);
    addBlock(mesh, { x0, x1, y0: top, y1: rim, z0: z1 - thick, z1 }, material, look);
    addBlock(mesh, { x0, x1: x0 + thick, y0: top, y1: rim, z0: z0 + thick, z1: z1 - thick }, material, look);
    addBlock(mesh, { x0: x1 - thick, x1, y0: top, y1: rim, z0: z0 + thick, z1: z1 - thick }, material, look);
    return;
  }
  const ridge = base + metres(roof.rise);
  const [repeatAlong, repeatUp] = material.repeat;
  /** A point of the roof: `along` its ridge and `across` it, both in metres, at a height. */
  const point = (along: number, across: number, y: number): Vec =>
    roof.ridgeAlongX ? [along, y, across] : [across, y, along];
  const [a0, a1, c0, c1] = roof.ridgeAlongX ? [x0, x1, z0, z1] : [z0, z1, x0, x1];
  const middle = (c0 + c1) / 2;
  const slant = Math.hypot(middle - c0, ridge - base);
  for (const eave of [c0, c1]) {
    // One slope: from the ridge down to its eave, its pattern running down it.
    const out = Math.sign(eave - middle);
    const normal = unit(point(0, out * (ridge - base), middle - c0));
    mesh.quad(
      [point(a0, middle, ridge), point(a1, middle, ridge), point(a1, eave, base), point(a0, eave, base)],
      normal,
      [
        [a0 / repeatAlong, 0],
        [a1 / repeatAlong, 0],
        [a1 / repeatAlong, slant / repeatUp],
        [a0 / repeatAlong, slant / repeatUp],
      ],
      look,
      material.standing,
    );
  }
  for (const end of [a0, a1]) {
    // The wall under one end of the ridge: a triangle, drawn as a face with two corners at its top.
    const normal = point(Math.sign(end - (a0 + a1) / 2), 0, 0);
    mesh.quad(
      [point(end, middle, ridge), point(end, middle, ridge), point(end, c1, base), point(end, c0, base)],
      normal,
      [
        [middle / repeatAlong, -ridge / repeatUp],
        [middle / repeatAlong, -ridge / repeatUp],
        [c1 / repeatAlong, -base / repeatUp],
        [c0 / repeatAlong, -base / repeatUp],
      ],
      look,
      material.standing,
    );
  }
  // What is seen of it from below.
  mesh.quad(
    [point(a0, c0, base), point(a1, c0, base), point(a1, c1, base), point(a0, c1, base)],
    [0, -1, 0],
    [
      [a0 / repeatAlong, c0 / repeatUp],
      [a1 / repeatAlong, c0 / repeatUp],
      [a1 / repeatAlong, c1 / repeatUp],
      [a0 / repeatAlong, c1 / repeatUp],
    ],
    look,
    material.flat,
  );
}

const geometries = new WeakMap<object, LookGeometry>();

const roofsKept = new WeakMap<object, readonly LookRoof[]>();

/**
 * How the roofs of the Combat map shown lie on it, as `lookGeometry` draws them; made once for a Combat map, so that
 * what a Blast breaks of them is told without the shapes of its Pieces.
 */
function lookRoofs(shown: MapShown): readonly LookRoof[] {
  let roofs = roofsKept.get(shown.layout);
  if (roofs === undefined) {
    roofs = shown.map.roofs.map((roof) => lookRoof(shown, roof));
    roofsKept.set(shown.layout, roofs);
  }
  return roofs;
}

/**
 * CSIM, Drawing of the Pieces, Textured: the shapes of the Pieces and of the roofs of the Combat map shown, as the
 * Combat map has them: each Piece in the shapes of the parts of its kind, of the PieceMaterials that its variant puts
 * in place, and a Door both closed and as the kind it opens as. They are made once for a Combat map; what a Tactical
 * combat changes of them is told by `pieceStates` and `columnTexels`.
 */
export function lookGeometry(shown: MapShown): LookGeometry {
  const kept = geometries.get(shown.layout);
  if (kept !== undefined) {
    return kept;
  }
  const { layout, pieces } = shown;
  const layers = lookLayers(pieces);
  const looks = new Map<string, MaterialLook>();
  const lookOf = (id: string): MaterialLook => {
    let look = looks.get(id);
    if (look === undefined) {
      look = materialLook(pieces, layers, id);
      looks.set(id, look);
    }
    return look;
  };
  const solid = new MeshMaker();
  const seen = new MeshMaker();
  const addPiece = (kind: PieceKind, variant: string | null, frame: Frame, cls: number, id: number): void => {
    kind.parts.forEach((part, index) => {
      const material = lookOf(shownMaterial(kind, variant, part.material));
      addPart(
        material.seen ? seen : solid,
        part,
        frame,
        material,
        {
          cls,
          piece: id,
          flags:
            (material.glass ? LOOK_FLAGS.glass : 0) |
            (isCrown(pieces, kind, variant, part) ? LOOK_FLAGS.crown : 0),
        },
        cls * SWELL.cls + index * SWELL.part,
      );
    });
  };
  let next = NO_PIECE + 1;
  const edges: LookEdge[] = [];
  for (const edge of edgesOf(layout)) {
    const piece = edgePieceOn(layout, edge);
    if (piece === null) {
      continue;
    }
    const cls = classOfEdge(edge);
    const id = next;
    next += 1;
    addPiece(piece.kind, piece.variant, edgeFrame(edge), cls, id);
    const opened = openedDoor(piece, pieces);
    let openedId = NO_PIECE;
    if (opened !== null) {
      openedId = next;
      next += 1;
      addPiece(opened.kind, opened.variant, edgeFrame(edge), cls, openedId);
    }
    edges.push({ edge, piece, id, openedId, cls });
  }
  const objects: LookObject[] = [];
  for (const object of layout.objects) {
    const cls = classOfObject(object);
    const id = next;
    next += 1;
    addPiece(object.kind, object.variant, objectFrame(object), cls, id);
    objects.push({ object, id, cls });
  }
  const roofMesh = new MeshMaker();
  const roofs = lookRoofs(shown);
  for (const roof of roofs) {
    addRoof(roofMesh, roof, lookOf(roof.roof.material));
  }
  const geometry: LookGeometry = {
    edges,
    objects,
    pieces: next,
    solid: solid.done(),
    seen: seen.done(),
    roofs,
    roofMesh: roofMesh.done(),
  };
  geometries.set(shown.layout, geometry);
  return geometry;
}

// ---------------------------------------------------------------------------------------------------------------
// What a Tactical combat changes

/**
 * The state of each Piece of what is shown, by its number (`PIECE_STATES`): a Piece of which no Voxel column stands
 * is gone, a Door is gone while it is an Open Door and the Piece it opens as is gone while it is not, and an Edge
 * piece is cut while walls are cut down and it hides the floor of a Tile indoors from the camera.
 */
export function pieceStates(
  shown: MapShown,
  geometry: LookGeometry,
  options: DrawOptions,
): Uint8Array<ArrayBuffer> {
  const states = new Uint8Array(geometry.pieces);
  const standing = standingOf(shown);
  const cutDown = cutDownOf(shown, options);
  for (const { edge, id, openedId } of geometry.edges) {
    const piece = edgePieceOn(standing, edge);
    const cut = piece !== null && cutDown(edge) ? PIECE_STATES.cut : 0;
    states[id] = piece === null || piece.open ? PIECE_STATES.gone : cut;
    if (openedId !== NO_PIECE) {
      states[openedId] = piece === null || !piece.open ? PIECE_STATES.gone : cut;
    }
  }
  const stands = new Set(standing.objects.map((object) => object.y * standing.width + object.x));
  for (const { object, id } of geometry.objects) {
    states[id] = stands.has(object.y * standing.width + object.x) ? 0 : PIECE_STATES.gone;
  }
  return states;
}

/** The Voxel columns of a Combat map and one more around it, row by row from the north: how many of them there are. */
export const columnTexelsSize = (map: { readonly width: number; readonly height: number }) => ({
  width: map.width * TILE_VOXELS + 2,
  height: map.height * TILE_VOXELS + 2,
});

/** What `columnTexels` holds of a Voxel column in its second number, as a sum of these. */
const COLUMN_BITS = { glassShattered: 1, roofBroken: 2 } as const;

/**
 * For each Voxel column of the Combat map shown, two numbers from 0 to 255. The first has the bit of each class of
 * Piece of which a Piece has this Voxel column broken, so that nothing of that Piece is drawn there. The second tells
 * what the Blasts that have burst did there (`COLUMN_BITS`): within the `blast_radius` of one, glass is drawn no more
 * (CSIM, Blasts on the Map view, Glass), and within its `breach_radius` a roof is drawn no more (Drawing of the
 * Pieces). Each is measured as the rules measure what a Blast breaks: from the Blast point to the middle of the Voxel
 * column, along the floor.
 */
export function columnTexels(shown: MapShown, bursts: readonly Burst[]): Uint8Array<ArrayBuffer> {
  const { layout } = shown;
  const { width, height } = columnTexelsSize(layout);
  // What each broken Piece and each Blast marks follows from it and the Combat map alone, and the marks of all of them
  // are joined, so where the texels made last for the Combat map hold only marks that these hold too, they are taken
  // on, and only what is new is marked: a Piece with Voxel columns broken that were not, and a Blast after them.
  const kept = texelsKept.get(layout);
  const goesOn =
    kept !== undefined &&
    kept.texels.length === width * height * 2 &&
    burstsGoOn(kept.bursts, bursts) &&
    kept.broken.every((was) => holdsAll(brokenColumnsAt(shown.broken, was), was.columns));
  const texels = goesOn ? kept.texels.slice() : new Uint8Array(width * height * 2);
  const newBroken = goesOn
    ? shown.broken.filter((now) => brokenColumnsAt(kept.broken, now).length !== now.columns.length)
    : shown.broken;
  const mark = (x: number, z: number, cls: number): void => {
    if (x >= -1 && z >= -1 && x < width - 1 && z < height - 1) {
      const at = ((z + 1) * width + x + 1) * 2;
      texels[at] = (texels[at] as number) | (1 << cls);
    }
  };
  for (const broken of newBroken) {
    if ('edge' in broken) {
      const { edge } = broken;
      const piece = edgePieceOn(shown.layout, edge);
      if (piece === null) {
        continue;
      }
      const form = shown.pieces.form(piece.kind.id);
      for (const column of broken.columns) {
        const [x, z] = edgeVoxel(
          edge,
          form.fromL + (column % form.lengthL),
          form.fromW + Math.floor(column / form.lengthL),
        );
        mark(x, z, classOfEdge(edge));
      }
    } else {
      const { tile } = broken;
      const at = layout.objectOn[tile.y * layout.width + tile.x] ?? -1;
      const object = at < 0 ? undefined : layout.objects[at];
      if (object === undefined || object.x !== tile.x || object.y !== tile.y) {
        continue;
      }
      const form = shown.pieces.form(object.kind.id);
      for (const column of broken.columns) {
        const [x, z] = objectVoxel(
          object,
          form.fromL + (column % form.lengthL),
          form.fromW + Math.floor(column / form.lengthL),
        );
        mark(x, z, classOfObject(object));
      }
    }
  }
  for (const burst of goesOn ? bursts.slice(kept.bursts.length) : bursts) {
    const reach = Math.max(burst.blastRadius, burst.breachRadius);
    const fromX = Math.max(-1, Math.floor((burst.x - reach) / VOXEL));
    const toX = Math.min(width - 2, Math.ceil((burst.x + reach) / VOXEL));
    const fromZ = Math.max(-1, Math.floor((burst.z - reach) / VOXEL));
    const toZ = Math.min(height - 2, Math.ceil((burst.z + reach) / VOXEL));
    for (let z = fromZ; z <= toZ; z += 1) {
      for (let x = fromX; x <= toX; x += 1) {
        const far = Math.hypot((x + 0.5) * VOXEL - burst.x, (z + 0.5) * VOXEL - burst.z);
        const bits =
          (far <= burst.blastRadius ? COLUMN_BITS.glassShattered : 0) |
          (far <= burst.breachRadius ? COLUMN_BITS.roofBroken : 0);
        if (bits !== 0) {
          const at = ((z + 1) * width + x + 1) * 2 + 1;
          texels[at] = (texels[at] as number) | bits;
        }
      }
    }
  }
  texelsKept.set(layout, { broken: shown.broken, bursts, texels });
  return texels;
}

/** What `columnTexels` made last for a Combat map, by its layout, with the broken Pieces and the Blasts it marks. */
const texelsKept = new WeakMap<
  object,
  {
    readonly broken: readonly BrokenPiece[];
    readonly bursts: readonly Burst[];
    readonly texels: Uint8Array<ArrayBuffer>;
  }
>();

/** Whether the Blasts `now` start with the Blasts `was`, each where it was and as far as it reaches. */
const burstsGoOn = (was: readonly Burst[], now: readonly Burst[]): boolean =>
  now.length >= was.length &&
  was.every((burst, place) => {
    const other = now[place];
    return (
      other !== undefined &&
      other.x === burst.x &&
      other.z === burst.z &&
      other.breachRadius === burst.breachRadius &&
      other.blastRadius === burst.blastRadius
    );
  });

/** Whether the Voxel columns `all` hold each of `some`. */
function holdsAll(all: readonly number[], some: readonly number[]): boolean {
  if (some.length > all.length) {
    return false;
  }
  const held = new Set(all);
  return some.every((column) => held.has(column));
}

/** CSIM, Blasts on the Map view, Breaking: the soot is held for so many points along each side of a Tile. */
export const SOOT_POINTS = 5;
/** Breaking: the soot of a Blast reaches this many Tiles past its `breach_radius`, and darkens by up to this share. */
const SOOT_REACH = 0.9;
export const SOOT_DARK = 0.66;

/**
 * CSIM, Blasts on the Map view, Breaking: how much soot the Blasts that have burst left over each point of the Combat
 * map shown, from 0 to 255, row by row from the north, `SOOT_POINTS` points along each side of a Tile. What stands
 * just beyond the `breach_radius` of a Blast is darkened by soot, the more the nearer it is.
 */
export function sootTexels(
  map: { readonly width: number; readonly height: number },
  bursts: readonly Burst[],
): Uint8Array<ArrayBuffer> {
  const width = map.width * SOOT_POINTS;
  const height = map.height * SOOT_POINTS;
  const texels = new Uint8Array(width * height);
  for (const burst of bursts) {
    const reach = burst.breachRadius + SOOT_REACH;
    const fromX = Math.max(0, Math.floor((burst.x - reach) * SOOT_POINTS));
    const toX = Math.min(width - 1, Math.ceil((burst.x + reach) * SOOT_POINTS));
    const fromZ = Math.max(0, Math.floor((burst.z - reach) * SOOT_POINTS));
    const toZ = Math.min(height - 1, Math.ceil((burst.z + reach) * SOOT_POINTS));
    for (let z = fromZ; z <= toZ; z += 1) {
      for (let x = fromX; x <= toX; x += 1) {
        const far = Math.hypot((x + 0.5) / SOOT_POINTS - burst.x, (z + 0.5) / SOOT_POINTS - burst.z);
        const soot = far <= burst.breachRadius ? 1 : 1 - (far - burst.breachRadius) / SOOT_REACH;
        if (soot > 0) {
          const at = z * width + x;
          texels[at] = Math.max(texels[at] as number, Math.round(soot * 255));
        }
      }
    }
  }
  return texels;
}

/** The four Voxel columns beside one, by how far each lies along `l` and along `w`. */
const BESIDE: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/**
 * CSIM, Drawing of the Pieces, Textured: the faces that what a Tactical combat changed adds to the shapes of
 * `lookGeometry`, for the Pieces as `pieceStates` has them with the same options.
 *
 * - Where some Voxel columns of a Piece are broken, its shape is cut along those that stand, in flat faces darkened
 *   by soot: one on each side of a standing Voxel column that faces a broken one of its Piece.
 *   A Piece with holes of the rail weapons has the sides of its Voxels instead (`hole-look.ts`).
 * - A Piece that is cut down has the top of its stub, over each of its Voxel columns that stands higher.
 * - An Open Door has its leaf, swung open against the Edge piece beside it.
 */
export function changedGeometry(shown: MapShown, geometry: LookGeometry, options: DrawOptions): LookMesh {
  const { pieces } = shown;
  // The cut faces of a Piece follow from its kind, its variant, where it stands, its broken Voxel columns, and whether
  // it is cut down alone, so those made the last time are taken again where these are the same.
  const cutKept = cutFacesKept.get(pieces) ?? new Map<string, MeshMaker>();
  const cutMade = new Map<string, MeshMaker>();
  cutFacesKept.set(pieces, cutMade);
  const layers = lookLayers(pieces);
  const looks = new Map<string, MaterialLook>();
  const lookOf = (id: string): MaterialLook => {
    let look = looks.get(id);
    if (look === undefined) {
      look = materialLook(pieces, layers, id);
      looks.set(id, look);
    }
    return look;
  };
  const mesh = new MeshMaker();
  const standing = standingOf(shown);
  const cutDown = cutDownOf(shown, options);
  const stub = STUB_HEIGHT / VOXEL;
  const drawn: FaceLook = { cls: 0, piece: NO_PIECE, flags: 0 };
  const sooted: FaceLook = { cls: 0, piece: NO_PIECE, flags: LOOK_FLAGS.soot };
  /** The tops of the stub of a Piece, over each of its Voxel columns that stands higher than the stub. */
  const addStubTops = (columns: readonly Column[]): void => {
    const higher = columns
      .map((column) => ({ column, run: column.runs.find((run) => run[0] < stub && run[1] > stub) }))
      .filter((each): each is { column: Column; run: Column['runs'][number] } => each.run !== undefined)
      .map(({ column, run }): Column => ({ ...column, runs: [[0, 1, run[2]]] }));
    for (const box of boxesOf(pieces, higher)) {
      const material = lookOf(box.material);
      const x0 = box.x - box.sizeX / 2;
      const x1 = box.x + box.sizeX / 2;
      const z0 = box.z - box.sizeZ / 2;
      const z1 = box.z + box.sizeZ / 2;
      const [repeatAlong, repeatUp] = material.repeat;
      mesh.quad(
        [
          [x0, STUB_HEIGHT, z0],
          [x1, STUB_HEIGHT, z0],
          [x1, STUB_HEIGHT, z1],
          [x0, STUB_HEIGHT, z1],
        ],
        [0, 1, 0],
        [
          [x0 / repeatAlong, z0 / repeatUp],
          [x1 / repeatAlong, z0 / repeatUp],
          [x1 / repeatAlong, z1 / repeatUp],
          [x0 / repeatAlong, z1 / repeatUp],
        ],
        drawn,
        material.fitted ? material.standing : material.flat,
      );
    }
  };
  /**
   * The flat faces along which a Piece with broken Voxel columns is cut. `where` tells where the Piece stands, as
   * `place` places its Voxel columns.
   */
  const addCutFaces = (
    kind: PieceKind,
    variant: string | null,
    broken: readonly number[],
    where: string,
    place: (l: number, w: number) => readonly [number, number],
    cut: boolean,
  ): void => {
    const key = `${where}|${kind.id}|${variant ?? ''}|${cut ? 1 : 0}|${broken.join('.')}`;
    let part = cutMade.get(key) ?? cutKept.get(key);
    if (part === undefined) {
      part = new MeshMaker();
      makeCutFaces(part, kind, variant, new Set(broken), place, cut);
    }
    cutMade.set(key, part);
    mesh.append(part);
  };
  const makeCutFaces = (
    mesh: MeshMaker,
    kind: PieceKind,
    variant: string | null,
    gone: ReadonlySet<number>,
    place: (l: number, w: number) => readonly [number, number],
    cut: boolean,
  ): void => {
    const form = pieces.form(kind.id);
    const crowns = crownMaterialsOf(pieces, kind, variant);
    const crownSooted: FaceLook = { ...sooted, flags: sooted.flags | LOOK_FLAGS.crown };
    const numberAt = (l: number, w: number): number | null =>
      l < form.fromL || w < form.fromW || l >= form.fromL + form.lengthL || w >= form.fromW + form.lengthW
        ? null
        : (w - form.fromW) * form.lengthL + (l - form.fromL);
    for (const column of columnsOf(pieces, kind, variant, (number) => !gone.has(number), place)) {
      for (const [dl, dw] of BESIDE) {
        const beside = numberAt(column.l + dl, column.w + dw);
        if (beside === null || !gone.has(beside)) {
          continue;
        }
        const [besideX, besideZ] = place(column.l + dl, column.w + dw);
        const dx = besideX - column.x;
        const dz = besideZ - column.z;
        // The side of the Voxel column that faces the broken one: from one of its ends to the other, in metres.
        const middleX = (column.x + 0.5 + dx / 2) * VOXEL;
        const middleZ = (column.z + 0.5 + dz / 2) * VOXEL;
        const halfX = (Math.abs(dz) * VOXEL) / 2;
        const halfZ = (Math.abs(dx) * VOXEL) / 2;
        for (const [from, to, id] of column.runs) {
          const top = (cut ? Math.min(to, stub) : to) * VOXEL;
          const bottom = from * VOXEL;
          if (top <= bottom) {
            continue;
          }
          const material = lookOf(id);
          const [repeatAlong, repeatUp] = material.repeat;
          const along = (x: number, z: number): number => (halfX > 0 ? x : z) / repeatAlong;
          const a: Vec = [middleX - halfX, top, middleZ - halfZ];
          const b: Vec = [middleX + halfX, top, middleZ + halfZ];
          mesh.quad(
            [a, b, [b[0], bottom, b[2]], [a[0], bottom, a[2]]],
            [dx, 0, dz],
            [
              [along(a[0], a[2]), -top / repeatUp],
              [along(b[0], b[2]), -top / repeatUp],
              [along(b[0], b[2]), -bottom / repeatUp],
              [along(a[0], a[2]), -bottom / repeatUp],
            ],
            crowns.has(id) ? crownSooted : sooted,
            material.fitted ? WHITE_LAYER : material.standing,
          );
        }
      }
    }
  };
  const isHoled = (where: Parameters<typeof brokenPlace>[0]): boolean =>
    shown.holes?.pieces.has(brokenPlace(where)) === true;
  for (const { edge } of geometry.edges) {
    const piece = edgePieceOn(standing, edge);
    if (piece === null) {
      continue;
    }
    const cut = cutDown(edge);
    const broken = brokenColumnsAt(shown.broken, { edge });
    const gone = new Set(broken);
    const place = (l: number, w: number): readonly [number, number] => edgeVoxel(edge, l, w);
    if (cut) {
      addStubTops(
        columnsLeft(
          shown,
          { edge },
          columnsOf(pieces, piece.kind, piece.variant, (number) => !gone.has(number), place),
        ),
      );
    }
    if (broken.length > 0 && !isHoled({ edge })) {
      addCutFaces(piece.kind, piece.variant, broken, `e${edge.line}${edge.x},${edge.y}`, place, cut);
    }
    if (piece.open) {
      const leaf = leafColumns(shown, edge);
      for (const box of boxesOf(pieces, cut ? cutAt(leaf, stub) : leaf)) {
        addBlock(
          mesh,
          {
            x0: box.x - box.sizeX / 2,
            x1: box.x + box.sizeX / 2,
            y0: box.y - box.sizeY / 2,
            y1: box.y + box.sizeY / 2,
            z0: box.z - box.sizeZ / 2,
            z1: box.z + box.sizeZ / 2,
          },
          lookOf(box.material),
          drawn,
        );
      }
    }
  }
  for (const object of standing.objects) {
    const broken = brokenColumnsAt(shown.broken, { tile: object });
    if (broken.length > 0 && !isHoled({ tile: object })) {
      addCutFaces(
        object.kind,
        object.variant,
        broken,
        `o${object.x},${object.y},${object.turns}`,
        (l, w) => objectVoxel(object, l, w),
        false,
      );
    }
  }
  return mesh.done();
}

// ---------------------------------------------------------------------------------------------------------------
// What a Blast throws

/**
 * The cut faces of each broken Piece that `changedGeometry` made the last time, by the kinds of Piece and then by what
 * they follow from.
 */
const cutFacesKept = new WeakMap<PieceCatalog, Map<string, MeshMaker>>();

/** CSIM, Blasts on the Map view, Breaking: a roof breaks into pieces this many Voxels on a side. */
const ROOF_PIECE = 5;

/**
 * CSIM, Blasts on the Map view, Breaking: what a Blast breaks of the roofs of the Combat map shown, as boxes that
 * `chunksOf` cuts into chunks: what lies of each roof within its `breach_radius`, and within that of none of the
 * Blasts `before` it, which broke it already.
 */
export function roofBoxes(shown: MapShown, blast: Burst, before: readonly Burst[]): Box[] {
  const boxes: Box[] = [];
  const within = (x: number, z: number, burst: Burst): boolean =>
    Math.hypot(x * VOXEL - burst.x, z * VOXEL - burst.z) <= burst.breachRadius;
  for (const roof of lookRoofs(shown)) {
    const material = shown.pieces.material(roof.roof.material);
    const fromX = Math.max(
      roof.x0,
      Math.floor((blast.x - blast.breachRadius) / VOXEL / ROOF_PIECE) * ROOF_PIECE,
    );
    const toX = Math.min(roof.x1, Math.ceil((blast.x + blast.breachRadius) / VOXEL));
    const fromZ = Math.max(
      roof.z0,
      Math.floor((blast.z - blast.breachRadius) / VOXEL / ROOF_PIECE) * ROOF_PIECE,
    );
    const toZ = Math.min(roof.z1, Math.ceil((blast.z + blast.breachRadius) / VOXEL));
    for (let z = fromZ; z < toZ; z += ROOF_PIECE) {
      for (let x = fromX; x < toX; x += ROOF_PIECE) {
        const middleX = x + ROOF_PIECE / 2;
        const middleZ = z + ROOF_PIECE / 2;
        if (!within(middleX, middleZ, blast) || before.some((burst) => within(middleX, middleZ, burst))) {
          continue;
        }
        boxes.push({
          colour: material?.color ?? '#ff00ff',
          material: roof.roof.material,
          seeThrough: false,
          x: middleX * VOXEL,
          y: (roofTopAt(roof, middleX, middleZ) - ROOF.slab / 2) * VOXEL,
          z: middleZ * VOXEL,
          sizeX: ROOF_PIECE * VOXEL,
          sizeY: ROOF.slab * VOXEL,
          sizeZ: ROOF_PIECE * VOXEL,
        });
      }
    }
  }
  return boxes;
}

/** How far apart the points are at which a line is looked at, in metres, for whether it goes into a roof. */
const ROOF_STEP = 0.04;

/**
 * CSIM, Demolition simulator, Rail weapons: where a line goes into each roof of the Combat map shown that is not open there.
 * `toward` is one metre long, and `length` is how far the line goes, in metres.
 */
export function roofsOn(
  shown: MapShown,
  { from, toward, length }: ShotLine,
  isOpen: (x: number, z: number) => boolean,
): ScenePoint[] {
  const points: { point: ScenePoint; along: number }[] = [];
  for (const roof of lookRoofs(shown)) {
    let start = 0;
    let end = length;
    for (const [at, way, low, high] of [
      [from.x, toward.x, roof.x0, roof.x1],
      [from.y, toward.y, roof.base, roof.base + Math.max(ROOF.slab, roof.rise)],
      [from.z, toward.z, roof.z0, roof.z1],
    ] as const) {
      const sides = [low * VOXEL - at, high * VOXEL - at] as const;
      if (Math.abs(way) < 1e-9) {
        end = sides[0] > 0 || sides[1] < 0 ? -1 : end;
      } else {
        start = Math.max(start, Math.min(sides[0] / way, sides[1] / way));
        end = Math.min(end, Math.max(sides[0] / way, sides[1] / way));
      }
    }
    for (let along = start; along <= end; along += ROOF_STEP) {
      const point = {
        x: from.x + toward.x * along,
        y: from.y + toward.y * along,
        z: from.z + toward.z * along,
      };
      if (point.y <= roofTopAt(roof, point.x / VOXEL, point.z / VOXEL) * VOXEL && !isOpen(point.x, point.z)) {
        points.push({ point, along });
        break;
      }
    }
  }
  return points.sort((a, b) => a.along - b.along).map(({ point }) => point);
}

/**
 * The glass of a Combat map shown, as `glassBoxes` gives it, and the same boxes filed by the square of `GLASS_SQUARE`
 * that their middle lies in, each by its place among them.
 */
interface GlassCut {
  readonly boxes: readonly Box[];
  readonly filed: ReadonlyMap<string, readonly number[]>;
}

const glassKept = new WeakMap<object, GlassCut>();

/** The side of the squares by which the glass of a Combat map is filed, in the units of the scene. */
const GLASS_SQUARE = 4;

const glassSquare = (x: number, z: number): string =>
  `${Math.floor(x / GLASS_SQUARE)},${Math.floor(z / GLASS_SQUARE)}`;

/**
 * CSIM, Blasts on the Map view, Glass: every Voxel of the Pieces of the Combat map shown whose PieceMaterial has the
 * `breaks_as` of `glass`, as the Combat map has them, Voxel column by Voxel column, as boxes.
 */
export function glassBoxes(shown: MapShown): readonly Box[] {
  return glassCut(shown).boxes;
}

/**
 * CSIM, Blasts on the Map view, Glass: the boxes of `glassBoxes` whose middles lie in the squares of `GLASS_SQUARE`
 * that a circle round the point x, z touches, in the order `glassBoxes` gives them, so that a Blast looks only at the
 * glass near it. They hold every box whose middle lies within the circle.
 */
export function glassNear(shown: MapShown, x: number, z: number, radius: number): Box[] {
  const { boxes, filed } = glassCut(shown);
  const places: number[] = [];
  const square = (at: number): number => Math.floor(at / GLASS_SQUARE);
  for (let sx = square(x - radius); sx <= square(x + radius); sx += 1) {
    for (let sz = square(z - radius); sz <= square(z + radius); sz += 1) {
      places.push(...(filed.get(`${sx},${sz}`) ?? []));
    }
  }
  return places.sort((a, b) => a - b).map((place) => boxes[place] as Box);
}

function glassCut(shown: MapShown): GlassCut {
  const kept = glassKept.get(shown.layout);
  if (kept !== undefined) {
    return kept;
  }
  const { layout, pieces } = shown;
  const isGlass = (id: string): boolean => pieces.material(id)?.breaksAs === 'glass';
  const boxes: Box[] = [];
  const add = (
    kind: PieceKind,
    variant: string | null,
    place: (l: number, w: number) => readonly [number, number],
  ): void => {
    const { voxels } = pieces.form(kind.id);
    if (!voxels.materials.some((material) => isGlass(shownMaterial(kind, variant, material)))) {
      return;
    }
    for (const column of columnsOf(pieces, kind, variant, () => true, place)) {
      for (const [from, to, id] of column.runs) {
        if (isGlass(id)) {
          boxes.push({
            colour: pieces.material(id)?.color ?? '#ff00ff',
            material: id,
            seeThrough: true,
            x: (column.x + 0.5) * VOXEL,
            y: ((from + to) / 2) * VOXEL,
            z: (column.z + 0.5) * VOXEL,
            sizeX: VOXEL,
            sizeY: (to - from) * VOXEL,
            sizeZ: VOXEL,
          });
        }
      }
    }
  };
  for (const edge of edgesOf(layout)) {
    const piece = edgePieceOn(layout, edge);
    if (piece !== null) {
      add(piece.kind, piece.variant, (l, w) => edgeVoxel(edge, l, w));
    }
  }
  for (const object of layout.objects) {
    add(object.kind, object.variant, (l, w) => objectVoxel(object, l, w));
  }
  const filed = new Map<string, number[]>();
  boxes.forEach((box, place) => {
    const key = glassSquare(box.x, box.z);
    const square = filed.get(key);
    if (square === undefined) {
      filed.set(key, [place]);
    } else {
      square.push(place);
    }
  });
  const cut = { boxes, filed };
  glassKept.set(shown.layout, cut);
  return cut;
}
