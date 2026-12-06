/**
 * Tests of TCOMBAT: Tiles and Edges, Pieces, Starting areas, Valid Combat maps, and CombatMap, with
 * `session.combatSimulator.getCombatMaps()`.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  COMBAT_MAP_FORMAT,
  COMBAT_MAP_MAX_SIZE,
  EMPTY_LETTER,
  STARTING_AREA_LETTERS,
  STARTING_AREA_MIN_TILES,
  edgePieceAt,
  builtInCombatMaps,
  combatMapOf,
  combatMapOfValue,
  combatMapProblems,
  combatMapShapeProblems,
  combatMapsOfText,
  edgeOf,
  edgePieceOn,
  emptyCombatMap,
  hasEdge,
  hasTile,
  neighbourTile,
  resizedCombatMap,
  withEdgePiece,
  withEmptyTile,
  withStartingArea,
  withTileObject,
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
    northEdges: draft.north.map((row) => row.join('')),
    westEdges: draft.west.map((row) => row.join('')),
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
      ['Wall', 'edge', 'blocked', 'blocked', 'full', 'W'],
      ['Wall with window', 'edge', 'blocked', 'open', 'half', 'N'],
      ['Door', 'edge', 'open', 'blocked', 'full', 'D'],
      ['Doorway', 'edge', 'open', 'open', 'none', 'O'],
      ['Half-wall', 'edge', 'blocked', 'open', 'half', 'H'],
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
      const elsewhere = kind.standsOn === 'edge' ? 'tile' : 'edge';
      expect(pieceKindOfLetter(kind.letter, kind.standsOn)).toBe(kind);
      expect(pieceKindOfLetter(kind.letter, elsewhere)).toBeNull();
    }
    expect(pieceKindOfLetter(EMPTY_LETTER, 'edge')).toBeNull();
    expect(pieceKindOfLetter(EMPTY_LETTER, 'tile')).toBeNull();
  });
});

describe('TCOMBAT: Tiles and Edges', () => {
  it('shares the Edge between two neighbouring Tiles', () => {
    const draft = blank(3, 2);
    // The north Edge of the Tile in column 2 of row 2, and the west Edge of the Tile in column 3 of row 1.
    draft.north[1]![1] = letterOf('wall');
    draft.west[0]![2] = letterOf('door');
    const map = mapOf(draft);
    expect(edgePieceAt(map, { x: 1, y: 1 }, 'north')).toBe(pieceKind('wall'));
    expect(edgePieceAt(map, { x: 1, y: 0 }, 'south')).toBe(pieceKind('wall'));
    expect(edgePieceAt(map, { x: 2, y: 0 }, 'west')).toBe(pieceKind('door'));
    expect(edgePieceAt(map, { x: 1, y: 0 }, 'east')).toBe(pieceKind('door'));
    expect(edgePieceAt(map, { x: 0, y: 0 }, 'east')).toBeNull();
  });

  it('holds an Edge piece on the rim of the Combat map', () => {
    const draft = blank(3, 2);
    draft.north[2]![0] = letterOf('halfWall');
    draft.west[1]![3] = letterOf('wallWithWindow');
    const map = mapOf(draft);
    expect(edgePieceAt(map, { x: 0, y: 1 }, 'south')).toBe(pieceKind('halfWall'));
    expect(edgePieceAt(map, { x: 2, y: 1 }, 'east')).toBe(pieceKind('wallWithWindow'));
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

  it('One ground: rejects open Tiles that Edge pieces which block Movement cut off', () => {
    for (const kind of PIECE_KINDS.filter((item) => item.standsOn === 'edge')) {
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
    // `north_edges` has `height` + 1 texts of `width` characters.
    expect(shapeOf({ northEdges: map.northEdges.slice(1) })).toHaveLength(1);
    expect(shapeOf({ northEdges: map.westEdges.slice(0, 2).concat('...') })).toHaveLength(2);
    // `west_edges` has `height` texts of `width` + 1 characters.
    expect(shapeOf({ westEdges: map.northEdges.slice(1) })).toHaveLength(2);
    expect(shapeOf({ westEdges: [...map.westEdges, '....'] })).toHaveLength(1);
    // `tiles` has `height` texts of `width` characters.
    expect(shapeOf({ tiles: ['...', '....'] })).toHaveLength(1);
  });

  it('rejects a character that stands for nothing where it is written', () => {
    const map = mapOf(blank(3, 2));
    const wall = letterOf('wall');
    const sandbags = letterOf('sandbags');
    const area = STARTING_AREA_LETTERS.agents;
    const shapeOf = (changed: Partial<CombatMap>) => combatMapShapeProblems({ ...map, ...changed });
    // A Tile object and a Starting area stand for nothing on an Edge, and an Edge piece for nothing on a Tile.
    expect(shapeOf({ tiles: [`${sandbags}${area}.`, '...'] })).toEqual([]);
    expect(shapeOf({ tiles: [`${wall}..`, '...'] })).toHaveLength(1);
    expect(shapeOf({ northEdges: [`${wall}..`, '...', '...'] })).toEqual([]);
    expect(shapeOf({ northEdges: [`${sandbags}..`, '...', '...'] })).toHaveLength(1);
    expect(shapeOf({ westEdges: [`${area}...`, '....'] })).toHaveLength(1);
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

describe('TCOMBAT: a Combat map changed as a value', () => {
  const map = emptyCombatMap('test_map', 'Test map', 3, 2);

  it('a Combat map that holds nothing has the size and the texts of a CombatMap, and no Piece', () => {
    expect(combatMapShapeProblems(map)).toEqual([]);
    expect(map.northEdges).toEqual(['...', '...', '...']);
    expect(map.westEdges).toEqual(['....', '....']);
    expect(map.tiles).toEqual(['...', '...']);
  });

  it('Tiles and Edges: two neighbouring Tiles share the Edge between them, as one place', () => {
    expect(edgeOf({ x: 1, y: 0 }, 'south')).toEqual(edgeOf({ x: 1, y: 1 }, 'north'));
    expect(edgeOf({ x: 0, y: 1 }, 'east')).toEqual(edgeOf({ x: 1, y: 1 }, 'west'));
    // Each Tile of the Combat map has its four Edges, and the rim is the last of them.
    expect(hasEdge(map, edgeOf({ x: 2, y: 1 }, 'east'))).toBe(true);
    expect(hasEdge(map, edgeOf({ x: 2, y: 1 }, 'south'))).toBe(true);
    expect(hasEdge(map, edgeOf({ x: 3, y: 1 }, 'east'))).toBe(false);
    expect(hasEdge(map, edgeOf({ x: 0, y: 2 }, 'south'))).toBe(false);
    expect(hasTile(map, { x: 2, y: 1 })).toBe(true);
    expect(hasTile(map, { x: 3, y: 1 })).toBe(false);
    expect(hasTile(map, { x: 0, y: -1 })).toBe(false);
  });

  it('an Edge holds at most one Edge piece: a new one takes the place of the one it held', () => {
    const edge = edgeOf({ x: 1, y: 0 }, 'south');
    const walled = withEdgePiece(map, edge, 'wall');
    expect(edgePieceOn(walled, edge)?.id).toBe('wall');
    // Both Tiles of the Edge read it.
    expect(edgePieceAt(walled, { x: 1, y: 0 }, 'south')?.id).toBe('wall');
    expect(edgePieceAt(walled, { x: 1, y: 1 }, 'north')?.id).toBe('wall');
    const door = withEdgePiece(walled, edge, 'door');
    expect(edgePieceOn(door, edge)?.id).toBe('door');
    expect(withEdgePiece(door, edge, null)).toEqual(map);
    // The Combat map it was made from is as it was.
    expect(edgePieceOn(map, edge)).toBeNull();
    // An Edge the Combat map does not have changes nothing, and a Tile object does not stand on an Edge.
    expect(withEdgePiece(map, { line: 'north', x: 3, y: 0 }, 'wall')).toBe(map);
    expect(() => withEdgePiece(map, edge, 'sandbags')).toThrow(EngineDefect);
  });

  it('a Tile holds a Tile object or belongs to a Starting area, never both', () => {
    const at = { x: 2, y: 1 };
    const sandbags = withTileObject(map, at, 'sandbags');
    expect(tileObjectAt(sandbags, at)?.id).toBe('sandbags');
    const area = withStartingArea(sandbags, at, 'enemies');
    expect(tileObjectAt(area, at)).toBeNull();
    expect(startingAreaAt(area, at)).toBe('enemies');
    expect(startingAreaAt(withTileObject(area, at, 'sandbags'), at)).toBeNull();
    expect(withEmptyTile(area, at)).toEqual(map);
    expect(withTileObject(map, { x: 3, y: 0 }, 'sandbags')).toBe(map);
    expect(() => withTileObject(map, at, 'wall')).toThrow(EngineDefect);
  });

  it('at another size it still has the size and the texts of a CombatMap', () => {
    for (const [width, height] of [
      [1, 1],
      [3, 5],
      [7, 2],
      [COMBAT_MAP_MAX_SIZE, COMBAT_MAP_MAX_SIZE],
    ] as const) {
      const resized = resizedCombatMap(map, width, height);
      expect([resized.width, resized.height]).toEqual([width, height]);
      expect(combatMapShapeProblems(resized)).toEqual([]);
    }
    expect(resizedCombatMap(map, COMBAT_MAP_MAX_SIZE + 1, 2)).toBe(map);
  });

  it('reads a Combat map from a stored value only when it has the size and the texts of a CombatMap', () => {
    expect(combatMapOfValue(JSON.parse(JSON.stringify(map)))).toEqual(map);
    expect(combatMapOfValue({ ...map, format: COMBAT_MAP_FORMAT + 1 })).toBeNull();
    expect(combatMapOfValue({ ...map, tiles: ['...'] })).toBeNull();
    expect(combatMapOfValue({ ...map, width: '3' })).toBeNull();
    expect(combatMapOfValue({ ...map, id: '' })).toBeNull();
    expect(combatMapOfValue(null)).toBeNull();
    expect(combatMapOfValue('a text')).toBeNull();
    // A list of them holds each identifier and each name once.
    const other = { ...map, id: 'other_map', name: 'Other map' };
    expect(combatMapsOfText(JSON.stringify([map, other]))).toEqual([map, other]);
    expect(combatMapsOfText(JSON.stringify([map, { ...other, id: map.id }]))).toBeNull();
    expect(combatMapsOfText(JSON.stringify([map, { ...other, name: map.name }]))).toBeNull();
    expect(combatMapsOfText(JSON.stringify(map))).toBeNull();
    expect(combatMapsOfText('[')).toBeNull();
  });

  it('Room to stand names the side whose Starting area is too small', () => {
    const sides = combatMapProblems(map)
      .filter((problem) => problem.kind === 'roomToStand')
      .map((problem) => problem.side);
    expect(sides).toEqual(['agents', 'enemies']);
  });
});

describe('TCOMBAT: WeaponHandling and TacticalCombatParameters', () => {
  /** Builds the Game build with some properties of its first GDR of a Type set to other values. */
  const buildWith = (type: string, values: Record<string, unknown>) => () => {
    const files = structuredClone(RAW_GDR_FILES) as { path: string; gdrs: Record<string, unknown>[] }[];
    Object.assign(
      files.flatMap((file) => file.gdrs).find((gdr) => gdr['type'] === type)!,
      values,
    );
    return buildGdrCatalog(files);
  };

  /** The times of the Steps of a Step type, as a GDR file holds a nested mapping. */
  const stepTimes = (stepTime: number, diagonalStepTime: number) => ({
    $entries: [
      ['step_time', stepTime],
      ['diagonal_step_time', diagonalStepTime],
    ],
  });
  const STEP_TYPE_PROPERTIES = ['cautious_step', 'standard_step', 'sprint_step'] as const;
  /** The three Step types, each with the same times. */
  const stepTypes = (stepTime: number, diagonalStepTime: number) =>
    Object.fromEntries(
      STEP_TYPE_PROPERTIES.map((property) => [property, stepTimes(stepTime, diagonalStepTime)]),
    );
  /**
   * The three Step types with Fixture values: a Cautious step of 60 and 80 Ticks, a Sprint step of 20 and 30 Ticks,
   * and a Standard step of the times given.
   */
  const withStandardStep = (stepTime: number, diagonalStepTime: number) =>
    buildWith('TacticalCombatParameters', {
      cautious_step: stepTimes(60, 80),
      standard_step: stepTimes(stepTime, diagonalStepTime),
      sprint_step: stepTimes(20, 30),
    });

  it('a time of a Tactical action of 10,000 Ticks builds, and a longer one is a defect of the Game build', () => {
    expect(buildWith('TacticalCombatParameters', stepTypes(10_000, 10_000))).not.toThrow();
    for (const property of STEP_TYPE_PROPERTIES) {
      expect(buildWith('TacticalCombatParameters', stepTypes(10_000, 10_001))).toThrow(
        new RegExp(`TacticalCombatParameters: ${property}\\.diagonal_step_time must be at most 10000`),
      );
      expect(buildWith('TacticalCombatParameters', stepTypes(10_001, 10_001))).toThrow(
        new RegExp(`TacticalCombatParameters: ${property}\\.step_time must be at most 10000`),
      );
    }
    for (const property of ['door_opening_time', 'rotation_time', 'settle_time']) {
      expect(buildWith('TacticalCombatParameters', { [property]: 10_001 })).toThrow(
        new RegExp(`TacticalCombatParameters: ${property} must be at most 10000`),
      );
    }
    expect(buildWith('WeaponHandling', { raise: 10_000, lower: 10_000, recover: 10_000 })).not.toThrow();
    for (const property of ['raise', 'lower', 'recover']) {
      expect(buildWith('WeaponHandling', { [property]: 10_001 })).toThrow(
        new RegExp(`WeaponHandling \\w+: ${property} must be at most 10000`),
      );
    }
  });

  it('the time limit of a Tactical combat is no time of a Tactical action, and may be longer', () => {
    expect(buildWith('TacticalCombatParameters', { time_limit: 10_001 })).not.toThrow();
  });

  it('Step types: the Game build holds the times of each of the three, in the order the rules ask for', () => {
    const { cautiousStep, standardStep, sprintStep } = gdrs.tacticalCombatParameters;
    for (const stepType of [cautiousStep, standardStep, sprintStep]) {
      expect(stepType.stepTime).toBeGreaterThanOrEqual(1);
      expect(stepType.diagonalStepTime).toBeGreaterThanOrEqual(stepType.stepTime);
    }
    for (const time of ['stepTime', 'diagonalStepTime'] as const) {
      expect(standardStep[time]).toBeLessThanOrEqual(cautiousStep[time]);
      expect(standardStep[time]).toBeGreaterThanOrEqual(sprintStep[time]);
    }
  });

  it('Step types: a step_time is at least 1 and a diagonal_step_time at least it, and a Step type holds only the two', () => {
    for (const property of STEP_TYPE_PROPERTIES) {
      const one = (value: unknown) => buildWith('TacticalCombatParameters', { [property]: value });
      expect(buildWith('TacticalCombatParameters', stepTypes(1, 1))).not.toThrow();
      expect(buildWith('TacticalCombatParameters', stepTypes(0, 1))).toThrow();
      expect(buildWith('TacticalCombatParameters', stepTypes(2, 1))).toThrow(
        new RegExp(
          `TacticalCombatParameters: ${property}\\.diagonal_step_time must be at least ${property}\\.step_time`,
        ),
      );
      expect(one({ $entries: [['step_time', 1]] })).toThrow();
      expect(one({ $entries: [...stepTimes(1, 1).$entries, ['crawl_time', 1]] })).toThrow();
      expect(one(1)).toThrow();
    }
    // The times of a Step are those of a Step type, and no property of the GDR itself.
    expect(buildWith('TacticalCombatParameters', { step_time: 40 })).toThrow();
    expect(buildWith('TacticalCombatParameters', { diagonal_step_time: 57 })).toThrow();
  });

  it('Step types: each time of the Standard step is at most that of the Cautious step and at least that of the Sprint step', () => {
    expect(withStandardStep(40, 50)).not.toThrow();
    // A Standard step may have the times of either of the other two.
    expect(withStandardStep(60, 80)).not.toThrow();
    expect(withStandardStep(20, 30)).not.toThrow();
    expect(withStandardStep(61, 80)).toThrow(
      /TacticalCombatParameters: standard_step\.step_time must be at most cautious_step\.step_time/,
    );
    expect(withStandardStep(60, 81)).toThrow(
      /TacticalCombatParameters: standard_step\.diagonal_step_time must be at most cautious_step\.diagonal_step_time/,
    );
    expect(withStandardStep(19, 30)).toThrow(
      /TacticalCombatParameters: standard_step\.step_time must be at least sprint_step\.step_time/,
    );
    expect(withStandardStep(20, 29)).toThrow(
      /TacticalCombatParameters: standard_step\.diagonal_step_time must be at least sprint_step\.diagonal_step_time/,
    );
  });
});
