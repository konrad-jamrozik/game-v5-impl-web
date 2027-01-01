/**
 * CSIM, Demolition simulator, Rail weapons: a shot that no Piece stops. It goes along one straight line to the rim of the
 * Combat map, or to the ground where it goes down to something low, and breaks each Voxel column on its way. No Weapon of
 * the game makes one, so a Tactical combat never does: whoever shows one breaks the Pieces with what is told here. Nothing
 * here draws a random outcome, and nothing here changes a state.
 *
 * A place is in Voxels, as `bodies.ts` gives it, and a radius is in hundredths of a Tile.
 */
import { cos, hypot, sin, tan } from '../../../kernel/index.ts';
import { breakColumns } from './blast.ts';
import type { VoxelPoint } from './bodies.ts';
import { fallsWith, type BrokenPiece } from './explosives.ts';
import { traceShot } from './fire.ts';
import { COLUMN_WORDS, TILE_VOXELS, type PieceForm, type PieceVoxels } from './pieces.ts';
import type { TacticalBlastPiece } from './tactical-state.ts';
import {
  columnPlace,
  placedOnEdge,
  placedOnTile,
  voxelGroundAfter,
  type PieceChange,
  type PlacedPiece,
  type VoxelGround,
} from './voxels.ts';

/** A place on the ground, or a way over it, toward east and toward south. */
interface OverGround {
  readonly x: number;
  readonly y: number;
}

/** One shot that is asked for. */
export interface PiercingShotAsked {
  /**
   * What it is pointed at, by the line along which whoever points looks down at it: where that line comes to the ground,
   * and how far it goes over the ground for each Voxel that it comes down.
   */
  readonly at: OverGround;
  readonly lean: OverGround;
  /** How far from its line it breaks a Voxel column. */
  readonly radius: number;
  /** By how much it strays to a side and upward, in radians. */
  readonly aside: number;
  readonly upward: number;
}

/** What one shot does: its line, and each Piece of which it broke Voxel columns, in the order in which it came to them. */
export interface PiercingShot {
  readonly from: VoxelPoint;
  readonly to: VoxelPoint;
  /** `met` is the point of the line at which it came to the Piece. */
  readonly pieces: readonly (TacticalBlastPiece & { readonly met: VoxelPoint })[];
}

/** What some shots do one after another, and the broken Voxel columns of the Pieces after the last of them. */
export interface PiercingShots {
  readonly shots: readonly PiercingShot[];
  readonly broken: readonly BrokenPiece[];
}

/** The runs of Voxels of each Voxel column of a kind, of every PieceMaterial, by the number of the Voxel column. */
const runsKept = new WeakMap<PieceForm, ReadonlyMap<number, PieceVoxels['columns'][number]['runs']>>();
function runsOf(form: PieceForm): ReadonlyMap<number, PieceVoxels['columns'][number]['runs']> {
  let runs = runsKept.get(form);
  if (runs === undefined) {
    runs = new Map(form.voxels.columns.map((column) => [column.column, column.runs]));
    runsKept.set(form, runs);
  }
  return runs;
}

/**
 * Whether a Piece falls that a shot cut: as after a Blast, where more than half of its Voxel columns are broken, and also
 * where none is left of those that stand on the ground, e.g. once the trunk of a tree is cut through.
 */
function fallsCut(form: PieceForm, broken: readonly number[]): boolean {
  if (fallsWith(form, broken)) {
    return true;
  }
  const gone = new Set(broken);
  let stood = false;
  for (const [column, runs] of runsOf(form)) {
    if (runs.some(([from]) => from === 0)) {
      if (!gone.has(column)) {
        return false;
      }
      stood = true;
    }
  }
  return stood;
}

/** A line straight down meets no Piece in `traceShot`, so whoever looks straight down leans by this much. */
const LEAST_LEAN = 1e-6;

/** What is pointed at: the first Voxel on the line of whoever points, or the ground, and the Piece that it is part of. */
function pointedAt(fire: VoxelGround, asked: PiercingShotAsked): { at: OverGround; top: number | null } {
  const { at } = asked;
  const lean = asked.lean.x === 0 && asked.lean.y === 0 ? { x: LEAST_LEAN, y: 0 } : asked.lean;
  const over = COLUMN_WORDS * 32;
  const eye = { x: at.x - lean.x * over, y: at.y - lean.y * over, z: over };
  const { at: seen, stop } = traceShot(fire, eye, { dx: lean.x, dy: lean.y, dz: -1 }, []);
  const piece =
    stop.kind === 'edge'
      ? placedOnEdge(fire, stop.edge)
      : stop.kind === 'tile'
        ? placedOnTile(fire, stop.tile.x, stop.tile.y)
        : null;
  return piece === null ? { at, top: null } : { at: seen, top: piece.top };
}

/** The line of a shot: a level direction one Voxel long, how much it rises for each Voxel, and how far it goes. */
interface PiercingLine {
  readonly from: VoxelPoint;
  readonly x: number;
  readonly y: number;
  readonly rise: number;
  readonly length: number;
}

