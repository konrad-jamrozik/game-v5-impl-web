/**
 * Tests of MAPGEN: the Biome GDRs and `session.combatSimulator.getBiomes()`, what Finishing makes of every generated
 * Combat map, the Map score, and Regeneration; and of REUSE, Rules read by other rules: the Map score reads which Tiles
 * are reached as a valid Combat map does.
 *
 * The rules are checked with the Fixture kinds of Piece and a Fixture Biome, so that no test depends on the content of
 * the Game build; only the tests of the Biome GDRs and of every Biome of the Game build read it.
 */
import { describe, expect, it } from 'vite-plus/test';
import type { Rect } from '../../src/engine/mechanics/tactical-combat/map-generator/grid.ts';
import {
  GENERATION_METHODS,
  PARCEL_KINDS,
  generateCombatMap,
  mapScoreOf,
  regenerateRectangle,
  type Biome,
  type GenerationRequest,
} from '../../src/engine/mechanics/tactical-combat/map-generator/index.ts';
import {
  DIRECTIONS,
  combatMapProblems,
  edgeOf,
  edgePieceOn,
  groundMaterialAt,
  layoutOf,
  startingAreaTiles,
  tilesReachedFrom,
  withGround,
  withRoof,
  type CombatMap,
  type TilePosition,
} from '../../src/engine/mechanics/tactical-combat/map.ts';
import { pieceCatalogOfGdrs, type PieceMaterial } from '../../src/engine/mechanics/tactical-combat/pieces.ts';
import { rawGdrFiles, buildGdrCatalog } from '../../src/gdr/index.ts';
import { ok, startEngine } from '../helpers/engine.ts';
import { gdrs } from '../helpers/game.ts';
import { PIECES, at, open, piecesWith, withArea, withObject, withPiece } from '../helpers/tactical-combat.ts';

const groundMaterial = (id: string): PieceMaterial => ({
  id,
  name: id,
  covers: 'ground',
  stopsShots: false,
  color: '#707060',
  pattern: 'plain',
  breaksAs: 'masonry',
});

/** Fixture PieceMaterials of the ground of each Site and of a roof. */
const FIXTURE_MATERIALS: readonly PieceMaterial[] = [
  groundMaterial('test_tarmac'),
  groundMaterial('test_paving'),
  groundMaterial('test_boards'),
  groundMaterial('test_gravel'),
  groundMaterial('test_grass'),
  groundMaterial('test_cobbles'),
  { ...groundMaterial('test_roofing'), covers: 'roof' },
];

const KINDS = piecesWith([], FIXTURE_MATERIALS);

/** A Fixture Biome of the Fixture kinds: Sandbags at every Site of Tile objects. */
const BIOME: Biome = {
  type: 'Biome',
  id: 'test_town',
  name: 'Test town',
  parcels: [
    { kind: 'building', weight: 3 },
    { kind: 'yard', weight: 1 },
    { kind: 'open_ground', weight: 1 },
    { kind: 'plaza', weight: 1 },
  ],
  roadWidth: 4,
  roadsideWidth: 1,
  ground: [
    { site: 'road', material: 'test_tarmac', weight: 1 },
    { site: 'roadside', material: 'test_paving', weight: 1 },
    { site: 'floor', material: 'test_boards', weight: 1 },
    { site: 'yard', material: 'test_gravel', weight: 1 },
    { site: 'open_ground', material: 'test_grass', weight: 1 },
    { site: 'plaza', material: 'test_cobbles', weight: 1 },
  ],
  walls: [
    { variant: null, weight: 1 },
    { variant: 'plaster', weight: 1 },
  ],
  innerWalls: [{ variant: null, weight: 1 }],
  roofs: [{ shape: 'flat', material: 'test_roofing', weight: 1 }],
  pieces: [
    { site: 'road', kind: 'sandbags', variant: null, anyLook: true, weight: 1 },
    { site: 'roadside', kind: 'sandbags', variant: null, anyLook: true, weight: 1 },
    { site: 'facade', kind: 'wall_with_window', variant: null, anyLook: true, weight: 1 },
    { site: 'entrance', kind: 'door', variant: null, anyLook: true, weight: 1 },
    { site: 'interior', kind: 'sandbags', variant: null, anyLook: true, weight: 1 },
    { site: 'enclosure', kind: 'half_wall', variant: null, anyLook: true, weight: 1 },
    { site: 'gate', kind: 'doorway', variant: null, anyLook: true, weight: 1 },
    { site: 'yard', kind: 'sandbags', variant: null, anyLook: true, weight: 1 },
    { site: 'open_ground', kind: 'sandbags', variant: null, anyLook: true, weight: 1 },
    { site: 'barricade', kind: 'half_wall', variant: null, anyLook: true, weight: 1 },
    { site: 'plaza', kind: 'sandbags', variant: null, anyLook: true, weight: 1 },
  ],
  fill: [
    { site: 'road', percent: 5 },
    { site: 'roadside', percent: 10 },
    { site: 'interior', percent: 20 },
    { site: 'yard', percent: 15 },
    { site: 'open_ground', percent: 8 },
    { site: 'plaza', percent: 10 },
  ],
};

