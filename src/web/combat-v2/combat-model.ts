/**
 * CSIM2, Combat panel: what the Combat panel and the Map view decide of a Tactical combat without drawing: the rows of
 * the setup, what the lines and the buttons read, and what the Map view draws over the Combat map, in metres, so that
 * it is decided and tested without a browser. Nothing here holds a rule of a Tactical combat: what a Combatant can do
 * and what holds for a Tile come from the operations of `session.combatSimulator`.
 *
 * East is +x, south is +z, and up is +y, as in `map-model.ts`.
 */
import {
  FACING_NAMES,
  SIDES,
  SIDE_NAMES,
  facingStep,
  rotatedFacing,
  timeUnitsText,
  type CombatMap,
  type Cover,
  type Direction,
  type Facing,
  type Side,
  type TacticalCombatSetup,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalMoveOption,
  type TacticalOptions,
  type TacticalOutlook,
  type TacticalSighting,
  type TilePosition,
} from '../../engine/index.ts';

// ---------------------------------------------------------------------------------------------------------------
// Layout

/** CSIM2, Layout, Combat: the key that presses the button. */
export const COMBAT_KEY = 'C';

/** CSIM2, Layout, Combat: what the button reads, which is what pressing it does. */
export function combatButtonLabel(open: boolean): string {
  return open ? 'Close combat' : 'Set up combat';
}

/** CSIM2, Tactical rounds, End phase: the key that presses the button. */
export const END_PHASE_KEY = 'N';

// ---------------------------------------------------------------------------------------------------------------
// Setup

/** One row of the setup: a Combatant as its two fields hold it. */
export interface SetupRow {
  readonly name: string;
  /** The Tactical speed as typed, which the operation that starts a Tactical combat checks. */
  readonly speed: string;
}

export type SetupRows = Readonly<Record<Side, readonly SetupRow[]>>;

/** CSIM2, Setup: the setup opens with 4 Combatants on each side, each with a Tactical speed of 60. */
export const OPENING_COMBATANTS = 4;
export const OPENING_TACTICAL_SPEED = 60;

const ROW_NOUNS: Readonly<Record<Side, string>> = { agents: 'Agent', enemies: 'Enemy' };

/** CSIM2, Setup: a row is named after its side and its place, e.g. "Agent 5". */
export function rowName(side: Side, place: number): string {
  return `${ROW_NOUNS[side]} ${place}`;
}

export function openingSetup(): SetupRows {
  const rows = (side: Side): SetupRow[] =>
    Array.from({ length: OPENING_COMBATANTS }, (_, index) => ({
      name: rowName(side, index + 1),
      speed: String(OPENING_TACTICAL_SPEED),
    }));
  return { agents: rows('agents'), enemies: rows('enemies') };
}

/** CSIM2, Setup, Add: appends a row named after its side and its place, with the Tactical speed of the row above it. */
export function rowAdded(rows: SetupRows, side: Side): SetupRows {
  const own = rows[side];
  const above = own.at(-1);
  return {
    ...rows,
    [side]: [
      ...own,
      { name: rowName(side, own.length + 1), speed: above?.speed ?? String(OPENING_TACTICAL_SPEED) },
    ],
  };
}

/** CSIM2, Setup, Remove: removes a row; the only row of a side stays. */
export function rowRemoved(rows: SetupRows, side: Side, index: number): SetupRows {
  const own = rows[side];
  return own.length <= 1 ? rows : { ...rows, [side]: own.filter((_, at) => at !== index) };
}

export function rowChanged(rows: SetupRows, side: Side, index: number, change: Partial<SetupRow>): SetupRows {
  return { ...rows, [side]: rows[side].map((row, at) => (at === index ? { ...row, ...change } : row)) };
}

/** What a Tactical speed field holds, as a number: a text that is no whole number is no number. */
const speedOf = (text: string): number => (/^\d+$/.test(text.trim()) ? Number(text.trim()) : Number.NaN);

/** CSIM2, Setup, Place: the setup the operation starts a Tactical combat of: the rows, on the Combat map shown. */
export function setupOf(map: CombatMap, rows: SetupRows): TacticalCombatSetup {
  const side = (which: Side) =>
    rows[which].map((row) => ({ name: row.name.trim(), speed: speedOf(row.speed) }));
  return { map, agents: side('agents'), enemies: side('enemies') };
}

/** CSIM2, Setup: the line above Place while the Combat map shown is not a valid Combat map. */
export const INVALID_MAP_LINE = 'This Combat map is not valid, so no Tactical combat is fought on it.';

// ---------------------------------------------------------------------------------------------------------------
// Lines and labels

/** CSIM2, Tactical rounds, Phase line: the Tactical round and the side, e.g. "Tactical round 2 · Agents' side". */
export function phaseLine(state: TacticalCombatState): string {
  return state.phase === null ? 'Placement' : `Tactical round ${state.round} · ${SIDE_NAMES[state.phase]}`;
}

