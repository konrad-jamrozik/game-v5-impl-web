/**
 * PCAT: what the Piece catalogue of the Combat simulator V2 shows and does, as plain values, so that it is decided and
 * tested without a browser: the ground on which one kind of Piece stands alone, the ground on which every kind stands,
 * what the rules know of a kind, where a click bursts, and what stays broken. It forms no body and breaks no Piece: the
 * Voxels of a body come from `getBodyVoxels`, and what a Blast breaks from `getPieceBreaking`, which the rules of a
 * fight answer; and what a Blast throws is made by `blastWreckage`, by which the Map view of a fight makes it.
 */
import {
  TILE_VOXELS,
  emptyCombatMap,
  turnedSize,
  withEdgePiece,
  withTileObject,
  type BlastLook,
  type BodyFigure,
  type BodyVoxels,
  type BrokenPiece,
  type CombatMap,
  type Delivery,
  type EdgePosition,
  type Explosive,
  type Facing,
  type Layout,
  type PieceCatalog,
  type PieceKind,
  type Side,
  type TacticalBlastBreak,
  type TilePosition,
  type VoxelPoint,
} from '../../engine/index.ts';
import { BLAST_SEEN, scorchOf, type BlastEffect } from './blast-effects.ts';
import { bodyPose } from './body-voxels.ts';
import { blastWreckage } from './combat-model.ts';
import type { FigurePose, FloorPoint } from './combat-view.ts';
import { kindsStandingOn } from './map-editor.ts';
import { VOXEL, heightOfVoxels, mapBoxes, type Burst, type DrawOptions, type MapShown } from './map-model.ts';

// ---------------------------------------------------------------------------------------------------------------
// The controls

/** PCAT, Panel, Show: what the Map view shows, in the order of the select. */
export const SHOW_CHOICES = [
  { choice: 'oneKind', label: 'One kind' },
  { choice: 'allKinds', label: 'All kinds' },
  { choice: 'combatMap', label: 'Combat map' },
] as const;

export type ShowChoice = (typeof SHOW_CHOICES)[number]['choice'];

/** PCAT, Panel, Show: the select opens at "One kind". */
export const OPENING_SHOW: ShowChoice = 'oneKind';

/** PCAT, Panel, Break: what a click breaks with: nothing, a small hole, or an Explosive, named `explosive:` and its id. */
export type BreakChoice = string;

export const BREAK_NOTHING: BreakChoice = 'nothing';
export const BREAK_SMALL_HOLE: BreakChoice = 'smallHole';
const EXPLOSIVE_CHOICE = 'explosive:';

/** PCAT, Panel, Break: the choice that breaks with an Explosive. */
export const breakChoiceOf = (explosive: Explosive): BreakChoice => `${EXPLOSIVE_CHOICE}${explosive.id}`;

/** PCAT, Panel, Break: the options of the select: "Nothing", "Small hole", and each Explosive by its `name`. */
export function breakChoices(
  explosives: readonly Explosive[],
): { readonly choice: BreakChoice; readonly label: string }[] {
  return [
    { choice: BREAK_NOTHING, label: 'Nothing' },
    { choice: BREAK_SMALL_HOLE, label: 'Small hole' },
    ...explosives.map((explosive) => ({ choice: breakChoiceOf(explosive), label: explosive.name })),
  ];
}

/** PCAT, Breaking a Piece: what a click bursts with. The radii are in hundredths of a Tile, as an Explosive has them. */
export interface BreakWith {
  readonly breachRadius: number;
  readonly blastRadius: number;
  readonly look: BlastLook;
  readonly delivery: Delivery;
}

/**
 * PCAT, Breaking a Piece, Small hole: a `breach_radius` of 0.2 and the `blast` of `frag`. Nothing says how far it
 * reaches beyond what it breaks, so its Blast is drawn as wide as its hole.
 */
export const SMALL_HOLE: BreakWith = { breachRadius: 20, blastRadius: 20, look: 'frag', delivery: 'thrown' };

/**
 * PCAT, Breaking a Piece: what a click bursts with for a choice of the Break select: an Explosive by its
 * `breach_radius` and its `blast`, "Small hole" by its own, and null for "Nothing" and for a choice that the Game build
 * does not offer.
 */
