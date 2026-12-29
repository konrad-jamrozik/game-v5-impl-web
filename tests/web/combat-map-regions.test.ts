/**
 * Tests of MAPED, Regions, Stamps, Finding a Brush, and Strokes, Flood fill, on the module that decides them without a
 * browser. The kinds of Piece and the PieceMaterials are Fixture ones, so that no test depends on the kinds of the Game
 * build.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  edgePieceOn,
  emptyCombatMap,
  groundMaterialAt,
  layoutOf,
  startingAreaAt,
  withEdgePiece,
  withGround,
  withRoof,
  withStartingArea,
  withTileObject,
  type CombatMap,
  type CombatMapRoof,
  type EdgePosition,
  type PieceKind,
  type PieceMaterial,
  type TilePosition,
} from '../../src/engine/index.ts';
import {
  OPENING_SETTINGS,
  brushOf,
  brushesOf,
  pickAt,
  strokeApplied,
  strokeCover,
  strokeMoved,
  strokeStarted,
  type BrushSettings,
} from '../../src/web/tactical-combat/map-editor.ts';
import {
  OPENING_ACTS_ON,
  RECENT_BRUSHES,
  brushPicked,
  brushesFound,
  fillTakes,
  floodTiles,
  recentWith,
  regionBetween,
  regionDeleted,
  regionFilled,
  regionMirrored,
  regionMoved,
  regionTurned,
  settingsOfRecent,
  settingsPicked,
  stampCover,
  stampOf,
  stampPut,
  wholeRegion,
  type ActsOn,
  type EditContent,
  type Region,
} from '../../src/web/tactical-combat/map-regions.ts';
import { SANDBAGS_TOP, boxPart, piecesWith } from '../helpers/tactical-combat.ts';

/** A Fixture kind of Tile object that fills 2 Tiles from west to east, and has a variant. */
const BENCH: PieceKind = {
  id: 'bench',
  name: 'Bench',
  standsOn: 'tiles',
  size: [2, 1],
  movement: null,
  sight: 'open',
  shelters: true,
  opensAs: null,
  parts: [boxPart([0, 0, 0], [30, SANDBAGS_TOP, 15], 'test_sack')],
  variants: [{ id: 'plaster', name: 'Plaster', materials: [['test_sack', 'test_plaster']] }],
};
const cover = (id: string, name: string, covers: 'ground' | 'roof'): PieceMaterial => ({
  id,
  name,
  covers,
  stopsShots: false,
  color: '#405060',
  pattern: 'plain',
  breaksAs: 'soft',
});
/** The Fixture kinds with the bench, and Fixture PieceMaterials of the ground and of a roof. */
const PIECES = piecesWith(
  [BENCH],
  [
    cover('test_turf', 'Test turf', 'ground'),
    cover('test_gravel', 'Test gravel', 'ground'),
    cover('test_slate', 'Test slate', 'roof'),
    cover('test_tin', 'Test tin', 'roof'),
  ],
);
const BRUSHES = brushesOf(PIECES);
const CONTENT: EditContent = { pieces: PIECES, preferred: [], preferredGround: [] };
const ALL: ActsOn = OPENING_ACTS_ON;
const NONE: ActsOn = { edges: false, objects: false, ground: false, roofs: false, areas: false };

/** A Combat map 6 Tiles wide and 4 high that holds nothing. */
const BLANK = emptyCombatMap('custom:1', 'Blank', 6, 4);

const tile = (x: number, y: number): TilePosition => ({ x, y });
const north = (x: number, y: number): EdgePosition => ({ line: 'north', x, y });
const west = (x: number, y: number): EdgePosition => ({ line: 'west', x, y });
const region = (x: number, y: number, width: number, height: number): Region => ({ x, y, width, height });
const flat = (x: number, y: number, width: number, depth: number): CombatMapRoof => ({
  shape: 'flat',
  x,
  y,
  width,
  depth,
  material: 'test_slate',
});

const put = (map: CombatMap, edge: EdgePosition, kind: string, variant: string | null = null): CombatMap =>
  withEdgePiece(map, edge, { kind, variant });
const placed = (
  map: CombatMap,
  at: TilePosition,
  kind: string,
  turns: 0 | 1 | 2 | 3 = 0,
  variant: string | null = null,
): CombatMap => withTileObject(map, PIECES, at, { kind, turns, variant });