/** CSIM2, Tactical rounds, Combatants: Time Units over Maximum Time Units, e.g. "41.3 / 55.0 TU". */
export function timeUnitsLine(combatant: TacticalCombatant): string {
  return `${timeUnitsText(combatant.timeUnits)} / ${timeUnitsText(combatant.maxTimeUnits)} TU`;
}

export function facingLine(facing: Facing): string {
  return `Facing ${FACING_NAMES[facing]}`;
}

export type RotateSide = 'left' | 'right';

/** CSIM2, Placement and Tactical rounds: the Facing 45° to the left or to the right of another, seen from above. */
export function facingToThe(side: RotateSide, facing: Facing): Facing {
  return rotatedFacing(facing, side === 'left' ? -1 : 1);
}

/**
 * CSIM2: what a Rotate button reads. In the Tactical rounds it reads the cost of its Rotation, in hundredths of a
 * Time Unit, e.g. "Rotate left (1.0 TU)"; in Placement, where it costs nothing, `cost` is null.
 */
export function rotateLabel(side: RotateSide, cost: number | null): string {
  return cost === null ? `Rotate ${side}` : `Rotate ${side} (${timeUnitsText(cost)} TU)`;
}

/** CSIM2, Tactical rounds, Path: the cost of the Move and what it leaves, e.g. "Move: 13.7 TU, 41.3 TU left". */
export function moveLine(move: TacticalMoveOption): string {
  return `Move: ${timeUnitsText(move.cost)} TU, ${timeUnitsText(move.timeUnitsLeft)} TU left`;
}

const COVER_TEXT: Readonly<Record<Cover, string>> = {
  none: 'no cover',
  half: 'Half cover',
  full: 'Full cover',
};

/**
 * CSIM2, Tactical rounds, Outlook: a Combatant of the other side in Line of sight, with the cover the Tile has against
 * it, and where the Tile lies outside its Cone, e.g. "Enemy 2: Half cover, outside its Cone".
 */
export function sightingLine(name: string, sighting: TacticalSighting): string {
  return `${name}: ${COVER_TEXT[sighting.cover]}${sighting.inItsCone ? '' : ', outside its Cone'}`;
}

/** The lines of the outlook of a Tile: one for each Combatant of the other side in Line of sight. */
export function outlookLines(state: TacticalCombatState, outlook: TacticalOutlook): string[] {
  return outlook.sighted.map((sighting) =>
    sightingLine(
      state.combatants.find((combatant) => combatant.id === sighting.combatant)?.name ?? sighting.combatant,
      sighting,
    ),
  );
}

// ---------------------------------------------------------------------------------------------------------------
// The pointer

export const sameTile = (a: TilePosition, b: TilePosition): boolean => a.x === b.x && a.y === b.y;

/**
 * CSIM2, Combatants on the Map view: the Tile under the pointer is the one whose floor the pointer is over, for the
 * point of the floor under it in metres east and south of the north-west corner; none off the Combat map.
 */
export function tileUnder(
  map: { readonly width: number; readonly height: number },
  point: { readonly x: number; readonly z: number } | null,
): TilePosition | null {
  if (point === null || point.x < 0 || point.z < 0 || point.x >= map.width || point.z >= map.height) {
    return null;
  }
  return { x: Math.floor(point.x), y: Math.floor(point.z) };
}

export function combatantOn(state: TacticalCombatState, tile: TilePosition | null): TacticalCombatant | null {
  return tile === null
    ? null
    : (state.combatants.find((combatant) => sameTile(combatant.tile, tile)) ?? null);
}

/** The Move of the options that ends on a Tile, if one does. */
export function moveTo(
  options: TacticalOptions | null,
  tile: TilePosition | null,
): TacticalMoveOption | null {
  return tile === null ? null : (options?.moves.find((move) => sameTile(move.tile, tile)) ?? null);
}

// ---------------------------------------------------------------------------------------------------------------
// What the Map view draws

/** A point of the floor, in metres. */
export interface FloorPoint {
  readonly x: number;
  readonly z: number;
}

const centreOf = (tile: TilePosition): FloorPoint => ({ x: tile.x + 0.5, z: tile.y + 0.5 });

/**
 * The angle of a Facing around the upright axis: a solid whose length lies along +z, turned by it, points along the
 * Facing. Zero points south, and a quarter turn points east.
 */
export function facingTurn(facing: Facing): number {
  const step = facingStep(facing);
  return Math.atan2(step.x, step.y);
}

