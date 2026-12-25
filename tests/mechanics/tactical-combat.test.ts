/**
 * Tests of TCOMBAT: Tiles and Edges, Starting areas, Valid Combat maps, and CombatMap, with
 * `session.combatSimulator.getCombatMaps()`, and WeaponHandling and TacticalCombatParameters.
 *
 * The Combat maps of these tests name Fixture kinds of Piece, so that no test depends on the kinds of the Game build.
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
  layoutOf,
  neighbourTile,
  resizedCombatMap,
  withEdgePiece,
  withEmptyTile,
  withTileObject,
  startingAreaAt,
  startingAreaTiles,
  tileObjectAt,
  tilesFilled,
  tilesReachedFrom,
  type CombatMap,
  type CombatMapEdgePiece,
  type CombatMapObject,
  type CombatMapRoof,
  type Side,
  type TilePosition,
} from '../../src/engine/mechanics/combat-v2/map.ts';
import {
  TILE_SIZE_METRES,
  TILE_VOXELS,
  pieceCatalogOfGdrs,
  type PieceCover,
  type PieceKind,
  type PieceMaterial,
} from '../../src/engine/mechanics/combat-v2/pieces.ts';
import { EngineDefect } from '../../src/kernel/index.ts';
import { RAW_GDR_FILES, buildGdrCatalog } from '../../src/gdr/index.ts';
import { ok, startEngine } from '../helpers/engine.ts';
import { gdrs } from '../helpers/game.ts';
import {
  GAME_PIECES,
  PIECES,
  TEST_KINDS,
  boxPart,
  layout,
  piecesWith,
  withArea,
  withObject,
} from '../helpers/tactical-combat.ts';

/** The characters by which the Combat maps of these tests name the Fixture kinds of Edge piece. */
const EDGE_PIECES: readonly CombatMapEdgePiece[] = [
  { letter: 'W', kind: 'wall', variant: null },
  { letter: 'N', kind: 'wall_with_window', variant: null },
  { letter: 'D', kind: 'door', variant: null },
  { letter: 'O', kind: 'doorway', variant: null },
  { letter: 'H', kind: 'half_wall', variant: null },
];

const letterOf = (kind: string): string => EDGE_PIECES.find((piece) => piece.kind === kind)!.letter;

/** A Combat map under construction: its texts as lists of characters, so that a test sets one at a time. */
interface Draft {
  readonly width: number;
  readonly height: number;
  readonly north: string[][];
  readonly west: string[][];
  readonly areas: string[][];
  readonly objects: CombatMapObject[];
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
    areas: rows(height, width),
    objects: [],
  };
}

function mapOf(draft: Draft): CombatMap {
  return {
    format: COMBAT_MAP_FORMAT,
    id: 'test_map',
    name: 'Test map',
    width: draft.width,
    height: draft.height,
    edgePieces: EDGE_PIECES,
    northEdges: draft.north.map((row) => row.join('')),
    westEdges: draft.west.map((row) => row.join('')),
    startingAreas: draft.areas.map((row) => row.join('')),
    objects: draft.objects,
    groundMaterials: [],
    ground: rows(draft.height, draft.width).map((row) => row.join('')),
    roofs: [],
  };
}

/** Makes the first `count` Tiles of a column the Starting area of a side. */
function startInColumn(draft: Draft, side: Side, x: number, count: number): void {
  for (let y = 0; y < count; y += 1) {
    draft.areas[y]![x] = STARTING_AREA_LETTERS[side];
  }
}

/** A blank Combat map with a Starting area of the fewest Tiles for each side, in its first and its last column. */
function withStartingAreas(width: number, height: number): Draft {
  const draft = blank(width, height);
  startInColumn(draft, 'agents', 0, STARTING_AREA_MIN_TILES);
  startInColumn(draft, 'enemies', width - 1, STARTING_AREA_MIN_TILES);
  return draft;
}

/** A Tile object of a kind whose north-west Tile is given, not turned unless `turns` says so. */
const objectAt = (x: number, y: number, kind = 'sandbags', turns: 0 | 1 | 2 | 3 = 0): CombatMapObject => ({
  kind,
  x,
  y,
  turns,
  variant: null,
});

const sorted = (tiles: readonly TilePosition[]): string[] =>
  tiles.map((tile) => `${tile.x},${tile.y}`).sort();

/** A kind of Tile object that a test makes: a block 10 Voxels high over a number of Tiles. */
const blockKind = (id: string, size: readonly [number, number]): PieceKind => ({
  id,
  name: id,
  standsOn: 'tiles',
  size,
  movement: null,
  sight: 'open',
  shelters: true,
  opensAs: null,
  parts: [boxPart([0, 0, 0], [size[0] * TILE_VOXELS, 10, size[1] * TILE_VOXELS], 'test_stone')],
  variants: [],
});

/** The Fixture kinds with a van of 5 by 2 Tiles and a barrier of 1 by 8. */
const WITH_LONG_KINDS = piecesWith([blockKind('van', [5, 2]), blockKind('barrier', [1, 8])]);

describe('TCOMBAT: Tiles and Edges', () => {
  it('has a Tile 1 metre on a side', () => {
    expect(TILE_SIZE_METRES).toBe(1);
  });

  it('shares the Edge between two neighbouring Tiles', () => {
    const draft = blank(3, 2);
    // The north Edge of the Tile in column 2 of row 2, and the west Edge of the Tile in column 3 of row 1.
    draft.north[1]![1] = letterOf('wall');
    draft.west[0]![2] = letterOf('door');
    const map = mapOf(draft);
    expect(edgePieceAt(layout(map), { x: 1, y: 1 }, 'north')?.kind).toBe(PIECES.kind('wall'));
    expect(edgePieceAt(layout(map), { x: 1, y: 0 }, 'south')?.kind).toBe(PIECES.kind('wall'));
    expect(edgePieceAt(layout(map), { x: 2, y: 0 }, 'west')?.kind).toBe(PIECES.kind('door'));
    expect(edgePieceAt(layout(map), { x: 1, y: 0 }, 'east')?.kind).toBe(PIECES.kind('door'));
    expect(edgePieceAt(layout(map), { x: 0, y: 0 }, 'east')).toBeNull();
  });

  it('holds an Edge piece on the rim of the Combat map', () => {
    const draft = blank(3, 2);
    draft.north[2]![0] = letterOf('half_wall');
    draft.west[1]![3] = letterOf('wall_with_window');
    const map = mapOf(draft);
    expect(edgePieceAt(layout(map), { x: 0, y: 1 }, 'south')?.kind.id).toBe('half_wall');
    expect(edgePieceAt(layout(map), { x: 2, y: 1 }, 'east')?.kind.id).toBe('wall_with_window');
    expect(neighbourTile(map, { x: 0, y: 1 }, 'south')).toBeNull();
    expect(neighbourTile(map, { x: 2, y: 1 }, 'east')).toBeNull();
    expect(neighbourTile(map, { x: 0, y: 0 }, 'south')).toEqual({ x: 0, y: 1 });
  });

  it('reads the Tile object and the Starting area of a Tile', () => {
    const draft = blank(3, 1);
    draft.areas[0] = [STARTING_AREA_LETTERS.agents, EMPTY_LETTER, STARTING_AREA_LETTERS.enemies];
    draft.objects.push(objectAt(1, 0));
    const map = mapOf(draft);
    expect(startingAreaAt(layout(map), { x: 0, y: 0 })).toBe('agents');
    expect(tileObjectAt(layout(map), { x: 0, y: 0 })).toBeNull();
    expect(tileObjectAt(layout(map), { x: 1, y: 0 })?.kind).toBe(PIECES.kind('sandbags'));
    expect(startingAreaAt(layout(map), { x: 1, y: 0 })).toBeNull();
    expect(startingAreaAt(layout(map), { x: 2, y: 0 })).toBe('enemies');
    expect(sorted(startingAreaTiles(layout(map), 'enemies'))).toEqual(['2,0']);
  });

  it('a Tile holds at most one Tile object: the one that fills it, which may fill a rectangle of several', () => {
    // A van of 5 by 2 Tiles whose north-west Tile lies in column 1 of row 2.
    const lying = { ...mapOf(blank(8, 8)), objects: [objectAt(1, 2, 'van')] };
    const stands = layoutOf(lying, WITH_LONG_KINDS);
    const van = tileObjectAt(stands, { x: 1, y: 2 });
    expect(van).toMatchObject({ x: 1, y: 2, turns: 0, width: 5, depth: 2 });
    const filled = sorted(tilesFilled(WITH_LONG_KINDS.kind('van')!, { x: 1, y: 2 }, 0));
    expect(filled).toHaveLength(10);
    for (let y = 0; y < lying.height; y += 1) {
      for (let x = 0; x < lying.width; x += 1) {
        // Each Tile of the rectangle holds that one Tile object, and no other Tile holds any.
        expect(tileObjectAt(stands, { x, y })).toBe(filled.includes(`${x},${y}`) ? van : null);
      }
    }
    // The worked example: turned by one quarter turn, a kind of 5 by 2 Tiles fills 2 by 5.
    const turned = layoutOf({ ...lying, objects: [objectAt(1, 2, 'van', 1)] }, WITH_LONG_KINDS);
    expect(tileObjectAt(turned, { x: 1, y: 2 })).toMatchObject({ turns: 1, width: 2, depth: 5 });
    expect(tileObjectAt(turned, { x: 2, y: 6 })).toBe(tileObjectAt(turned, { x: 1, y: 2 }));
    expect(tileObjectAt(turned, { x: 3, y: 2 })).toBeNull();
    expect(tileObjectAt(turned, { x: 1, y: 7 })).toBeNull();
    // Two quarter turns bring it back onto the Tiles it filled, and three onto those of one.
    for (const [turns, width, depth] of [
      [2, 5, 2],
      [3, 2, 5],
    ] as const) {
      const again = layoutOf({ ...lying, objects: [objectAt(1, 2, 'van', turns)] }, WITH_LONG_KINDS);
      expect(tileObjectAt(again, { x: 1, y: 2 })).toMatchObject({ width, depth });
    }
  });
});