export function breakWithOf(choice: BreakChoice, explosives: readonly Explosive[]): BreakWith | null {
  if (choice === BREAK_SMALL_HOLE) {
    return SMALL_HOLE;
  }
  const explosive = explosives.find((each) => breakChoiceOf(each) === choice);
  return explosive === undefined
    ? null
    : {
        breachRadius: explosive.breachRadius,
        blastRadius: explosive.blastRadius,
        look: explosive.blast,
        delivery: explosive.delivery,
      };
}

/** PCAT, Panel, Kinds: every PieceKind of the Game build: the Edge pieces first and then the Tile objects, each by name. */
export function catalogueKinds(pieces: PieceCatalog): PieceKind[] {
  return [...kindsStandingOn(pieces, 'edge'), ...kindsStandingOn(pieces, 'tiles')];
}

/** PCAT, Panel, Kinds: the kind selected: the one last selected where the Game build has it, and otherwise the first. */
export function selectedKind(pieces: PieceCatalog, id: string): PieceKind | null {
  const kinds = catalogueKinds(pieces);
  return kinds.find((kind) => kind.id === id) ?? kinds[0] ?? null;
}

// ---------------------------------------------------------------------------------------------------------------
// The grounds

/** Where a Piece of a kind stands on a ground of the catalogue. */
export interface KindPlace {
  /** The identifier of the kind. */
  readonly kind: string;
  /** The middle of the Piece on the floor, to which the camera moves. */
  readonly at: FloorPoint;
  /** All kinds: where its `name` stands on the floor, in front of it. */
  readonly name: FloorPoint;
}

/** A ground of the catalogue: a Combat map that holds nothing but the Pieces shown, and where each of them stands. */
export interface CatalogueGround {
  readonly map: CombatMap;
  readonly places: readonly KindPlace[];
}

/** PCAT, Panel, Show, One kind: the kind stands with this many Tiles of ground around it. */
export const GROUND_AROUND = 3;

/** One kind: the two figures stand one Tile beside the kind, so that the Kneeling one is down and does not kneel up. */
const FIGURE_GAP = 1;

/** One kind: the figures face the camera of the opening view, which looks from the south-east. */
export const FIGURE_FACING: Facing = 'southEast';

/** How many Tiles a kind fills as it stands in "One kind": an Edge piece lies along one Edge, which fills none. */
function footprint(kind: PieceKind, turns: number): readonly [number, number] {
  return kind.standsOn === 'edge' ? [1, 0] : turnedSize(kind, turns);
}

const ONE_KIND_ID = 'piece-catalogue-one-kind';
const ALL_KINDS_ID = 'piece-catalogue-all-kinds';

/**
 * PCAT, Panel, Show, One kind: the ground on which the kind selected stands alone: bare ground with 3 Tiles around
 * the kind, an Edge piece on an Edge in the middle. `variant` is the `id` of the variant it shows, or null, and `turns`
 * the quarter turns of a Tile object.
 */
export function oneKindGround(
  pieces: PieceCatalog,
  kind: PieceKind,
  variant: string | null,
  turns: 0 | 1 | 2 | 3,
): CatalogueGround {
  const [width, depth] = footprint(kind, turns);
  // Room for the two figures beside the kind lies within the Tiles of ground around it.
  const empty = emptyCombatMap(ONE_KIND_ID, kind.name, width + 2 * GROUND_AROUND, depth + 2 * GROUND_AROUND);
  const corner: TilePosition = { x: GROUND_AROUND, y: GROUND_AROUND };
  const map =
    kind.standsOn === 'edge'
      ? withEdgePiece(empty, { line: 'north', ...corner }, { kind: kind.id, variant })
      : withTileObject(empty, pieces, corner, { kind: kind.id, turns, variant });
  const at = { x: corner.x + width / 2, z: corner.y + depth / 2 };
  return { map, places: [{ kind: kind.id, at, name: at }] };
}

/**
 * PCAT, Panel, Show, One kind: the Tiles on which the standing figure and the Kneeling figure stand: one Tile beside
 * the kind toward the east, the standing one on the row of its north-west Tile and the Kneeling one south of it.
 */
