/**
 * Tests of TCOMBAT: Tiles and Boundaries, Pieces, Starting areas, Valid Combat maps, and CombatMap, with
 * `session.combatSimulator.getCombatMaps()`.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  COMBAT_MAP_FORMAT,
  COMBAT_MAP_MAX_SIZE,
  EMPTY_LETTER,
  STARTING_AREA_LETTERS,
  STARTING_AREA_MIN_TILES,
  boundaryPieceAt,
  builtInCombatMaps,
  combatMapOf,
  combatMapProblems,
  combatMapShapeProblems,
  neighbourTile,
  startingAreaAt,
  startingAreaTiles,
  tileObjectAt,
  tilesReachedFrom,
  type CombatMap,
  type Side,
  type TilePosition,
} from '../../src/engine/mechanics/combat-v2/map.ts';
import {
  LOW_PIECE_HEIGHT_METRES,
  PIECE_KINDS,
  TILE_SIZE_METRES,
  pieceKind,
  pieceKindOfLetter,
} from '../../src/engine/mechanics/combat-v2/pieces.ts';
import { EngineDefect } from '../../src/kernel/index.ts';
import { RAW_GDR_FILES, buildGdrCatalog } from '../../src/gdr/index.ts';
import { ok, startEngine } from '../helpers/engine.ts';
import { gdrs } from '../helpers/game.ts';

/** A Combat map under construction: its texts as lists of characters, so that a test sets one at a time. */
interface Draft {
  readonly width: number;
  readonly height: number;
  readonly north: string[][];
  readonly west: string[][];
  readonly tiles: string[][];
}

const rows = (count: number, length: number): string[][] =>
  Array.from({ length: count }, () => Array.from({ length }, () => EMPTY_LETTER));

/** A Combat map of this size that holds nothing. */
function blank(width: number, height: number): Draft {
  return {
    width,
    height,
    north: rows(height + 1, width),
    west: rows(height, width + 1),
    tiles: rows(height, width),
  };
}

function mapOf(draft: Draft): CombatMap {
  return {
    format: COMBAT_MAP_FORMAT,
    id: 'test_map',
    name: 'Test map',
    width: draft.width,
    height: draft.height,
    northBoundaries: draft.north.map((row) => row.join('')),
    westBoundaries: draft.west.map((row) => row.join('')),
    tiles: draft.tiles.map((row) => row.join('')),
  };
}

/** Makes the first `count` Tiles of a column the Starting area of a side. */
function startInColumn(draft: Draft, side: Side, x: number, count: number): void {
  for (let y = 0; y < count; y += 1) {
    draft.tiles[y]![x] = STARTING_AREA_LETTERS[side];
  }
}

/** A blank Combat map with a Starting area of the fewest Tiles for each side, in its first and its last column. */
function withStartingAreas(width: number, height: number): Draft {
  const draft = blank(width, height);
  startInColumn(draft, 'agents', 0, STARTING_AREA_MIN_TILES);
  startInColumn(draft, 'enemies', width - 1, STARTING_AREA_MIN_TILES);
  return draft;
}

const letterOf = (id: Parameters<typeof pieceKind>[0]): string => pieceKind(id).letter;

const sorted = (tiles: readonly TilePosition[]): string[] =>
  tiles.map((tile) => `${tile.x},${tile.y}`).sort();