/** Every Edge of a Combat map that holds an Edge piece, with the kind it holds, in order. */
function piecesOf(map: CombatMap): string[] {
  const layout = layoutOf(map, PIECES);
  const found: string[] = [];
  for (let y = 0; y <= map.height; y += 1) {
    for (let x = 0; x <= map.width; x += 1) {
      for (const edge of [north(x, y), west(x, y)]) {
        const piece = edgePieceOn(layout, edge);
        if (piece !== null) {
          found.push(`${edge.line} ${edge.x},${edge.y} ${piece.kind.id}`);
        }
      }
    }
  }
  return found.sort();
}

/** Every Tile object of a Combat map: its kind, its north-west Tile, and its quarter turns. */
const objectsOf = (map: CombatMap): string[] =>
  layoutOf(map, PIECES)
    .objects.map((object) => `${object.kind.id} ${object.x},${object.y} ${object.turns}`)
    .sort();

/**
 * The map of the tests of what a Region holds, for the Region 3 Tiles wide and 2 high at (1, 1): a Wall on an Edge of
 * its outline and on one inside it, and one outside it; a bench wholly in it and one only partly; a roof wholly in it
 * and one only partly; a Tile of turf in it; and a Tile of it in the Starting area of the Agents' side.
 */
const HELD = region(1, 1, 3, 2);
const HOLDING: CombatMap = withStartingArea(
  withGround(
    withRoof(
      withRoof(
        placed(
          placed(
            put(put(put(BLANK, north(1, 1), 'wall'), west(2, 1), 'wall'), north(0, 0), 'wall'),
            tile(1, 2),
            'bench',
          ),
          tile(3, 1),
          'bench',
        ),
        flat(1, 1, 2, 1),
      ),
      flat(3, 2, 2, 1),
    ),
    tile(2, 1),
    'test_turf',
  ),
  PIECES,
  tile(1, 1),
  'agents',
);

describe('MAPED: Regions', () => {
  it('marks the rectangle of Tiles between the Tile at the press and the Tile under the pointer, and Ctrl+A the whole Combat map', () => {
    expect(regionBetween(tile(4, 1), tile(1, 3))).toEqual(region(1, 1, 4, 3));
    expect(wholeRegion(BLANK)).toEqual(region(0, 0, 6, 4));
  });

  it('holds the Edge pieces of the Edges of its Tiles, its outline among them, the Tile objects and the roofs that lie wholly in it, the ground of its Tiles, and their Starting areas', () => {
    const stamp = stampOf(HOLDING, HELD, ALL, PIECES);
    expect([stamp.width, stamp.height]).toEqual([3, 2]);
    // Each counted from the north-west corner of the Region: the Wall of its outline and the one inside it.
    expect(stamp.edges).toEqual([
      { edge: north(0, 0), piece: { kind: 'wall', variant: null } },
      { edge: west(1, 0), piece: { kind: 'wall', variant: null } },
    ]);
    expect(stamp.objects.map((object) => [object.kind, object.x, object.y])).toEqual([['bench', 0, 1]]);
    expect(stamp.roofs).toEqual([flat(0, 0, 2, 1)]);
    expect(stamp.ground).toEqual([null, 'test_turf', null, null, null, null]);
    expect(stamp.areas).toEqual(['agents', null, null, null, null, null]);
  });

  it('copies of what Acts on takes only', () => {
    const stamp = stampOf(HOLDING, HELD, { ...ALL, edges: false, areas: false }, PIECES);
    expect(stamp.edges).toEqual([]);
    expect(stamp.areas.every((side) => side === null)).toBe(true);
    expect(stamp.objects).toHaveLength(1);
  });
});

describe('MAPED: Regions, Delete', () => {
  it('takes away the Edge pieces of the Edges of the Region, every Tile object and roof that fills or covers a Tile of it, each whole, the ground, and the Starting areas', () => {
    const deleted = regionDeleted(HOLDING, HELD, ALL, PIECES);
    // The Wall outside the Region stays.
    expect(piecesOf(deleted)).toEqual(['north 0,0 wall']);
    // The bench only partly in the Region goes whole, also from the Tile outside it.
    expect(objectsOf(deleted)).toEqual([]);
    expect(deleted.roofs).toEqual([]);
    expect(groundMaterialAt(deleted, tile(2, 1))).toBeNull();
    expect(startingAreaAt(layoutOf(deleted, PIECES), tile(1, 1))).toBeNull();
  });

  it('takes of what Acts on takes only', () => {
    const deleted = regionDeleted(HOLDING, HELD, { ...NONE, ground: true }, PIECES);
    expect(deleted).toEqual(withGround(HOLDING, tile(2, 1), null));
  });
});