const request = (values: Partial<GenerationRequest> = {}): GenerationRequest => ({
  biome: BIOME,
  method: 'mosaic',
  width: 40,
  height: 32,
  seed: 3,
  drafts: 1,
  id: 'generated',
  name: 'Generated',
  ...values,
});

/** A Combat map that holds nothing but the Starting areas of a generated one: its 3 westernmost and easternmost columns. */
function apart(width: number, height: number): CombatMap {
  let map = open(width, height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < 3; x += 1) {
      map = withArea(map, at(x, y), 'agents');
      map = withArea(map, at(width - 1 - x, y), 'enemies');
    }
  }
  return map;
}

/** A Combat map with a Wall on the west side of each Tile of column `x` from row `from` to row `to`. */
function wallLine(map: CombatMap, x: number, from: number, to: number): CombatMap {
  let walled = map;
  for (let y = from; y <= to; y += 1) {
    walled = withPiece(walled, at(x, y), 'west', 'wall');
  }
  return walled;
}

const tilesOf = (map: CombatMap): TilePosition[] =>
  Array.from({ length: map.width * map.height }, (_, index) =>
    at(index % map.width, Math.floor(index / map.width)),
  );

const inRect = (rect: Rect, tile: TilePosition): boolean =>
  tile.x >= rect.x && tile.x < rect.x + rect.width && tile.y >= rect.y && tile.y < rect.y + rect.height;

