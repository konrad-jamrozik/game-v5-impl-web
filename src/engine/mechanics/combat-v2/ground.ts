/**
 * TCOMBAT: the ground of a Tactical combat as it stands, i.e. the Pieces of its Combat map with every Open Door as a
 * Piece of the kind its Door opens as and without each Piece of which no Voxel column stands, together with what the
 * rules ask of it again and again: the Steps from each Tile, which Tile would have which in sight, the standing Voxels
 * of its Pieces that stop a shot, and the least time between Tiles.
 * Everything kept here follows from the ground and the times of the Steps alone, so keeping it changes no answer; it
 * only saves working the same answer out twice. A ground is worked out anew when a Door opens and when a Voxel column
 * breaks, from the ground before it: only the Tiles near the Pieces that stand otherwise are filled anew, and each
 * answer kept on the ground before that those Pieces cannot change is kept. Every answer kept on a ground other than
 * its Voxels, e.g. a field of `distanceFieldOf` or a list of `tilesOf`, must therefore follow from its Pieces and the
 * rules alone, never from which of their Voxel columns stand.
 *
 * A Tile is named by its index, row × width + column, and a time is a whole number of Ticks.
 */
import {
  BODY_COUNT,
  bodyIndex,
  bodyOf,
  mayKneelUp,
  stanceOf,
  weaponPoint,
  type Body,
  type Posture,
  type VoxelPoint,
} from './bodies.ts';
import { brokenColumnsOf, brokenKey, standingLayout, type BrokenPiece } from './explosives.ts';
import {
  FACINGS,
  facingStep,
  leanAllowed,
  leansPastCorner,
  lineChecksOf,
  NORTH_SIGHT,
  shelterOnLine,
  sightGroundOf,
  TILE_SIGHT,
  WEST_SIGHT,
  type Facing,
  type SightGround,
} from './geometry.ts';
import {
  COMBAT_MAP_MAX_SIZE,
  DIRECTIONS,
  SIDES,
  edgePieceOn,
  isOpenTile,
  layoutOf,
  startingAreaAt,
  type CombatMap,
  type Direction,
  type EdgePiece,
  type EdgePosition,
  type Layout,
  type Side,
  type TileObject,
  type TilePosition,
} from './map.ts';
import {
  STEP_TYPES,
  allowedStep,
  plainStepTimes,
  stepTypeTimes,
  type StepRules,
  type StepTimes,
  type StepType,
} from './movement.ts';
import type { PieceCatalog } from './pieces.ts';
import { probeEnd, probeStart, probing } from './probes.ts';
import { withinRange } from './shots.ts';
import {
  kneelsUpOn,
  voxelGroundChanged,
  voxelGroundOf,
  type PieceAfter,
  type VoxelGround,
} from './voxels.ts';

/** The time to a Tile that no Path reaches. */
export const UNREACHED = 0x7fffffff;

export interface Ground {
  /** The Pieces of the Combat map as they stand: every Open Door opened, and without each Piece that is gone. */
  readonly layout: Layout;
  readonly width: number;
  readonly height: number;
  /** The number of Tiles. */
  readonly size: number;
  /**
   * For each Step type: how long its Steps last for a Combatant whose `speed` and Step factor change none of them, in
   * which the ways of TAI are measured.
   */
  readonly steps: Readonly<Record<StepType, StepTimes>>;
  /** At `8 × tile + facing`: the Tile to which a Step toward that Facing goes; -1 where the ground allows none. */
  readonly stepTo: Int32Array;
  /** At the same place: 1 where the Step opens a Door. */
  readonly stepOpens: Uint8Array;
  /** For each Tile: 0, or 1 + the place in `SIDES` of the side whose Starting area it belongs to. */
  readonly area: Uint8Array;
  /** For each Tile: 1 where it holds no Tile object, so that a Combatant can stand on it. */
  readonly open: Uint8Array;
  /**
   * TCOMBAT, Line of sight: where Sight is Blocked, read once from the Pieces: for each Tile, the `WEST_SIGHT`,
   * `NORTH_SIGHT`, and `TILE_SIGHT` where it is.
   */
  readonly sightBits: Uint8Array;
  /**
   * TCOMBAT, Line of sight: the checks of `lineChecksOf` of each line within the sight range, each as the offset of
   * its Tile and the bit it reads there, by `(dy + sightRange) × (2 × sightRange + 1) + dx + sightRange`; shared by
   * every ground of the same width and sight range.
   */
  readonly lines: readonly (KeptLine | undefined)[];
  /**
   * TCOMBAT, Line of sight: how far, in Tiles, the ground can be asked what a Tile would have in sight, which no
   * Combatant sees past; see `groundRulesOf`.
   */
  readonly sightRange: number;
  /**
   * For each Tile asked about, and each other Tile: 0 while unknown, 1 where it would have it in sight, 2 where not.
   * It follows from where Sight is Blocked and from the sight range alone, so every ground in which Sight is Blocked
   * in the same places shares it, e.g. after a Voxel column breaks and the Piece still stands.
   */
  readonly sight: (Uint8Array | undefined)[];
  /** TCOMBAT, Line of fire, Pieces: the standing Voxels of the Pieces, as a line from a Weapon voxel reads them. */
  readonly fire: VoxelGround;
  /**
   * For each Tile and each of `DIRECTIONS`, at `4 × tile + direction`: 1 where the rules allow a Lean out from the
   * Tile that way, as far as the ground decides it.
   */
  readonly leanOut: Uint8Array;
  /** TAI, Sheltered Tiles: for each opponent's Tile asked about, and each Tile: 0 while unknown, 1 sheltered, 2 not. */
  readonly shelter: (Uint8Array | undefined)[];
  /** The opponent's Tiles of `shelter`, in the order they were first asked about. */
  readonly shelterFrom: number[];
  /** TAI, Body on a Tile: at `4 × tile + direction`: 0 while unknown, 1 for a Lean past a corner, 2 for none. */
  readonly cornerLean: Uint8Array;
  /** The ways kept by `waysFrom` and `concealedWaysBy`, by what they were worked out for. */
  readonly ways: Map<string, Ways>;
  /** TAI, Concealed way: the counts kept by `seenByField`, by their seers. */
  readonly fields: Map<string, Int32Array>;
  /** TAI, Concealed way: for each seer asked about, as `seerOn` names it, the Tiles of `seenFrom`. */
  readonly seen: Map<number, Int32Array>;
  /**
   * TAI, Concealed way: for a seer whose list of `seenFrom` an earlier ground kept but that lies within the sight range
   * of where Sight is Blocked otherwise, that list, with the rectangles that hold those places, each as its first and
   * last column and row: the line to a Tile that crosses none of them reads the same as on that ground.
   */
  readonly seenBefore: ReadonlyMap<number, { readonly tiles: Int32Array; readonly boxes: readonly number[] }>;
  /** TAI, Concealed way: the last counts `seenByField` worked out, each with its seers, the newest last. */
  readonly seenBy: { readonly seers: readonly number[]; readonly counts: Int32Array }[];
}

const grounds = new Map<string, Ground>();
const GROUNDS_KEPT = 8;
/**
 * The ground last asked for of each Combat map with the same rules and kinds of Piece, by that part of its key, from
 * which the next one is worked out.
 */
const latest = new Map<string, Ground>();
const LATEST_KEPT = 4;
const FIELDS_KEPT = 64;