describe('MAPED: Regions, Turn and Mirror', () => {
  it('turns a 3 by 2 Region holding a Wall on one Edge and a 2 by 1 Tile object into a 2 by 3 Region, with the Wall on the turned Edge and the Tile object turned by one quarter turn at its turned place', () => {
    const map = placed(put(BLANK, north(1, 1), 'wall'), tile(2, 2), 'bench');
    const turned = regionTurned(map, region(1, 1, 3, 2), ALL, CONTENT);
    // The north-west corner stays where it is.
    expect(turned?.region).toEqual(region(1, 1, 2, 3));
    // What stood along the north side stands along the east side.
    expect(piecesOf(turned!.map)).toEqual(['west 3,1 wall']);
    expect(objectsOf(turned!.map)).toEqual(['bench 1,2 1']);
  });

  it('mirrors from west to east, so that a Tile object with 1 quarter turn gets 3 and stands at the mirrored place', () => {
    const map = placed(put(BLANK, west(1, 1), 'wall'), tile(1, 1), 'bench', 1);
    const mirrored = regionMirrored(map, region(1, 1, 3, 2), 'westEast', ALL, CONTENT);
    expect(mirrored?.region).toEqual(region(1, 1, 3, 2));
    expect(piecesOf(mirrored!.map)).toEqual(['west 4,1 wall']);
    expect(objectsOf(mirrored!.map)).toEqual(['bench 3,1 3']);
  });

  it('mirrors from north to south, so that a Tile object with 0 quarter turns gets 2', () => {
    const map = placed(BLANK, tile(1, 1), 'bench');
    const mirrored = regionMirrored(map, region(1, 1, 3, 2), 'northSouth', ALL, CONTENT);
    expect(objectsOf(mirrored!.map)).toEqual(['bench 1,2 2']);
  });
});

describe('MAPED: Regions, Move', () => {
  it('moves what the Region holds, and the Region with it', () => {
    const map = placed(put(BLANK, north(1, 1), 'wall'), tile(1, 1), 'bench');
    const moved = regionMoved(map, region(1, 1, 2, 1), 1, 2, ALL, CONTENT);
    expect(moved?.region).toEqual(region(2, 3, 2, 1));
    expect(piecesOf(moved!.map)).toEqual(['north 2,3 wall']);
    expect(objectsOf(moved!.map)).toEqual(['bench 2,3 0']);
  });

  it('makes no Turn and no Move where any of what the Region holds would leave the Combat map', () => {
    const map = placed(BLANK, tile(0, 2), 'bench');
    expect(regionTurned(map, region(0, 2, 3, 2), ALL, CONTENT)).toBeNull();
    expect(regionMoved(map, region(0, 2, 3, 2), 0, 1, ALL, CONTENT)).toBeNull();
  });
});