export function figureTiles(
  kind: PieceKind,
  turns: number,
): { readonly standing: TilePosition; readonly kneeling: TilePosition } {
  const [width] = footprint(kind, turns);
  const x = GROUND_AROUND + width + FIGURE_GAP;
  return { standing: { x, y: GROUND_AROUND }, kneeling: { x, y: GROUND_AROUND + 1 } };
}

/**
 * PCAT, Panel, Show, One kind: a standing figure and a Kneeling figure of the Agents' side beside the kind, so that
 * its size is read against a person. Each wears a vest and a helmet and holds a long weapon raised.
 */
export const CATALOGUE_FIGURE: BodyFigure = { build: 'vest', hold: 'longWeapon', carry: 'raised' };
export function catalogueFigures(kind: PieceKind, turns: number): FigurePose[] {
  const tiles = figureTiles(kind, turns);
  return [
    {
      ...bodyPose(CATALOGUE_FIGURE, 'standing', FIGURE_FACING, null),
      id: 'catalogue-standing',
      ...tiles.standing,
    },
    {
      ...bodyPose(CATALOGUE_FIGURE, 'kneeling', FIGURE_FACING, null),
      id: 'catalogue-kneeling',
      ...tiles.kneeling,
    },
  ];
}

/** One box of Voxels, by its middle and its size, in metres. */
export interface VoxelBox {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly sizeX: number;
  readonly sizeY: number;
  readonly sizeZ: number;
}

/** One box of the Voxel outlines. */
export interface OutlineBox extends VoxelBox {
  /** Whether its Voxels stop a shot, by which its outline has one colour or the other. */
  readonly stopsShots: boolean;
  /**
   * SSIM, Layout, Voxels: the side of the Combatant whose body it is, in whose Side colour its outline is drawn; left
   * out for the colour of what stops a shot or does not.
   */
  readonly side?: Side;
}

/**
 * PCAT, Panel, Voxel outlines: the Voxels of a body, as `getBodyVoxels` returns them, of a Combatant on a Tile, as
 * boxes: the Voxels of one Voxel column that stand over one another are one box. A Voxel of a body stops a shot. SSIM,
 * Layout, Voxels: with a side, each box has that side.
 */
export function bodyOutlineBoxes(body: BodyVoxels, tile: TilePosition, side?: Side): OutlineBox[] {
  const middle = (TILE_VOXELS - 1) / 2;
  const columns = new Map<string, { x: number; y: number; heights: number[] }>();
  for (const voxel of body.voxels) {
    const key = `${voxel.x},${voxel.y}`;
    const column = columns.get(key) ?? { x: voxel.x, y: voxel.y, heights: [] };
    column.heights.push(voxel.z);
    columns.set(key, column);
  }
  const boxes: OutlineBox[] = [];
  for (const column of columns.values()) {
    const heights = [...column.heights].sort((one, other) => one - other);
    let from = heights[0] ?? 0;
    let to = from;
    const put = (): void => {
      boxes.push({
        x: (tile.x * TILE_VOXELS + middle + column.x + 0.5) * VOXEL,
        y: heightOfVoxels((from + to + 1) / 2),
        z: (tile.y * TILE_VOXELS + middle + column.y + 0.5) * VOXEL,
        sizeX: VOXEL,
        sizeY: heightOfVoxels(to + 1 - from),
        sizeZ: VOXEL,
        stopsShots: true,
        ...(side === undefined ? {} : { side }),
      });
    };
    for (const height of heights.slice(1)) {
      if (height === to + 1) {
        to = height;
      } else {
        put();
        from = height;
        to = height;
      }
    }
    put();
  }
  return boxes;
}

/** All kinds: this many Tiles lie around the rows, and between one kind and the next. */
const ROWS_MARGIN = 1;
const KINDS_GAP = 1;

/**
 * PCAT, Panel, Show, All kinds: the ground on which every kind stands: bare ground, in rows from the north, each from
 * the west, the Edge pieces first and then the Tile objects, each in the order of their names, with 1 Tile between one
 * and the next. An Edge piece stands on the north Edge of a Tile, and a Tile object unturned. Each stands behind its
 * `name`: the name of an Edge piece lies on the Tile south of its Edge, and that of a Tile object on the Tile south of
 * it, between its row and the next. The rows are as long as makes the ground about as wide as it is deep.
 */