describe('TCOMBAT: Valid Combat maps', () => {
  const problemsOf = (map: CombatMap) => combatMapProblems(map, PIECES);

  it('finds no problem in a Combat map with room to stand and one ground', () => {
    expect(problemsOf(mapOf(withStartingAreas(4, STARTING_AREA_MIN_TILES)))).toEqual([]);
  });

  it('Room to stand: rejects a Starting area with fewer Tiles than the fewest', () => {
    const draft = blank(4, STARTING_AREA_MIN_TILES);
    startInColumn(draft, 'agents', 0, STARTING_AREA_MIN_TILES);
    startInColumn(draft, 'enemies', 3, STARTING_AREA_MIN_TILES - 1);
    const problems = problemsOf(mapOf(draft));
    expect(problems.map((problem) => problem.kind)).toEqual(['roomToStand']);
    expect(problems[0]!.tiles).toHaveLength(STARTING_AREA_MIN_TILES - 1);
    expect(problems[0]!.message).toContain("Enemies' side");
  });

  it('Room to stand: rejects a Combat map without a Starting area', () => {
    const problems = problemsOf(mapOf(blank(4, 4)));
    expect(problems.map((problem) => problem.kind)).toEqual(['roomToStand', 'roomToStand']);
  });

  it('One ground: rejects open Tiles that Edge pieces which block Movement cut off', () => {
    const edgeKinds = TEST_KINDS.filter((kind) => kind.standsOn === 'edge');
    expect(new Set(edgeKinds.map((kind) => kind.movement))).toEqual(new Set(['open', 'blocked']));
    for (const kind of edgeKinds) {
      const draft = withStartingAreas(4, STARTING_AREA_MIN_TILES);
      // The Tile in column 2 of row 1 is closed in on all four sides, three of them by Walls.
      draft.north[0]![1] = letterOf('wall');
      draft.west[0]![1] = letterOf('wall');
      draft.west[0]![2] = letterOf('wall');
      draft.north[1]![1] = letterOf(kind.id);
      const problems = problemsOf(mapOf(draft));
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
      draft.objects.push(objectAt(2, y));
    }
    const map = mapOf(draft);
    const problems = problemsOf(map);
    expect(problems.map((problem) => problem.kind)).toEqual(['oneGround']);
    // The two grounds are as large as each other, so either one is reported, and never a Tile of the Sandbags.
    expect(problems[0]!.tiles).toHaveLength(2 * draft.height);
    expect(problems[0]!.tiles.some((tile) => tile.x === 2)).toBe(false);
    expect(
      sorted(tilesReachedFrom(layout(map), { x: 0, y: 0 })).every((tile) => Number(tile.split(',')[0]) < 2),
    ).toBe(true);

    // One gap in the column joins the two grounds again.
    const gapped = { ...map, objects: map.objects.filter((object) => object.y !== 3) };
    expect(problemsOf(gapped)).toEqual([]);
  });

  it('One ground: a Tile object of several Tiles closes every Tile it fills', () => {
    const draft = withStartingAreas(5, STARTING_AREA_MIN_TILES);
    // One barrier of 1 by 8 Tiles down the whole middle column.
    const map = { ...mapOf(draft), objects: [objectAt(2, 0, 'barrier')] };
    const problems = combatMapProblems(map, WITH_LONG_KINDS);
    expect(problems.map((problem) => problem.kind)).toEqual(['oneGround']);
    expect(problems[0]!.tiles).toHaveLength(2 * draft.height);
    // A row lower it no longer lies on the Combat map with every Tile it fills, and neither does it turned.
    for (const object of [objectAt(2, 1, 'barrier'), objectAt(0, 0, 'barrier', 1)]) {
      const kinds = combatMapProblems({ ...map, objects: [object] }, WITH_LONG_KINDS).map(
        (problem) => problem.kind,
      );
      expect(kinds).toEqual(['shape']);
    }
  });

  it('reaches every open Tile of a Combat map without Pieces from any of them', () => {
    const map = mapOf(blank(3, 2));
    expect(tilesReachedFrom(layout(map), { x: 2, y: 1 })).toHaveLength(map.width * map.height);
  });
});

