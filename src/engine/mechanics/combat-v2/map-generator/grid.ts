/**
 * MAPGEN: a Combat map while the Map generator makes it. It holds what stands where in arrays that a Generation method
 * and a Parcel kind change in place, and it is a `Layout`, so that the rules of TCOMBAT read it as they read a Combat
 * map. Once made, it is written out as a Combat map.
 */
import {
  BIOME_SITES,
  type BiomeSite,
  type CombatMapEdgePiece,
  type CombatMapGroundMaterial,
  type CombatMapObject,
  type CombatMapRoof,
} from '../../../../gdr/index.ts';
import { EngineDefect } from '../../../../kernel/index.ts';
import {
  COMBAT_MAP_FORMAT,
  EDGE_LETTERS,
  EMPTY_LETTER,
  SIDES,
  STARTING_AREA_LETTERS,
  groundMaterialAt,
  layoutOf,
  tilesUnderRoof,
  type CombatMap,
  type Direction,
  type EdgePiece,
  type Layout,
  type TileObject,
} from '../map.ts';
import { hasVariant, turnedSize, type PieceKind, type PieceKinds } from '../pieces.ts';

/** A Piece as a Combat map names it: the identifier of its kind and, where it shows one, its variant. */
export interface PieceName {
  readonly kind: string;
  readonly variant: string | null;
}

/** A rectangle of Tiles: its north-west Tile, and how many Tiles it spans from west to east and from north to south. */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A Site as the grid marks a Tile with it: 1 + its place in BIOME_SITES; 0 marks a Tile of no Site. */
export const siteCode = (site: BiomeSite): number => BIOME_SITES.indexOf(site) + 1;

/** The quarter turns of a Tile object, clockwise as seen from above. */
export type Turns = 0 | 1 | 2 | 3;

const pairKey = (kind: string, variant: string | null): string => `${kind}\u0000${variant ?? ''}`;

export class Grid implements Layout {
  readonly width: number;
  readonly height: number;
  readonly kinds: PieceKinds;
  readonly northEdges: (EdgePiece | null)[];
  readonly westEdges: (EdgePiece | null)[];
  readonly objects: TileObject[] = [];
  /** For each entry of `objects`: whether it was taken away, so that no Tile holds it any more. */
  readonly objectGone: boolean[] = [];
  readonly objectOn: Int32Array;
  readonly areas: Uint8Array;
  /** For each Tile: the PieceMaterial that covers its ground, or null for bare ground. */
  readonly ground: (string | null)[];
  readonly roofs: CombatMapRoof[] = [];
  readonly roofGone: boolean[] = [];
  /** For each Tile: the place in `roofs` of the roof that covers it, or −1. */
  readonly roofOn: Int32Array;
  /** For each Tile: its Site, as `siteCode` gives it. */
  readonly site: Uint8Array;
  /** For each Tile: 1 where no Building, Enclosure, Tile object, or Barricade goes, e.g. a Starting area. */
  readonly reserved: Uint8Array;
  /** For each Tile: 1 where no Tile object goes, e.g. before a Door. */
  readonly keepClear: Uint8Array;
  /** For each Edge, by its Edge number: 1 where its Edge piece stays as it is. */
  readonly edgeLocked: Uint8Array;
  /** How many north Edges come before the first west Edge in the Edge numbers. */
  readonly northCount: number;
  /** How many Edges the Combat map has. */
  readonly edgeCount: number;
  /** The first place in `objects` and in `roofs` that the Map generator added, after those read from a Combat map. */
  firstNewObject = 0;
  firstNewRoof = 0;
  private readonly made = new Map<string, EdgePiece>();

  constructor(width: number, height: number, kinds: PieceKinds) {
    this.width = width;
    this.height = height;
    this.kinds = kinds;
    this.northCount = (height + 1) * width;
    this.edgeCount = this.northCount + height * (width + 1);
    this.northEdges = Array.from({ length: this.northCount }, () => null);
    this.westEdges = Array.from({ length: height * (width + 1) }, () => null);
    const tiles = width * height;
    this.objectOn = new Int32Array(tiles).fill(-1);
    this.areas = new Uint8Array(tiles);
    this.ground = Array.from({ length: tiles }, () => null);
    this.roofOn = new Int32Array(tiles).fill(-1);
    this.site = new Uint8Array(tiles);
    this.reserved = new Uint8Array(tiles);
    this.keepClear = new Uint8Array(tiles);
    this.edgeLocked = new Uint8Array(this.edgeCount);
  }

