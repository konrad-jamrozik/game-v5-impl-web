/**
 * MVIEW, Combat map from above: what the picture of a Combat map from above is made of, as a list of flat shapes in
 * Tiles, so that the picture is decided without a browser. It has no roofs, so that the Player sees into every building.
 * First comes the ground, then the parts of every Tile object from the lowest to the highest, and last the Edge pieces,
 * drawn wider than they are, so that they show in a small picture: dark where nobody passes or sees through them, and
 * lighter where somebody does.
 */
import {
  SIDES,
  TILE_VOXELS,
  edgePieceOn,
  groundMaterialAt,
  layoutOf,
  shownMaterial,
  startingAreaAt,
  turnedSize,
  type CombatMap,
  type EdgePiece,
  type PieceCatalog,
  type PieceKind,
  type Side,
  type TileObject,
} from '../../engine/index.ts';
import { edgesOf } from './map-model.ts';
import { SEEN_THROUGH } from './patterns.ts';
import { MAP_PALETTE } from './palette.ts';

/** A rectangle, or an ellipse that fills one, in Tiles from the north-west corner of the Combat map. */
export interface MapShape {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly colour: string;
  /** How much it hides of what lies under it, up to 1 for all of it. */
  readonly opacity: number;
  readonly round: boolean;
}

/** How dark the lowest part of a Tile object is drawn, as a share of its colour; the highest has all of it. */
const LOWEST_LIGHT = 0.55;
/** How much a part hides that one sees through, e.g. glass. */
const SEE_THROUGH_OPACITY = 0.5;
/** How dark every other Tile is, so that the Tiles can be counted. */
const CHECKER_OPACITY = 0.05;
const AREA_OPACITY = 0.38;
/** How wide the line of an Edge piece is, in Tiles, by what it lets through. */
const WALL_WIDTH = 0.3;
const LINE_WIDTH = 0.2;
const WALL_COLOUR = '#0d0d0b';
/** The colour of what lets Sight through and nobody else, e.g. a window or a fence. */
const SIGHT_COLOUR = '#8fb8d6';

const topOf = (kind: PieceKind): number => Math.max(...kind.parts.map((part) => part.to[1]));

/** A colour with a share of its light, as `#` and six hexadecimal digits. */
export function shaded(colour: string, light: number): string {
  const value = Number.parseInt(colour.slice(1), 16);
  const channel = (shift: number) => Math.round(((value >> shift) & 255) * light);
  return `#${((channel(16) << 16) | (channel(8) << 8) | channel(0)).toString(16).padStart(6, '0')}`;
}

/** The ground: each Tile in the colour of its PieceMaterial, Tiles of one colour beside each other as one shape. */
function groundShapes(map: CombatMap, pieces: PieceCatalog): MapShape[] {
  const shapes: MapShape[] = [];
  const colourAt = (x: number, y: number): string => {
    const material = groundMaterialAt(map, { x, y });
    return (material === null ? undefined : pieces.material(material)?.color) ?? MAP_PALETTE.floor;
  };
  for (let y = 0; y < map.height; y += 1) {
    let from = 0;
    for (let x = 1; x <= map.width; x += 1) {
      const colour = colourAt(from, y);
      if (x === map.width || colourAt(x, y) !== colour) {
        shapes.push({ x: from, y, width: x - from, height: 1, colour, opacity: 1, round: false });
        from = x;
      }
    }
  }
  for (let y = 0; y < map.height; y += 1) {
    for (let x = y % 2; x < map.width; x += 2) {
      shapes.push({ x, y, width: 1, height: 1, colour: '#000000', opacity: CHECKER_OPACITY, round: false });
    }
  }
  return shapes;
}

/** The Tiles of the Starting areas of some sides, in their Side colours. */
function areaShapes(map: CombatMap, sides: readonly Side[], pieces: PieceCatalog): MapShape[] {
  const layout = layoutOf(map, pieces);
  const shapes: MapShape[] = [];
  for (let y = 0; y < map.height; y += 1) {
    for (let x = 0; x < map.width; x += 1) {
      const side = startingAreaAt(layout, { x, y });
      if (side !== null && sides.includes(side)) {
        const colour = MAP_PALETTE.areas[side];
        shapes.push({ x, y, width: 1, height: 1, colour, opacity: AREA_OPACITY, round: false });
      }
    }
  }
  return shapes;
}

/** The stretches of `count` places beside each other at which `holds`, each from its first place to past its last. */
function stretches(
  count: number,
  holds: (place: number) => boolean,
): (readonly [from: number, to: number])[] {
  const found: (readonly [number, number])[] = [];
  let from: number | null = null;
  for (let place = 0; place <= count; place += 1) {
    const inside = place < count && holds(place);
    if (inside && from === null) {
      from = place;
    } else if (!inside && from !== null) {
      found.push([from, place]);
      from = null;
    }
  }
  return found;
}

/**
 * The line around the Starting area of a side as the path of an SVG picture in Tiles, so that the area stands out from
 * any ground. It goes around each part of an area that lies in several places.
 */