describe('TCOMBAT: CombatMap', () => {
  const shapeProblemsOf = (map: CombatMap) => combatMapShapeProblems(map, PIECES);

  it('rejects a size outside 1 to the largest size', () => {
    for (const size of [0, COMBAT_MAP_MAX_SIZE + 1, 2.5]) {
      const map = { ...mapOf(blank(2, 2)), width: size };
      expect(shapeProblemsOf(map).map((problem) => problem.kind)).toEqual(['shape']);
    }
    const largest = mapOf(blank(COMBAT_MAP_MAX_SIZE, COMBAT_MAP_MAX_SIZE));
    expect(shapeProblemsOf(largest)).toEqual([]);
    expect(shapeProblemsOf(mapOf(blank(1, 1)))).toEqual([]);
  });

  it('rejects a list with the wrong number of texts, a text of the wrong length, and an empty name', () => {
    const map = mapOf(blank(3, 2));
    const shapeOf = (changed: Partial<CombatMap>) => shapeProblemsOf({ ...map, ...changed });
    expect(shapeOf({})).toEqual([]);
    expect(shapeOf({ name: '' })).toHaveLength(1);
    // `north_edges` has `height` + 1 texts of `width` characters.
    expect(shapeOf({ northEdges: map.northEdges.slice(1) })).toHaveLength(1);
    expect(shapeOf({ northEdges: map.westEdges.slice(0, 2).concat('...') })).toHaveLength(2);
    // `west_edges` has `height` texts of `width` + 1 characters.
    expect(shapeOf({ westEdges: map.northEdges.slice(1) })).toHaveLength(2);
    expect(shapeOf({ westEdges: [...map.westEdges, '....'] })).toHaveLength(1);
    // `starting_areas` has `height` texts of `width` characters.
    expect(shapeOf({ startingAreas: ['...', '....'] })).toHaveLength(1);
  });

  it('rejects a character that stands for nothing where it is written', () => {
    const map = mapOf(blank(3, 2));
    const wall = letterOf('wall');
    const area = STARTING_AREA_LETTERS.agents;
    const shapeOf = (changed: Partial<CombatMap>) => shapeProblemsOf({ ...map, ...changed });
    // A character of `edge_pieces` stands for nothing on a Tile, and a Starting area for nothing on an Edge.
    expect(shapeOf({ startingAreas: [`${area}..`, '...'] })).toEqual([]);
    expect(shapeOf({ startingAreas: [`${wall}..`, '...'] })).toHaveLength(1);
    expect(shapeOf({ northEdges: [`${wall}..`, '...', '...'] })).toEqual([]);
    expect(shapeOf({ northEdges: [`${area}..`, '...', '...'] })).toHaveLength(1);
    expect(shapeOf({ westEdges: [`${area}...`, '....'] })).toHaveLength(1);
    expect(shapeOf({ startingAreas: ['x..', '...'] })).toHaveLength(1);
    // A character that `edge_pieces` does not give stands for nothing on an Edge.
    expect(shapeOf({ edgePieces: [], northEdges: [`${wall}..`, '...', '...'] })).toHaveLength(1);
  });

  it('edge_pieces: each character is a letter or a digit that stands for one kind of Edge piece, with a variant of that kind', () => {
    const map = mapOf(blank(3, 2));
    const withPieces = (edgePieces: readonly CombatMapEdgePiece[]) => shapeProblemsOf({ ...map, edgePieces });
    expect(withPieces([{ letter: '7', kind: 'wall', variant: null }])).toEqual([]);
    expect(withPieces([{ letter: 'w', kind: 'wall', variant: 'plaster' }])).toEqual([]);
    for (const letter of ['#', '.', 'WW', '']) {
      expect(withPieces([{ letter, kind: 'wall', variant: null }])).toHaveLength(1);
    }
    // No character stands for two.
    expect(
      withPieces([
        { letter: 'W', kind: 'wall', variant: null },
        { letter: 'W', kind: 'door', variant: null },
      ]),
    ).toHaveLength(1);
    // The kind is a kind of Edge piece of the Game build, and the variant one of that kind.
    expect(withPieces([{ letter: 'S', kind: 'sandbags', variant: null }])).toHaveLength(1);
    expect(withPieces([{ letter: 'X', kind: 'no_such_kind', variant: null }])).toHaveLength(1);
    expect(withPieces([{ letter: 'W', kind: 'wall', variant: 'no_such_variant' }])).toHaveLength(1);
  });

  it('draws the worked example: one room with a Door, a Half-wall, and Sandbags in its south-east corner', () => {
    const map: CombatMap = {
      ...mapOf(blank(3, 2)),
      edgePieces: [
        { letter: 'W', kind: 'wall', variant: null },
        { letter: 'D', kind: 'door', variant: null },
        { letter: 'H', kind: 'half_wall', variant: null },
      ],
      northEdges: ['WDW', '...', 'WWW'],
      westEdges: ['W..W', 'W..H'],
      objects: [objectAt(2, 1)],
    };
    expect(shapeProblemsOf(map)).toEqual([]);
    const stands = layout(map);
    const side = (x: number, y: number, direction: 'north' | 'east' | 'south' | 'west') =>
      edgePieceAt(stands, { x, y }, direction)?.kind.id ?? null;
    // A Door in the middle of its north side.
    expect([0, 1, 2].map((x) => side(x, 0, 'north'))).toEqual(['wall', 'door', 'wall']);
    expect([0, 1, 2].map((x) => side(x, 1, 'south'))).toEqual(['wall', 'wall', 'wall']);
    expect([0, 1].map((y) => side(0, y, 'west'))).toEqual(['wall', 'wall']);
    // A Half-wall as the east side of its southern row.
    expect([0, 1].map((y) => side(2, y, 'east'))).toEqual(['wall', 'half_wall']);
    // Nothing between its Tiles.
    expect([0, 1, 2].map((x) => side(x, 0, 'south'))).toEqual([null, null, null]);
    expect(side(0, 0, 'east')).toBeNull();
    // Sandbags in its south-east corner.
    expect(tileObjectAt(stands, { x: 2, y: 1 })?.kind.id).toBe('sandbags');
    expect(stands.objects).toHaveLength(1);
  });

  it('objects: every Tile object is of a kind of Tile object, lies on the Combat map with every Tile it fills, and no two fill the same Tile', () => {
    const map = mapOf(blank(8, 8));
    const withObjects = (...objects: CombatMapObject[]) =>
      combatMapShapeProblems({ ...map, objects }, WITH_LONG_KINDS);
    expect(withObjects(objectAt(0, 0), objectAt(1, 0), objectAt(3, 6, 'van'))).toEqual([]);
    // Its kind.
    expect(withObjects(objectAt(0, 0, 'wall'))).toHaveLength(1);
    expect(withObjects(objectAt(0, 0, 'no_such_kind'))).toHaveLength(1);
    expect(withObjects({ ...objectAt(0, 0), variant: 'no_such_variant' })).toHaveLength(1);
    // On the Combat map with every Tile it fills: a van of 5 by 2 Tiles.
    expect(withObjects(objectAt(3, 6, 'van'))).toEqual([]);
    expect(withObjects(objectAt(4, 6, 'van'))).toHaveLength(1);
    expect(withObjects(objectAt(3, 7, 'van'))).toHaveLength(1);
    expect(withObjects(objectAt(-1, 0))).toHaveLength(1);
    // Turned by a quarter turn it fills 2 by 5.
    expect(withObjects(objectAt(6, 3, 'van', 1))).toEqual([]);
    expect(withObjects(objectAt(7, 3, 'van', 1))).toHaveLength(1);
    expect(withObjects(objectAt(6, 4, 'van', 1))).toHaveLength(1);
    // No two fill the same Tile.
    const shared = withObjects(objectAt(2, 2), objectAt(2, 2));
    expect(shared).toHaveLength(1);
    expect(shared[0]!.tiles).toEqual([{ x: 2, y: 2 }]);
    expect(withObjects(objectAt(0, 0, 'van'), objectAt(4, 1))).toHaveLength(1);
    expect(withObjects(objectAt(0, 0, 'van'), objectAt(5, 1))).toEqual([]);
    // A place that is no whole number, and turns that are none of 0 to 3.
    expect(withObjects({ ...objectAt(0, 0), x: 0.5 })).toHaveLength(1);
    expect(withObjects({ ...objectAt(0, 0), turns: 4 as 0 })).toHaveLength(1);
    // Starting areas: a Tile that holds a Tile object belongs to neither.
    const area = [`${STARTING_AREA_LETTERS.agents}.......`, ...map.startingAreas.slice(1)];
    expect(
      combatMapShapeProblems({ ...map, startingAreas: area, objects: [objectAt(0, 0)] }, PIECES),
    ).toHaveLength(1);
  });

  it('reports only the shape of a Combat map that cannot be read Tile by Tile', () => {
    const map = { ...mapOf(blank(3, 2)), startingAreas: ['...'] };
    expect(combatMapProblems(map, PIECES).map((problem) => problem.kind)).toEqual(['shape']);
  });

  it('every CombatMap of the Game build is a valid Combat map', () => {
    const maps = builtInCombatMaps(gdrs, GAME_PIECES);
    expect(maps.length).toBeGreaterThan(0);
    for (const map of maps) {
      expect(map.format).toBe(COMBAT_MAP_FORMAT);
      expect(combatMapProblems(map, GAME_PIECES)).toEqual([]);
    }
  });

  /** The CombatMaps of a Game build whose first CombatMap is changed as its raw GDR is. */
  const mapsWith = (change: (gdr: Record<string, unknown>) => void) => () => {
    const files = structuredClone(RAW_GDR_FILES) as { path: string; gdrs: Record<string, unknown>[] }[];
    change(files.flatMap((file) => file.gdrs).find((gdr) => gdr['type'] === 'CombatMap')!);
    const built = buildGdrCatalog(files);
    return builtInCombatMaps(built, pieceCatalogOfGdrs(built));
  };
  /** The properties of a Tile object, as a GDR file holds a mapping. */
  const rawObject = (kind: string, x: number, y: number) => ({
    $entries: [
      ['kind', kind],
      ['x', x],
      ['y', y],
    ],
  });

  it('a CombatMap that is not a valid Combat map is a defect of the Game build', () => {
    expect(mapsWith(() => {})).not.toThrow();
    // No Starting area is left on it.
    expect(
      mapsWith((gdr) => {
        const width = gdr['width'] as number;
        gdr['starting_areas'] = (gdr['starting_areas'] as string[]).map(() => EMPTY_LETTER.repeat(width));
      }),
    ).toThrow(EngineDefect);
  });

  it('a CombatMap whose Tile objects or Edge pieces are not what a CombatMap holds is a defect of the Game build', () => {
    const tileObject = gdrs.pieceKinds.find((kind) => kind.standsOn === 'tiles')!;
    const edgePiece = gdrs.pieceKinds.find((kind) => kind.standsOn === 'edge')!;
    // Two Tile objects that fill the same Tile.
    expect(
      mapsWith((gdr) => {
        gdr['objects'] = [rawObject(tileObject.id, 10, 10), rawObject(tileObject.id, 10, 10)];
      }),
    ).toThrow(EngineDefect);
    // A Tile object that does not lie on the Combat map, and one of a kind of Edge piece.
    expect(
      mapsWith((gdr) => {
        gdr['objects'] = [rawObject(tileObject.id, gdr['width'] as number, 0)];
      }),
    ).toThrow(EngineDefect);
    expect(
      mapsWith((gdr) => {
        gdr['objects'] = [rawObject(edgePiece.id, 10, 10)];
      }),
    ).toThrow(EngineDefect);
    // A character of `edge_pieces` that names a kind of Tile object.
    expect(
      mapsWith((gdr) => {
        gdr['edge_pieces'] = { $entries: [['W', { $entries: [['kind', tileObject.id]] }]] };
      }),
    ).toThrow(EngineDefect);
    // Turns are 1, 2, or 3, and a Tile object that is not turned has none.
    expect(
      mapsWith((gdr) => {
        gdr['objects'] = [{ $entries: [...rawObject(tileObject.id, 10, 10).$entries, ['turns', 4]] }];
      }),
    ).toThrow();
  });

  it('ground_materials, ground, and roofs: each names a PieceMaterial that covers it, the ground has a character for each Tile, and every roof lies on the Combat map, no two over the same Tile', () => {
    const material = (id: string, covers: PieceCover): PieceMaterial => ({
      id,
      name: id,
      covers,
      stopsShots: false,
      color: '#808080',
      pattern: 'plain',
      breaksAs: 'masonry',
    });
    const kinds = piecesWith([], [material('test_grass', 'ground'), material('test_roofing', 'roof')]);
    const map = mapOf(blank(4, 3));
    const shapeOf = (changed: Partial<CombatMap>) => combatMapShapeProblems({ ...map, ...changed }, kinds);
    const grass = [{ letter: 'g', material: 'test_grass' }];
    // Bare ground and no roof, and a ground of which some Tiles are covered.
    expect(shapeOf({})).toEqual([]);
    expect(shapeOf({ groundMaterials: grass, ground: ['gg..', '....', '...g'] })).toEqual([]);
    // `ground` has `height` texts of `width` characters, each `.` or a character of `ground_materials`.
    expect(shapeOf({ groundMaterials: grass, ground: ['gg..', '....'] })).toHaveLength(1);
    expect(shapeOf({ groundMaterials: grass, ground: ['gg.', '....', '....'] })).toHaveLength(1);
    expect(shapeOf({ ground: ['g...', '....', '....'] })).toHaveLength(1);
    // A character is a letter or a digit, and stands for one PieceMaterial, which covers `ground`.
    expect(shapeOf({ groundMaterials: [{ letter: '7', material: 'test_grass' }] })).toEqual([]);
    expect(shapeOf({ groundMaterials: [{ letter: '#', material: 'test_grass' }] })).toHaveLength(1);
    expect(shapeOf({ groundMaterials: [...grass, ...grass] })).toHaveLength(1);
    for (const id of ['test_stone', 'test_roofing', 'no_such_material']) {
      expect(shapeOf({ groundMaterials: [{ letter: 'g', material: id }] })).toHaveLength(1);
    }
    // A roof is `flat` or `gable`, of a PieceMaterial that covers `roof`.
    const roof = (x: number, y: number, width: number, depth: number): CombatMapRoof => ({
      shape: 'flat',
      x,
      y,
      width,
      depth,
      material: 'test_roofing',
    });
    const withRoofs = (...roofs: CombatMapRoof[]) => shapeOf({ roofs });
    expect(withRoofs(roof(0, 0, 2, 3), { ...roof(2, 1, 2, 2), shape: 'gable' })).toEqual([]);
    expect(withRoofs({ ...roof(0, 0, 2, 2), shape: 'dome' as 'flat' })).toHaveLength(1);
    for (const id of ['test_stone', 'test_grass', 'no_such_material']) {
      expect(withRoofs({ ...roof(0, 0, 2, 2), material: id })).toHaveLength(1);
    }
    // It lies on the Combat map with every Tile it covers, and covers at least one.
    expect(withRoofs(roof(0, 0, 4, 3))).toEqual([]);
    expect(withRoofs(roof(1, 0, 4, 3))).toHaveLength(1);
    expect(withRoofs(roof(0, 1, 4, 3))).toHaveLength(1);
    expect(withRoofs(roof(-1, 0, 2, 2))).toHaveLength(1);
    expect(withRoofs(roof(0, 0, 0, 2))).toHaveLength(1);
    expect(withRoofs(roof(0, 0, 1.5, 2))).toHaveLength(1);
    // No two cover the same Tile.
    const shared = withRoofs(roof(0, 0, 2, 2), roof(1, 1, 2, 2));
    expect(shared).toHaveLength(1);
    expect(shared[0]!.tiles).toEqual([{ x: 1, y: 1 }]);
    expect(withRoofs(roof(0, 0, 2, 2), roof(2, 0, 2, 2))).toEqual([]);
  });

  it('a CombatMap of the Game build: without ground every Tile is bare, and a ground or a roof of a PieceMaterial that does not cover it is a defect', () => {
    const bare = mapsWith((gdr) => {
      delete gdr['ground_materials'];
      delete gdr['ground'];
      delete gdr['roofs'];
    })()[0]!;
    expect(bare.ground).toEqual(emptyCombatMap(bare.id, bare.name, bare.width, bare.height).ground);
    expect([bare.groundMaterials, bare.roofs]).toEqual([[], []]);
    const brick = gdrs.pieceMaterials.find((material) => material.covers === 'piece')!.id;
    const roofing = gdrs.pieceMaterials.find((material) => material.covers === 'roof')!.id;
    const rawRoof = (material: string, shape = 'flat') => ({
      $entries: Object.entries({ shape, x: 0, y: 0, width: 2, depth: 2, material }),
    });
    expect(
      mapsWith((gdr) => {
        gdr['roofs'] = [rawRoof(roofing, 'gable')];
      }),
    ).not.toThrow();
    expect(
      mapsWith((gdr) => {
        gdr['roofs'] = [rawRoof(brick)];
      }),
    ).toThrow(EngineDefect);
    expect(
      mapsWith((gdr) => {
        gdr['roofs'] = [rawRoof(roofing, 'dome')];
      }),
    ).toThrow();
    expect(
      mapsWith((gdr) => {
        gdr['ground_materials'] = { $entries: [['g', roofing]] };
        delete gdr['ground'];
      }),
    ).toThrow(EngineDefect);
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

  it('a Combat map that holds nothing has the properties of a CombatMap, and no Piece', () => {
    expect(combatMapShapeProblems(map, PIECES)).toEqual([]);
    expect(map.northEdges).toEqual(['...', '...', '...']);
    expect(map.westEdges).toEqual(['....', '....']);
    expect(map.startingAreas).toEqual(['...', '...']);
    expect(map.edgePieces).toEqual([]);
    expect(map.objects).toEqual([]);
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
    const wall = { kind: 'wall', variant: null };
    const walled = withEdgePiece(map, edge, wall);
    expect(edgePieceOn(layout(walled), edge)?.kind.id).toBe('wall');
    // Both Tiles of the Edge read it.
    expect(edgePieceAt(layout(walled), { x: 1, y: 0 }, 'south')?.kind.id).toBe('wall');
    expect(edgePieceAt(layout(walled), { x: 1, y: 1 }, 'north')?.kind.id).toBe('wall');
    const door = withEdgePiece(walled, edge, { kind: 'door', variant: null });
    expect(edgePieceOn(layout(door), edge)?.kind.id).toBe('door');
    const cleared = withEdgePiece(door, edge, null);
    expect(edgePieceOn(layout(cleared), edge)).toBeNull();
    expect(cleared.northEdges).toEqual(map.northEdges);
    // The Combat map it was made from is as it was.
    expect(edgePieceOn(layout(map), edge)).toBeNull();
    // An Edge the Combat map does not have changes nothing.
    expect(withEdgePiece(map, { line: 'north', x: 3, y: 0 }, wall)).toBe(map);
    // A kind of Tile object stands on no Edge: the character that names it stands for no Edge piece.
    const sandbags = withEdgePiece(map, edge, { kind: 'sandbags', variant: null });
    expect(edgePieceOn(layout(sandbags), edge)).toBeNull();
    expect(combatMapShapeProblems(sandbags, PIECES)).toHaveLength(1);
  });

  it('edge_pieces: an Edge piece gets the character of its kind and its variant, and a new one where none stands for them', () => {
    const edge = edgeOf({ x: 1, y: 0 }, 'south');
    const other = edgeOf({ x: 0, y: 0 }, 'east');
    const wall = { kind: 'wall', variant: null };
    const walled = withEdgePiece(map, edge, wall);
    expect(walled.edgePieces).toHaveLength(1);
    const letter = walled.edgePieces[0]!.letter;
    expect(letter).toMatch(/^[A-Za-z0-9]$/);
    expect(walled.edgePieces[0]).toEqual({ letter, ...wall });
    expect(walled.northEdges[1]).toBe(`.${letter}.`);
    // A second Wall is drawn with the same character.
    const twice = withEdgePiece(walled, other, wall);
    expect(twice.edgePieces).toEqual(walled.edgePieces);
    expect(twice.westEdges[0]).toBe(`.${letter}..`);
    // Another variant of the kind, and another kind, each get a character of their own.
    const plastered = withEdgePiece(twice, other, { kind: 'wall', variant: 'plaster' });
    const doored = withEdgePiece(plastered, edgeOf({ x: 2, y: 1 }, 'east'), { kind: 'door', variant: null });
    expect(doored.edgePieces.map((piece) => `${piece.kind}/${piece.variant}`)).toEqual([
      'wall/null',
      'wall/plaster',
      'door/null',
    ]);
    expect(new Set(doored.edgePieces.map((piece) => piece.letter)).size).toBe(3);
    expect(edgePieceOn(layout(doored), other)).toMatchObject({ variant: 'plaster', open: false });
    expect(edgePieceOn(layout(doored), other)?.kind.id).toBe('wall');
    expect(edgePieceOn(layout(doored), edge)).toMatchObject({ variant: null });
    expect(combatMapShapeProblems(doored, PIECES)).toEqual([]);
    // The character that other Combat maps give the kind is taken where it is free.
    const preferred = withEdgePiece(map, edge, wall, EDGE_PIECES);
    expect(preferred.edgePieces).toEqual([{ letter: letterOf('wall'), ...wall }]);
    const taken = withEdgePiece(
      { ...map, edgePieces: [{ letter: letterOf('wall'), kind: 'door', variant: null }] },
      edge,
      wall,
      EDGE_PIECES,
    );
    expect(taken.edgePieces).toHaveLength(2);
    expect(taken.edgePieces[1]!.letter).not.toBe(letterOf('wall'));
  });

  it('a Tile holds a Tile object or belongs to a Starting area, never both', () => {
    const at = { x: 2, y: 1 };
    const sandbags = withObject(map, at);
    expect(tileObjectAt(layout(sandbags), at)?.kind.id).toBe('sandbags');
    const area = withArea(sandbags, at, 'enemies');
    expect(tileObjectAt(layout(area), at)).toBeNull();
    expect(area.objects).toEqual([]);
    expect(startingAreaAt(layout(area), at)).toBe('enemies');
    const again = withObject(area, at);
    expect(startingAreaAt(layout(again), at)).toBeNull();
    expect(again.startingAreas).toEqual(map.startingAreas);
    expect(withEmptyTile(area, PIECES, at)).toEqual(map);
    expect(withEmptyTile(sandbags, PIECES, at)).toEqual(map);
    expect(withObject(map, { x: 3, y: 0 })).toBe(map);
    expect(() => withTileObject(map, PIECES, at, { kind: 'wall' })).toThrow(EngineDefect);
  });

  it('a Tile object of several Tiles takes the place of what its Tiles held, and goes as a whole', () => {
    const wide = emptyCombatMap('test_map', 'Test map', 8, 8);
    let held = withObject(wide, { x: 2, y: 3 });
    held = withArea(held, { x: 4, y: 4 }, 'agents');
    held = withArea(held, { x: 7, y: 7 }, 'agents');
    // A van of 5 by 2 Tiles over the Sandbags and over one Tile of the Starting area.
    const parked = withTileObject(held, WITH_LONG_KINDS, { x: 1, y: 3 }, { kind: 'van' });
    expect(parked.objects).toEqual([objectAt(1, 3, 'van')]);
    expect(parked.startingAreas[4]).toBe('........');
    expect(parked.startingAreas[7]).toBe(`.......${STARTING_AREA_LETTERS.agents}`);
    expect(combatMapShapeProblems(parked, WITH_LONG_KINDS)).toEqual([]);
    // Sandbags on one of its Tiles take the place of the whole van, and so does a Starting area there.
    const sandbags = withTileObject(parked, WITH_LONG_KINDS, { x: 5, y: 4 }, { kind: 'sandbags' });
    expect(sandbags.objects).toEqual([objectAt(5, 4)]);
    const area = withArea(parked, { x: 3, y: 3 }, 'enemies');
    expect(layoutOf(area, WITH_LONG_KINDS).objects).toEqual(layoutOf(parked, WITH_LONG_KINDS).objects);
    // An empty Tile of it: the whole of it goes.
    expect(withEmptyTile(parked, WITH_LONG_KINDS, { x: 5, y: 4 }).objects).toEqual([]);
    expect(withEmptyTile(parked, WITH_LONG_KINDS, { x: 6, y: 4 })).toBe(parked);
    // Turned, it fills 2 by 5, and one that would not lie on the Combat map with every Tile changes nothing.
    const turned = withTileObject(wide, WITH_LONG_KINDS, { x: 6, y: 3 }, { kind: 'van', turns: 1 });
    expect(turned.objects).toEqual([objectAt(6, 3, 'van', 1)]);
    expect(withTileObject(wide, WITH_LONG_KINDS, { x: 6, y: 4 }, { kind: 'van', turns: 1 })).toBe(wide);
    expect(withTileObject(wide, WITH_LONG_KINDS, { x: 4, y: 3 }, { kind: 'van' })).toBe(wide);
  });

  it('at another size it still has the properties of a CombatMap', () => {
    for (const [width, height] of [
      [1, 1],
      [3, 5],
      [7, 2],
      [COMBAT_MAP_MAX_SIZE, COMBAT_MAP_MAX_SIZE],
    ] as const) {
      const resized = resizedCombatMap(map, PIECES, width, height);
      expect([resized.width, resized.height]).toEqual([width, height]);
      expect(combatMapShapeProblems(resized, PIECES)).toEqual([]);
    }
    expect(resizedCombatMap(map, PIECES, COMBAT_MAP_MAX_SIZE + 1, 2)).toBe(map);
    // A Tile object that no longer lies on it with every Tile it fills is dropped.
    const wide = withTileObject(
      emptyCombatMap('test_map', 'Test map', 8, 8),
      WITH_LONG_KINDS,
      { x: 1, y: 3 },
      { kind: 'van' },
    );
    expect(resizedCombatMap(wide, WITH_LONG_KINDS, 6, 5).objects).toHaveLength(1);
    const narrow = resizedCombatMap(wide, WITH_LONG_KINDS, 5, 8);
    expect(narrow.objects).toEqual([]);
    expect(combatMapShapeProblems(narrow, WITH_LONG_KINDS)).toEqual([]);
  });

  it('reads a Combat map from a stored value only when it has the properties of a CombatMap', () => {
    const drawn = withObject(
      withEdgePiece(map, edgeOf({ x: 1, y: 0 }, 'south'), { kind: 'wall', variant: null }),
      {
        x: 2,
        y: 1,
      },
    );
    expect(combatMapOfValue(JSON.parse(JSON.stringify(drawn)))).toEqual(drawn);
    expect(combatMapOfValue({ ...drawn, format: COMBAT_MAP_FORMAT + 1 })).toBeNull();
    expect(combatMapOfValue({ ...drawn, startingAreas: ['...'] })).toBeNull();
    expect(combatMapOfValue({ ...drawn, width: '3' })).toBeNull();
    expect(combatMapOfValue({ ...drawn, id: '' })).toBeNull();
    expect(combatMapOfValue({ ...drawn, edgePieces: undefined })).toBeNull();
    expect(
      combatMapOfValue({ ...drawn, edgePieces: [{ letter: '#', kind: 'wall', variant: null }] }),
    ).toBeNull();
    expect(combatMapOfValue({ ...drawn, objects: [{ kind: 'sandbags', x: 2, y: 1 }] })).toBeNull();
    expect(combatMapOfValue({ ...drawn, objects: [{ ...objectAt(2, 1), turns: 4 }] })).toBeNull();
    expect(combatMapOfValue(null)).toBeNull();
    expect(combatMapOfValue('a text')).toBeNull();
    // A list of them holds each identifier and each name once.
    const other = { ...drawn, id: 'other_map', name: 'Other map' };
    expect(combatMapsOfText(JSON.stringify([drawn, other]))).toEqual([drawn, other]);
    expect(combatMapsOfText(JSON.stringify([drawn, { ...other, id: drawn.id }]))).toBeNull();
    expect(combatMapsOfText(JSON.stringify([drawn, { ...other, name: drawn.name }]))).toBeNull();
    expect(combatMapsOfText(JSON.stringify(drawn))).toBeNull();
    expect(combatMapsOfText('[')).toBeNull();
  });

  it('a Combat map in the format before this one, with `tiles` and one Letter for each kind of Piece, is converted when it is read', () => {
    // The format of version 1: `tiles` drew Sandbags as `S` among the Starting areas, and an Edge held one of the
    // Letters `W`, `N`, `D`, `O`, and `H`.
    const earlier = {
      format: 1,
      id: 'old_map',
      name: 'Old map',
      width: 3,
      height: 2,
      northEdges: ['WDW', '.O.', 'NNH'],
      westEdges: ['W..W', 'W..H'],
      tiles: ['A.S', 'ES.'],
    };
    const read = combatMapsOfText(JSON.stringify([earlier]));
    expect(read).toHaveLength(1);
    const converted = read![0]!;
    expect(converted).toMatchObject({
      format: COMBAT_MAP_FORMAT,
      id: 'old_map',
      name: 'Old map',
      width: 3,
      height: 2,
      northEdges: earlier.northEdges,
      westEdges: earlier.westEdges,
      startingAreas: ['A..', 'E..'],
      objects: [objectAt(2, 0), objectAt(1, 1)],
    });
    expect(combatMapShapeProblems(converted, PIECES)).toEqual([]);
    // Each Letter stands for the kind it stood for.
    const stands = layout(converted);
    const side = (x: number, y: number, direction: 'north' | 'east' | 'south' | 'west') =>
      edgePieceAt(stands, { x, y }, direction)?.kind.id ?? null;
    expect([0, 1, 2].map((x) => side(x, 0, 'north'))).toEqual(['wall', 'door', 'wall']);
    expect(side(1, 1, 'north')).toBe('doorway');
    expect([0, 1, 2].map((x) => side(x, 1, 'south'))).toEqual([
      'wall_with_window',
      'wall_with_window',
      'half_wall',
    ]);
    expect([side(0, 0, 'west'), side(2, 0, 'east'), side(2, 1, 'east')]).toEqual([
      'wall',
      'wall',
      'half_wall',
    ]);
    expect(tileObjectAt(stands, { x: 2, y: 0 })?.kind.id).toBe('sandbags');
    expect(tileObjectAt(stands, { x: 1, y: 1 })?.kind.id).toBe('sandbags');
    expect(startingAreaAt(stands, { x: 0, y: 0 })).toBe('agents');
    expect(startingAreaAt(stands, { x: 0, y: 1 })).toBe('enemies');
    // Only the Letters that an Edge holds are named.
    const plain = combatMapsOfText(JSON.stringify([{ ...earlier, northEdges: ['...', '...', '...'] }]))![0]!;
    expect(plain.edgePieces.map((piece) => piece.letter).sort()).toEqual(['H', 'W']);
    // A list may hold both formats, and none of its Combat maps is lost.
    const current = emptyCombatMap('new_map', 'New map', 2, 2);
    expect(combatMapsOfText(JSON.stringify([earlier, current]))).toEqual([converted, current]);
    // One that is no Combat map of the earlier format either is none.
    expect(combatMapsOfText(JSON.stringify([{ ...earlier, tiles: undefined }]))).toBeNull();
    expect(combatMapsOfText(JSON.stringify([{ ...earlier, tiles: ['A.S'] }]))).toBeNull();
    expect(combatMapsOfText(JSON.stringify([{ ...earlier, format: 0 }]))).toBeNull();
  });

  it('Room to stand names the side whose Starting area is too small', () => {
    const sides = combatMapProblems(map, PIECES)
      .filter((problem) => problem.kind === 'roomToStand')
      .map((problem) => problem.side);
    expect(sides).toEqual(['agents', 'enemies']);
  });
});

describe('TCOMBAT: WeaponHandling and TacticalCombatParameters', () => {
  /** Builds the Game build with some properties of its first GDR of a Type set to other values. */
  const buildWith = (type: string, values: Record<string, unknown>) => () => {
    // Only the file that holds the GDR is copied: a build reads its files and changes none.
    const files = (RAW_GDR_FILES as readonly { path: string; gdrs: Record<string, unknown>[] }[]).map(
      (file) => (file.gdrs.some((item) => item['type'] === type) ? structuredClone(file) : file),
    );
    const gdr = files.flatMap((file) => file.gdrs).find((item) => item['type'] === type)!;
    for (const [property, value] of Object.entries(values)) {
      if (value === undefined) {
        delete gdr[property];
      } else {
        gdr[property] = value;
      }
    }
    return buildGdrCatalog(files);
  };
  const parametersWith = (values: Record<string, unknown>) => buildWith('TacticalCombatParameters', values);
  const handlingWith = (values: Record<string, unknown>) => buildWith('WeaponHandling', values);
  /** A number that is no whole number, as a GDR file holds it. */
  const decimal = (text: string) => ({ $decimal: text });

  /** The properties of a Step type, as a GDR file holds a nested mapping. */
  const stepTimes = (stepTime: number, diagonalStepTime: number, unsteadiness: unknown = 1) => ({
    $entries: [
      ['step_time', stepTime],
      ['diagonal_step_time', diagonalStepTime],
      ['unsteadiness', unsteadiness],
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
    parametersWith({
      cautious_step: stepTimes(60, 80),
      standard_step: stepTimes(stepTime, diagonalStepTime),
      sprint_step: stepTimes(20, 30),
    });
  /** The properties of a Shot type, as a GDR file holds a nested mapping. */
  const shotType = (aim: unknown, fires: unknown) => ({
    $entries: [
      ['aim', aim],
      ['fires', fires],
    ],
  });
  const SHOT_TYPE_PROPERTIES = [
    'hip_shot',
    'snap_shot',
    'aimed_shot',
    'scoped_shot',
    'burst',
    'full_auto',
  ] as const;

  it('a time of a Tactical action of 10,000 Ticks builds, and a longer one is a defect of the Game build', () => {
    expect(parametersWith(stepTypes(10_000, 10_000))).not.toThrow();
    for (const property of STEP_TYPE_PROPERTIES) {
      expect(parametersWith(stepTypes(10_000, 10_001))).toThrow(
        new RegExp(`TacticalCombatParameters: ${property}\\.diagonal_step_time must be at most 10000`),
      );
      expect(parametersWith(stepTypes(10_001, 10_001))).toThrow(
        new RegExp(`TacticalCombatParameters: ${property}\\.step_time must be at most 10000`),
      );
    }
    for (const property of [
      'door_opening_time',
      'rotation_time',
      'kneel_time',
      'stand_up_time',
      'lean_time',
      'burst_interval',
      'unsteadiness_half_time',
    ]) {
      expect(parametersWith({ [property]: 10_000 })).not.toThrow();
      expect(parametersWith({ [property]: 10_001 })).toThrow(
        new RegExp(`TacticalCombatParameters: ${property} must be at most 10000`),
      );
    }
    expect(
      handlingWith({ raise: 10_000, lower: 10_000, recover: 10_000, aim_half_time: 10_000 }),
    ).not.toThrow();
    for (const property of ['raise', 'lower', 'recover', 'aim_half_time']) {
      expect(handlingWith({ [property]: 10_001 })).toThrow(
        new RegExp(`WeaponHandling \\w+: ${property} must be at most 10000`),
      );
      expect(handlingWith({ [property]: 0 })).toThrow();
    }
  });

  it('the time limit of a Tactical combat is no time of a Tactical action, and may be longer', () => {
    expect(parametersWith({ time_limit: 10_001 })).not.toThrow();
    expect(parametersWith({ time_limit: 0 })).toThrow();
  });

  it('each time but that of opening a Door is at least 1 Tick', () => {
    expect(parametersWith({ door_opening_time: 0 })).not.toThrow();
    for (const property of [
      'rotation_time',
      'kneel_time',
      'stand_up_time',
      'lean_time',
      'burst_interval',
      'unsteadiness_half_time',
    ]) {
      expect(parametersWith({ [property]: 1 })).not.toThrow();
      expect(parametersWith({ [property]: 0 })).toThrow();
      expect(parametersWith({ [property]: decimal('1.5') })).toThrow();
    }
  });

  it('Step types: the Game build holds the values of each of the three, in the order the rules ask for', () => {
    const { cautiousStep, standardStep, sprintStep } = gdrs.tacticalCombatParameters;
    for (const stepType of [cautiousStep, standardStep, sprintStep]) {
      expect(stepType.stepTime).toBeGreaterThanOrEqual(1);
      expect(stepType.diagonalStepTime).toBeGreaterThanOrEqual(stepType.stepTime);
      // An Unsteadiness is a factor of at least 1, held in hundredths.
      expect(stepType.unsteadiness).toBeGreaterThanOrEqual(100);
    }
    for (const time of ['stepTime', 'diagonalStepTime'] as const) {
      expect(standardStep[time]).toBeLessThanOrEqual(cautiousStep[time]);
      expect(standardStep[time]).toBeGreaterThanOrEqual(sprintStep[time]);
    }
  });

  it('Step types: a step_time is at least 1, a diagonal_step_time at least it, an unsteadiness at least 1, and a Step type holds only the three', () => {
    expect(parametersWith(stepTypes(1, 1))).not.toThrow();
    expect(parametersWith(stepTypes(0, 1))).toThrow();
    // One build names the defect of each of the three Step types.
    let shorter = '';
    try {
      parametersWith(stepTypes(2, 1))();
    } catch (error) {
      shorter = (error as Error).message;
    }
    for (const property of STEP_TYPE_PROPERTIES) {
      // Each Step type with the same times, so that the order the rules ask for holds whichever is changed.
      const one = (value: unknown) => parametersWith({ ...stepTypes(60, 80), [property]: value });
      expect(shorter).toMatch(
        new RegExp(
          `TacticalCombatParameters: ${property}\\.diagonal_step_time must be at least ${property}\\.step_time`,
        ),
      );
      expect(one(stepTimes(60, 80, decimal('1.25')))).not.toThrow();
      expect(one(stepTimes(60, 80, decimal('0.99')))).toThrow();
      expect(one(stepTimes(60, 80, decimal('1.255')))).toThrow();
      expect(one({ $entries: stepTimes(1, 1).$entries.slice(0, 2) })).toThrow();
      expect(one({ $entries: [...stepTimes(1, 1).$entries, ['crawl_time', 1]] })).toThrow();
      expect(one(1)).toThrow();
    }
    // The times of a Step are those of a Step type, and no property of the GDR itself.
    expect(parametersWith({ step_time: 40 })).toThrow();
    expect(parametersWith({ diagonal_step_time: 57 })).toThrow();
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

  it('Shot types: the Game build holds an aim and a fires for each of the six', () => {
    const { shotTypes } = gdrs.tacticalCombatParameters;
    expect(Object.keys(shotTypes)).toEqual([
      'hipShot',
      'snapShot',
      'aimedShot',
      'scopedShot',
      'burst',
      'fullAuto',
    ]);
    for (const values of Object.values(shotTypes)) {
      expect(Number.isInteger(values.aim) && values.aim >= 0 && values.aim <= 20).toBe(true);
      expect(Number.isInteger(values.fires) && values.fires >= 1 && values.fires <= 50).toBe(true);
    }
  });

  it('Shot types: an aim is a whole number from 0 to 20 and a fires one from 1 to 50, and a Shot type holds only the two', () => {
    /** The six Shot types, each with the same values. */
    const all = (aim: unknown, fires: unknown) =>
      parametersWith(
        Object.fromEntries(SHOT_TYPE_PROPERTIES.map((property) => [property, shotType(aim, fires)])),
      );
    expect(all(0, 1)).not.toThrow();
    expect(all(20, 50)).not.toThrow();
    for (const property of SHOT_TYPE_PROPERTIES) {
      const one = (value: unknown) => parametersWith({ [property]: value });
      expect(one(shotType(21, 1))).toThrow(new RegExp(property));
      expect(one(shotType(1, 51))).toThrow(new RegExp(property));
      expect(one(undefined)).toThrow(new RegExp(property));
    }
    // Each of the six is held the same way, so the other limits are tried on two of them.
    for (const property of ['hip_shot', 'full_auto'] as const) {
      const one = (value: unknown) => parametersWith({ [property]: value });
      expect(one(shotType(-1, 1))).toThrow();
      expect(one(shotType(decimal('1.5'), 1))).toThrow();
      expect(one(shotType(1, 0))).toThrow();
      expect(one(shotType(1, decimal('1.5')))).toThrow();
      expect(one({ $entries: [['aim', 1]] })).toThrow();
      expect(one({ $entries: [...shotType(1, 1).$entries, ['spread', 1]] })).toThrow();
    }
  });

  it('TacticalCombatParameters: each angle and each factor keeps within the limits its property states', () => {
    const limits: [string, unknown, boolean][] = [
      ['scoped_sight_angle', 60, true],
      ['scoped_sight_angle', decimal('0.01'), true],
      ['scoped_sight_angle', 0, false],
      ['scoped_sight_angle', decimal('60.01'), false],
      ['reference_attribute', 1, true],
      ['reference_attribute', 0, false],
      ['reference_attribute', decimal('99.5'), false],
      ['attribute_exponent', 1, true],
      ['attribute_exponent', 0, false],
      ['attribute_exponent', decimal('1.01'), false],
      ['kneeling_aim_factor', 1, true],
      ['kneeling_aim_factor', decimal('0.99'), false],
      ['kneeling_kick_factor', 0, true],
      ['kneeling_kick_factor', 1, true],
      ['kneeling_kick_factor', decimal('1.01'), false],
      ['unseen_attacker_spread', 1, true],
      ['unseen_attacker_spread', decimal('0.01'), true],
      ['unseen_attacker_spread', 0, false],
      ['unseen_attacker_spread', decimal('1.01'), false],
      ['unspotted_spread', 1, true],
      ['unspotted_spread', decimal('0.99'), false],
      ['blow_damage', 0, true],
      ['blow_damage', decimal('2.5'), false],
      ['least_strike_chance', 0, true],
      ['least_strike_chance', 1, false],
      ['greatest_strike_chance', 1, true],
      ['greatest_strike_chance', 0, false],
      ['greatest_strike_chance', decimal('1.01'), false],
      ['reaction_lead', 1, true],
      ['reaction_lead', decimal('0.99'), false],
      ['phase_time', 1, true],
      ['phase_time', 0, false],
      ['phase_time', 10_001, false],
      ['throw_scatter', 0, true],
      ['throw_scatter', 1, true],
      ['throw_scatter', decimal('1.01'), false],
      // No number other than a time has more than two digits after the decimal point.
      ['kneeling_aim_factor', decimal('1.255'), false],
    ];
    for (const [property, value, builds] of limits) {
      const build = parametersWith({ [property]: value });
      if (builds) {
        expect(build, `${property} of ${JSON.stringify(value)}`).not.toThrow();
      } else {
        expect(build, `${property} of ${JSON.stringify(value)}`).toThrow(new RegExp(property));
      }
    }
    // The properties of the rules that are gone are no properties of the GDR.
    for (const property of ['settle_time', 'distance_penalty', 'reference_skill', 'skill_exponent']) {
      expect(parametersWith({ [property]: 1 })).toThrow();
    }
  });

  it('WeaponHandling: each number keeps within the limits its property states', () => {
    const limits: [Record<string, unknown>, boolean][] = [
      [{ start_spread: 90, best_spread: 90 }, true],
      [{ start_spread: decimal('90.01') }, false],
      [{ start_spread: decimal('0.01'), best_spread: decimal('0.01') }, true],
      [{ start_spread: 0 }, false],
      [{ best_spread: 0 }, false],
      [{ start_spread: 5, best_spread: decimal('5.01') }, false],
      [{ best_spread: decimal('1.255') }, false],
      [{ kick: 0 }, true],
      [{ kick: -1 }, false],
      [{ tracking: decimal('0.01') }, true],
      [{ tracking: 0 }, false],
      [{ range: 1 }, true],
      [{ range: 0 }, false],
      [{ range: decimal('2.5') }, false],
      [{ weight: 0 }, true],
      [{ weight: -1 }, false],
      [{ weight: undefined }, false],
      [{ magazine: 1 }, true],
      [{ magazine: 0 }, false],
      [{ magazine: 10_001 }, false],
      [{ magazine: undefined }, false],
      [{ refill_time: 0 }, false],
      [{ refill_time: undefined }, false],
      // One Refill adds no more than the Magazine holds.
      [{ magazine: 5, refill_fires: 5 }, true],
      [{ magazine: 5, refill_fires: 6 }, false],
      [{ magazine: 5, refill_fires: 0 }, false],
      // `shot_costs` holds one Shot cost for each of the `shot_types`.
      [{ shot_types: ['hip_shot'], shot_costs: [1] }, true],
      [{ shot_types: ['hip_shot'], shot_costs: [0] }, false],
      [{ shot_types: ['hip_shot'], shot_costs: [decimal('1.5')] }, false],
      [{ shot_types: ['hip_shot'], shot_costs: [30, 50] }, false],
      [
        {
          shot_types: ['hip_shot', 'snap_shot', 'aimed_shot', 'scoped_shot', 'burst', 'full_auto'],
          shot_costs: [1, 2, 3, 4, 5, 6],
        },
        true,
      ],
      [{ shot_types: [], shot_costs: [] }, false],
      [{ shot_types: ['snap_shot', 'snap_shot'], shot_costs: [50, 50] }, false],
      [{ shot_types: ['standard_shot'], shot_costs: [50] }, false],
      [{ pellets: 2, pellet_spread: 4 }, true],
      [{ pellets: 30, pellet_spread: 90 }, true],
      [{ pellets: 1, pellet_spread: 4 }, false],
      [{ pellets: 31, pellet_spread: 4 }, false],
      [{ pellets: 8, pellet_spread: 0 }, false],
      [{ pellets: 8, pellet_spread: decimal('90.01') }, false],
      // `pellet_spread` is present exactly when `pellets` is.
      [{ pellets: 8, pellet_spread: undefined }, false],
      [{ pellets: undefined, pellet_spread: 4 }, false],
      [{ pellets: undefined, pellet_spread: undefined }, true],
      // The properties of the rules that are gone are no properties of the GDR.
      [{ standard_shot: 1 }, false],
    ];
    for (const [values, builds] of limits) {
      const build = handlingWith(values);
      if (builds) {
        expect(build, JSON.stringify(values)).not.toThrow();
      } else {
        expect(build, JSON.stringify(values)).toThrow(/WeaponHandling/);
      }
    }
  });

  it('WeaponHandling: no two name the same Weapon, and each names a Weapon', () => {
    const weapons = gdrs.weaponHandlings.map((handling) => handling.weapon);
    expect(new Set(weapons).size).toBe(weapons.length);
    expect(handlingWith({ weapon: weapons[1] })).toThrow(/has a Weapon handling already/);
    expect(handlingWith({ weapon: 'no_weapon' })).toThrow(/is not a Weapon GDR/);
  });

  it('getWeaponHandlings returns every WeaponHandling with all its properties, in their authored order', async () => {
    const { engine } = await startEngine();
    const handlings = ok(engine.session.combatSimulator.getWeaponHandlings());
    expect(handlings.map((handling) => handling.weapon)).toEqual(
      gdrs.weaponHandlings.map((handling) => handling.weapon),
    );
    for (const handling of handlings) {
      expect(Object.keys(handling).sort()).toEqual(
        [
          'aimHalfTime',
          'bestSpread',
          'kick',
          'lower',
          'magazine',
          'pelletSpread',
          'pellets',
          'raise',
          'range',
          'recover',
          'refillFires',
          'refillTime',
          'shotTypes',
          'startSpread',
          'tracking',
          'weapon',
          'weight',
        ].sort(),
      );
    }
    // A Weapon that throws several shots at once has `pellets`, and each other has none.
    const shotgun = handlings.find((handling) => handling.weapon === 'shotgun')!;
    expect(shotgun.pellets).toBeGreaterThanOrEqual(2);
    expect(shotgun.pelletSpread).toBeGreaterThan(0);
    expect(handlings.filter((handling) => handling.pellets !== null)).toEqual([shotgun]);
  });
});