  /** The index of the Tile at a column and a row. */
  at(x: number, y: number): number {
    return y * this.width + x;
  }

  /** The column of a Tile. */
  xOf(index: number): number {
    return index % this.width;
  }

  /** The row of a Tile. */
  yOf(index: number): number {
    return (index - (index % this.width)) / this.width;
  }

  /** Whether a column and a row lie on the Combat map. */
  has(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  /** The Tile beside a Tile toward a direction, or −1 at the rim of the Combat map. */
  beside(index: number, direction: Direction): number {
    const x = this.xOf(index);
    const y = this.yOf(index);
    switch (direction) {
      case 'north':
        return y > 0 ? index - this.width : -1;
      case 'south':
        return y < this.height - 1 ? index + this.width : -1;
      case 'west':
        return x > 0 ? index - 1 : -1;
      case 'east':
        return x < this.width - 1 ? index + 1 : -1;
    }
  }

  /**
   * The Edge number of the Edge of a Tile toward a direction: north Edges are numbered first, row by row, then west
   * Edges, so that the south Edge of a Tile is the north Edge of the Tile south of it.
   */
  edge(index: number, direction: Direction): number {
    const y = this.yOf(index);
    switch (direction) {
      case 'north':
        return index;
      case 'south':
        return index + this.width;
      case 'west':
        return this.northCount + index + y;
      case 'east':
        return this.northCount + index + y + 1;
    }
  }

  /** The two Tiles an Edge lies between, north or west of it first; −1 for one beyond the rim. */
  tilesOf(edge: number): readonly [number, number] {
    if (edge < this.northCount) {
      const x = edge % this.width;
      const y = (edge - x) / this.width;
      return [y > 0 ? (y - 1) * this.width + x : -1, y < this.height ? y * this.width + x : -1];
    }
    const west = edge - this.northCount;
    const x = west % (this.width + 1);
    const y = (west - x) / (this.width + 1);
    return [x > 0 ? y * this.width + x - 1 : -1, x < this.width ? y * this.width + x : -1];
  }

  /** Whether an Edge runs from west to east, as a north Edge does. */
  isNorthEdge(edge: number): boolean {
    return edge < this.northCount;
  }

  /** The Edge piece on an Edge, or null. */
  pieceOn(edge: number): EdgePiece | null {
    return (edge < this.northCount ? this.northEdges[edge] : this.westEdges[edge - this.northCount]) ?? null;
  }

  /**
   * Puts an Edge piece on an Edge, or takes its Edge piece away for null; an Edge whose Edge piece stays as it is
   * keeps it. A variant its kind does not have is shown as the kind without one.
   */
  setPiece(edge: number, name: PieceName | null): void {
    if (this.edgeLocked[edge] === 1) {
      return;
    }
    let piece: EdgePiece | null = null;
    if (name !== null) {
      const variant = name.variant;
      const key = pairKey(name.kind, variant);
      piece = this.made.get(key) ?? null;
      if (piece === null) {
        const kind = this.kinds.kind(name.kind);
        if (kind === null || kind.standsOn !== 'edge') {
          throw new EngineDefect(`${name.kind} is no kind of Edge piece`);
        }
        piece = {
          kind,
          variant: variant !== null && hasVariant(kind, variant) ? variant : null,
          open: false,
        };
        this.made.set(key, piece);
      }
    }
    if (edge < this.northCount) {
      this.northEdges[edge] = piece;
    } else {
      this.westEdges[edge - this.northCount] = piece;
    }
  }

  /** The Tile object that fills a Tile, by its place in `objects`, or −1. */
  objectAt(index: number): number {
    return this.objectOn[index] ?? -1;
  }

  /**
   * Whether a Tile object of a kind, so turned, with its north-west Tile at a column and a row, fits there: every Tile
   * it fills lies on the Combat map, holds nothing, is neither reserved nor kept clear, and is `allowed`.
   */
  fits(kind: PieceKind, x: number, y: number, turns: number, allowed: (index: number) => boolean): boolean {
    const [across, depth] = turnedSize(kind, turns);
    if (x < 0 || y < 0 || x + across > this.width || y + depth > this.height) {
      return false;
    }
    for (let row = y; row < y + depth; row += 1) {
      for (let column = x; column < x + across; column += 1) {
        const index = row * this.width + column;
        if (
          this.objectOn[index] !== -1 ||
          this.reserved[index] === 1 ||
          this.keepClear[index] === 1 ||
          !allowed(index)
        ) {
          return false;
        }
      }
    }
    return true;
  }

  /** Puts a Tile object on the Combat map, where `fits` says it fits, and returns how many Tiles it fills. */
  place(kind: PieceKind, x: number, y: number, turns: Turns, variant: string | null): number {
    const [across, depth] = turnedSize(kind, turns);
    const place = this.objects.length;
    this.objects.push({
      kind,
      x,
      y,
      turns,
      variant: variant !== null && hasVariant(kind, variant) ? variant : null,
      width: across,
      depth,
    });
    this.objectGone.push(false);
    for (let row = y; row < y + depth; row += 1) {
      for (let column = x; column < x + across; column += 1) {
        this.objectOn[row * this.width + column] = place;
      }
    }
    return across * depth;
  }

  /** Takes a Tile object away, the whole of it. */
  removeObject(place: number): void {
    const object = this.objects[place];
    if (object === undefined || this.objectGone[place] === true) {
      return;
    }
    this.objectGone[place] = true;
    for (let row = object.y; row < object.y + object.depth; row += 1) {
      for (let column = object.x; column < object.x + object.width; column += 1) {
        if (this.objectOn[row * this.width + column] === place) {
          this.objectOn[row * this.width + column] = -1;
        }
      }
    }
  }

  /** Puts a roof on the Combat map. */
  addRoof(roof: CombatMapRoof): void {
    const place = this.roofs.length;
    this.roofs.push(roof);
    this.roofGone.push(false);
    for (const tile of tilesUnderRoof(roof)) {
      if (this.has(tile.x, tile.y)) {
        this.roofOn[this.at(tile.x, tile.y)] = place;
      }
    }
  }

  /** Takes a roof away. */
  removeRoof(place: number): void {
    const roof = this.roofs[place];
    if (roof === undefined || this.roofGone[place] === true) {
      return;
    }
    this.roofGone[place] = true;
    for (const tile of tilesUnderRoof(roof)) {
      if (this.has(tile.x, tile.y) && this.roofOn[this.at(tile.x, tile.y)] === place) {
        this.roofOn[this.at(tile.x, tile.y)] = -1;
      }
    }
  }
}

/** The grid of a Combat map as it stands, so that the Map generator remakes part of it. */
export function gridOfCombatMap(map: CombatMap, kinds: PieceKinds): Grid {
  const layout = layoutOf(map, kinds);
  const grid = new Grid(map.width, map.height, kinds);
  layout.northEdges.forEach((piece, edge) => {
    if (piece !== null) {
      grid.setPiece(edge, { kind: piece.kind.id, variant: piece.variant });
    }
  });
  layout.westEdges.forEach((piece, edge) => {
    if (piece !== null) {
      grid.setPiece(grid.northCount + edge, { kind: piece.kind.id, variant: piece.variant });
    }
  });
  for (const object of layout.objects) {
    grid.place(object.kind, object.x, object.y, object.turns, object.variant);
  }
  grid.firstNewObject = grid.objects.length;
  for (const roof of map.roofs) {
    grid.addRoof(roof);
  }
  grid.firstNewRoof = grid.roofs.length;
  for (let y = 0; y < map.height; y += 1) {
    for (let x = 0; x < map.width; x += 1) {
      const index = grid.at(x, y);
      grid.ground[index] = groundMaterialAt(map, { x, y });
      const side = SIDES.findIndex((each) => STARTING_AREA_LETTERS[each] === map.startingAreas[y]?.[x]);
      grid.areas[index] = grid.objectOn[index] === -1 ? side + 1 : 0;
    }
  }
  return grid;
}

/** What a Combat map holds where the Map generator remakes only part of it, which stays as it is elsewhere. */
export interface WriteBase {
  readonly map: CombatMap;
  /** Whether the Map generator decides the Edge piece of an Edge, by its Edge number. */
  readonly edgeChanged: (edge: number) => boolean;
  /** Whether it decides the ground of a Tile. */
  readonly tileChanged: (index: number) => boolean;
  /** The places in the Combat map's `objects` of the Tile objects that stay, in their order. */
  readonly keptObjects: readonly number[];
  /** The places in its `roofs` of the roofs that stay, in their order. */
  readonly keptRoofs: readonly number[];
}

/**
 * The letters of a list of `[pair key, letter]` entries for the pairs the grid writes: the letter a base gives a pair
 * where it has one, and otherwise the first free letter or digit. TCOMBAT, CombatMap: at most 62 characters stand for
 * something, so where the pairs outnumber them, a pair without a letter takes the letter of another of its kind, e.g.
 * of the same Wall without a variant, or none.
 */
function lettersOf(
  wanted: ReadonlyMap<string, { readonly kind: string; readonly count: number }>,
  base: readonly { readonly letter: string; readonly key: string }[],
  kept: ReadonlySet<string>,
): Map<string, string | null> {
  const letters = new Map<string, string | null>();
  const taken = new Set(kept);
  for (const key of wanted.keys()) {
    const known = base.find((entry) => entry.key === key);
    if (known !== undefined) {
      letters.set(key, known.letter);
      taken.add(known.letter);
    }
  }
  const free = Array.from(EDGE_LETTERS).filter((letter) => !taken.has(letter));
  // The most used pairs get a letter first, so that a merged pair is a rare one.
  const fresh = [...wanted.entries()]
    .filter(([key]) => !letters.has(key))
    .sort(([, a], [, b]) => b.count - a.count);
  for (const [key] of fresh) {
    letters.set(key, free.shift() ?? null);
  }
  for (const [key, value] of fresh) {
    if (letters.get(key) !== null) {
      continue;
    }
    const sibling = [...letters.entries()].find(
      ([other, letter]) => letter !== null && wanted.get(other)?.kind === value.kind,
    );
    letters.set(key, sibling?.[1] ?? null);
  }
  return letters;
}

/** A Combat map of the grid: the whole of it, or, with a base, the part the Map generator decides. */
export function combatMapOfGrid(grid: Grid, id: string, name: string, base: WriteBase | null): CombatMap {
  const { width, height } = grid;
  // Edge pieces.
  const baseEdgeLetter = (edge: number): string => {
    if (base === null) {
      return EMPTY_LETTER;
    }
    if (edge < grid.northCount) {
      const x = edge % width;
      return base.map.northEdges[(edge - x) / width]?.[x] ?? EMPTY_LETTER;
    }
    const west = edge - grid.northCount;
    const x = west % (width + 1);
    return base.map.westEdges[(west - x) / (width + 1)]?.[x] ?? EMPTY_LETTER;
  };
  const edgeLetters: string[] = Array.from({ length: grid.edgeCount }, () => EMPTY_LETTER);
  const keptEdgeLetters = new Set<string>();
  const wantedPairs = new Map<string, { kind: string; variant: string | null; count: number }>();
  const edgeKeys: (string | null)[] = Array.from({ length: grid.edgeCount }, () => null);
  for (let edge = 0; edge < grid.edgeCount; edge += 1) {
    if (base !== null && !base.edgeChanged(edge)) {
      const letter = baseEdgeLetter(edge);
      edgeLetters[edge] = letter;
      if (letter !== EMPTY_LETTER) {
        keptEdgeLetters.add(letter);
      }
      continue;
    }
    const piece = grid.pieceOn(edge);
    if (piece === null) {
      continue;
    }
    const key = pairKey(piece.kind.id, piece.variant);
    edgeKeys[edge] = key;
    const pair = wantedPairs.get(key);
    if (pair === undefined) {
      wantedPairs.set(key, { kind: piece.kind.id, variant: piece.variant, count: 1 });
    } else {
      pair.count += 1;
    }
  }
  const baseEdgePieces = base?.map.edgePieces ?? [];
  const edgeLetterOf = lettersOf(
    wantedPairs,
    baseEdgePieces.map((entry) => ({ letter: entry.letter, key: pairKey(entry.kind, entry.variant) })),
    keptEdgeLetters,
  );
  edgeKeys.forEach((key, edge) => {
    if (key !== null) {
      edgeLetters[edge] = edgeLetterOf.get(key) ?? EMPTY_LETTER;
    }
  });
  const usedEdgeLetters = new Set(edgeLetters);
  const edgePieces: CombatMapEdgePiece[] = baseEdgePieces.filter((entry) =>
    usedEdgeLetters.has(entry.letter),
  );
  for (const [key, pair] of wantedPairs) {
    const letter = edgeLetterOf.get(key) ?? null;
    if (letter !== null && !edgePieces.some((entry) => entry.letter === letter)) {
      edgePieces.push({ letter, kind: pair.kind, variant: pair.variant });
    }
  }
  const northEdges = Array.from({ length: height + 1 }, (_, y) =>
    edgeLetters.slice(y * width, (y + 1) * width).join(''),
  );
  const westEdges = Array.from({ length: height }, (_, y) =>
    edgeLetters.slice(grid.northCount + y * (width + 1), grid.northCount + (y + 1) * (width + 1)).join(''),
  );

  // Ground.
  const groundLetters: string[] = Array.from({ length: width * height }, () => EMPTY_LETTER);
  const keptGroundLetters = new Set<string>();
  const wantedMaterials = new Map<string, { kind: string; count: number }>();
  for (let index = 0; index < width * height; index += 1) {
    if (base !== null && !base.tileChanged(index)) {
      const x = index % width;
      const letter = base.map.ground[(index - x) / width]?.[x] ?? EMPTY_LETTER;
      groundLetters[index] = letter;
      if (letter !== EMPTY_LETTER) {
        keptGroundLetters.add(letter);
      }
      continue;
    }
    const material = grid.ground[index] ?? null;
    if (material !== null) {
      const known = wantedMaterials.get(material);
      wantedMaterials.set(material, { kind: material, count: (known?.count ?? 0) + 1 });
    }
  }
  const baseGround = base?.map.groundMaterials ?? [];
  const groundLetterOf = lettersOf(
    wantedMaterials,
    baseGround.map((entry) => ({ letter: entry.letter, key: entry.material })),
    keptGroundLetters,
  );
  for (let index = 0; index < width * height; index += 1) {
    if (base !== null && !base.tileChanged(index)) {
      continue;
    }
    const material = grid.ground[index] ?? null;
    groundLetters[index] = material === null ? EMPTY_LETTER : (groundLetterOf.get(material) ?? EMPTY_LETTER);
  }
  const usedGroundLetters = new Set(groundLetters);
  const groundMaterials: CombatMapGroundMaterial[] = baseGround.filter((entry) =>
    usedGroundLetters.has(entry.letter),
  );
  for (const material of wantedMaterials.keys()) {
    const letter = groundLetterOf.get(material) ?? null;
    if (letter !== null && !groundMaterials.some((entry) => entry.letter === letter)) {
      groundMaterials.push({ letter, material });
    }
  }
  const ground = Array.from({ length: height }, (_, y) =>
    groundLetters.slice(y * width, (y + 1) * width).join(''),
  );

  // Starting areas, Tile objects, and roofs.
  const startingAreas =
    base?.map.startingAreas ??
    Array.from({ length: height }, (_, y) =>
      Array.from({ length: width }, (_, x) => {
        const side = SIDES[(grid.areas[y * width + x] ?? 0) - 1];
        return side === undefined ? EMPTY_LETTER : STARTING_AREA_LETTERS[side];
      }).join(''),
    );
  const objectOf = (object: TileObject): CombatMapObject => ({
    kind: object.kind.id,
    x: object.x,
    y: object.y,
    turns: object.turns,
    variant: object.variant,
  });
  const madeObjects = grid.objects
    .map((object, place) => ({ object, place }))
    .filter(
      ({ place }) => place >= (base === null ? 0 : grid.firstNewObject) && grid.objectGone[place] !== true,
    )
    .map(({ object }) => objectOf(object));
  const madeRoofs = grid.roofs.filter(
    (_, place) => place >= (base === null ? 0 : grid.firstNewRoof) && grid.roofGone[place] !== true,
  );
  const keptObjects = base === null ? [] : base.keptObjects.flatMap((place) => base.map.objects[place] ?? []);
  const keptRoofs = base === null ? [] : base.keptRoofs.flatMap((place) => base.map.roofs[place] ?? []);
  return {
    format: COMBAT_MAP_FORMAT,
    id,
    name,
    width,
    height,
    edgePieces,
    northEdges,
    westEdges,
    startingAreas,
    objects: [...keptObjects, ...madeObjects],
    groundMaterials,
    ground,
    roofs: [...keptRoofs, ...madeRoofs],
  };
}