/** Keeps the newest entries of a map that is filled in the order of use. */
function remember<T>(kept: Map<string, T>, key: string, value: T, limit: number): T {
  kept.delete(key);
  kept.set(key, value);
  if (kept.size > limit) {
    for (const oldest of kept.keys()) {
      kept.delete(oldest);
      break;
    }
  }
  return value;
}

/**
 * Where Sight is Blocked on a ground: on the west Edge and on the north Edge of each Tile, and over the Tile, 1 where
 * it is. The line between two Tiles of the Combat map crosses no Edge on its rim, so the Edges kept are those of its
 * Tiles.
 */
interface Blocked {
  readonly west: Uint8Array;
  readonly north: Uint8Array;
  readonly tile: Uint8Array;
}

/** What each Tile of a ground holds that follows from the Pieces on and around it, filled by `fillTile`. */
interface TileParts {
  readonly stepTo: Int32Array;
  readonly stepOpens: Uint8Array;
  readonly open: Uint8Array;
  readonly blocked: Blocked;
  readonly leanOut: Uint8Array;
}

/**
 * Fills what a Tile holds of `parts`. It reads only the Pieces on the Edges of the Tile and of the Tiles around it,
 * and the Tile objects on those Tiles.
 */
function fillTile(layout: Layout, fromLayout: SightGround, parts: TileParts, x: number, y: number): void {
  const { stepTo, stepOpens, open, blocked, leanOut } = parts;
  const tile = { x, y };
  const index = y * layout.width + x;
  open[index] = isOpenTile(layout, tile) ? 1 : 0;
  blocked.west[index] = fromLayout.westBlocked(x, y) ? 1 : 0;
  blocked.north[index] = fromLayout.northBlocked(x, y) ? 1 : 0;
  blocked.tile[index] = fromLayout.tileBlocked(x, y) ? 1 : 0;
  FACINGS.forEach((facing, place) => {
    const toward = facingStep(facing);
    const to = { x: x + toward.x, y: y + toward.y };
    const step = allowedStep(layout, tile, to);
    stepTo[index * 8 + place] = step === null ? -1 : to.y * layout.width + to.x;
    stepOpens[index * 8 + place] = step === null || step.opens === null ? 0 : 1;
  });
  DIRECTIONS.forEach((direction, place) => {
    leanOut[index * 4 + place] = leanAllowed(layout, tile, direction) ? 1 : 0;
  });
}

/** The bits of `Ground.sightBits` for where Sight is Blocked. */
function sightBitsOf(blocked: Blocked): Uint8Array {
  const bits = new Uint8Array(blocked.tile.length);
  for (let tile = 0; tile < bits.length; tile += 1) {
    bits[tile] =
      (blocked.west[tile] === 1 ? WEST_SIGHT : 0) |
      (blocked.north[tile] === 1 ? NORTH_SIGHT : 0) |
      (blocked.tile[tile] === 1 ? TILE_SIGHT : 0);
  }
  return bits;
}

/** The checks of one line of `Ground.lines`: in pairs of the offset of a Tile and the bit read there. */
interface KeptLine {
  readonly singles: Int32Array;
  readonly corners: Int32Array;
}

/** The lines of `Ground.lines`, by the width of the ground and the sight range. */
const linesKept = new Map<string, readonly (KeptLine | undefined)[]>();

/**
 * The lines of `Ground.lines` for a width and a sight range, all worked out the first time a ground of them is built,
 * which Begin does, so that no Tick waits for them.
 */
function linesFor(width: number, sightRange: number): readonly (KeptLine | undefined)[] {
  const key = `${width}|${sightRange}`;
  let lines = linesKept.get(key);
  if (lines === undefined) {
    const made: (KeptLine | undefined)[] = [];
    for (let dy = -sightRange; dy <= sightRange; dy += 1) {
      for (let dx = -sightRange; dx <= sightRange; dx += 1) {
        if (withinRange(dx, dy, sightRange)) {
          made[(dy + sightRange) * (2 * sightRange + 1) + dx + sightRange] = keptLineOf(width, dx, dy);
        }
      }
    }
    lines = made;
    linesKept.set(key, lines);
  }
  return lines;
}

/** The checks of `lineChecksOf` for the line to the Tile `dx` columns east and `dy` rows south, as `KeptLine` holds them. */
function keptLineOf(width: number, dx: number, dy: number): KeptLine {
  const { singles, corners } = lineChecksOf(dx, dy);
  const offsets = (checks: readonly number[]): Int32Array => {
    const kept = new Int32Array((checks.length / 3) * 2);
    for (let check = 0; check < checks.length / 3; check += 1) {
      kept[2 * check] = (checks[3 * check + 1] as number) * width + (checks[3 * check] as number);
      kept[2 * check + 1] = checks[3 * check + 2] as number;
    }
    return kept;
  };
  return { singles: offsets(singles), corners: offsets(corners) };
}

/** What each ground was worked out from beyond its layout: the broken Voxel columns, and where Sight is Blocked. */
const origins = new WeakMap<Ground, { readonly broken: readonly BrokenPiece[]; readonly blocked: Blocked }>();

function build(
  layout: Layout,
  rules: GroundRules,
  broken: readonly BrokenPiece[],
  pieces: PieceCatalog,
): Ground {
  const { width, height } = layout;
  const size = width * height;
  const parts: TileParts = {
    stepTo: new Int32Array(size * 8),
    stepOpens: new Uint8Array(size * 8),
    open: new Uint8Array(size),
    blocked: { west: new Uint8Array(size), north: new Uint8Array(size), tile: new Uint8Array(size) },
    leanOut: new Uint8Array(size * 4),
  };
  const area = new Uint8Array(size);
  const fromLayout = sightGroundOf(layout);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      fillTile(layout, fromLayout, parts, x, y);
      const side = startingAreaAt(layout, { x, y });
      area[y * width + x] = side === null ? 0 : 1 + SIDES.indexOf(side);
    }
  }
  const { blocked } = parts;
  const ground: Ground = {
    layout,
    width,
    height,
    size,
    steps: {
      cautious: plainStepTimes(rules, 'cautious'),
      standard: plainStepTimes(rules, 'standard'),
      sprint: plainStepTimes(rules, 'sprint'),
    },
    stepTo: parts.stepTo,
    stepOpens: parts.stepOpens,
    area,
    open: parts.open,
    sightBits: sightBitsOf(blocked),
    lines: linesFor(width, rules.sightRange),
    sightRange: rules.sightRange,
    sight: sightRowsOf(width, blocked.west, blocked.north, blocked.tile, rules.sightRange),
    fire: voxelGroundOf(layout, broken, pieces),
    leanOut: parts.leanOut,
    shelter: [],
    shelterFrom: [],
    cornerLean: new Uint8Array(size * 4),
    ways: new Map(),
    fields: new Map(),
    seen: new Map(),
    seenBefore: new Map(),
    seenBy: [],
  };
  origins.set(ground, { broken, blocked });
  return ground;
}

/** How far, in Tiles, around a Piece that stands otherwise the Tiles of a ground are worked out anew. */
const CHANGE_REACH = 2;
/** The most rows of `shelter` a ground keeps from the ground it is worked out from. */
const SHELTERS_KEPT = 128;

const sameEdgePiece = (a: EdgePiece | null, b: EdgePiece | null): boolean =>
  a === b ||
  (a !== null && b !== null && a.kind.id === b.kind.id && a.variant === b.variant && a.open === b.open);