describe('TCOMBAT: Pieces', () => {
  it('gives each kind of Piece what the table gives it', () => {
    const table = PIECE_KINDS.map((kind) => [
      kind.name,
      kind.standsOn,
      kind.movement,
      kind.sight,
      kind.cover,
      kind.letter,
    ]);
    expect(table).toEqual([
      ['Wall', 'boundary', 'blocked', 'blocked', 'full', 'W'],
      ['Wall with window', 'boundary', 'blocked', 'open', 'half', 'N'],
      ['Door', 'boundary', 'open', 'blocked', 'full', 'D'],
      ['Doorway', 'boundary', 'open', 'open', 'none', 'O'],
      ['Half-wall', 'boundary', 'blocked', 'open', 'half', 'H'],
      ['Sandbags', 'tile', 'blocked', 'open', 'half', 'S'],
    ]);
  });

  it('has a Tile 1 metre on a side, and a Half-wall and Sandbags 1 metre high', () => {
    expect(TILE_SIZE_METRES).toBe(1);
    expect(LOW_PIECE_HEIGHT_METRES).toBe(1);
    expect(PIECE_KINDS.filter((kind) => kind.height === 'low').map((kind) => kind.name)).toEqual([
      'Half-wall',
      'Sandbags',
    ]);
  });

  it('reads a Letter only where its kind of Piece stands', () => {
    for (const kind of PIECE_KINDS) {
      const elsewhere = kind.standsOn === 'boundary' ? 'tile' : 'boundary';
      expect(pieceKindOfLetter(kind.letter, kind.standsOn)).toBe(kind);
      expect(pieceKindOfLetter(kind.letter, elsewhere)).toBeNull();
    }
    expect(pieceKindOfLetter(EMPTY_LETTER, 'boundary')).toBeNull();
    expect(pieceKindOfLetter(EMPTY_LETTER, 'tile')).toBeNull();
  });
});

describe('TCOMBAT: Tiles and Boundaries', () => {
  it('shares the Boundary between two neighbouring Tiles', () => {
    const draft = blank(3, 2);
    // The north Boundary of the Tile in column 2 of row 2, and the west Boundary of the Tile in column 3 of row 1.
    draft.north[1]![1] = letterOf('wall');
    draft.west[0]![2] = letterOf('door');
    const map = mapOf(draft);
    expect(boundaryPieceAt(map, { x: 1, y: 1 }, 'north')).toBe(pieceKind('wall'));
    expect(boundaryPieceAt(map, { x: 1, y: 0 }, 'south')).toBe(pieceKind('wall'));
    expect(boundaryPieceAt(map, { x: 2, y: 0 }, 'west')).toBe(pieceKind('door'));
    expect(boundaryPieceAt(map, { x: 1, y: 0 }, 'east')).toBe(pieceKind('door'));
    expect(boundaryPieceAt(map, { x: 0, y: 0 }, 'east')).toBeNull();
  });

  it('holds a Boundary piece on the rim of the Combat map', () => {
    const draft = blank(3, 2);
    draft.north[2]![0] = letterOf('halfWall');
    draft.west[1]![3] = letterOf('wallWithWindow');
    const map = mapOf(draft);
    expect(boundaryPieceAt(map, { x: 0, y: 1 }, 'south')).toBe(pieceKind('halfWall'));
    expect(boundaryPieceAt(map, { x: 2, y: 1 }, 'east')).toBe(pieceKind('wallWithWindow'));
    expect(neighbourTile(map, { x: 0, y: 1 }, 'south')).toBeNull();
    expect(neighbourTile(map, { x: 2, y: 1 }, 'east')).toBeNull();
    expect(neighbourTile(map, { x: 0, y: 0 }, 'south')).toEqual({ x: 0, y: 1 });
  });

  it('reads the Tile object and the Starting area of a Tile', () => {
    const draft = blank(3, 1);
    draft.tiles[0] = [STARTING_AREA_LETTERS.agents, letterOf('sandbags'), STARTING_AREA_LETTERS.enemies];
    const map = mapOf(draft);
    expect(startingAreaAt(map, { x: 0, y: 0 })).toBe('agents');
    expect(tileObjectAt(map, { x: 0, y: 0 })).toBeNull();
    expect(tileObjectAt(map, { x: 1, y: 0 })).toBe(pieceKind('sandbags'));
    expect(startingAreaAt(map, { x: 1, y: 0 })).toBeNull();
    expect(startingAreaAt(map, { x: 2, y: 0 })).toBe('enemies');
    expect(sorted(startingAreaTiles(map, 'enemies'))).toEqual(['2,0']);
  });
});