export function allKindsGround(pieces: PieceCatalog): CatalogueGround {
  const kinds = catalogueKinds(pieces);
  // What a kind takes of its row: an Edge piece the Tile south of its Edge, on which its name lies.
  const cells = kinds.map((kind) => {
    const [width, depth] = kind.standsOn === 'edge' ? [1, 1] : turnedSize(kind, 0);
    return { kind, width, depth };
  });
  const area = cells.reduce((sum, cell) => sum + (cell.width + KINDS_GAP) * (cell.depth + KINDS_GAP), 0);
  const across = Math.max(Math.ceil(Math.sqrt(area)), ...cells.map((cell) => cell.width));
  const put: {
    readonly kind: PieceKind;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly depth: number;
  }[] = [];
  let x = 0;
  let y = 0;
  let rowDepth = 0;
  let widest = 0;
  for (const cell of cells) {
    if (x > 0 && x + cell.width > across) {
      y += rowDepth + KINDS_GAP;
      x = 0;
      rowDepth = 0;
    }
    put.push({
      kind: cell.kind,
      x: x + ROWS_MARGIN,
      y: y + ROWS_MARGIN,
      width: cell.width,
      depth: cell.depth,
    });
    widest = Math.max(widest, x + cell.width);
    x += cell.width + KINDS_GAP;
    rowDepth = Math.max(rowDepth, cell.depth);
  }
  let map = emptyCombatMap(
    ALL_KINDS_ID,
    'All kinds',
    Math.max(1, widest + 2 * ROWS_MARGIN),
    // The name of a kind of the last row lies on the Tile south of it.
    Math.max(1, y + rowDepth + KINDS_GAP + 2 * ROWS_MARGIN),
  );
  const places: KindPlace[] = [];
  for (const cell of put) {
    const tile: TilePosition = { x: cell.x, y: cell.y };
    if (cell.kind.standsOn === 'edge') {
      map = withEdgePiece(map, { line: 'north', ...tile }, { kind: cell.kind.id, variant: null });
      places.push({
        kind: cell.kind.id,
        at: { x: cell.x + 0.5, z: cell.y },
        name: { x: cell.x + 0.5, z: cell.y + 0.5 },
      });
    } else {
      map = withTileObject(map, pieces, tile, { kind: cell.kind.id });
      places.push({
        kind: cell.kind.id,
        at: { x: cell.x + cell.width / 2, z: cell.y + cell.depth / 2 },
        name: { x: cell.x + cell.width / 2, z: cell.y + cell.depth + 0.5 },
      });
    }
  }
  return { map, places };
}

/**
 * PCAT, Panel, Kinds: the middle on the floor of a Piece of a kind on a Combat map, to which the camera moves when the
 * kind is selected: the first on a west Edge, then on a north Edge, row by row from the north, and then the first Tile
 * object; null where none stands.
 */
export function pieceOfKind(layout: Layout, kind: string): FloorPoint | null {
  for (let y = 0; y < layout.height; y += 1) {
    for (let x = 0; x <= layout.width; x += 1) {
      if (layout.westEdges[y * (layout.width + 1) + x]?.kind.id === kind) {
        return { x, z: y + 0.5 };
      }
    }
  }
  for (let y = 0; y <= layout.height; y += 1) {
    for (let x = 0; x < layout.width; x += 1) {
      if (layout.northEdges[y * layout.width + x]?.kind.id === kind) {
        return { x: x + 0.5, z: y };
      }
    }
  }
  const object = layout.objects.find((each) => each.kind.id === kind);
  return object === undefined ? null : { x: object.x + object.width / 2, z: object.y + object.depth / 2 };
}

// ---------------------------------------------------------------------------------------------------------------
// Facts

/** PCAT, Panel, Facts: a PieceMaterial of the parts of a kind. */
export interface MaterialFact {
  readonly id: string;
  readonly name: string;
  readonly colour: string;
  readonly stopsShots: boolean;
}