/**
 * Whether two Tile objects are the same one of a Combat map, e.g. in the layouts of two copies of one Combat map, of
 * which each layout has Tile objects of its own.
 */
const sameTileObject = (a: TileObject | undefined, b: TileObject | undefined): boolean =>
  a === b ||
  (a !== undefined &&
    b !== undefined &&
    a.kind.id === b.kind.id &&
    a.variant === b.variant &&
    a.x === b.x &&
    a.y === b.y &&
    a.turns === b.turns);

const sameColumns = (a: readonly number[], b: readonly number[]): boolean =>
  a.length === b.length && a.every((column, at) => b[at] === column);

/** What changed from one ground to the one worked out from it, for whoever keeps something of each Tile. */
export interface GroundChange {
  /**
   * For each Piece that is gone or of which other Voxel columns are broken: the rectangle of the Tiles beside it and
   * under it, by its first column and row and its last column and row.
   */
  readonly boxes: readonly number[];
  /** The rectangle of Tiles in which Sight is Blocked otherwise, by its first and last column and row; null for none. */
  readonly sight: readonly [number, number, number, number] | null;
}

/** See `handOn`. */
const handsOn: ((from: Ground, to: Ground, change: GroundChange) => void)[] = [];

/**
 * Has what is kept of each Tile of a ground handed on to the ground worked out from it. It is taken from the earlier
 * ground, which is hardly ever asked again, rather than copied.
 */
export function handOn(hands: (from: Ground, to: Ground, change: GroundChange) => void): void {
  handsOn.push(hands);
}

/** The Tiles of some rectangles of a ground, each given as `GroundChange` gives one. */
export function* tilesIn({ width }: Ground, boxes: readonly number[]): Iterable<number> {
  for (let at = 0; at < boxes.length; at += 4) {
    for (let y = boxes[at + 1] as number; y <= (boxes[at + 3] as number); y += 1) {
      for (let x = boxes[at] as number; x <= (boxes[at + 2] as number); x += 1) {
        yield y * width + x;
      }
    }
  }
}

/** The broken Voxel columns of each Piece, by its Edge or its north-west Tile, the first entry of each as it counts. */
function brokenByPlace(broken: readonly BrokenPiece[]): Map<string, BrokenPiece> {
  const byPlace = new Map<string, BrokenPiece>();
  for (const entry of broken) {
    const place =
      'edge' in entry
        ? `${entry.edge.line}${entry.edge.x},${entry.edge.y}`
        : `t${entry.tile.x},${entry.tile.y}`;
    if (!byPlace.has(place)) {
      byPlace.set(place, entry);
    }
  }
  return byPlace;
}

/**
 * The ground for `layout` and `broken`, worked out from an earlier ground of the same Combat map, rules, and kinds of
 * Piece by the Pieces that stand otherwise: each Tile near such a Piece is filled anew, and the rest is kept, as is
 * every answer kept on the earlier ground that those Pieces cannot change. It holds what `build` builds. Null where a
 * Piece stands on the ground that stood on no Tile or Edge of the earlier one, or the Combat map is another one.
 */