describe('MAPGEN, Biomes: Biome as GDRs', () => {
  type Raw = Record<string, unknown>;
  const entries = (values: Record<string, unknown>) => ({ $entries: Object.entries(values) });
  const BIOME_ID = gdrs.biomes[0]!.id;
  /** Builds the Game build with the first of its Biomes changed. */
  const biomeWith = (change: (gdr: Raw) => void) => () => {
    const files = rawGdrFiles() as { path: string; gdrs: Raw[] }[];
    change(
      files.flatMap((file) => file.gdrs).find((gdr) => gdr['type'] === 'Biome' && gdr['id'] === BIOME_ID)!,
    );
    return buildGdrCatalog(files);
  };
  const withPieceEntry = (values: Record<string, unknown>) =>
    biomeWith((gdr) => {
      gdr['pieces'] = [...(gdr['pieces'] as unknown[]), entries({ weight: 1, ...values })];
    });
  const WALL = 'wall';
  const DOOR = gdrs.pieceKinds.find((kind) => kind.opensAs !== null)!.id;
  const OBJECT = gdrs.pieceKinds.find((kind) => kind.standsOn === 'tiles')!.id;

  it('getBiomes returns every Biome of the Game build, in the order of their identifiers', async () => {
    const { engine } = await startEngine();
    const biomes = ok(engine.session.combatSimulator.getBiomes());
    expect(biomes.length).toBeGreaterThan(0);
    expect(biomes).toEqual(gdrs.biomes);
    expect(biomes.map((biome) => biome.id)).toEqual([...biomes.map((biome) => biome.id)].sort());
  });

  it('a Biome keeps within the limits of its properties', () => {
    expect(biomeWith(() => undefined)).not.toThrow();
    expect(biomeWith((gdr) => (gdr['road_width'] = 1))).toThrow();
    expect(biomeWith((gdr) => (gdr['road_width'] = 9))).toThrow();
    expect(biomeWith((gdr) => (gdr['roadside_width'] = 4))).toThrow();
    expect(biomeWith((gdr) => (gdr['fill'] = [entries({ site: 'road', percent: 61 })]))).toThrow();
    expect(biomeWith((gdr) => (gdr['parcels'] = [entries({ kind: 'building', weight: 0 })]))).toThrow();
  });

  it('each ground and roof names a PieceMaterial that covers it, and each Site with ground has an entry', () => {
    const roofMaterial = gdrs.pieceMaterials.find((material) => material.covers === 'roof')!.id;
    const groundOnly = gdrs.pieceMaterials.find((material) => material.covers === 'ground')!.id;
    expect(
      biomeWith((gdr) => {
        gdr['ground'] = [
          ...(gdr['ground'] as unknown[]),
          entries({ site: 'road', material: roofMaterial, weight: 1 }),
        ];
      }),
    ).toThrow();
    expect(
      biomeWith((gdr) => {
        gdr['roofs'] = [entries({ shape: 'flat', material: groundOnly, weight: 1 })];
      }),
    ).toThrow();
    expect(
      biomeWith((gdr) => {
        gdr['ground'] = (gdr['ground'] as { $entries: [string, unknown][] }[]).filter(
          (entry) => !entry.$entries.some(([key, value]) => key === 'site' && value === 'plaza'),
        );
      }),
    ).toThrow();
  });

  it('each entry of pieces names a kind that its Site takes', () => {
    expect(withPieceEntry({ site: 'interior', kind: OBJECT })).not.toThrow();
    expect(withPieceEntry({ site: 'interior', kind: WALL })).toThrow();
    expect(withPieceEntry({ site: 'facade', kind: OBJECT })).toThrow();
    expect(withPieceEntry({ site: 'entrance', kind: DOOR })).not.toThrow();
    expect(withPieceEntry({ site: 'entrance', kind: WALL })).toThrow();
    expect(withPieceEntry({ site: 'gate', kind: WALL })).toThrow();
    expect(withPieceEntry({ site: 'enclosure', kind: 'no_such_kind' })).toThrow();
    expect(withPieceEntry({ site: 'facade', kind: WALL, variant: 'no_such_variant' })).toThrow();
  });
});