describe('MAPED: Regions, Fill', () => {
  const brush = (id: string) => brushOf(BRUSHES, id);
  const filled = (id: string, where: Region, settings: BrushSettings = OPENING_SETTINGS) =>
    regionFilled(BLANK, where, brush(id), settings, CONTENT);

  it('puts the Edge piece of a Brush on each Edge of the outline, as Room does', () => {
    const map = filled('wall', region(1, 1, 3, 2));
    expect(piecesOf(map)).toHaveLength(2 * 3 + 2 * 2);
    expect(edgePieceOn(layoutOf(map, PIECES), west(2, 1))).toBeNull();
  });

  it('puts a Tile object, turned as the Brush is, on as many places as fit wholly in the Region, in rows from its north-west corner', () => {
    expect(objectsOf(filled('bench', region(0, 0, 5, 2)))).toEqual([
      'bench 0,0 0',
      'bench 0,1 0',
      'bench 2,0 0',
      'bench 2,1 0',
    ]);
    // Turned, a bench is 1 Tile wide and 2 deep.
    expect(objectsOf(filled('bench', region(0, 0, 2, 3), { ...OPENING_SETTINGS, turns: 1 }))).toEqual([
      'bench 0,0 1',
      'bench 1,0 1',
    ]);
  });

  it('puts the ground and the Starting area of a Brush on each Tile, and one roof over the Region', () => {
    expect(groundMaterialAt(filled('ground:test_turf', region(1, 1, 2, 2)), tile(2, 2))).toBe('test_turf');
    expect(startingAreaAt(layoutOf(filled('enemies', region(1, 1, 2, 2)), PIECES), tile(1, 2))).toBe(
      'enemies',
    );
    expect(filled('flatRoof', region(1, 1, 3, 2)).roofs).toEqual([flat(1, 1, 3, 2)]);
  });

  it('takes away with an Erase Brush what a Stroke of it would take', () => {
    const walled = regionFilled(BLANK, region(0, 0, 3, 2), brush('wall'), OPENING_SETTINGS, CONTENT);
    const inner = put(walled, west(1, 0), 'wall');
    expect(
      piecesOf(regionFilled(inner, region(0, 0, 3, 2), brush('eraseEdge'), OPENING_SETTINGS, CONTENT)),
    ).toEqual([]);
  });

  it('is disabled where Acts on leaves out what the Brush puts', () => {
    expect(fillTakes(brush('bench'), ALL)).toBe(true);
    expect(fillTakes(brush('bench'), { ...ALL, objects: false })).toBe(false);
  });
});

describe('MAPED: Stamps', () => {
  // A lone house: Walls on the north and the west side of a room of 2 by 2 Tiles, Sandbags in its south-east Tile, and
  // turf on its north-west one.
  const house = placed(
    withGround(
      put(
        put(put(put(BLANK, north(0, 0), 'wall'), north(1, 0), 'wall'), west(0, 0), 'wall'),
        west(0, 1),
        'wall',
      ),
      tile(0, 0),
      'test_turf',
    ),
    tile(1, 1),
    'sandbags',
  );
  const stamp = stampOf(house, region(0, 0, 2, 2), ALL, PIECES);

  it('puts the Stamp in place of what Delete would take, but an Edge of the outline on which the Stamp has no Edge piece keeps its own', () => {
    // Where it goes down: the Wall of a neighbour on its east side, a Half-wall on its north side, a Wall inside it,
    // and Sandbags in its south-west Tile.
    const ground = placed(
      put(
        put(put(put(BLANK, west(4, 1), 'wall'), west(4, 2), 'wall'), north(2, 1), 'half_wall'),
        west(3, 1),
        'wall',
      ),
      tile(2, 2),
      'sandbags',
    );
    const after = stampPut(ground, stamp, tile(2, 1), ALL, CONTENT);
    expect(piecesOf(after)).toEqual([
      'north 2,1 wall',
      'north 3,1 wall',
      'west 2,1 wall',
      'west 2,2 wall',
      'west 4,1 wall',
      'west 4,2 wall',
    ]);
    expect(objectsOf(after)).toEqual(['sandbags 3,2 0']);
    expect(groundMaterialAt(after, tile(2, 1))).toBe('test_turf');
  });

  it('is put nowhere where it would not lie wholly on the Combat map, which the Map view shows in Danger', () => {
    expect(stampPut(BLANK, stamp, tile(5, 3), ALL, CONTENT)).toBe(BLANK);
    expect(stampCover(stamp, tile(5, 3), BLANK).refused).toBe(true);
    const shown = stampCover(stamp, tile(2, 1), BLANK);
    expect(shown.refused).toBe(false);
    expect(shown.tiles).toEqual([tile(2, 1), tile(3, 1), tile(2, 2), tile(3, 2)]);
    expect(shown.edges).toHaveLength(4);
  });
});