function derived(
  base: Ground,
  layout: Layout,
  broken: readonly BrokenPiece[],
  pieces: PieceCatalog,
): Ground | null {
  const origin = origins.get(base);
  const was = base.layout;
  if (origin === undefined || was.width !== layout.width || was.height !== layout.height) {
    return null;
  }
  const { width, height, size } = base;
  const changes: PieceAfter[] = [];
  const changedEdges = new Set<string>();
  // The Tiles beside the Pieces that are gone or of another kind, about which the layout says otherwise.
  const moved: number[] = [];
  const move = (x: number, y: number): void => {
    if (x >= 0 && y >= 0 && x < width && y < height) {
      moved.push(y * width + x);
    }
  };
  const boxes: number[] = [];
  /** Notes the Tiles beside a Piece: the two of its Edge, or those of a Tile object and around it. */
  const note = (fromX: number, fromY: number, toX: number, toY: number): void => {
    boxes.push(Math.max(0, fromX), Math.max(0, fromY), Math.min(width - 1, toX), Math.min(height - 1, toY));
  };
  const noteEdge = ({ line, x, y }: EdgePosition): void =>
    note(line === 'west' ? x - 1 : x, line === 'north' ? y - 1 : y, x, y);
  const noteObject = ({ x, y, width: wide, depth }: TileObject): void =>
    note(x - 1, y - 1, x + wide, y + depth);
  const edgesFrom = (line: 'north' | 'west'): boolean => {
    const before = line === 'north' ? was.northEdges : was.westEdges;
    const after = line === 'north' ? layout.northEdges : layout.westEdges;
    const row = line === 'north' ? width : width + 1;
    for (let at = 0; at < after.length; at += 1) {
      const a = before[at] ?? null;
      const b = after[at] ?? null;
      if (sameEdgePiece(a, b)) {
        continue;
      }
      if (a === null) {
        return false;
      }
      const x = at % row;
      const y = (at - x) / row;
      const edge: EdgePosition = { line, x, y };
      changedEdges.add(`${line}${x},${y}`);
      changes.push({ edge, tile: null, piece: b, columns: brokenColumnsOf(broken, { edge }) });
      noteEdge(edge);
      // An Edge piece is beside the two Tiles of its Edge, one of them off the Combat map for an Edge on its rim.
      move(line === 'north' ? x : x - 1, line === 'north' ? y - 1 : y);
      move(x, y);
    }
    return true;
  };
  if (!edgesFrom('north') || !edgesFrom('west')) {
    return null;
  }
  for (let tile = 0; tile < size; tile += 1) {
    const a = was.objects[was.objectOn[tile] as number];
    const b = layout.objects[layout.objectOn[tile] as number];
    if (sameTileObject(a, b)) {
      continue;
    }
    if (b !== undefined) {
      return null;
    }
    moved.push(tile);
    const object = a as TileObject;
    if (tile === object.y * width + object.x) {
      changes.push({ edge: null, tile: { x: object.x, y: object.y }, piece: null, columns: [] });
      noteObject(object);
    }
  }
  // The Pieces that still stand, of which other Voxel columns are broken.
  const brokenBefore = brokenByPlace(origin.broken);
  const brokenAfter = brokenByPlace(broken);
  for (const place of new Set([...brokenBefore.keys(), ...brokenAfter.keys()])) {
    const before = brokenBefore.get(place);
    const after = brokenAfter.get(place);
    if (sameColumns(before?.columns ?? [], after?.columns ?? [])) {
      continue;
    }
    const entry = (after ?? before) as BrokenPiece;
    const columns = after?.columns ?? [];
    if ('edge' in entry) {
      const piece = edgePieceOn(layout, entry.edge);
      if (piece !== null && !changedEdges.has(place)) {
        changes.push({ edge: entry.edge, tile: null, piece, columns });
        noteEdge(entry.edge);
      }
    } else {
      const { x, y } = entry.tile;
      const object =
        x < width && y < height ? layout.objects[layout.objectOn[y * width + x] as number] : undefined;
      if (object !== undefined && object.x === x && object.y === y) {
        changes.push({ edge: null, tile: entry.tile, piece: object, columns });
        noteObject(object);
      }
    }
  }
  if (changes.length === 0) {
    return base;
  }
  const fire = voxelGroundChanged(base.fire, changes, pieces);
  if (fire === null) {
    return null;
  }
  if (moved.length === 0) {
    // Every Piece stands as it stood, so all that the ground keeps but its Voxels stays as it is.
    const ground: Ground = { ...base, fire };
    origins.set(ground, { broken, blocked: origin.blocked });
    for (const hands of handsOn) {
      hands(base, ground, { boxes, sight: null });
    }
    return ground;
  }
  const dirty = new Uint8Array(size);
  const near: number[] = [];
  for (const tile of moved) {
    const tx = tile % width;
    const ty = (tile - tx) / width;
    for (let y = Math.max(0, ty - CHANGE_REACH); y <= Math.min(height - 1, ty + CHANGE_REACH); y += 1) {
      for (let x = Math.max(0, tx - CHANGE_REACH); x <= Math.min(width - 1, tx + CHANGE_REACH); x += 1) {
        if (dirty[y * width + x] === 0) {
          dirty[y * width + x] = 1;
          near.push(y * width + x);
        }
      }
    }
  }
  const parts: TileParts = {
    stepTo: base.stepTo.slice(),
    stepOpens: base.stepOpens.slice(),
    open: base.open.slice(),
    blocked: {
      west: origin.blocked.west.slice(),
      north: origin.blocked.north.slice(),
      tile: origin.blocked.tile.slice(),
    },
    leanOut: base.leanOut.slice(),
  };
  const fromLayout = sightGroundOf(layout);
  const cornerLean = base.cornerLean.slice();
  for (const tile of near) {
    const x = tile % width;
    fillTile(layout, fromLayout, parts, x, (tile - x) / width);
    cornerLean.fill(0, tile * 4, tile * 4 + 4);
  }
  // What changed, so that each answer kept on the earlier ground that none of it can change is kept.
  let stepsChanged = false;
  let sightFromX = width;
  let sightFromY = height;
  let sightToX = -1;
  let sightToY = -1;
  for (const tile of near) {
    if (
      parts.blocked.west[tile] !== origin.blocked.west[tile] ||
      parts.blocked.north[tile] !== origin.blocked.north[tile] ||
      parts.blocked.tile[tile] !== origin.blocked.tile[tile]
    ) {
      const x = tile % width;
      const y = (tile - x) / width;
      sightFromX = Math.min(sightFromX, x);
      sightFromY = Math.min(sightFromY, y);
      sightToX = Math.max(sightToX, x);
      sightToY = Math.max(sightToY, y);
    }
    if (parts.open[tile] !== base.open[tile]) {
      stepsChanged = true;
    }
    for (let place = tile * 8; place < tile * 8 + 8 && !stepsChanged; place += 1) {
      stepsChanged =
        parts.stepTo[place] !== base.stepTo[place] || parts.stepOpens[place] !== base.stepOpens[place];
    }
  }
  const sightChanged = sightToX >= 0;
  // A line within the sight range of a Tile passes over no Tile further from it than that range, so what each Tile
  // further from every Tile where Sight is Blocked otherwise would have in sight stays as it is.
  const reach = base.sightRange + 1;
  const far = (tile: number): boolean => {
    const x = tile % width;
    const y = (tile - x) / width;
    return x < sightFromX - reach || x > sightToX + reach || y < sightFromY - reach || y > sightToY + reach;
  };
  let sight = base.sight;
  let seen = base.seen;
  let seenBefore = base.seenBefore;
  if (sightChanged) {
    sight = [];
    base.sight.forEach((row, tile) => {
      if (far(tile)) {
        sight[tile] = row;
      }
    });
    // A list of a Tile within reach is worked out again from what it was, by the lines that cross where Sight is
    // Blocked otherwise; one that crossed a few such places already is worked out anew.
    const box = [sightFromX, sightFromY, sightToX, sightToY];
    const before = new Map<number, { readonly tiles: Int32Array; readonly boxes: readonly number[] }>();
    seen = new Map();
    for (const [seer, tiles] of base.seen) {
      if (far(seer % size)) {
        seen.set(seer, tiles);
      } else {
        before.set(seer, { tiles, boxes: box });
      }
    }
    for (const [seer, stale] of base.seenBefore) {
      if (before.size >= SEEN_KEPT) {
        break;
      }
      if (seen.has(seer) || before.has(seer)) {
        continue;
      }
      if (far(seer % size)) {
        before.set(seer, stale);
      } else if (stale.boxes.length < 4 * BOXES_KEPT) {
        before.set(seer, { tiles: stale.tiles, boxes: [...stale.boxes, ...box] });
      }
    }
    seenBefore = before;
  }
  // Whether a Tile shelters against another follows from the Pieces beside the two of them alone. Only the rows of the
  // opponents' Tiles asked about last are kept, those of the Tiles where they stand now among them.
  const shelter: (Uint8Array | undefined)[] = [];
  const shelterFrom: number[] = [];
  for (const from of base.shelterFrom.slice(-SHELTERS_KEPT)) {
    const row = base.shelter[from];
    if (row !== undefined && dirty[from] === 0) {
      const kept = row.slice();
      for (const tile of near) {
        kept[tile] = 0;
      }
      shelter[from] = kept;
      shelterFrom.push(from);
    }
  }
  const blocked = sightChanged ? parts.blocked : origin.blocked;
  const ground: Ground = {
    ...base,
    layout,
    stepTo: parts.stepTo,
    stepOpens: parts.stepOpens,
    open: parts.open,
    sightBits: sightChanged ? sightBitsOf(blocked) : base.sightBits,
    sight,
    fire,
    leanOut: parts.leanOut,
    shelter,
    shelterFrom,
    cornerLean,
    ways: stepsChanged || sightChanged ? new Map<string, Ways>() : base.ways,
    fields: sightChanged ? new Map<string, Int32Array>() : base.fields,
    seen,
    seenBefore,
    seenBy: sightChanged ? [] : base.seenBy,
  };
  origins.set(ground, { broken, blocked });
  for (const hands of handsOn) {
    hands(base, ground, {
      boxes,
      sight: sightChanged ? [sightFromX, sightFromY, sightToX, sightToY] : null,
    });
  }
  return ground;
}

/** What a ground is built by: the times of the Steps, and how far Line of sight reaches. */
export interface GroundRules extends StepRules {
  readonly sightRange: number;
}

/** The rows of sight of the grounds built, by where Sight is Blocked in them; see `sight` of `Ground`. */
const sightRows = new Map<string, (Uint8Array | undefined)[]>();
const SIGHTS_KEPT = 16;

/** The rows of sight of a ground in which Sight is Blocked where the three arrays say, shared by every such ground. */
function sightRowsOf(
  width: number,
  westBlocked: Uint8Array,
  northBlocked: Uint8Array,
  tileBlocked: Uint8Array,
  sightRange: number,
): (Uint8Array | undefined)[] {
  const key = `${width}|${sightRange}|${westBlocked.join('')}|${northBlocked.join('')}|${tileBlocked.join('')}`;
  return remember(sightRows, key, sightRows.get(key) ?? [], SIGHTS_KEPT);
}

/** A Combat map as one text, by which two grounds are told apart; kept for each Combat map. */
const mapKeys = new WeakMap<CombatMap, string>();

function mapKey(map: CombatMap): string {
  let key = mapKeys.get(map);
  if (key === undefined) {
    key = [
      map.width,
      map.height,
      map.edgePieces.map((piece) => `${piece.letter}=${piece.kind}:${piece.variant ?? ''}`).join(','),
      map.northEdges.join('/'),
      map.westEdges.join('/'),
      map.startingAreas.join('/'),
      map.objects
        .map((object) => `${object.kind}:${object.variant ?? ''}@${object.x},${object.y}/${object.turns}`)
        .join(';'),
    ].join('|');
    mapKeys.set(map, key);
  }
  return key;
}