describe('TCOMBAT: Valid Combat maps', () => {
  it('finds no problem in a Combat map with room to stand and one ground', () => {
    expect(combatMapProblems(mapOf(withStartingAreas(4, STARTING_AREA_MIN_TILES)))).toEqual([]);
  });

  it('Room to stand: rejects a Starting area with fewer Tiles than the fewest', () => {
    const draft = blank(4, STARTING_AREA_MIN_TILES);
    startInColumn(draft, 'agents', 0, STARTING_AREA_MIN_TILES);
    startInColumn(draft, 'enemies', 3, STARTING_AREA_MIN_TILES - 1);
    const problems = combatMapProblems(mapOf(draft));
    expect(problems.map((problem) => problem.kind)).toEqual(['roomToStand']);
    expect(problems[0]!.tiles).toHaveLength(STARTING_AREA_MIN_TILES - 1);
    expect(problems[0]!.message).toContain("Enemies' side");
  });

  it('Room to stand: rejects a Combat map without a Starting area', () => {
    const problems = combatMapProblems(mapOf(blank(4, 4)));
    expect(problems.map((problem) => problem.kind)).toEqual(['roomToStand', 'roomToStand']);
  });

  it('One ground: rejects open Tiles that Boundary pieces which block Movement cut off', () => {
    for (const kind of PIECE_KINDS.filter((item) => item.standsOn === 'boundary')) {
      const draft = withStartingAreas(4, STARTING_AREA_MIN_TILES);
      // The Tile in column 2 of row 1 is closed in on all four sides, three of them by Walls.
      draft.north[0]![1] = letterOf('wall');
      draft.west[0]![1] = letterOf('wall');
      draft.west[0]![2] = letterOf('wall');
      draft.north[1]![1] = kind.letter;
      const problems = combatMapProblems(mapOf(draft));
      if (kind.movement === 'blocked') {
        expect(problems.map((problem) => problem.kind)).toEqual(['oneGround']);
        expect(problems[0]!.tiles).toEqual([{ x: 1, y: 0 }]);
      } else {
        expect(problems).toEqual([]);
      }
    }
  });

  it('One ground: a Tile that holds a Tile object is not open, so it neither is cut off nor carries a step', () => {
    const draft = withStartingAreas(5, STARTING_AREA_MIN_TILES);
    // A whole column of Sandbags between the two Starting areas.
    for (let y = 0; y < draft.height; y += 1) {
      draft.tiles[y]![2] = letterOf('sandbags');
    }
    const map = mapOf(draft);
    const problems = combatMapProblems(map);
    expect(problems.map((problem) => problem.kind)).toEqual(['oneGround']);
    // The two grounds are as large as each other, so either one is reported, and never a Tile of the Sandbags.
    expect(problems[0]!.tiles).toHaveLength(2 * draft.height);
    expect(problems[0]!.tiles.some((tile) => tile.x === 2)).toBe(false);
    expect(
      sorted(tilesReachedFrom(map, { x: 0, y: 0 })).every((tile) => Number(tile.split(',')[0]) < 2),
    ).toBe(true);

    // One gap in the column joins the two grounds again.
    draft.tiles[3]![2] = EMPTY_LETTER;
    expect(combatMapProblems(mapOf(draft))).toEqual([]);
  });

  it('reaches every open Tile of a Combat map without Pieces from any of them', () => {
    const map = mapOf(blank(3, 2));
    expect(tilesReachedFrom(map, { x: 2, y: 1 })).toHaveLength(map.width * map.height);
  });
});