/** CSIM2, Combatants on the Map view: a figure is a body, a head, and a bar that points along its Facing. */
export const FIGURE = {
  body: { width: 0.46, height: 1.4, depth: 0.3 },
  head: { size: 0.3 },
  /** The bar starts at the front of the body, at the height of the shoulders, and ends inside its Tile. */
  bar: { length: 0.3, thickness: 0.1, height: 1.25 },
} as const;

/** One solid of a figure: a box by its centre and its size, turned around the upright axis. */
export interface FigurePart {
  readonly part: 'body' | 'head' | 'bar';
  readonly side: Side;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly sizeX: number;
  readonly sizeY: number;
  readonly sizeZ: number;
  readonly turn: number;
}

export function figureParts(combatant: TacticalCombatant): FigurePart[] {
  const centre = centreOf(combatant.tile);
  const turn = facingTurn(combatant.facing);
  const { body, head, bar } = FIGURE;
  const { side } = combatant;
  const ahead = body.depth / 2 + bar.length / 2;
  return [
    {
      part: 'body',
      side,
      x: centre.x,
      y: body.height / 2,
      z: centre.z,
      sizeX: body.width,
      sizeY: body.height,
      sizeZ: body.depth,
      turn,
    },
    {
      part: 'head',
      side,
      x: centre.x,
      y: body.height + head.size / 2,
      z: centre.z,
      sizeX: head.size,
      sizeY: head.size,
      sizeZ: head.size,
      turn,
    },
    {
      part: 'bar',
      side,
      x: centre.x + Math.sin(turn) * ahead,
      y: bar.height,
      z: centre.z + Math.cos(turn) * ahead,
      sizeX: bar.thickness,
      sizeY: bar.thickness,
      sizeZ: bar.length,
      turn,
    },
  ];
}

/** CSIM2, Tactical rounds, Reach: the tint has this many strengths. */
export const REACH_LEVELS = 4;

/** A Tile on which a Move can end, with the strength of its tint: 0 is the faintest. */
export interface ReachTint {
  readonly tile: TilePosition;
  readonly level: number;
}

/**
 * CSIM2, Tactical rounds, Reach: each Tile on which a Move can end is tinted, the stronger the more Time Units the
 * Move leaves, of the Time Units the Combatant has.
 */
export function reachTints(moves: readonly TacticalMoveOption[], timeUnits: number): ReachTint[] {
  return moves.map((move) => ({
    tile: move.tile,
    level:
      timeUnits <= 0
        ? 0
        : Math.min(REACH_LEVELS - 1, Math.floor((move.timeUnitsLeft * REACH_LEVELS) / timeUnits)),
  }));
}

/** A straight stretch of a line on the Map view: its middle, its length, and its angle around the upright axis. */
export interface Segment {
  readonly x: number;
  readonly z: number;
  readonly length: number;
  readonly turn: number;
}

export function segmentBetween(from: FloorPoint, to: FloorPoint): Segment {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  return {
    x: (from.x + to.x) / 2,
    z: (from.z + to.z) / 2,
    length: Math.hypot(dx, dz),
    turn: Math.atan2(dx, dz),
  };
}

/** CSIM2, Tactical rounds, Path: the Path as a line from the centre of each Tile to the centre of the next. */
export function pathSegments(from: TilePosition, path: readonly TilePosition[]): Segment[] {
  const points = [from, ...path].map(centreOf);
  return points.slice(1).map((point, index) => segmentBetween(points[index] ?? point, point));
}

/** CSIM2, Tactical rounds, Cone: the wedge is 120° wide and 8 Tiles long. */
export const CONE_LENGTH = 8;
export const CONE_HALF_ANGLE = Math.PI / 3;
/** The arc of the wedge is drawn as this many straight stretches. */
export const CONE_ARC_STEPS = 16;

/**
 * CSIM2, Tactical rounds, Cone: the wedge of a Combatant on the floor: the centre of its Tile, then the points of its
 * arc from one side of the Facing to the other.
 */
export function coneWedge(tile: TilePosition, facing: Facing): FloorPoint[] {
  const centre = centreOf(tile);
  const turn = facingTurn(facing);
  const arc = Array.from({ length: CONE_ARC_STEPS + 1 }, (_, index) => {
    const angle = turn - CONE_HALF_ANGLE + (2 * CONE_HALF_ANGLE * index) / CONE_ARC_STEPS;
    return { x: centre.x + Math.sin(angle) * CONE_LENGTH, z: centre.z + Math.cos(angle) * CONE_LENGTH };
  });
  return [centre, ...arc];
}

/** CSIM2, Tactical rounds, Outlook: a bar is low for Half cover and high for Full cover; None has no bar. */
export const COVER_BAR_HEIGHTS: Readonly<Record<Exclude<Cover, 'none'>, number>> = { half: 0.5, full: 1.4 };
/** A bar lies along its Edge, this far inside its Tile, so that it stands clear of the Edge piece. */
export const COVER_BAR_INSET = 0.12;
export const COVER_BAR_LENGTH = 0.84;
export const COVER_BAR_THICKNESS = 0.06;