/** The short names of the Combat maps with the rules and the kinds of Piece of `fixedKey`, by their whole text. */
const fixedNames = new Map<string, string>();
const FIXED_NAMES_KEPT = 64;
let fixedNamesGiven = 0;
/** The last names of `fixedKey`, by the Combat map. */
const fixedKept = new WeakMap<
  CombatMap,
  { readonly rules: GroundRules; readonly pieces: PieceCatalog; readonly name: string }[]
>();
const FIXED_KEPT = 4;

/**
 * The part of the key of a ground that the state does not change: the Combat map, the rules, and the kinds of Piece,
 * as a short name that each such text keeps, so that a key is never as long as the Combat map.
 */
function fixedKey(map: CombatMap, rules: GroundRules, pieces: PieceCatalog): string {
  let kept = fixedKept.get(map);
  const found = kept?.find((each) => each.rules === rules && each.pieces === pieces);
  if (found !== undefined) {
    return found.name;
  }
  const text = [
    pieces.serial,
    rules.sightRange,
    ...STEP_TYPES.flatMap((stepType) => {
      const times = stepTypeTimes(rules, stepType);
      return [times.stepTime, times.diagonalStepTime];
    }),
    rules.doorOpeningTime,
    mapKey(map),
  ].join('|');
  let name = fixedNames.get(text);
  if (name === undefined) {
    // A name is never given twice, so that forgetting the names given changes no answer.
    if (fixedNames.size >= FIXED_NAMES_KEPT) {
      fixedNames.clear();
    }
    fixedNamesGiven += 1;
    name = `g${fixedNamesGiven}`;
    fixedNames.set(text, name);
  }
  kept = [...(kept ?? []).slice(-(FIXED_KEPT - 1)), { rules, pieces, name }];
  fixedKept.set(map, kept);
  return name;
}

/**
 * TCOMBAT, Step, Doors, and Pieces, Voxel columns: the ground as it stands for a Combat map, its Open Doors, and the
 * broken Voxel columns of its Pieces. An Open Door is a Piece of the kind its Door opens as in every rule, a Piece of
 * which no Voxel column stands is on the ground no more, and one of which some stand has the Movement and the Sight of
 * its kind, and stops a line only where they stand. `pieces` are the kinds of Piece of the Tactical combat.
 */
export function groundOf(
  map: CombatMap,
  openDoors: readonly EdgePosition[],
  rules: GroundRules,
  broken: readonly BrokenPiece[],
  pieces: PieceCatalog,
): Ground {
  const fixed = fixedKey(map, rules, pieces);
  const key = `${fixed}|${openDoors.map((edge) => `${edge.line}${edge.x},${edge.y}`).join(';')}|${brokenKey(broken)}`;
  const kept = grounds.get(key);
  if (kept !== undefined) {
    remember(latest, fixed, kept, LATEST_KEPT);
    return remember(grounds, key, kept, GROUNDS_KEPT);
  }
  const started = probing.on ? probeStart('ground.build') : 0;
  const layout = standingLayout(layoutOf(map, pieces), openDoors, broken, pieces);
  const base = latest.get(fixed);
  const built =
    (base === undefined ? null : derived(base, layout, broken, pieces)) ??
    build(layout, rules, broken, pieces);
  if (probing.on) {
    probeEnd('ground.build', started);
  }
  remember(latest, fixed, built, LATEST_KEPT);
  return remember(grounds, key, built, GROUNDS_KEPT);
}

export const tileIndex = (ground: Ground, tile: TilePosition): number => tile.y * ground.width + tile.x;

export const tileAt = (ground: Ground, index: number): TilePosition => ({
  x: index % ground.width,
  y: Math.floor(index / ground.width),
});

/**
 * TCOMBAT, Line of sight: whether one Tile would have another in sight, by their indices, for a Combatant with the
 * Sight range `range`. Ask with the Tile a Combatant stands on first.
 */
export function hasSight(ground: Ground, from: number, to: number, range: number): boolean {
  if (!isOpenTo(ground, from, to)) {
    return false;
  }
  if (range >= ground.sightRange) {
    return true;
  }
  const { width } = ground;
  const fromX = from % width;
  const toX = to % width;
  return withinRange(toX - fromX, (to - toX) / width - (from - fromX) / width, range);
}

/**
 * TCOMBAT, Line of sight: whether the line between two Tiles is blocked nowhere, by their indices, where they lie no
 * further apart than the sight range of the ground.
 */
export function isOpenTo(ground: Ground, from: number, to: number): boolean {
  const row = sightRowOf(ground, from);
  let known = row[to] as number;
  if (known === 0) {
    const width = ground.width;
    const fromX = from % width;
    const toX = to % width;
    const dx = toX - fromX;
    const dy = (to - toX) / width - (from - fromX) / width;
    known = withinRange(dx, dy, ground.sightRange) && lineOpen(ground, from, dx, dy) ? 1 : 2;
    row[to] = known;
  }
  return known === 1;
}

/** TCOMBAT, Line of sight: what `isOpenTo` keeps of the Tile `from`: for each Tile, 0 while unknown, 1 seen, 2 not. */
function sightRowOf(ground: Ground, from: number): Uint8Array {
  let row = ground.sight[from];
  if (row === undefined) {
    row = new Uint8Array(ground.size);
    ground.sight[from] = row;
  }
  return row;
}

/**
 * TCOMBAT, Line of sight: whether the line from the Tile `from` to the Tile `dx` columns east and `dy` rows south of
 * it, within the sight range, is blocked nowhere, by the checks of `lineChecksOf` kept for that `dx` and `dy`.
 */
export function lineOpen(ground: Ground, from: number, dx: number, dy: number): boolean {
  const range = ground.sightRange;
  const line = ground.lines[(dy + range) * (2 * range + 1) + dx + range] ?? keptLineOf(ground.width, dx, dy);
  const bits = ground.sightBits;
  const read = (checks: Int32Array, check: number): number =>
    (bits[from + (checks[check] as number)] as number) & (checks[check + 1] as number);
  const { singles, corners } = line;
  for (let check = 0; check < singles.length; check += 2) {
    if (read(singles, check) !== 0) {
      return false;
    }
  }
  for (let check = 0; check < corners.length; check += 12) {
    if (
      (read(corners, check) | read(corners, check + 2) | read(corners, check + 4)) !== 0 &&
      (read(corners, check + 6) | read(corners, check + 8) | read(corners, check + 10)) !== 0
    ) {
      return false;
    }
  }
  return true;
}

/**
 * TAI, Sheltered Tiles: whether the Tile `tile` shelters a Combatant against an opponent on the Tile `from`; see
 * `shelterOnLine`.
 */
export function sheltered(ground: Ground, tile: number, from: number): boolean {
  let row = ground.shelter[from];
  if (row === undefined) {
    row = new Uint8Array(ground.size);
    ground.shelter[from] = row;
    ground.shelterFrom.push(from);
  }
  let known = row[tile] as number;
  if (known === 0) {
    const width = ground.width;
    const fromX = from % width;
    const toX = tile % width;
    known = shelterOnLine(ground.layout, fromX, (from - fromX) / width, toX, (tile - toX) / width) ? 1 : 2;
    row[tile] = known;
  }
  return known === 1;
}