describe('MAPGEN, Finishing', () => {
  it('every Generation method makes from every Biome of the Game build a valid Combat map of the size asked for', () => {
    const pieces = pieceCatalogOfGdrs(gdrs);
    for (const biome of gdrs.biomes) {
      for (const method of GENERATION_METHODS) {
        const { map } = generateCombatMap(request({ biome, method, width: 34, height: 26 }), pieces);
        expect([biome.id, method, map.width, map.height]).toEqual([biome.id, method, 34, 26]);
        expect([biome.id, method, combatMapProblems(map, pieces)]).toEqual([biome.id, method, []]);
      }
    }
  });

  it('every road leads to the rim of the Combat map, by itself or through the roads that it meets', () => {
    for (const method of GENERATION_METHODS) {
      for (const seed of [1, 2, 3, 4, 5]) {
        const { map } = generateCombatMap(request({ method, seed, width: 60, height: 52 }), KINDS);
        const isRoad = (tile: TilePosition) => groundMaterialAt(map, tile) === 'test_tarmac';
        const road = tilesOf(map).filter(isRoad);
        const reached = road.filter(
          ({ x, y }) => x === 0 || y === 0 || x === map.width - 1 || y === map.height - 1,
        );
        const known = new Set(reached.map(({ x, y }) => `${x},${y}`));
        for (const { x, y } of reached) {
          for (const next of [
            { x: x + 1, y },
            { x: x - 1, y },
            { x, y: y + 1 },
            { x, y: y - 1 },
          ]) {
            if (isRoad(next) && !known.has(`${next.x},${next.y}`)) {
              known.add(`${next.x},${next.y}`);
              reached.push(next);
            }
          }
        }
        expect([method, seed, road.length - reached.length]).toEqual([method, seed, 0]);
      }
    }
  });

  it('a generated Combat map is from 16 to 120 Tiles a side', () => {
    const { map } = generateCombatMap(request({ width: 16, height: 120 }), KINDS);
    expect([map.width, map.height]).toEqual([16, 120]);
    expect(combatMapProblems(map, KINDS)).toEqual([]);
    expect(() => generateCombatMap(request({ width: 15 }), KINDS)).toThrow();
    expect(() => generateCombatMap(request({ height: 121 }), KINDS)).toThrow();
  });

  it('the same Biome, Generation method, size, number of Drafts, and Map seed make the same Combat map', () => {
    for (const method of GENERATION_METHODS) {
      const asked = request({ method, drafts: 2 });
      expect(generateCombatMap(asked, KINDS)).toEqual(generateCombatMap(asked, KINDS));
    }
  });

  it('the Starting areas are the 3 outermost columns of a Combat map at least as wide as high, otherwise its 3 outermost rows, with no Tile object', () => {
    for (const [width, height] of [
      [32, 32],
      [26, 34],
    ] as const) {
      const { map } = generateCombatMap(request({ width, height }), KINDS);
      const layout = layoutOf(map, KINDS);
      const across = width >= height;
      const place = (tile: TilePosition) => (across ? tile.x : tile.y);
      const length = across ? width : height;
      expect(startingAreaTiles(layout, 'agents').map(place).sort()).toEqual(
        tilesOf(map)
          .filter((tile) => place(tile) < 3)
          .map(place)
          .sort(),
      );
      expect(startingAreaTiles(layout, 'enemies').map(place).sort()).toEqual(
        tilesOf(map)
          .filter((tile) => place(tile) >= length - 3)
          .map(place)
          .sort(),
      );
      for (const object of layout.objects) {
        const first = place(object);
        const last = first + (across ? object.width : object.depth) - 1;
        expect(first >= 3 && last < length - 3).toBe(true);
      }
    }
  });
});

describe('MAPGEN, Map score', () => {
  it('an open Combat map scores for its Separation, its Lanes up to 4, and its Evenness of two halves without shelter', () => {
    // D is 15, from column 2 to column 17, and so is the Separation: S is 1. No Tile is beside a Piece that shelters.
    expect(mapScoreOf(apart(20, 10), PIECES)).toEqual({
      score: 75,
      separation: 15,
      lanes: 4,
      shelteringShare: 0,
      evenness: 100,
    });
  });

  it('a way that bends scores less for its Separation, and one gap is one Lane', () => {
    // A Wall west of column 8 leaves only row 9 open, and one west of column 12 only row 0, which the turn of the map
    // by half a turn leaves as it is. The way from (2, 9) to (17, 0) passes 24 Tiles: S is (375 - 240) / 180 = 0.75.
    // The 36 Tiles beside the Walls are 18% of the 200: C is 0.72. Score 26.25 + 6.25 + 18 + 15, rounded down.
    const map = wallLine(wallLine(apart(20, 10), 8, 0, 8), 12, 1, 9);
    expect(mapScoreOf(map, PIECES)).toEqual({
      score: 65,
      separation: 24,
      lanes: 1,
      shelteringShare: 18,
      evenness: 100,
    });
  });

  it('is 0 where no way leads from one Starting area to the other', () => {
    expect(mapScoreOf(wallLine(apart(20, 10), 10, 0, 9), PIECES)).toMatchObject({
      score: 0,
      separation: null,
    });
  });

  it('a generation keeps the Draft with the highest Map score', () => {
    const drafts = [1, 2, 3, 4].map((number) => generateCombatMap(request({ drafts: number }), KINDS));
    const best = drafts.at(-1)!;
    for (const each of drafts) {
      expect(best.score.score).toBeGreaterThanOrEqual(each.score.score);
    }
    expect(mapScoreOf(best.map, KINDS)).toEqual(best.score);
  });
});