/**
 * The line of a shot from `from`. It goes level, so that it pierces whatever stands beyond what is pointed at, and only
 * where that is lower than the weapon, e.g. a crate, it goes down through the middle of it. Null where the shot is pointed
 * at the very place it is made from.
 */
function lineOf(fire: VoxelGround, from: VoxelPoint, asked: PiercingShotAsked): PiercingLine | null {
  const { at, top } = pointedAt(fire, asked);
  const far = hypot(at.x - from.x, at.y - from.y);
  if (far < 1) {
    return null;
  }
  const ahead = { x: (at.x - from.x) / far, y: (at.y - from.y) / far };
  const x = ahead.x * cos(asked.aside) - ahead.y * sin(asked.aside);
  const y = ahead.x * sin(asked.aside) + ahead.y * cos(asked.aside);
  const down = top !== null && top < from.z ? (top / 2 - from.z) / far : 0;
  const rise = down + tan(asked.upward);
  const length = Math.min(
    x > 0 ? (fire.width * TILE_VOXELS - from.x) / x : x < 0 ? -from.x / x : Infinity,
    y > 0 ? (fire.height * TILE_VOXELS - from.y) / y : y < 0 ? -from.y / y : Infinity,
    rise < 0 ? -from.z / rise : Infinity,
  );
  return { from, x, y, rise, length };
}

/** The standing Voxel columns of a Piece that a shot breaks, and how far along its line it comes to the first of them. */
function cutOf(piece: PlacedPiece, line: PiercingLine, reach: number): { columns: number[]; along: number } {
  const { from, x, y, rise, length } = line;
  const columns: number[] = [];
  let first = Infinity;
  const middle = { x: (piece.minX + piece.maxX) / 2 - from.x, y: (piece.minY + piece.maxY) / 2 - from.y };
  const half = hypot(piece.maxX - piece.minX, piece.maxY - piece.minY) / 2 + reach;
  const along = middle.x * x + middle.y * y;
  if (along < -half || along > length + half || Math.abs(middle.x * y - middle.y * x) > half) {
    return { columns, along: first };
  }
  for (const [column, runs] of runsOf(piece.form)) {
    if (piece.broken !== null && piece.broken[column] === 1) {
      continue;
    }
    const [west, north] = columnPlace(piece, column);
    const dx = west + 0.5 - from.x;
    const dy = north + 0.5 - from.y;
    const at = dx * x + dy * y;
    if (at < 0 || at > length + reach || Math.abs(dx * y - dy * x) > reach) {
      continue;
    }
    const high = from.z + rise * at;
    if (runs.some(([bottom, top]) => bottom < high + reach && top > high - reach)) {
      columns.push(column);
      first = Math.min(first, at);
    }
  }
  return { columns: columns.sort((a, b) => a - b), along: first };
}

/** The Pieces as they stand, and their broken Voxel columns, from one shot to the next. */
interface Cut {
  readonly fire: VoxelGround;
  readonly broken: readonly BrokenPiece[];
}

function shotThrough(
  { fire, broken }: Cut,
  from: VoxelPoint,
  asked: PiercingShotAsked,
): { after: Cut; shot: PiercingShot } {
  const line = lineOf(fire, from, asked);
  if (line === null) {
    return { after: { fire, broken }, shot: { from, to: from, pieces: [] } };
  }
  const pointAt = (along: number): VoxelPoint => ({
    x: from.x + line.x * along,
    y: from.y + line.y * along,
    z: Math.max(0, from.z + line.rise * along),
  });
  const reach = (asked.radius * TILE_VOXELS) / 100;
  const next = [...broken];
  const changes: PieceChange[] = [];
  const pieces: { along: number; piece: PiercingShot['pieces'][number] }[] = [];
  if (reach > 0) {
    fire.pieces.forEach((piece, place) => {
      if (piece === null) {
        return;
      }
      const { columns, along } = cutOf(piece, line, reach);
      if (columns.length > 0) {
        const broke = breakColumns(next, piece, columns, fallsCut);
        changes.push({ place, columns: broke.columns, fell: broke.fell });
        pieces.push({ along, piece: { ...broke, met: pointAt(along) } });
      }
    });
  }
  return {
    after: changes.length === 0 ? { fire, broken } : { fire: voxelGroundAfter(fire, changes), broken: next },
    shot: {
      from,
      to: pointAt(line.length),
      pieces: pieces.sort((a, b) => a.along - b.along).map(({ piece }) => piece),
    },
  };
}

/** What some shots from one place do one after another, each to the Pieces as the one before it left them. */
export function shotsThrough(
  fire: VoxelGround,
  broken: readonly BrokenPiece[],
  from: VoxelPoint,
  asked: readonly PiercingShotAsked[],
): PiercingShots {
  let cut: Cut = { fire, broken };
  const shots: PiercingShot[] = [];
  for (const each of asked) {
    const { after, shot } = shotThrough(cut, from, each);
    cut = after;
    shots.push(shot);
  }
  return { shots, broken: cut.broken };
}