/** TCOMBAT, Kneeling and Lean: whether the ground allows a Lean out from a Tile toward a direction. */
export const leanOutAllowed = (ground: Ground, tile: number, direction: Direction): boolean =>
  ground.leanOut[tile * 4 + DIRECTIONS.indexOf(direction)] === 1;

/** TCOMBAT, Bodies, Kneeling up: whether a Kneeling Combatant kneels up on a Tile of the ground. */
export const kneelsUpAt = (ground: Ground, tile: TilePosition): boolean =>
  kneelsUpOn(ground.fire, tile.x, tile.y);

/** TCOMBAT, Bodies: the body of a Combatant that stands on a Tile of the ground, holds itself so, and has a Facing. */
export function bodyOn(ground: Ground, tile: TilePosition, posture: Posture, facing: Facing): Body {
  return bodyOf(tile, posture, facing, mayKneelUp(posture) && kneelsUpAt(ground, tile));
}

/** A whole number for such a body, which no other Tile and no other way to hold a body has on the same ground. */
export const bodyNumber = (ground: Ground, tile: TilePosition, posture: Posture, facing: Facing): number =>
  tileIndex(ground, tile) * BODY_COUNT +
  bodyIndex(
    stanceOf(posture.kneeling, mayKneelUp(posture) && kneelsUpAt(ground, tile)),
    facing,
    posture.lean,
    posture.figure,
  );

/** One more than the greatest `bodyNumber` of a ground. */
export const bodyNumbers = (ground: Ground): number => ground.size * BODY_COUNT;

/** TCOMBAT, Bodies, Weapon voxel: the middle of the Weapon voxel of such a Combatant. */
export function weaponOn(ground: Ground, tile: TilePosition, posture: Posture, facing: Facing): VoxelPoint {
  return weaponPoint(tile, posture, facing, mayKneelUp(posture) && kneelsUpAt(ground, tile));
}

/** The ten ways a Combatant holds its body, each by its place: not Kneeling or Kneeling, with no Lean or one of four. */
export const POSTURES: readonly Posture[] = [false, true].flatMap((kneeling) => [
  { kneeling, lean: null },
  ...DIRECTIONS.map((lean) => ({ kneeling, lean })),
]);

/** The place in `POSTURES` of the way a Combatant holds its body. */
export const postureIndex = (posture: Posture): number =>
  (posture.kneeling ? 5 : 0) + (posture.lean === null ? 0 : 1 + DIRECTIONS.indexOf(posture.lean));

/** The place in `POSTURES` of a Kneeling body with a Lean toward the direction at a place in `DIRECTIONS`. */
export const kneelingLeanIndex = (direction: number): number => 6 + direction;

/**
 * TAI, Body on a Tile: whether a Tile has a Lean past a corner toward the direction at a place in `DIRECTIONS`; see
 * `leansPastCorner`.
 */
export function hasCornerLean(ground: Ground, tile: number, direction: number): boolean {
  let known = ground.cornerLean[tile * 4 + direction] as number;
  if (known === 0) {
    const past = leansPastCorner(ground.layout, tileAt(ground, tile), DIRECTIONS[direction] as Direction);
    known = past ? 1 : 2;
    ground.cornerLean[tile * 4 + direction] = known;
  }
  return known === 1;
}

/** The side whose Starting area a Tile belongs to, or null. */
export const areaOf = (ground: Ground, tile: number): Side | null =>
  SIDES[(ground.area[tile] as number) - 1] ?? null;

/** The least times from a Tile, with the Paths they are reached by. */
export interface PathField {
  /** For each Tile: the least time of a Path to it, or `UNREACHED`. */
  readonly time: Int32Array;
  /** For each reached Tile: the Tile the last Step of that Path comes from; -1 for the start and where unreached. */
  readonly from: Int32Array;
  /** The reached Tiles in the order of their times, and among equal times of their indices; the start is first. */
  readonly reached: readonly number[];
}

/**
 * A Tile with its time as one number, so that the least of them is the least time, and among those the least Tile: it
 * is more than the index of every Tile of the largest Combat map.
 */
const KEY = COMBAT_MAP_MAX_SIZE * COMBAT_MAP_MAX_SIZE;

function push(heap: number[], key: number): void {
  let at = heap.length;
  heap.push(key);
  while (at > 0) {
    const parent = (at - 1) >> 1;
    const above = heap[parent] as number;
    if (above <= key) {
      break;
    }
    heap[at] = above;
    at = parent;
  }
  heap[at] = key;
}

function pop(heap: number[]): number {
  const least = heap[0] as number;
  const last = heap.pop() as number;
  const length = heap.length;
  if (length > 0) {
    let at = 0;
    for (;;) {
      let child = 2 * at + 1;
      if (child >= length) {
        break;
      }
      if (child + 1 < length && (heap[child + 1] as number) < (heap[child] as number)) {
        child += 1;
      }
      const below = heap[child] as number;
      if (below >= last) {
        break;
      }
      heap[at] = below;
      at = child;
    }
    heap[at] = last;
  }
  return least;
}

/**
 * TCOMBAT, Step, Time: how long the Step at a place of `stepTo` lasts by `times`, or 0 where the ground allows none.
 * The Facings of straight and of diagonal Steps take turns, and only a straight Step opens a Door.
 */
export function stepTimeAt(ground: Ground, times: StepTimes, place: number): number {
  if ((ground.stepTo[place] as number) < 0) {
    return 0;
  }
  return place % 2 === 1 ? times.diagonal : times.straight + (ground.stepOpens[place] === 1 ? times.door : 0);
}

/**
 * TCOMBAT, Path: the least time of a Path from each of `starts` to every Tile, over the Steps the ground allows, each
 * of which lasts as `steps` says. A Path enters no Tile marked in `blocked`, reaches no Tile later than `limit`, and
 * the search ends once `target` is reached. TCOMBAT, Burning Tiles, Steps: where `flames` marks the Burning Tiles, a
 * Step of a Path goes to a Burning Tile only from a Burning Tile. Among Paths of the same time the one found first
 * stays, and Tiles are taken in the order of their times and then of their indices, so the answer is the same every
 * time.
 */
function search(
  ground: Ground,
  steps: StepTimes,
  starts: readonly number[],
  blocked: Uint8Array | null,
  limit: number,
  target: number,
  flames: Uint8Array | null = null,
): PathField {
  const times = new Int32Array(ground.size).fill(UNREACHED);
  const from = new Int32Array(ground.size).fill(-1);
  const reached: number[] = [];
  const heap: number[] = [];
  for (const start of starts) {
    if ((times[start] as number) !== 0) {
      times[start] = 0;
      push(heap, start);
    }
  }
  const { stepTo, stepOpens } = ground;
  const { straight, diagonal, door } = steps;
  while (heap.length > 0) {
    const key = pop(heap);
    const tile = key % KEY;
    const time = (key - tile) / KEY;
    if (time > (times[tile] as number)) {
      continue;
    }
    reached.push(tile);
    if (tile === target) {
      break;
    }
    for (let place = tile * 8; place < tile * 8 + 8; place += 1) {
      const next = stepTo[place] as number;
      if (next < 0) {
        continue;
      }
      // As `stepTimeAt` gives it.
      const arrival = time + (place % 2 === 1 ? diagonal : straight + (stepOpens[place] === 1 ? door : 0));
      if (
        arrival > limit ||
        arrival >= (times[next] as number) ||
        (blocked !== null && blocked[next] === 1) ||
        (flames !== null && flames[next] === 1 && flames[tile] !== 1)
      ) {
        continue;
      }
      times[next] = arrival;
      from[next] = tile;
      push(heap, arrival * KEY + next);
    }
  }
  return { time: times, from, reached };
}