/** One bar of the outlook: a box that stands on the floor, by the middle of its foot and its size. */
export interface CoverBar {
  readonly side: Direction;
  readonly cover: Exclude<Cover, 'none'>;
  readonly x: number;
  readonly z: number;
  readonly sizeX: number;
  readonly sizeY: number;
  readonly sizeZ: number;
}

const BAR_PLACES: Readonly<Record<Direction, { dx: number; dz: number; alongX: boolean }>> = {
  north: { dx: 0, dz: -1, alongX: true },
  east: { dx: 1, dz: 0, alongX: false },
  south: { dx: 0, dz: 1, alongX: true },
  west: { dx: -1, dz: 0, alongX: false },
};

/** CSIM2, Tactical rounds, Outlook: each side of the Tile that has cover is marked by a bar along its Edge. */
export function coverBars(tile: TilePosition, cover: Readonly<Record<Direction, Cover>>): CoverBar[] {
  const centre = centreOf(tile);
  const bars: CoverBar[] = [];
  for (const side of ['north', 'east', 'south', 'west'] as const) {
    const has = cover[side];
    if (has === 'none') {
      continue;
    }
    const place = BAR_PLACES[side];
    const out = 0.5 - COVER_BAR_INSET;
    bars.push({
      side,
      cover: has,
      x: centre.x + place.dx * out,
      z: centre.z + place.dz * out,
      sizeX: place.alongX ? COVER_BAR_LENGTH : COVER_BAR_THICKNESS,
      sizeY: COVER_BAR_HEIGHTS[has],
      sizeZ: place.alongX ? COVER_BAR_THICKNESS : COVER_BAR_LENGTH,
    });
  }
  return bars;
}

/** What the Map view draws of a Tactical combat, over the Combat map. */
export interface CombatOverlay {
  readonly figures: readonly FigurePart[];
  /** The centre of the Tile of the selected Combatant, which stands in a ring. */
  readonly ring: FloorPoint | null;
  readonly reach: readonly ReachTint[];
  readonly path: readonly Segment[];
  /** The lines from the Tile of the outlook to each Combatant of the other side in Line of sight. */
  readonly sight: readonly Segment[];
  readonly cone: readonly FloorPoint[] | null;
  readonly cover: readonly CoverBar[];
}

/**
 * CSIM2, Combatants on the Map view and Tactical rounds: what the Map view draws for a Tactical combat as it stands.
 *
 * - `options` are those of the selected Combatant, and null where it has none to show, e.g. during Placement.
 * - `hover` is the Tile under the pointer.
 * - `outlook` is the outlook of `outlookTile`: the Tile under the pointer while a Move of the selected Combatant can
 *   end there, and otherwise the Tile it stands on.
 */
export function combatOverlay(input: {
  readonly state: TacticalCombatState;
  readonly selected: string | null;
  readonly options: TacticalOptions | null;
  readonly hover: TilePosition | null;
  readonly outlookTile: TilePosition | null;
  readonly outlook: TacticalOutlook | null;
}): CombatOverlay {
  const { state, options, hover, outlookTile, outlook } = input;
  const selected = state.combatants.find((combatant) => combatant.id === input.selected) ?? null;
  const fighting = state.stage === 'rounds';
  const move = selected === null ? null : moveTo(options, hover);
  // Cone: that of the selected Combatant, or of another Combatant while the pointer is over its Tile.
  const hovered = combatantOn(state, hover);
  const looking = fighting ? (hovered !== null && hovered.id !== selected?.id ? hovered : selected) : null;
  return {
    figures: state.combatants.flatMap(figureParts),
    ring: selected === null ? null : centreOf(selected.tile),
    reach: selected === null || options === null ? [] : reachTints(options.moves, selected.timeUnits),
    path: selected === null || move === null ? [] : pathSegments(selected.tile, move.path),
    sight:
      outlook === null || outlookTile === null
        ? []
        : outlook.sighted.flatMap((sighting) => {
            const other = state.combatants.find((combatant) => combatant.id === sighting.combatant);
            return other === undefined ? [] : [segmentBetween(centreOf(outlookTile), centreOf(other.tile))];
          }),
    cone: looking === null ? null : coneWedge(looking.tile, looking.facing),
    cover: outlook === null || outlookTile === null ? [] : coverBars(outlookTile, outlook.cover),
  };
}

/** The Combatants of a Tactical combat as the Combat panel lists them: the Agents' side first. */
export function combatantsBySide(
  state: TacticalCombatState,
): { readonly side: Side; readonly combatants: readonly TacticalCombatant[] }[] {
  return SIDES.map((side) => ({
    side,
    combatants: state.combatants.filter((combatant) => combatant.side === side),
  }));
}