describe('TCOMBAT: CombatMap', () => {
  it('rejects a size outside 1 to the largest size', () => {
    for (const size of [0, COMBAT_MAP_MAX_SIZE + 1, 2.5]) {
      const map = { ...mapOf(blank(2, 2)), width: size };
      expect(combatMapShapeProblems(map).map((problem) => problem.kind)).toEqual(['shape']);
    }
    const largest = mapOf(blank(COMBAT_MAP_MAX_SIZE, COMBAT_MAP_MAX_SIZE));
    expect(combatMapShapeProblems(largest)).toEqual([]);
    expect(combatMapShapeProblems(mapOf(blank(1, 1)))).toEqual([]);
  });

  it('rejects a list with the wrong number of texts, a text of the wrong length, and an empty name', () => {
    const map = mapOf(blank(3, 2));
    const shapeOf = (changed: Partial<CombatMap>) => combatMapShapeProblems({ ...map, ...changed });
    expect(shapeOf({})).toEqual([]);
    expect(shapeOf({ name: '' })).toHaveLength(1);
    // `north_boundaries` has `height` + 1 texts of `width` characters.
    expect(shapeOf({ northBoundaries: map.northBoundaries.slice(1) })).toHaveLength(1);
    expect(shapeOf({ northBoundaries: map.westBoundaries.slice(0, 2).concat('...') })).toHaveLength(2);
    // `west_boundaries` has `height` texts of `width` + 1 characters.
    expect(shapeOf({ westBoundaries: map.northBoundaries.slice(1) })).toHaveLength(2);
    expect(shapeOf({ westBoundaries: [...map.westBoundaries, '....'] })).toHaveLength(1);
    // `tiles` has `height` texts of `width` characters.
    expect(shapeOf({ tiles: ['...', '....'] })).toHaveLength(1);
  });

  it('rejects a character that stands for nothing where it is written', () => {
    const map = mapOf(blank(3, 2));
    const wall = letterOf('wall');
    const sandbags = letterOf('sandbags');
    const area = STARTING_AREA_LETTERS.agents;
    const shapeOf = (changed: Partial<CombatMap>) => combatMapShapeProblems({ ...map, ...changed });
    // A Tile object and a Starting area stand for nothing on a Boundary, and a Boundary piece for nothing on a Tile.
    expect(shapeOf({ tiles: [`${sandbags}${area}.`, '...'] })).toEqual([]);
    expect(shapeOf({ tiles: [`${wall}..`, '...'] })).toHaveLength(1);
    expect(shapeOf({ northBoundaries: [`${wall}..`, '...', '...'] })).toEqual([]);
    expect(shapeOf({ northBoundaries: [`${sandbags}..`, '...', '...'] })).toHaveLength(1);
    expect(shapeOf({ westBoundaries: [`${area}...`, '....'] })).toHaveLength(1);
    expect(shapeOf({ tiles: ['x..', '...'] })).toHaveLength(1);
  });

  it('reports only the shape of a Combat map that cannot be read Tile by Tile', () => {
    const map = { ...mapOf(blank(3, 2)), tiles: ['...'] };
    expect(combatMapProblems(map).map((problem) => problem.kind)).toEqual(['shape']);
  });

  it('every CombatMap of the Game build is a valid Combat map', () => {
    const maps = builtInCombatMaps(gdrs);
    expect(maps.length).toBeGreaterThan(0);
    for (const map of maps) {
      expect(map.format).toBe(COMBAT_MAP_FORMAT);
      expect(combatMapProblems(map)).toEqual([]);
    }
  });

  it('a CombatMap that is not a valid Combat map is a defect of the Game build', () => {
    const files = structuredClone(RAW_GDR_FILES) as { path: string; gdrs: Record<string, unknown>[] }[];
    const first = files.flatMap((file) => file.gdrs).find((gdr) => gdr['type'] === 'CombatMap')!;
    // No Starting area is left on it.
    const width = first['width'] as number;
    first['tiles'] = (first['tiles'] as string[]).map(() => EMPTY_LETTER.repeat(width));
    expect(() => builtInCombatMaps(buildGdrCatalog(files))).toThrow(EngineDefect);
  });

  it('getCombatMaps returns every CombatMap with all its properties, in the order of their identifiers', async () => {
    const { engine } = await startEngine();
    const maps = ok(engine.session.combatSimulator.getCombatMaps());
    expect(maps).toEqual(gdrs.combatMaps.map(combatMapOf));
    const ids = maps.map((map) => map.id);
    expect(ids).toEqual([...ids].sort());
    // It needs no Current campaign.
    expect(ok(engine.session.getStatus()).hasCurrentCampaign).toBe(false);
  });
});