/**
 * TCOMBAT, Path: the least times of the Paths from one Tile of which each Step lasts as `steps` says; see `search`.
 * `limit` is the latest time a Tile is reached at, `target`, when given, the Tile at which the search ends, and
 * `flames`, when given, the Burning Tiles.
 */
export function pathField(
  ground: Ground,
  steps: StepTimes,
  start: number,
  blocked: Uint8Array | null,
  limit = UNREACHED - 1,
  target = -1,
  flames: Uint8Array | null = null,
): PathField {
  return search(ground, steps, [start], blocked, limit, target, flames);
}

/** The Tiles of the Path a field found to a Tile, in order, without the start; empty when it reached none. */
export function pathTo(field: PathField, target: number): number[] {
  const path: number[] = [];
  if ((field.time[target] as number) === UNREACHED) {
    return path;
  }
  for (let at = target; (field.from[at] as number) >= 0; at = field.from[at] as number) {
    path.push(at);
  }
  return path.reverse();
}

/** TCOMBAT, Step, Doors: for each Tile, 1 where the Path by which a field reached it opens a Door, and 0 otherwise. */
export function pastDoors(ground: Ground, field: PathField): Uint8Array {
  const past = new Uint8Array(ground.size);
  for (const tile of field.reached) {
    const from = field.from[tile] as number;
    if (from < 0) {
      continue;
    }
    let opens = past[from] as number;
    for (let place = from * 8; place < from * 8 + 8 && opens === 0; place += 1) {
      opens = ground.stepTo[place] === tile ? (ground.stepOpens[place] as number) : 0;
    }
    past[tile] = opens;
  }
  return past;
}

/** For each place of `stepTo` of a ground: how long a Standard step there lasts, or 0 where the ground allows none. */
const standardSteps = new WeakMap<Ground, Uint16Array>();

function standardStepsOf(ground: Ground): Uint16Array {
  let steps = standardSteps.get(ground);
  if (steps === undefined) {
    steps = Uint16Array.from(ground.stepTo, (_to, place) => stepTimeAt(ground, ground.steps.standard, place));
    standardSteps.set(ground, steps);
  }
  return steps;
}

/**
 * TAI, Pull: the least ways by Standard steps between each Tile and the nearest of some Tiles, whoever stands where,
 * each a way or, where `seenBy` is given, a Concealed way: from those Tiles to each Tile where `toward` is false, and
 * from each Tile to them where it is true. In a Concealed way each Step counts its time × (100 + `weight` × the number
 * `seenBy` gives for the Tile it goes to) / 100, rounded down, with `weight` in hundredths. It reads Steps as going
 * either way in the same time, as every way of TAI does.
 *
 * A way is worked out when it is first asked for, and with it every shorter one and no longer one, since most
 * questions are about Tiles near a Combatant or near those Tiles, and few about the whole Combat map.
 */
export class Ways {
  private readonly stepTo: Int32Array;
  private readonly steps: Uint16Array;
  private readonly seenBy: Int32Array | null;
  private readonly weight: number;
  private readonly toward: boolean;
  private readonly times: Int32Array;
  private readonly heap: number[] = [];
  /** Every way up to this one is worked out. */
  private known = 0;

  constructor(
    ground: Ground,
    sources: readonly number[],
    seenBy: Int32Array | null = null,
    weight = 0,
    toward = false,
  ) {
    this.stepTo = ground.stepTo;
    this.steps = standardStepsOf(ground);
    this.seenBy = seenBy;
    this.weight = weight;
    this.toward = toward;
    this.times = new Int32Array(ground.size).fill(UNREACHED);
    for (const source of sources) {
      if ((this.times[source] as number) !== 0) {
        this.times[source] = 0;
        push(this.heap, source);
      }
    }
  }

  /** The way between a Tile and the nearest of those Tiles; `UNREACHED` where there is none. */
  at(tile: number): number {
    const { times } = this;
    if ((times[tile] as number) > this.known && this.heap.length > 0) {
      this.workOut(tile);
    }
    return times[tile] as number;
  }

  /** Goes on until the way of `wanted` is worked out, or every way is. */
  private workOut(wanted: number): void {
    const { heap, times, stepTo, steps, seenBy, weight, toward } = this;
    while (heap.length > 0 && (times[wanted] as number) > this.known) {
      const key = pop(heap);
      const tile = key % KEY;
      const time = (key - tile) / KEY;
      if (time > (times[tile] as number)) {
        continue;
      }
      this.known = time;
      // A way to those Tiles goes the other way: its Step from `next` goes to `tile`.
      const here = seenBy !== null && toward ? 100 + weight * (seenBy[tile] as number) : 100;
      for (let place = tile * 8; place < tile * 8 + 8; place += 1) {
        const step = steps[place] as number;
        if (step === 0) {
          continue;
        }
        const next = stepTo[place] as number;
        const factor = seenBy === null || toward ? here : 100 + weight * (seenBy[next] as number);
        const arrival = time + (factor === 100 ? step : Math.floor((step * factor) / 100));
        if (arrival >= (times[next] as number)) {
          continue;
        }
        times[next] = arrival;
        push(heap, arrival * KEY + next);
      }
    }
  }
}

/** The ways between each Tile and the nearest of `sources`, which last as long one way as the other. */
export function waysFrom(ground: Ground, sources: readonly number[]): Ways {
  const key = sources.join(',');
  return remember(ground.ways, key, ground.ways.get(key) ?? new Ways(ground, sources), FIELDS_KEPT);
}

/** The most lists `seenFrom` keeps for one ground, and the most counts `seenByField` keeps to work from. */
const SEEN_KEPT = 4096;
const SEEN_BY_KEPT = 4;
/** The most rectangles of `Ground.seenBefore` for one list, beyond which the list is worked out anew. */
const BOXES_KEPT = 4;

/**
 * Whether the straight line between the centres of the Tiles in column `sx` of row `sy` and in column `tx` of row
 * `ty` passes over a Tile of any of `boxes`, from the one at the place `from` on, edges and corners included, each as
 * its first and last column and row.
 * Every Tile that a check of `lineChecksOf` reads is one the line passes over, so a line that crosses none reads none
 * of them. Worked out in half Tiles, as `lineChecksOf` walks: the line misses a rectangle where their bounds part, or
 * where all four corners of the rectangle lie strictly on one side of it.
 */
export function crossesBoxes(
  boxes: readonly number[],
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  from = 0,
): boolean {
  const px = 2 * sx + 1;
  const py = 2 * sy + 1;
  const dx = 2 * (tx - sx);
  const dy = 2 * (ty - sy);
  const side = (x: number, y: number): number => Math.sign(dx * (y - py) - dy * (x - px));
  for (let at = 4 * from; at < boxes.length; at += 4) {
    const west = 2 * (boxes[at] as number);
    const north = 2 * (boxes[at + 1] as number);
    const east = 2 * (boxes[at + 2] as number) + 2;
    const south = 2 * (boxes[at + 3] as number) + 2;
    if (Math.max(px, px + dx) < west || Math.min(px, px + dx) > east) {
      continue;
    }
    if (Math.max(py, py + dy) < north || Math.min(py, py + dy) > south) {
      continue;
    }
    const sides = side(west, north) + side(east, north) + side(west, south) + side(east, south);
    if (sides !== 4 && sides !== -4) {
      return true;
    }
  }
  return false;
}