export function areaOutline(map: CombatMap, pieces: PieceCatalog, side: Side): string {
  const layout = layoutOf(map, pieces);
  const inArea = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < map.width && y < map.height && startingAreaAt(layout, { x, y }) === side;
  const lines: string[] = [];
  for (let y = 0; y <= map.height; y += 1) {
    for (const [from, to] of stretches(map.width, (x) => inArea(x, y - 1) !== inArea(x, y))) {
      lines.push(`M${from} ${y}H${to}`);
    }
  }
  for (let x = 0; x <= map.width; x += 1) {
    for (const [from, to] of stretches(map.height, (y) => inArea(x - 1, y) !== inArea(x, y))) {
      lines.push(`M${x} ${from}V${to}`);
    }
  }
  return lines.join('');
}

/** The parts of a Tile object from the lowest to the highest, each the darker the lower it lies. */
function objectShapes(object: TileObject, pieces: PieceCatalog): MapShape[] {
  const { kind, variant, turns } = object;
  const tallest = topOf(kind);
  const [width, depth] = turnedSize(kind, 0).map((tiles) => tiles * TILE_VOXELS) as [number, number];
  return [...kind.parts]
    .sort((a, b) => a.to[1] - b.to[1])
    .map((part) => {
      let [x0, z0, x1, z1] = [part.from[0], part.from[2], part.to[0], part.to[2]];
      let [across, deep] = [width, depth];
      for (let turn = 0; turn < turns; turn += 1) {
        // A quarter turn clockwise, as one looks from above.
        [x0, z0, x1, z1] = [deep - z1, x0, deep - z0, x1];
        [across, deep] = [deep, across];
      }
      const material = pieces.material(shownMaterial(kind, variant, part.material));
      const light = LOWEST_LIGHT + (1 - LOWEST_LIGHT) * (part.to[1] / tallest);
      return {
        x: object.x + x0 / TILE_VOXELS,
        y: object.y + z0 / TILE_VOXELS,
        width: (x1 - x0) / TILE_VOXELS,
        height: (z1 - z0) / TILE_VOXELS,
        colour: shaded(material?.color ?? '#ff00ff', light),
        opacity: material !== null && SEEN_THROUGH.has(material.pattern) ? SEE_THROUGH_OPACITY : 1,
        round: part.shape === 'ellipsoid' || (part.shape === 'cylinder' && part.axis === 'y'),
      };
    });
}

/** How the line of an Edge piece looks, or null for a way through that nothing closes, which stays a gap. */
function edgeLook(piece: EdgePiece, pieces: PieceCatalog): { width: number; colour: string } | null {
  const { kind, variant } = piece;
  if (kind.movement === 'blocked' && kind.sight === 'blocked') {
    return { width: WALL_WIDTH, colour: WALL_COLOUR };
  }
  if (kind.movement === 'open' && kind.opensAs === null) {
    return null;
  }
  // A window or a high fence, over which nobody shoots, or a Piece with a colour of its own: a Door or a low cover.
  const highest = [...kind.parts].sort((a, b) => b.to[1] - a.to[1])[0];
  const own = highest === undefined ? null : pieces.material(shownMaterial(kind, variant, highest.material));
  const high = kind.movement === 'blocked' && topOf(kind) > LOW_TOP;
  return { width: LINE_WIDTH, colour: high ? SIGHT_COLOUR : (own?.color ?? SIGHT_COLOUR) };
}

/** The height, in Voxels, above which an Edge piece is no low cover. */
const LOW_TOP = 20;

/** The Edge pieces, each a line along its Edge that reaches over its two ends, so that walls close at their corners. */
function edgeShapes(map: CombatMap, pieces: PieceCatalog): MapShape[] {
  const layout = layoutOf(map, pieces);
  const shapes: MapShape[] = [];
  for (const edge of edgesOf(layout)) {
    const piece = edgePieceOn(layout, edge);
    const look = piece === null ? null : edgeLook(piece, pieces);
    if (look !== null) {
      const { width, colour } = look;
      const [along, across] = [1 + width, width];
      shapes.push({
        x: edge.x - width / 2,
        y: edge.y - width / 2,
        width: edge.line === 'north' ? along : across,
        height: edge.line === 'north' ? across : along,
        colour,
        opacity: 1,
        round: false,
      });
    }
  }
  // Walls come last, so that no line beside them runs into them.
  return [
    ...shapes.filter((shape) => shape.colour !== WALL_COLOUR),
    ...shapes.filter((shape) => shape.colour === WALL_COLOUR),
  ];
}

/** Every shape of the picture in the order in which they are painted, with the Starting areas of the sides given. */
export function mapFromAbove(
  map: CombatMap,
  pieces: PieceCatalog,
  sides: readonly Side[] = SIDES,
): MapShape[] {
  const layout = layoutOf(map, pieces);
  return [
    ...groundShapes(map, pieces),
    ...areaShapes(map, sides, pieces),
    ...[...layout.objects]
      .sort((a, b) => topOf(a.kind) - topOf(b.kind))
      .flatMap((object) => objectShapes(object, pieces)),
    ...edgeShapes(map, pieces),
  ];
}