describe('MAPED: Strokes, Flood fill', () => {
  // Turf on the three west columns, with a Wall across them, gravel on the fourth, and turf again on the last two.
  let map = BLANK;
  for (let y = 0; y < 4; y += 1) {
    for (let x = 0; x < 6; x += 1) {
      map = withGround(map, tile(x, y), x === 3 ? 'test_gravel' : 'test_turf');
    }
    map = put(map, west(1, y), 'wall');
  }

  it('covers the Tile under the pointer and every Tile reached from it through Tiles of the same ground, whatever stands on their Edges', () => {
    const reached = floodTiles(map, tile(0, 0));
    expect(reached).toHaveLength(12);
    expect(reached.some((each) => each.x > 2)).toBe(false);
  });

  it('covers those Tiles wherever the pointer goes on during the Stroke', () => {
    const start = pickAt(map, 0.5, 0.5);
    const stroke = strokeMoved(
      strokeStarted(
        brushOf(BRUSHES, 'ground:test_gravel'),
        start,
        OPENING_SETTINGS,
        floodTiles(map, start.tile),
      ),
      pickAt(map, 5.5, 3.5),
    );
    expect(strokeCover(stroke, map).tiles).toHaveLength(12);
    const after = strokeApplied(map, stroke, PIECES);
    expect(groundMaterialAt(after, tile(2, 3))).toBe('test_gravel');
    expect(groundMaterialAt(after, tile(4, 0))).toBe('test_turf');
  });
});

describe('MAPED: Finding a Brush', () => {
  it('finds every Brush of any group whose name holds the text, whatever its case, in the order of the groups', () => {
    expect(brushesFound(BRUSHES, 'IN').map((brush) => brush.id)).toEqual([
      'wall_with_window',
      'agents',
      'enemies',
    ]);
    expect(brushesFound(BRUSHES, ' ')).toEqual([]);
  });

  it('keeps the last 8 Brushes with which a change was made, the newest first, each with its settings, none twice', () => {
    const turned: BrushSettings = { ...OPENING_SETTINGS, turns: 1 };
    let recent = recentWith([], 'wall', OPENING_SETTINGS);
    recent = recentWith(recent, 'bench', OPENING_SETTINGS);
    recent = recentWith(recent, 'wall', turned);
    expect(recent).toEqual([
      { brush: 'wall', settings: turned },
      { brush: 'bench', settings: OPENING_SETTINGS },
    ]);
    const many = BRUSHES.reduce((list, brush) => recentWith(list, brush.id, OPENING_SETTINGS), recent);
    expect(many).toHaveLength(RECENT_BRUSHES);
    expect(many[0]?.brush).toBe(BRUSHES.at(-1)?.id);
  });

  it('selects a Brush of Recent with the Variant, the Material, and the Quarter turn it was used with', () => {
    const used: BrushSettings = { variant: 'plaster', turns: 3, roofMaterial: 'test_tin', room: null };
    const bench = settingsOfRecent(OPENING_SETTINGS, brushOf(BRUSHES, 'bench'), {
      brush: 'bench',
      settings: used,
    });
    expect(bench).toEqual({ ...OPENING_SETTINGS, variant: 'plaster', turns: 3 });
    const roof = settingsOfRecent(OPENING_SETTINGS, brushOf(BRUSHES, 'gableRoof'), {
      brush: 'gableRoof',
      settings: { ...used, variant: null },
    });
    expect(roof.roofMaterial).toBe('test_tin');
  });

  it('picks the Brush of the Edge piece or the Tile object that a click of the secondary mouse button would erase, with its variant and its quarter turns, and else that of the ground', () => {
    const map = withGround(
      placed(put(BLANK, north(1, 1), 'wall', 'plaster'), tile(3, 1), 'bench', 1, 'plaster'),
      tile(0, 3),
      'test_turf',
    );
    // At most a quarter of a Tile from the Edge, the Edge piece; on the Tile of a Tile object, the Tile object.
    const wall = brushPicked(map, PIECES, 1.5, 1.1);
    expect(wall).toEqual({ brush: 'wall', variant: 'plaster', turns: 0 });
    expect(brushPicked(map, PIECES, 3.5, 2.5)).toEqual({ brush: 'bench', variant: 'plaster', turns: 1 });
    expect(brushPicked(map, PIECES, 0.5, 3.5)).toEqual({
      brush: 'ground:test_turf',
      variant: null,
      turns: 0,
    });
    expect(brushPicked(map, PIECES, 5.5, 0.5)?.brush).toBe('bareGround');
    expect(brushPicked(map, PIECES, -1, 0.5)).toBeNull();
    // The Brush of an Edge piece then also makes Room put that Edge piece.
    expect(settingsPicked(OPENING_SETTINGS, brushOf(BRUSHES, 'wall'), wall!)).toEqual({
      ...OPENING_SETTINGS,
      variant: 'plaster',
      room: { kind: 'wall', variant: 'plaster' },
    });
  });
});