describe('MAPGEN, Regeneration', () => {
  const generated = generateCombatMap(request(), KINDS).map;
  const RECT: Rect = { x: 12, y: 8, width: 14, height: 12 };
  const remade = PARCEL_KINDS.map(
    (kind) =>
      [
        kind,
        regenerateRectangle(generated, KINDS, { biome: BIOME, rect: RECT, parcelKind: kind, seed: 5 }),
      ] as const,
  );

  it('remakes the rectangle as one Parcel of the Parcel kind given and changes nothing outside it', () => {
    const before = layoutOf(generated, KINDS);
    for (const [kind, result] of remade) {
      expect(result.parcelKind).toBe(kind);
      const after = layoutOf(result.map, KINDS);
      for (const tile of tilesOf(generated)) {
        if (inRect(RECT, tile)) {
          continue;
        }
        expect(groundMaterialAt(result.map, tile)).toBe(groundMaterialAt(generated, tile));
        for (const direction of DIRECTIONS) {
          const step = { north: [0, -1], south: [0, 1], west: [-1, 0], east: [1, 0] }[direction];
          if (inRect(RECT, at(tile.x + step[0]!, tile.y + step[1]!))) {
            continue;
          }
          const edge = edgeOf(tile, direction);
          expect(edgePieceOn(after, edge)?.kind.id ?? null).toBe(edgePieceOn(before, edge)?.kind.id ?? null);
        }
      }
      // A Tile object that lies wholly in the rectangle is remade; every other stays as it is.
      const objectsOutside = (map: CombatMap) =>
        layoutOf(map, KINDS)
          .objects.filter(
            (object) =>
              !(
                inRect(RECT, object) &&
                inRect(RECT, at(object.x + object.width - 1, object.y + object.depth - 1))
              ),
          )
          .map((object) => ({ kind: object.kind.id, x: object.x, y: object.y, turns: object.turns }));
      expect(objectsOutside(result.map)).toEqual(objectsOutside(generated));
      expect(startingAreaTiles(after, 'agents')).toEqual(startingAreaTiles(before, 'agents'));
      expect(startingAreaTiles(after, 'enemies')).toEqual(startingAreaTiles(before, 'enemies'));
    }
  });

  it('keeps every two open Tiles beside the rectangle that were reached from each other reached, and the Combat map valid', () => {
    const before = layoutOf(generated, KINDS);
    const beside = tilesOf(generated).filter(
      (tile) =>
        !inRect(RECT, tile) &&
        before.objectOn[tile.y * generated.width + tile.x]! < 0 &&
        DIRECTIONS.some((direction) => {
          const edge = edgeOf(tile, direction);
          const other =
            edge.line === 'north'
              ? [at(edge.x, edge.y - 1), at(edge.x, edge.y)]
              : [at(edge.x - 1, edge.y), at(edge.x, edge.y)];
          return other.some((each) => inRect(RECT, each));
        }),
    );
    const key = (tile: TilePosition) => `${tile.x},${tile.y}`;
    const pairs = (layout: ReturnType<typeof layoutOf>) =>
      beside.map((tile) => {
        const reached = new Set(tilesReachedFrom(layout, tile).map(key));
        return beside.filter((other) => reached.has(key(other))).map(key);
      });
    const was = pairs(before);
    for (const [kind, result] of remade) {
      expect([kind, combatMapProblems(result.map, KINDS)]).toEqual([kind, []]);
      const now = pairs(layoutOf(result.map, KINDS));
      was.forEach((reached, index) => {
        expect(now[index]).toEqual(expect.arrayContaining(reached));
      });
    }
  });

  it('keeps the Walls on the outline of the rectangle where the Tile outside is under a roof', () => {
    // A room of 4 by 4 Tiles at (4, 3) under a roof, whose east Walls stand on the west of the rectangle's outline.
    let map = apart(24, 12);
    for (let y = 3; y < 7; y += 1) {
      map = withPiece(map, at(4, y), 'west', 'wall');
      map = withPiece(map, at(8, y), 'west', 'wall');
    }
    for (let x = 4; x < 8; x += 1) {
      map = withPiece(map, at(x, 3), 'north', 'wall');
      map = withPiece(map, at(x, 7), 'north', x === 5 ? 'door' : 'wall');
    }
    map = withRoof(map, { shape: 'flat', x: 4, y: 3, width: 4, depth: 4, material: 'test_roofing' });
    const rect: Rect = { x: 8, y: 2, width: 8, height: 8 };
    const { map: after } = regenerateRectangle(map, KINDS, {
      biome: BIOME,
      rect,
      parcelKind: 'plaza',
      seed: 9,
    });
    const layout = layoutOf(after, KINDS);
    for (let y = 3; y < 7; y += 1) {
      expect(edgePieceOn(layout, edgeOf(at(8, y), 'west'))?.kind.id).toBe('wall');
    }
  });

  it('Fitting makes a Road where a road enters the rectangle on two of its sides, and continues it across', () => {
    // Rows 8 to 11 are the carriageway of a road across the whole map, which meets the west and the east side of the
    // rectangle on part of each.
    let map = apart(30, 20);
    for (const tile of tilesOf(map)) {
      map = withGround(map, tile, tile.y >= 8 && tile.y <= 11 ? 'test_tarmac' : 'test_grass');
    }
    const rect: Rect = { x: 10, y: 4, width: 10, height: 12 };
    const result = regenerateRectangle(map, KINDS, { biome: BIOME, rect, parcelKind: null, seed: 2 });
    expect(result.parcelKind).toBe('road');
    for (let x = rect.x; x < rect.x + rect.width; x += 1) {
      for (let y = 8; y <= 11; y += 1) {
        expect(groundMaterialAt(result.map, at(x, y))).toBe('test_tarmac');
      }
    }
  });
});

describe('REUSE, Rules read by other rules: the Map score and a valid Combat map agree on what is reached', () => {
  it('the Map score finds a way between the Starting areas exactly where a Tile of one reaches a Tile of the other', () => {
    const blocked = wallLine(apart(20, 10), 10, 0, 9);
    let doors = blocked;
    for (let y = 0; y < 10; y += 1) {
      doors = withPiece(doors, at(10, y), 'west', y === 4 ? 'door' : 'wall');
    }
    let sandbags = apart(20, 10);
    for (let y = 0; y < 10; y += 1) {
      sandbags = withObject(sandbags, at(10, y));
    }
    const gap = wallLine(wallLine(apart(20, 10), 10, 0, 3), 10, 5, 9);
    for (const map of [apart(20, 10), blocked, doors, sandbags, gap]) {
      const layout = layoutOf(map, PIECES);
      const enemies = new Set(startingAreaTiles(layout, 'enemies').map((tile) => `${tile.x},${tile.y}`));
      const reached = tilesReachedFrom(layout, at(0, 0)).some((tile) => enemies.has(`${tile.x},${tile.y}`));
      expect(mapScoreOf(map, PIECES).separation !== null).toBe(reached);
    }
  });
});