/** PCAT, Panel, Facts: what the rules know of a kind of Piece. */
export interface KindFacts {
  readonly name: string;
  readonly id: string;
  /** Whether it is an Edge piece or a Tile object, with the size of a Tile object in Tiles. */
  readonly stands: string;
  /** Its Movement, where it is an Edge piece; null for a Tile object. */
  readonly movement: string | null;
  readonly sight: string;
  readonly shelters: string;
  /** The `name` of the kind it opens as, where it is a Door; null otherwise. */
  readonly opensAs: string | null;
  /** Its top, in Voxels and in metres. */
  readonly top: string;
  /** How many Voxels and Voxel columns it has. */
  readonly voxels: string;
  readonly materials: readonly MaterialFact[];
}

const PASSAGE = { open: 'Open', blocked: 'Blocked' } as const;

const countOf = (count: number, one: string, many: string): string =>
  `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;

/** PCAT, Panel, Facts: what the rules know of a kind, each as the text the panel shows. */
export function kindFacts(pieces: PieceCatalog, kind: PieceKind): KindFacts {
  const form = pieces.form(kind.id);
  const voxels = form.voxels.columns.reduce(
    (sum, column) => sum + column.runs.reduce((high, [from, to]) => high + to - from, 0),
    0,
  );
  const opened = kind.opensAs === null ? null : pieces.kind(kind.opensAs);
  return {
    name: kind.name,
    id: kind.id,
    stands:
      kind.standsOn === 'edge' || kind.size === null
        ? 'Edge piece'
        : `Tile object, ${kind.size[0]} by ${kind.size[1]} ${kind.size[0] * kind.size[1] === 1 ? 'Tile' : 'Tiles'}`,
    movement: kind.movement === null ? null : PASSAGE[kind.movement],
    sight: PASSAGE[kind.sight],
    shelters: kind.shelters ? 'Yes' : 'No',
    opensAs: kind.opensAs === null ? null : (opened?.name ?? kind.opensAs),
    top: `${countOf(form.top, 'Voxel', 'Voxels')}, ${heightOfVoxels(form.top).toFixed(2)} m`,
    voxels: `${countOf(voxels, 'Voxel', 'Voxels')} in ${countOf(form.columns.length, 'Voxel column', 'Voxel columns')}`,
    materials: form.voxels.materials.map((id) => {
      const material = pieces.material(id);
      return {
        id,
        name: material?.name ?? id,
        colour: material?.color ?? '#ff00ff',
        stopsShots: material?.stopsShots === true,
      };
    }),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Breaking a Piece

/**
 * PCAT, Breaking a Piece: the point under the pointer, on the floor or on a Piece, in Voxels, at which a click
 * bursts. `floor` is the point of the floor under the pointer, and `lean` how far on the floor a point 1 metre over
 * the floor is seen from where it stands, as the camera looks (`MapPointerEvent`). The point is where the line from
 * the camera first meets a box of a Piece as it is drawn, and the point of the floor where it meets none.
 */
export function blastPointAt(
  shown: MapShown,
  options: Pick<DrawOptions, 'cutWalls' | 'bursts'>,
  floor: FloorPoint,
  lean: FloorPoint,
): VoxelPoint {
  let highest = 0;
  const reach = Math.hypot(lean.x, lean.z);
  const view = reach === 0 ? { x: 0, z: 0 } : { x: lean.x / reach, z: lean.z / reach };
  // The line is seen over the point of the floor: at the height h it stands at that point less h times the lean.
  // Where it is within a box along one axis: between two heights, or at every height, or at none.
  const span = (at: number, by: number, from: number, to: number): readonly [number, number] | null => {
    if (by === 0) {
      return at >= from && at <= to ? [-Infinity, Infinity] : null;
    }
    const one = (at - from) / by;
    const other = (at - to) / by;
    return [Math.min(one, other), Math.max(one, other)];
  };
  for (const box of mapBoxes(shown, { ...options, view })) {
    const east = span(floor.x, lean.x, box.x - box.sizeX / 2, box.x + box.sizeX / 2);
    const south = span(floor.z, lean.z, box.z - box.sizeZ / 2, box.z + box.sizeZ / 2);
    if (east === null || south === null) {
      continue;
    }
    const from = Math.max(east[0], south[0], box.y - box.sizeY / 2);
    const to = Math.min(east[1], south[1], box.y + box.sizeY / 2);
    if (from <= to && to > highest) {
      highest = to;
    }
  }
  return {
    x: (floor.x - lean.x * highest) / VOXEL,
    y: (floor.z - lean.z * highest) / VOXEL,
    z: highest / VOXEL,
  };
}

const sameEdge = (a: EdgePosition, b: EdgePosition): boolean =>
  a.line === b.line && a.x === b.x && a.y === b.y;

/**
 * PCAT, Breaking a Piece: the broken Voxel columns of the Pieces shown once what `getPieceBreaking` returned has
 * broken: each Piece with the Voxel columns that were broken and those that broke now.
 */
export function brokenWith(
  broken: readonly BrokenPiece[],
  breaks: readonly TacticalBlastBreak[],
): readonly BrokenPiece[] {
  if (breaks.length === 0) {
    return broken;
  }
  const next = [...broken];
  for (const { edge, tile, columns } of breaks) {
    const at = next.findIndex((entry) =>
      'edge' in entry
        ? edge !== null && sameEdge(entry.edge, edge)
        : tile !== null && entry.tile.x === tile.x && entry.tile.y === tile.y,
    );
    const all = [...new Set([...(next[at]?.columns ?? []), ...columns])].sort((one, other) => one - other);
    const entry: BrokenPiece | null =
      edge !== null ? { edge, columns: all } : tile !== null ? { tile, columns: all } : null;
    if (entry === null) {
      continue;
    }
    if (at < 0) {
      next.push(entry);
    } else {
      next[at] = entry;
    }
  }
  return next;
}

/** How a Blast of the catalogue is drawn among the Pieces: its Blast point over the floor and its radii, in Tiles. */
export function burstOf(point: VoxelPoint, breakWith: BreakWith): Burst {
  return {
    x: point.x * VOXEL,
    z: point.y * VOXEL,
    breachRadius: breakWith.breachRadius / 100,
    blastRadius: breakWith.blastRadius / 100,
  };
}

/**
 * PCAT, Breaking a Piece: the Blast of one click as the Map view draws and sounds it, as it does a Blast of a fight:
 * it bursts at `time`, in Time Units of the clock of the catalogue, with no Release and no flight before it, so that
 * nothing is seen or heard of it before. `shown` holds the Pieces as the ground has them, `breaks` is what
 * `getPieceBreaking` returned, and `before` are the Blasts of the clicks before it. No Tile burns. `index` is its place
 * among the clicks, by which it differs from another.
 */
export function catalogueBlast(
  shown: MapShown,
  breaks: readonly TacticalBlastBreak[],
  blast: {
    readonly index: number;
    readonly time: number;
    readonly point: VoxelPoint;
    readonly breakWith: BreakWith;
  },
  before: readonly Burst[],
): BlastEffect {
  const burst = burstOf(blast.point, blast.breakWith);
  const point = { x: burst.x, y: heightOfVoxels(blast.point.z), z: burst.z };
  return {
    index: blast.index,
    look: blast.breakWith.look,
    delivery: blast.breakWith.delivery,
    // Its Release lies before every time the catalogue shows, so that it is neither drawn under way nor heard.
    releasedAt: blast.time - 1,
    landsAt: blast.time - 1,
    burstsAt: blast.time,
    burst: true,
    from: point,
    point,
    breachRadius: burst.breachRadius,
    blastRadius: burst.blastRadius,
    ...blastWreckage(shown, breaks, burst, before, { seed: blast.index, look: blast.breakWith.look }),
    scorch: scorchOf(blast.breakWith.look, blast.index, { x: burst.x, z: burst.z }, burst.breachRadius),
    fell: breaks.some((piece) => piece.falls),
    burns: null,
  };
}

/** PCAT, Breaking a Piece: the clock of the catalogue runs this many Time Units a second, as a fight at the Speed 1×. */
export const CLOCK_TIME_UNITS_A_SECOND = 10;

/** The clock runs on for this many Time Units after the last Blast, by when its smoke is gone and its rubble lies. */
export const CLOCK_RUNS_ON = BLAST_SEEN;