/** A Tile from which is looked as far as `range`, as one whole number, by which `seenFrom` and `seenByField` name it. */
export const seerOn = (ground: Ground, tile: number, range: number): number =>
  Math.min(range, ground.sightRange) * ground.size + tile;

/**
 * TCOMBAT, Line of sight: the Tiles that the Tile of `seer`, as `seerOn` names it, would have in sight for a Combatant
 * with the Sight range it names, i.e. those at a distance of at most that range from it to which the line is blocked
 * nowhere, in the order of their indices. Kept by the seer.
 */
export function seenFrom(ground: Ground, seer: number): Int32Array {
  const kept = ground.seen.get(seer);
  if (kept !== undefined) {
    return kept;
  }
  const { width, height } = ground;
  const tiles: number[] = [];
  const from = seer % ground.size;
  const sightRange = (seer - from) / ground.size;
  const beyond = (sightRange + 1) * (sightRange + 1);
  const sx = from % width;
  const sy = (from - sx) / width;
  // As `isOpenTo` asks it of each Tile within the Sight range, with what it keeps, and from the list of an earlier
  // ground for each line that crosses no place where Sight is Blocked otherwise.
  const row = sightRowOf(ground, from);
  const before = ground.seenBefore.get(seer);
  /** The place in the earlier list of the first Tile not before the one asked about, which only grows. */
  let next = 0;
  for (let y = Math.max(0, sy - sightRange); y <= Math.min(height - 1, sy + sightRange); y += 1) {
    for (let x = Math.max(0, sx - sightRange); x <= Math.min(width - 1, sx + sightRange); x += 1) {
      const tile = y * width + x;
      if ((x - sx) * (x - sx) + (y - sy) * (y - sy) >= beyond) {
        continue;
      }
      let known = row[tile] as number;
      if (known === 0) {
        if (before !== undefined && !crossesBoxes(before.boxes, sx, sy, x, y)) {
          while (next < before.tiles.length && (before.tiles[next] as number) < tile) {
            next += 1;
          }
          known = before.tiles[next] === tile ? 1 : 2;
        } else {
          known = lineOpen(ground, from, x - sx, y - sy) ? 1 : 2;
        }
        row[tile] = known;
      }
      if (known === 1) {
        tiles.push(tile);
      }
    }
  }
  if (ground.seen.size >= SEEN_KEPT) {
    ground.seen.clear();
  }
  const list = Int32Array.from(tiles);
  ground.seen.set(seer, list);
  return list;
}

/**
 * TAI, Concealed way: for each Tile, how many of `seers`, as `seerOn` names them, would have it in sight. The counts
 * are kept by `seers`, which must be in the order of their numbers. It is worked out
 * from the counts of the last seers that differ least from these, by the Tiles of the seers that left or came, so that
 * one opponent that makes a Step costs two lists of `seenFrom`.
 */
export function seenByField(ground: Ground, seers: readonly number[]): Int32Array {
  const key = `seen by ${seers.join(',')}`;
  const kept = ground.fields.get(key);
  if (kept !== undefined) {
    return kept;
  }
  // The seers that left and came since some counts kept: the two lists are in order, so one pass finds both.
  const changesFrom = (before: readonly number[]): { left: number[]; came: number[] } => {
    const left: number[] = [];
    const came: number[] = [];
    let i = 0;
    let j = 0;
    while (i < before.length || j < seers.length) {
      const a = before[i];
      const b = seers[j];
      if (b === undefined || (a !== undefined && a < b)) {
        left.push(a as number);
        i += 1;
      } else if (a === undefined || b < a) {
        came.push(b);
        j += 1;
      } else {
        i += 1;
        j += 1;
      }
    }
    return { left, came };
  };
  let counts: Int32Array | null = null;
  let changes: { left: number[]; came: number[] } = { left: [], came: [...seers] };
  for (const earlier of ground.seenBy) {
    const found = changesFrom(earlier.seers);
    if (found.left.length + found.came.length < changes.left.length + changes.came.length) {
      changes = found;
      counts = earlier.counts;
    }
  }
  const result = counts === null ? new Int32Array(ground.size) : counts.slice();
  for (const seer of changes.left) {
    for (const tile of seenFrom(ground, seer)) {
      result[tile] = (result[tile] as number) - 1;
    }
  }
  for (const seer of changes.came) {
    for (const tile of seenFrom(ground, seer)) {
      result[tile] = (result[tile] as number) + 1;
    }
  }
  ground.seenBy.push({ seers: [...seers], counts: result });
  if (ground.seenBy.length > SEEN_BY_KEPT) {
    ground.seenBy.shift();
  }
  return remember(ground.fields, key, result, FIELDS_KEPT);
}

/**
 * TAI, Concealed way: of the Tiles for which `isTarget` holds, the one at the least Concealed way from the Tile
 * `from`, of several at that way the one of the least index; -1 where none is reached. With no `seenBy` it reads the
 * way. The search stops at that Tile, since it takes the Tiles in the order of their ways and then of their indices,
 * so it asks about no Tile further away.
 */
export function nearestByWay(
  ground: Ground,
  from: number,
  seenBy: Int32Array | null,
  weight: number,
  isTarget: (tile: number) => boolean,
): number {
  const times = new Int32Array(ground.size).fill(UNREACHED);
  const heap: number[] = [];
  times[from] = 0;
  push(heap, from);
  const steps = standardStepsOf(ground);
  const { stepTo } = ground;
  while (heap.length > 0) {
    const key = pop(heap);
    const tile = key % KEY;
    const time = (key - tile) / KEY;
    if (time > (times[tile] as number)) {
      continue;
    }
    if (isTarget(tile)) {
      return tile;
    }
    for (let place = tile * 8; place < tile * 8 + 8; place += 1) {
      const step = steps[place] as number;
      if (step === 0) {
        continue;
      }
      const next = stepTo[place] as number;
      const factor = seenBy === null ? 100 : 100 + weight * (seenBy[next] as number);
      const arrival = time + (factor === 100 ? step : Math.floor((step * factor) / 100));
      if (arrival >= (times[next] as number)) {
        continue;
      }
      times[next] = arrival;
      push(heap, arrival * KEY + next);
    }
  }
  return -1;
}

/**
 * TAI, Concealed way: the least Concealed ways between each Tile and the nearest of `sources`, as `Ways` says. They
 * are kept by `key`, which must name the sources, the seers of `seenBy`, and the weight.
 */
export function concealedWaysBy(
  ground: Ground,
  key: string,
  sources: readonly number[],
  seenBy: Int32Array,
  weight: number,
  toward: boolean,
): Ways {
  const name = `concealed ${toward ? 'to' : 'from'} ${key}`;
  return remember(
    ground.ways,
    name,
    ground.ways.get(name) ?? new Ways(ground, sources, seenBy, weight, toward),
    FIELDS_KEPT,
  );
}

/** The Tiles of the Starting area of a side, in the order of their indices. */
export function areaTiles(ground: Ground, side: Side): number[] {
  const wanted = 1 + SIDES.indexOf(side);
  const tiles: number[] = [];
  for (let tile = 0; tile < ground.size; tile += 1) {
    if (ground.area[tile] === wanted) {
      tiles.push(tile);
    }
  }
  return tiles;
}
