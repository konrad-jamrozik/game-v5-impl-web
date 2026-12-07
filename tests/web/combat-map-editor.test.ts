/**
 * Tests of MAPED: Custom Combat maps, Opening the Map editor, Map controls, Brushes, Strokes, Undo and redo, Checks, and
 * Export and import, on the modules that decide them without a browser. The kinds of Piece are Fixture kinds with the
 * identifiers of the kinds that have a Brush, so that no test depends on the kinds of the Game build.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import {
  COMBAT_MAP_FORMAT,
  COMBAT_MAP_MAX_SIZE,
  STARTING_AREA_MIN_TILES,
  combatMapProblems,
  combatMapsOfText,
  edgePieceOn,
  emptyCombatMap,
  layoutOf,
  pieceCatalogOf,
  resizedCombatMap,
  startingAreaAt,
  startingAreaTiles,
  tileObjectAt,
  withEdgePiece,
  withTileObject,
  type CombatMap,
  type CombatMapEdgePiece,
  type EdgePosition,
  type PieceCatalog,
  type PieceKind,
  type PieceMaterial,
  type TilePosition,
} from '../../src/engine/index.ts';
import { combatMapOf } from '../../src/engine/mechanics/combat-v2/map.ts';
import { SETTINGS } from '../../src/engine/session/global-configuration.ts';
import { EDIT_MAP_KEY, editMapButtonLabel } from '../../src/web/combat-simulator-v2.ts';
import { floorPointAt, moved, openingView, turned } from '../../src/web/combat-v2/camera.ts';
import {
  BRUSH_KINDS,
  COPY_SUFFIX,
  CUSTOM_MAPS_SETTING,
  ERASE_EDGE_REACH,
  HISTORY_STEPS,
  NEW_MAP_HEIGHT,
  NEW_MAP_NAME,
  NEW_MAP_WIDTH,
  OPENING_BRUSH,
  ROOM_KIND,
  brushColour,
  brushOf,
  brushesOf,
  canRedo,
  canUndo,
  checkLine,
  clickErased,
  customMapFrom,
  customMapsOf,
  customMapsText,
  duplicateMap,
  freeName,
  historyOf,
  hoverCover,
  isCustomId,
  mapChecks,
  markedTiles,
  nameIsFree,
  newCustomMap,
  pickAt,
  redone,
  stepped,
  strokeApplied,
  strokeCover,
  strokeMoved,
  strokeStarted,
  tilesBetween,
  undone,
  withCustomMap,
  type BrushId,
  type Pick,
} from '../../src/web/combat-v2/map-editor.ts';
import { combatMapOfText, combatMapText, exportId } from '../../src/web/combat-v2/map-text.ts';
import { MAP_PALETTE } from '../../src/web/combat-v2/palette.ts';
import { changedSettingLine } from '../../src/web/changed-settings.ts';
import { gdrs } from '../helpers/game.ts';
import {
  GAME_PIECES,
  PIECES,
  SANDBAGS_TOP,
  TEST_KINDS,
  TEST_MATERIALS,
  boxPart,
  layout,
  piecesWith,
  withArea,
  withObject,
} from '../helpers/tactical-combat.ts';

const BUILT_IN: readonly CombatMap[] = gdrs.combatMaps.map(combatMapOf);

/** A Combat map 6 Tiles wide and 4 high that holds nothing. */
const BLANK = emptyCombatMap('custom:1', 'Blank', 6, 4);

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
/** The Fixture kinds with the bench, which has no Brush. */
const WITH_BENCH = piecesWith([BENCH]);

/** The Brushes for the Fixture kinds. */
const BRUSHES = brushesOf(PIECES);

const tile = (x: number, y: number): TilePosition => ({ x, y });
const north = (x: number, y: number): EdgePosition => ({ line: 'north', x, y });
const west = (x: number, y: number): EdgePosition => ({ line: 'west', x, y });

/** A Combat map with an Edge piece of a Fixture kind on an Edge, or with none there for null. */
const put = (
  map: CombatMap,
  edge: EdgePosition,
  kind: string | null,
  variant: string | null = null,
): CombatMap => withEdgePiece(map, edge, kind === null ? null : { kind, variant });

/** The pointer over the middle of a Tile, a little toward one of its Edges, which is then the nearest. */
function pickNear(map: CombatMap, x: number, y: number, toward: 'north' | 'east' | 'south' | 'west'): Pick {
  const offset = { north: [0.5, 0.2], east: [0.8, 0.5], south: [0.5, 0.8], west: [0.2, 0.5] }[toward];
  return pickAt(map, x + offset[0]!, y + offset[1]!);
}

/** The Combat map after one Stroke of a Brush from one pick to another, with the Fixture kinds unless others are given. */
function stroked(
  map: CombatMap,
  brush: BrushId,
  from: Pick,
  to: Pick = from,
  pieces: PieceCatalog = PIECES,
): CombatMap {
  const made = strokeMoved(strokeStarted(brushOf(brushesOf(pieces), brush), from), to);
  return strokeApplied(map, made, pieces);
}

const sorted = (items: readonly string[]): string[] => [...items].sort();
const edgesOf = (edges: readonly EdgePosition[]): string[] =>
  sorted(edges.map((edge) => `${edge.line} ${edge.x},${edge.y}`));
const tilesOf = (tiles: readonly TilePosition[]): string[] =>
  sorted(tiles.map((item) => `${item.x},${item.y}`));

/** Every Edge of a Combat map that holds an Edge piece, with the kind it holds. */
function piecesOf(map: CombatMap): string[] {
  const found: string[] = [];
  for (let y = 0; y <= map.height; y += 1) {
    for (let x = 0; x <= map.width; x += 1) {
      for (const edge of [north(x, y), west(x, y)]) {
        const piece = edgePieceOn(layout(map), edge);
        if (piece !== null) {
          found.push(`${edge.line} ${edge.x},${edge.y} ${piece.kind.id}`);
        }
      }
    }
  }
  return sorted(found);
}

/** The kind of the Tile object that fills a Tile, by its identifier, or null. */
const objectAt = (map: CombatMap, at: TilePosition, pieces: PieceCatalog = PIECES): string | null =>
  tileObjectAt(layoutOf(map, pieces), at)?.kind.id ?? null;

const shapeProblems = (map: CombatMap, pieces: PieceCatalog = PIECES) =>
  combatMapProblems(map, pieces).filter((problem) => problem.kind === 'shape');

describe('MAPED: Custom Combat maps', () => {
  const setting = SETTINGS.find((item) => item.setting === CUSTOM_MAPS_SETTING)!;

  it('keeps them as a Global configuration setting whose Game build default is an empty list', () => {
    expect(setting.name).toBe('Custom Combat maps');
    expect(customMapsOf(setting.gameBuildDefault)).toEqual([]);
    expect(setting.isPermitted(setting.gameBuildDefault)).toBe(true);
  });

  it('permits a list of Combat maps, each with the properties of a CombatMap and a name no other has', () => {
    const second = withObject(
      put({ ...BLANK, id: 'custom:2', name: 'Second' }, north(2, 1), 'wall'),
      tile(4, 2),
    );
    const stored = customMapsText([BLANK, second]);
    expect(setting.isPermitted(stored)).toBe(true);
    // What is stored is read back as it was.
    expect(customMapsOf(stored)).toEqual([BLANK, second]);
    // Two of one name, a text of the wrong length, an Edge with a character that stands for nothing, a Combat map
    // without its Tile objects, and a value that is no list are not permitted.
    expect(setting.isPermitted(customMapsText([BLANK, { ...second, name: BLANK.name }]))).toBe(false);
    expect(setting.isPermitted(customMapsText([{ ...BLANK, startingAreas: ['.'] }]))).toBe(false);
    expect(setting.isPermitted(customMapsText([{ ...second, edgePieces: [] }]))).toBe(false);
    expect(setting.isPermitted(JSON.stringify([{ ...BLANK, objects: undefined }]))).toBe(false);
    expect(setting.isPermitted('{}')).toBe(false);
    expect(setting.isPermitted('not JSON')).toBe(false);
    expect(setting.isPermitted(7)).toBe(false);
    // A value the setting does not permit gives no Custom Combat map.
    expect(customMapsOf('not JSON')).toEqual([]);
  });

  it('need not be a valid Combat map', () => {
    // A Combat map that holds nothing has no Starting area, so it is not valid, and it is permitted.
    expect(combatMapProblems(BLANK, PIECES).length).toBeGreaterThan(0);
    expect(combatMapsOfText(customMapsText([BLANK]))).toEqual([BLANK]);
  });

  it('converts one kept in the earlier format, with `tiles` and one Letter for each kind, when it is read', () => {
    // 3 Tiles wide and 2 high: every Letter of an Edge, Sandbags on two Tiles, and a Tile of each Starting area.
    const earlier = {
      format: 1,
      id: 'custom:1',
      name: 'Earlier',
      width: 3,
      height: 2,
      northEdges: ['WND', '...', 'OHW'],
      westEdges: ['W..W', 'H..D'],
      tiles: ['AS.', '.SE'],
    };
    const later = { ...BLANK, id: 'custom:2' };
    const stored = JSON.stringify([earlier, later]);
    expect(setting.isPermitted(stored)).toBe(true);
    const read = customMapsOf(stored);
    expect(read).toHaveLength(2);
    // One in the format of now stays as it is.
    expect(read[1]).toEqual(later);
    const converted = read[0]!;
    expect(converted.format).toBe(COMBAT_MAP_FORMAT);
    expect([converted.id, converted.name, converted.width, converted.height]).toEqual([
      'custom:1',
      'Earlier',
      3,
      2,
    ]);
    // Each Letter of an Edge stands for the kind it stood for.
    expect(piecesOf(converted)).toEqual(
      sorted([
        'north 0,0 wall',
        'north 1,0 wall_with_window',
        'north 2,0 door',
        'north 0,2 doorway',
        'north 1,2 half_wall',
        'north 2,2 wall',
        'west 0,0 wall',
        'west 3,0 wall',
        'west 0,1 half_wall',
        'west 3,1 door',
      ]),
    );
    // Each `S` is Sandbags on its Tile, and what is left of `tiles` are the Starting areas.
    expect(converted.objects).toEqual([
      { kind: 'sandbags', x: 1, y: 0, turns: 0, variant: null },
      { kind: 'sandbags', x: 1, y: 1, turns: 0, variant: null },
    ]);
    expect(converted.startingAreas).toEqual(['A..', '..E']);
    // It is a Combat map the kinds of the Game build can stand on, and it is kept in the format of now from then on.
    expect(shapeProblems(converted, GAME_PIECES)).toEqual([]);
    expect(customMapsOf(customMapsText(read))).toEqual(read);
    // One in the earlier format that is none, e.g. with a text of the wrong length, gives nothing.
    expect(setting.isPermitted(JSON.stringify([{ ...earlier, tiles: ['AS.'] }]))).toBe(false);
  });

  it('gives a name that is taken a space and the lowest whole number from 2 that makes it new', () => {
    expect(freeName('Compound copy', [])).toBe('Compound copy');
    expect(freeName('Compound copy', ['Compound', 'Compound copy'])).toBe('Compound copy 2');
    expect(freeName('Compound copy', ['Compound copy', 'Compound copy 2', 'Compound copy 4'])).toBe(
      'Compound copy 3',
    );
  });

  it('tells a Custom Combat map from a CombatMap of the Game build', () => {
    const made = newCustomMap(BUILT_IN, []);
    expect(isCustomId(made.id)).toBe(true);
    for (const map of BUILT_IN) {
      expect(isCustomId(map.id)).toBe(false);
    }
  });

  it('reads in the Changed settings as how many there are', () => {
    const report = {
      setting: setting.setting,
      name: setting.name,
      effectiveValue: customMapsText([BLANK]),
      gameBuildDefault: setting.gameBuildDefault,
      stored: true,
      permitted: setting.permitted,
    };
    expect(changedSettingLine(report)).toBe('Custom Combat maps: 1 Combat map (default none)');
  });
});

describe('MAPED: Opening the Map editor', () => {
  it('reads "Edit map" while closed and "Close editor" while open, and the M key presses it', () => {
    expect(editMapButtonLabel(false)).toBe('Edit map');
    expect(editMapButtonLabel(true)).toBe('Close editor');
    expect(EDIT_MAP_KEY).toBe('M');
  });
});

describe('MAPED: Map controls', () => {
  it('New: makes a Custom Combat map named "Custom map", 40 Tiles wide and 32 high, that holds nothing', () => {
    const made = newCustomMap(BUILT_IN, []);
    expect(NEW_MAP_NAME).toBe('Custom map');
    expect([NEW_MAP_WIDTH, NEW_MAP_HEIGHT]).toEqual([40, 32]);
    expect(made.name).toBe('Custom map');
    expect([made.width, made.height]).toEqual([40, 32]);
    expect(piecesOf(made)).toEqual([]);
    expect(made.edgePieces).toEqual([]);
    expect(made.objects).toEqual([]);
    expect(made.startingAreas.every((text) => text === '.'.repeat(40))).toBe(true);
    // A second one gets a name and an identifier of its own.
    const second = newCustomMap(BUILT_IN, [made]);
    expect(second.name).toBe('Custom map 2');
    expect(second.id).not.toBe(made.id);
  });

  it('Duplicate: makes a Custom Combat map equal to the Combat map shown, named after it with " copy" added', () => {
    const source = BUILT_IN[0]!;
    const copy = duplicateMap(source, BUILT_IN, []);
    expect(COPY_SUFFIX).toBe(' copy');
    expect(copy.name).toBe(`${source.name} copy`);
    expect(isCustomId(copy.id)).toBe(true);
    expect({ ...copy, id: source.id, name: source.name }).toEqual(source);
    expect(duplicateMap(source, BUILT_IN, [copy]).name).toBe(`${source.name} copy 2`);
  });

  it('Name: takes no empty name and no name another Combat map of the select has', () => {
    const first = { ...BLANK, id: 'custom:1', name: 'First' };
    const second = { ...BLANK, id: 'custom:2', name: 'Second' };
    const customs = [first, second];
    expect(nameIsFree('Third', first, BUILT_IN, customs)).toBe(true);
    expect(nameIsFree('', first, BUILT_IN, customs)).toBe(false);
    expect(nameIsFree('Second', first, BUILT_IN, customs)).toBe(false);
    expect(nameIsFree(BUILT_IN[0]!.name, first, BUILT_IN, customs)).toBe(false);
    // Its own name is no other's.
    expect(nameIsFree('First', first, BUILT_IN, customs)).toBe(true);
  });

  it('Size: keeps the north-west corner, drops what no longer lies on the Combat map, and adds nothing', () => {
    let map = put(BLANK, north(1, 0), 'wall');
    map = put(map, west(5, 3), 'door');
    map = withObject(map, tile(0, 0));
    map = withArea(map, tile(5, 3), 'agents');
    // Smaller: the Wall and the Sandbags near the corner stay, and the Door and the Starting area are dropped.
    const smaller = resizedCombatMap(map, PIECES, 3, 2);
    expect([smaller.width, smaller.height]).toEqual([3, 2]);
    expect(piecesOf(smaller)).toEqual(['north 1,0 wall']);
    expect(objectAt(smaller, tile(0, 0))).toBe('sandbags');
    expect(startingAreaTiles(layout(smaller), 'agents')).toEqual([]);
    expect(shapeProblems(smaller)).toEqual([]);
    // Larger: everything stays where it was, and the new Tiles and Edges hold nothing.
    const larger = resizedCombatMap(map, PIECES, 9, 7);
    expect(piecesOf(larger)).toEqual(piecesOf(map));
    expect(objectAt(larger, tile(0, 0))).toBe('sandbags');
    expect(startingAreaTiles(layout(larger), 'agents')).toEqual([tile(5, 3)]);
    expect(objectAt(larger, tile(8, 6))).toBeNull();
    expect(shapeProblems(larger)).toEqual([]);
    // Each of the two is a whole number from 1 to 100.
    expect(COMBAT_MAP_MAX_SIZE).toBe(100);
    expect(resizedCombatMap(map, PIECES, 0, 4)).toBe(map);
    expect(resizedCombatMap(map, PIECES, 6, 101)).toBe(map);
    expect(resizedCombatMap(map, PIECES, 2.5, 4)).toBe(map);
  });

  it('Size: a Tile object of several Tiles is dropped once one of its Tiles no longer lies on the Combat map', () => {
    // The bench fills the Tiles in columns 2 and 3 of row 1.
    const long = withTileObject(BLANK, WITH_BENCH, tile(2, 1), { kind: 'bench' });
    expect(resizedCombatMap(long, WITH_BENCH, 4, 2).objects).toEqual(long.objects);
    const narrower = resizedCombatMap(long, WITH_BENCH, 3, 4);
    expect(narrower.objects).toEqual([]);
    expect(objectAt(narrower, tile(2, 1), WITH_BENCH)).toBeNull();
    expect(shapeProblems(narrower, WITH_BENCH)).toEqual([]);
  });
});

describe('MAPED: Brushes', () => {
  /** The names of the kinds that have a Brush and stand on Edges, or on Tiles, in the order of the table of the Brushes. */
  const named = (standsOn: 'edge' | 'tiles', pieces: PieceCatalog = PIECES): string[] =>
    BRUSH_KINDS.flatMap((id) => {
      const kind = pieces.kind(id);
      return kind !== null && kind.standsOn === standsOn ? [kind.name] : [];
    });

  it('lists one Brush for each kind of Piece of its table, each Starting area, the two that erase, and Room', () => {
    expect(BRUSHES.map((brush) => brush.name)).toEqual([
      ...named('edge'),
      'Erase Edge',
      'Room',
      ...named('tiles'),
      "Starting area of the Agents' side",
      "Starting area of the Enemies' side",
      'Erase Tile',
    ]);
    expect(new Set(BRUSHES.map((brush) => brush.id)).size).toBe(BRUSHES.length);
    // The table of the Brushes names five kinds of Edge piece and one kind of Tile object.
    expect([named('edge').length, named('tiles').length]).toEqual([5, 1]);
    // A Brush of a kind reads the `name` of that kind.
    for (const id of BRUSH_KINDS) {
      expect(brushOf(BRUSHES, id)).toMatchObject({ id, name: PIECES.kind(id)!.name });
    }
  });

  it('has a Brush for each of these kinds in the Game build, and none for a kind outside its table', () => {
    // Each kind of the table is a kind of the Game build, where it stands as the table says, so no Brush is missing.
    expect([named('edge', GAME_PIECES).length, named('tiles', GAME_PIECES).length]).toEqual([5, 1]);
    expect(brushesOf(GAME_PIECES).map((brush) => brush.id)).toEqual(BRUSHES.map((brush) => brush.id));
    // A kind outside the table has no Brush.
    expect(brushesOf(WITH_BENCH)).toEqual(BRUSHES);
    // A Game build without a kind has no Brush of it, and none that puts it: Room puts a Wall.
    expect(ROOM_KIND).toBe('wall');
    const fewer = pieceCatalogOf(
      TEST_KINDS.filter((kind) => kind.id !== 'wall' && kind.id !== 'sandbags'),
      TEST_MATERIALS,
    );
    expect(brushesOf(fewer).map((brush) => brush.id)).toEqual(
      BRUSHES.map((brush) => brush.id).filter((id) => !['wall', 'room', 'sandbags'].includes(id)),
    );
  });

  it('opens with Wall', () => {
    expect(brushOf(BRUSHES, OPENING_BRUSH)).toMatchObject({
      id: 'wall',
      puts: { kind: 'piece', piece: 'wall' },
    });
  });

  it('stands each Brush that puts something beside what it puts, whose colour of the Map view it has', () => {
    const colourOf = (material: string): string => TEST_MATERIALS.find((item) => item.id === material)!.color;
    for (const brush of BRUSHES) {
      const colour = brushColour(brush, PIECES);
      if (brush.puts === null) {
        expect(brush.name.startsWith('Erase')).toBe(true);
        expect(colour).toBeNull();
      } else if (brush.puts.kind === 'piece') {
        expect(colour).toMatch(/^#[0-9a-f]{6}$/);
      } else {
        expect(colour).toBe(MAP_PALETTE.startingAreas[brush.puts.side]);
        expect(colour).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
    // A kind of Piece has the colour of most of its Voxels, as in the legend: that of the `color` of a PieceMaterial.
    expect(brushColour(brushOf(BRUSHES, 'wall'), PIECES)).toBe(colourOf('test_stone'));
    expect(brushColour(brushOf(BRUSHES, 'room'), PIECES)).toBe(colourOf('test_stone'));
    expect(brushColour(brushOf(BRUSHES, 'door'), PIECES)).toBe(colourOf('test_leaf'));
    expect(brushColour(brushOf(BRUSHES, 'sandbags'), PIECES)).toBe(colourOf('test_sack'));
  });

  it('an Edge piece Brush puts its Edge piece on each Edge it covers, in place of what the Edge held', () => {
    const kinds = BRUSHES.filter((brush) => brush.on === 'edge' && brush.puts !== null).map(
      (brush) => brush.id,
    );
    expect(kinds).toHaveLength(5);
    for (const kind of kinds) {
      const before = put(BLANK, north(2, 1), kind === 'wall' ? 'door' : 'wall');
      const after = stroked(before, kind, pickNear(before, 2, 1, 'north'));
      expect(piecesOf(after)).toEqual([`north 2,1 ${kind}`]);
    }
  });

  it('gives each Edge piece a character of `edge_pieces` by itself', () => {
    const wall = (letter: string): CombatMapEdgePiece => ({ letter, kind: 'wall', variant: null });
    const door = (letter: string): CombatMapEdgePiece => ({ letter, kind: 'door', variant: null });
    // The first kind put gets the first character that stands for nothing, and each Edge piece of that kind the same.
    const one = stroked(BLANK, 'wall', pickNear(BLANK, 1, 1, 'north'), pickNear(BLANK, 3, 1, 'north'));
    expect(one.edgePieces).toEqual([wall('A')]);
    expect(one.northEdges[1]).toBe('.AAA..');
    // Another kind gets another, and a kind that has one keeps it.
    const two = stroked(one, 'door', pickNear(one, 2, 1, 'north'));
    expect(two.edgePieces).toEqual([wall('A'), door('B')]);
    expect(two.northEdges[1]).toBe('.ABA..');
    expect(stroked(two, 'wall', pickNear(two, 0, 3, 'west')).edgePieces).toEqual(two.edgePieces);
    // A kind takes the character that the list the Map editor prefers gives it, e.g. the characters of the CombatMaps
    // of the Game build, while no other kind has it.
    const preferred = [wall('W'), door('A')];
    const pressed = (brush: BrushId, map: CombatMap): CombatMap =>
      strokeApplied(
        map,
        strokeStarted(brushOf(BRUSHES, brush), pickNear(map, 4, 2, 'north')),
        PIECES,
        preferred,
      );
    expect(pressed('wall', BLANK).edgePieces).toEqual([wall('W')]);
    expect(pressed('door', BLANK).edgePieces).toEqual([door('A')]);
    expect(pressed('door', one).edgePieces).toEqual([wall('A'), door('B')]);
    // An Edge piece with a variant is another Edge piece, with a character of its own.
    expect(put(one, west(0, 0), 'wall', 'plaster').edgePieces).toEqual([
      wall('A'),
      { letter: 'B', kind: 'wall', variant: 'plaster' },
    ]);
    // Every such Combat map has the properties of a CombatMap.
    for (const map of [one, two, pressed('door', one)]) {
      expect(shapeProblems(map)).toEqual([]);
    }
  });

  it('gives up the characters that no Edge holds any more once every character stands for something', () => {
    // The letters and the digits: 62 characters, each of which stands for a kind that no Edge holds.
    const characters = Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789');
    const stale = characters.map((letter): CombatMapEdgePiece => ({
      letter,
      kind: 'door',
      variant: `look_${letter}`,
    }));
    // One of them is held by an Edge, and stays.
    const full = { ...BLANK, edgePieces: stale, northEdges: ['Q.....', ...BLANK.northEdges.slice(1)] };
    const after = put(full, north(2, 1), 'wall');
    expect(after.edgePieces).toEqual([
      { letter: 'Q', kind: 'door', variant: 'look_Q' },
      { letter: 'A', kind: 'wall', variant: null },
    ]);
    expect(after.northEdges.slice(0, 2)).toEqual(['Q.....', '..A...']);
  });

  it('Erase Edge removes the Edge piece of each Edge it covers', () => {
    let map = put(BLANK, north(2, 1), 'wall');
    map = put(map, north(3, 1), 'half_wall');
    map = put(map, north(4, 1), 'door');
    const after = stroked(map, 'eraseEdge', pickNear(map, 2, 1, 'north'), pickNear(map, 3, 1, 'north'));
    expect(piecesOf(after)).toEqual(['north 4,1 door']);
  });

  it('Room puts a Wall on each Edge of the outline of the rectangle of Tiles it covers', () => {
    // From the Tile in column 1 of row 1 to the Tile in column 3 of row 2: 3 Tiles wide and 2 high.
    const after = stroked(BLANK, 'room', pickAt(BLANK, 1.5, 1.5), pickAt(BLANK, 3.5, 2.5));
    expect(piecesOf(after)).toEqual(
      sorted([
        'north 1,1 wall',
        'north 2,1 wall',
        'north 3,1 wall',
        'north 1,3 wall',
        'north 2,3 wall',
        'north 3,3 wall',
        'west 1,1 wall',
        'west 1,2 wall',
        'west 4,1 wall',
        'west 4,2 wall',
      ]),
    );
    // Dragged the other way, it is the same room.
    expect(stroked(BLANK, 'room', pickAt(BLANK, 3.5, 2.5), pickAt(BLANK, 1.5, 1.5))).toEqual(after);
    // It leaves what the Tiles hold as it was.
    expect(after.startingAreas).toEqual(BLANK.startingAreas);
    expect(after.objects).toEqual(BLANK.objects);
  });

  it('Sandbags, a Starting area, and Erase Tile each replace what a Tile held', () => {
    const at = pickAt(BLANK, 2.5, 1.5);
    const sandbags = stroked(BLANK, 'sandbags', at);
    expect(objectAt(sandbags, tile(2, 1))).toBe('sandbags');
    // Sandbags again leave the Tile with the one Tile object.
    expect(stroked(sandbags, 'sandbags', at)).toEqual(sandbags);
    // A Starting area in place of the Sandbags, and the other Starting area in place of that one.
    const agents = stroked(sandbags, 'agents', at);
    expect(objectAt(agents, tile(2, 1))).toBeNull();
    expect(startingAreaAt(layout(agents), tile(2, 1))).toBe('agents');
    const enemies = stroked(agents, 'enemies', at);
    expect(startingAreaAt(layout(enemies), tile(2, 1))).toBe('enemies');
    // Sandbags in place of a Starting area: a Tile that holds a Tile object belongs to neither.
    const again = stroked(enemies, 'sandbags', at);
    expect(startingAreaAt(layout(again), tile(2, 1))).toBeNull();
    expect(shapeProblems(again)).toEqual([]);
    // Erase Tile removes the Tile object, and takes a Tile out of its Starting area.
    expect(stroked(again, 'eraseTile', at)).toEqual(BLANK);
    expect(stroked(enemies, 'eraseTile', at)).toEqual(BLANK);
  });

  it('a Brush for Tiles takes the whole of a Tile object of several Tiles that filled a Tile it covers', () => {
    // The bench fills the Tiles in columns 2 and 3 of row 1; each Stroke is on the second of them.
    const long = withTileObject(BLANK, WITH_BENCH, tile(2, 1), { kind: 'bench' });
    expect([objectAt(long, tile(2, 1), WITH_BENCH), objectAt(long, tile(3, 1), WITH_BENCH)]).toEqual([
      'bench',
      'bench',
    ]);
    const at = pickAt(long, 3.5, 1.5);
    const sandbags = stroked(long, 'sandbags', at, at, WITH_BENCH);
    expect(sandbags.objects).toEqual([{ kind: 'sandbags', x: 3, y: 1, turns: 0, variant: null }]);
    const area = stroked(long, 'agents', at, at, WITH_BENCH);
    expect(area.objects).toEqual([]);
    expect(startingAreaTiles(layoutOf(area, WITH_BENCH), 'agents')).toEqual([tile(3, 1)]);
    expect(stroked(long, 'eraseTile', at, at, WITH_BENCH)).toEqual(BLANK);
    // A Stroke on another Tile leaves it.
    expect(stroked(long, 'sandbags', pickAt(long, 4.5, 1.5), undefined, WITH_BENCH).objects).toHaveLength(2);
  });
});

describe('MAPED: Strokes', () => {
  const brush = (id: BrushId) => brushOf(BRUSHES, id);

  it('reads the pointer on the floor: the Tile it is over, and the Edge of that Tile nearest to it', () => {
    expect(pickAt(BLANK, 2.5, 1.2)).toEqual({ tile: tile(2, 1), edge: north(2, 1) });
    expect(pickAt(BLANK, 2.5, 1.8)).toEqual({ tile: tile(2, 1), edge: north(2, 2) });
    expect(pickAt(BLANK, 2.2, 1.5)).toEqual({ tile: tile(2, 1), edge: west(2, 1) });
    expect(pickAt(BLANK, 2.8, 1.5)).toEqual({ tile: tile(2, 1), edge: west(3, 1) });
    // The south Edge of the last row and the east Edge of the last column lie on the rim.
    expect(pickAt(BLANK, 5.9, 3.5).edge).toEqual(west(6, 3));
    expect(pickAt(BLANK, 5.5, 3.9).edge).toEqual(north(5, 4));
  });

  it('counts a pointer off the Combat map as on the Tile of the rim nearest to it', () => {
    expect(pickAt(BLANK, -3, 1.5).tile).toEqual(tile(0, 1));
    expect(pickAt(BLANK, 2.5, 99).tile).toEqual(tile(2, 3));
    expect(pickAt(BLANK, 99, -99).tile).toEqual(tile(5, 0));
  });

  it('finds the point of the floor under the pointer from where the camera stands', () => {
    const size = { width: 40, height: 32 };
    const camera = openingView(size, 1.5);
    // The centre of the Map view is the point the camera looks at.
    const centre = floorPointAt(camera, 0, 0, 800);
    expect(centre.x).toBeCloseTo(camera.targetX, 9);
    expect(centre.z).toBeCloseTo(camera.targetZ, 9);
    // CSIM2, Camera, Move: the floor follows the pointer, so after a drag the point that was at the centre is under
    // the pointer, from any side.
    for (const azimuth of [0, 0.7, 2, 4.4]) {
      const from = turned(camera, azimuth);
      const dragged = moved(from, 37, -52, 800, size);
      const under = floorPointAt(dragged, 37, -52, 800);
      expect(under.x).toBeCloseTo(from.targetX, 9);
      expect(under.z).toBeCloseTo(from.targetZ, 9);
    }
  });

  it('Edges: covers the Edge at the press and every Edge of the same straight line to the pointer', () => {
    const wall = brush('wall');
    // Pressed on the north Edge of the Tile in column 1 of row 2, and dragged to column 4, two rows away: the
    // line runs from west to east along the Edge pressed.
    const along = strokeMoved(strokeStarted(wall, pickNear(BLANK, 1, 2, 'north')), pickAt(BLANK, 4.5, 0.5));
    expect(edgesOf(strokeCover(along).edges)).toEqual(
      edgesOf([north(1, 2), north(2, 2), north(3, 2), north(4, 2)]),
    );
    expect(strokeCover(along).tiles).toEqual([]);
    // Pressed on a west Edge, the line runs from north to south, also toward the north.
    const down = strokeMoved(strokeStarted(wall, pickNear(BLANK, 3, 3, 'west')), pickAt(BLANK, 0.5, 1.5));
    expect(edgesOf(strokeCover(down).edges)).toEqual(edgesOf([west(3, 1), west(3, 2), west(3, 3)]));
    // Without a drag it covers the one Edge.
    expect(hoverCover(wall, pickNear(BLANK, 1, 2, 'east')).edges).toEqual([west(2, 2)]);
  });

  it('Room: covers the rectangle of Tiles between the Tile at the press and the Tile under the pointer', () => {
    const room = strokeMoved(strokeStarted(brush('room'), pickAt(BLANK, 4.5, 2.5)), pickAt(BLANK, 3.5, 0.5));
    expect(tilesOf(strokeCover(room).tiles)).toEqual(
      tilesOf([tile(3, 0), tile(4, 0), tile(3, 1), tile(4, 1), tile(3, 2), tile(4, 2)]),
    );
    // A press without a drag is a room of one Tile, closed in by its four Edges.
    const one = hoverCover(brush('room'), pickAt(BLANK, 2.5, 1.5));
    expect(tilesOf(one.tiles)).toEqual(['2,1']);
    expect(edgesOf(one.edges)).toEqual(edgesOf([north(2, 1), north(2, 2), west(2, 1), west(3, 1)]));
  });

  it('Tiles: covers every Tile the pointer passes over, also between two places far apart', () => {
    let stroke = strokeStarted(brush('sandbags'), pickAt(BLANK, 0.5, 0.5));
    stroke = strokeMoved(stroke, pickAt(BLANK, 3.5, 0.5));
    stroke = strokeMoved(stroke, pickAt(BLANK, 3.5, 2.5));
    // Back over a Tile it passed: each Tile is covered once.
    stroke = strokeMoved(stroke, pickAt(BLANK, 3.5, 1.5));
    expect(tilesOf(strokeCover(stroke).tiles)).toEqual(
      tilesOf([tile(0, 0), tile(1, 0), tile(2, 0), tile(3, 0), tile(3, 1), tile(3, 2)]),
    );
    expect(strokeCover(stroke).edges).toEqual([]);
    // A straight line of Tiles joins two places, with both ends.
    expect(tilesBetween(tile(0, 0), tile(3, 3))).toEqual([tile(0, 0), tile(1, 1), tile(2, 2), tile(3, 3)]);
    expect(tilesBetween(tile(2, 1), tile(2, 1))).toEqual([tile(2, 1)]);
  });

  it('a Stroke that runs past the rim changes only what the Combat map has', () => {
    const after = stroked(BLANK, 'wall', pickNear(BLANK, 4, 0, 'north'), pickAt(BLANK, 99, 0.5));
    expect(piecesOf(after)).toEqual(['north 4,0 wall', 'north 5,0 wall']);
    expect(shapeProblems(after)).toEqual([]);
  });
});

describe('MAPED: Erasing by click', () => {
  // A Tile that holds Sandbags, with a Wall on its north Edge and a Door on its west Edge.
  const walled = put(put(BLANK, north(2, 1), 'wall'), west(2, 1), 'door');
  const full = withObject(walled, tile(2, 1));
  /** A click on the Tile (2, 1), by how far it is from its north Edge and from its west Edge. */
  const click = (map: CombatMap, fromNorth: number, fromWest: number): CombatMap =>
    clickErased(map, PIECES, 2 + fromWest, 1 + fromNorth);
  /** A distance from an Edge at which the Edge counts as nearby, and one at which it does not. */
  const near = ERASE_EDGE_REACH / 2;
  const far = (ERASE_EDGE_REACH + 0.5) / 2;

  it('Edge nearby: erases the Edge piece of the Edge under the pointer while the pointer is near that Edge', () => {
    // Near the north Edge, the Wall goes, and the Sandbags and the Door stay.
    const after = click(full, near, 0.5);
    expect(edgePieceOn(layout(after), north(2, 1))).toBeNull();
    expect(objectAt(after, tile(2, 1))).toBe('sandbags');
    expect(edgePieceOn(layout(after), west(2, 1))?.kind.id).toBe('door');
    // Exactly a quarter of a Tile from the Edge is still near it.
    expect(ERASE_EDGE_REACH).toBe(0.25);
    expect(click(full, ERASE_EDGE_REACH, 0.5)).toEqual(after);
    // The Edge under the pointer is the nearest one: near the west Edge, the Door goes.
    expect(piecesOf(click(full, 0.5, near))).toEqual(['north 2,1 wall']);
  });

  it('Tile: erases what the Tile under the pointer holds, as the Erase Tile Brush removes it', () => {
    // Farther from the north Edge than a quarter of a Tile, the Sandbags go, and the Wall stays.
    expect(click(full, far, 0.5)).toEqual(walled);
    // Near an Edge that holds no Edge piece, the Tile is erased as well.
    expect(clickErased(full, PIECES, 2.5, 2 - near)).toEqual(walled);
    // A Tile of a Starting area is taken out of it.
    const area = withArea(walled, tile(2, 1), 'enemies');
    expect(startingAreaAt(layout(area), tile(2, 1))).toBe('enemies');
    expect(click(area, far, 0.5)).toEqual(walled);
    expect(click(area, far, 0.5)).toEqual(stroked(area, 'eraseTile', pickAt(area, 2.5, 1.5)));
    // A Tile object of several Tiles goes whole, from any Tile it fills.
    const long = withTileObject(BLANK, WITH_BENCH, tile(2, 1), { kind: 'bench' });
    expect(clickErased(long, WITH_BENCH, 3.5, 1.5)).toEqual(BLANK);
  });

  it('Edge: erases the Edge piece of the Edge under the pointer when the Tile holds nothing', () => {
    // Farther than a quarter of a Tile from the north Edge, which is still the nearest, over a Tile that holds nothing.
    expect(piecesOf(click(walled, far, 0.5))).toEqual(['west 2,1 door']);
    // The Edge that the Tile to the north shares is erased from that Tile as well.
    expect(piecesOf(clickErased(walled, PIECES, 2.5, 1 - far))).toEqual(['west 2,1 door']);
  });

  it('changes nothing when nothing is under the pointer, and nothing off the Combat map', () => {
    expect(clickErased(BLANK, PIECES, 2.5, 1.5)).toBe(BLANK);
    // The Edge under the pointer holds nothing, and neither does the Tile: the Wall of another Edge stays.
    expect(clickErased(walled, PIECES, 2.5, 2 - near)).toBe(walled);
    // Off the Combat map, the Tile of the rim is not under the pointer.
    const rim = withObject(put(BLANK, north(0, 0), 'wall'), tile(0, 0));
    expect(clickErased(rim, PIECES, -0.1, 0.1)).toBe(rim);
    expect(clickErased(rim, PIECES, 0.5, -0.1)).toBe(rim);
    expect(clickErased(rim, PIECES, BLANK.width + 0.1, 0.5)).toBe(rim);
    expect(clickErased(rim, PIECES, 0.5, BLANK.height + 0.1)).toBe(rim);
  });

  it('is one step of undo, and a click that erases nothing is none', () => {
    const history = stepped(historyOf(full), click(full, near, 0.5));
    expect(canUndo(history)).toBe(true);
    expect(undone(history).present).toEqual(full);
    expect(redone(undone(history)).present).toEqual(click(full, near, 0.5));
    // Two clicks are two steps, each taken back alone: the second erases the Sandbags, so that the Door is left.
    const twice = stepped(history, click(history.present, far, 0.5));
    expect(piecesOf(twice.present)).toEqual(['west 2,1 door']);
    expect(twice.present.objects).toEqual([]);
    expect(undone(twice).present).toEqual(history.present);
    const blank = historyOf(BLANK);
    expect(stepped(blank, clickErased(BLANK, PIECES, 2.5, 1.5))).toBe(blank);
  });
});

describe('MAPED: Undo and redo', () => {
  const first = put(BLANK, north(0, 0), 'wall');
  const second = put(first, north(1, 0), 'wall');

  it('takes the last step back, and makes a step taken back again', () => {
    let history = stepped(stepped(historyOf(BLANK), first), second);
    expect(canUndo(history)).toBe(true);
    expect(canRedo(history)).toBe(false);
    history = undone(history);
    expect(history.present).toEqual(first);
    history = undone(history);
    expect(history.present).toEqual(BLANK);
    expect(canUndo(history)).toBe(false);
    // With no step to take back, Undo changes nothing.
    expect(undone(history)).toBe(history);
    history = redone(redone(history));
    expect(history.present).toEqual(second);
    expect(redone(history)).toBe(history);
  });

  it('a new step drops the steps taken back', () => {
    const history = undone(stepped(stepped(historyOf(BLANK), first), second));
    const other = put(first, west(0, 0), 'door');
    const next = stepped(history, other);
    expect(canRedo(next)).toBe(false);
    expect(undone(next).present).toEqual(first);
  });

  it('a new name is one step, and a change that changes nothing is none', () => {
    const history = historyOf(BLANK);
    expect(stepped(history, { ...BLANK })).toBe(history);
    const renamed = stepped(history, { ...BLANK, name: 'Other' });
    expect(undone(renamed).present.name).toBe('Blank');
    // A Tile object put, and one turned, is a step each.
    const sandbags = withObject(BLANK, tile(1, 1));
    expect(stepped(history, sandbags).present).toBe(sandbags);
    const bench = withTileObject(BLANK, WITH_BENCH, tile(1, 1), { kind: 'bench' });
    const turnedBench = withTileObject(BLANK, WITH_BENCH, tile(1, 1), { kind: 'bench', turns: 1 });
    expect(stepped(historyOf(bench), turnedBench).present).toBe(turnedBench);
  });

  it('keeps the last 100 steps', () => {
    expect(HISTORY_STEPS).toBe(100);
    let history = historyOf(BLANK);
    // 105 steps, each a Combat map with another name.
    for (let step = 1; step <= 105; step += 1) {
      history = stepped(history, { ...BLANK, name: `Step ${step}` });
    }
    let taken = 0;
    while (canUndo(history)) {
      history = undone(history);
      taken += 1;
    }
    expect(taken).toBe(100);
    // The 100th step back is the Combat map as the 5th step left it.
    expect(history.present.name).toBe('Step 5');
  });

  it('puts the Combat map of a step in its place in the list', () => {
    const other = { ...BLANK, id: 'custom:2', name: 'Other' };
    expect(withCustomMap([BLANK, other], first)).toEqual([first, other]);
  });
});

describe('MAPED: Checks', () => {
  /** A Combat map with both Starting areas at their fewest Tiles and one ground. */
  function valid(): CombatMap {
    let map = emptyCombatMap('custom:1', 'Valid', 10, 4);
    for (let x = 0; x < STARTING_AREA_MIN_TILES; x += 1) {
      map = withArea(map, tile(x, 0), 'agents');
      map = withArea(map, tile(x, 3), 'enemies');
    }
    return map;
  }

  it('lists Room to stand once for each side and One ground, each with "✓" while it holds', () => {
    const checks = mapChecks(valid(), PIECES);
    expect(checks.map(checkLine)).toEqual([
      "Room to stand, Agents' side ✓",
      "Room to stand, Enemies' side ✓",
      'One ground ✓',
    ]);
    expect(markedTiles(valid(), PIECES)).toEqual([]);
  });

  it('a check that fails reads its count, and its Tiles are marked', () => {
    // The Agents' side loses a Tile of its Starting area, which then has one fewer than it needs.
    let map = stroked(valid(), 'eraseTile', pickAt(BLANK, 0.5, 0.5));
    // A room of one Tile, closed by Walls, cuts its Tile off from the rest.
    map = stroked(map, 'room', pickAt(map, 9.5, 1.5));
    const fewer = STARTING_AREA_MIN_TILES - 1;
    expect(mapChecks(map, PIECES).map(checkLine)).toEqual([
      `Room to stand, Agents' side: ${fewer} of ${STARTING_AREA_MIN_TILES} Tiles`,
      "Room to stand, Enemies' side ✓",
      'One ground: 1 open Tile cut off',
    ]);
    // Every Tile of the Starting area that has too few, and the open Tile cut off from the largest ground.
    expect(tilesOf(markedTiles(map, PIECES))).toEqual(
      tilesOf([...startingAreaTiles(layout(map), 'agents'), tile(9, 1)]),
    );
  });

  it('counts the open Tiles cut off from the largest ground', () => {
    // A room 2 Tiles wide and 1 high holds 2 open Tiles, fewer than the rest of the Combat map.
    const map = stroked(valid(), 'room', pickAt(BLANK, 4.5, 1.5), pickAt(BLANK, 5.5, 1.5));
    expect(checkLine(mapChecks(map, PIECES)[2]!)).toBe('One ground: 2 open Tiles cut off');
    expect(tilesOf(markedTiles(map, PIECES))).toEqual(tilesOf([tile(4, 1), tile(5, 1)]));
    // A Tile that a Tile object fills is no open Tile: with Sandbags on one of the two, one is cut off.
    const filled = stroked(map, 'sandbags', pickAt(map, 4.5, 1.5));
    expect(checkLine(mapChecks(filled, PIECES)[2]!)).toBe('One ground: 1 open Tile cut off');
    expect(tilesOf(markedTiles(filled, PIECES))).toEqual(['5,1']);
  });

  it('marks a Tile once that two failed checks are about', () => {
    // The Starting area of the Agents' side is one Tile, and that Tile is walled in.
    let map = emptyCombatMap('custom:1', 'Both', 6, 4);
    map = stroked(map, 'agents', pickAt(map, 2.5, 1.5));
    map = stroked(map, 'room', pickAt(map, 2.5, 1.5));
    expect(tilesOf(markedTiles(map, PIECES))).toEqual(['2,1']);
  });
});

describe('MAPED: Export and import', () => {
  const contentDir = join(import.meta.dirname, '..', '..', 'content', 'tactical-combat', 'combat_maps');

  it('Export: the text of a CombatMap of the Game build is its GDR file', () => {
    const files = readdirSync(contentDir).filter((file) => file.endsWith('.yaml'));
    expect(files.length).toBe(BUILT_IN.length);
    for (const file of files) {
      const authored = readFileSync(join(contentDir, file), 'utf8').replaceAll('\r\n', '\n');
      const map = BUILT_IN.find((item) => `${item.id}.yaml` === file)!;
      expect(combatMapText(map)).toBe(authored);
    }
  });

  it('Export: the identifier is the name in lowercase, each run of other characters replaced by "_"', () => {
    expect(exportId('Compound')).toBe('compound');
    expect(exportId('Custom map 2')).toBe('custom_map_2');
    expect(exportId('Bank -- Vault (night)')).toBe('bank_vault_night_');
    expect(combatMapText({ ...BLANK, name: 'Custom map 2' }).split('\n')[0]).toBe('id: custom_map_2');
  });

  it('Export: names each character that an Edge holds, and each Tile object with its `turns` and its `variant` where it has them', () => {
    let map = put(BLANK, north(1, 0), 'wall');
    map = put(map, west(0, 1), 'wall', 'plaster');
    // A Door that is erased again: its character stands for it still, and no Edge holds it.
    map = put(put(map, north(3, 0), 'door'), north(3, 0), null);
    expect(map.edgePieces).toHaveLength(3);
    map = withObject(map, tile(5, 0));
    // The bench after one quarter turn fills the Tiles in rows 2 and 3 of column 2.
    map = withTileObject(map, WITH_BENCH, tile(2, 2), { kind: 'bench', turns: 1, variant: 'plaster' });
    map = withArea(map, tile(0, 0), 'agents');
    const empty = "  - '......'";
    expect(combatMapText(map).split('\n')).toEqual([
      'id: blank',
      'type: CombatMap',
      'name: Blank',
      'width: 6',
      'height: 4',
      'edge_pieces:',
      '  A: { kind: wall }',
      '  B: { kind: wall, variant: plaster }',
      'north_edges:',
      "  - '.A....'",
      ...[empty, empty, empty, empty],
      'west_edges:',
      "  - '.......'",
      "  - 'B......'",
      "  - '.......'",
      "  - '.......'",
      'starting_areas:',
      "  - 'A.....'",
      ...[empty, empty, empty],
      'objects:',
      '  - { kind: sandbags, x: 5, y: 0 }',
      '  - { kind: bench, x: 2, y: 2, turns: 1, variant: plaster }',
      '',
    ]);
    // A Combat map that holds nothing names no character and lists no Tile object.
    const blank = combatMapText(BLANK).split('\n');
    expect(blank).toContain('edge_pieces: {}');
    expect(blank).toContain('objects: []');
  });

  it('Import: reads the text that Export writes, with the name the text gives', () => {
    let map = stroked(BLANK, 'room', pickAt(BLANK, 1.5, 1.5), pickAt(BLANK, 3.5, 2.5));
    map = stroked(map, 'door', pickNear(map, 2, 1, 'north'));
    map = put(map, west(6, 0), 'half_wall', 'plaster');
    map = stroked(map, 'sandbags', pickAt(map, 5.5, 0.5));
    map = withTileObject(map, WITH_BENCH, tile(4, 1), { kind: 'bench', turns: 3, variant: 'plaster' });
    map = stroked(map, 'enemies', pickAt(map, 0.5, 3.5), pickAt(map, 4.5, 3.5));
    for (const name of ['Blank', "Agents' last stand: part 2", 'true', '42']) {
      const read = combatMapOfText(combatMapText({ ...map, name }), 'custom:9', WITH_BENCH);
      expect(read).toEqual({ ok: true, map: { ...map, id: 'custom:9', name } });
    }
    // One that holds nothing is read as well.
    expect(combatMapOfText(combatMapText(BLANK), 'custom:9', PIECES)).toEqual({
      ok: true,
      map: { ...BLANK, id: 'custom:9' },
    });
  });

  it('Import: reads a CombatMap GDR file with comments, a document start, and texts quoted otherwise', () => {
    const text = [
      '# A Combat map 2 Tiles wide and 1 high.',
      '---',
      'id: tiny',
      'type: CombatMap',
      'name: "Tiny"   # its display name',
      'width: 2',
      'height: 1',
      'edge_pieces:',
      '  W: { kind: wall, variant: plaster }   # a Wall of another look',
      "  '1': { kind: door }",
      '  "H": {kind: half_wall}',
      'north_edges:',
      '  - "W1"',
      '  - ..',
      'west_edges:',
      "  - 'W.H'",
      'starting_areas:',
      '  - A.',
      'objects:',
      '  - { kind: sandbags, x: 1, y: 0 }   # in the east',
      '',
    ].join('\r\n');
    const tiny = {
      format: COMBAT_MAP_FORMAT,
      id: 'custom:1',
      name: 'Tiny',
      width: 2,
      height: 1,
      edgePieces: [
        { letter: 'W', kind: 'wall', variant: 'plaster' },
        { letter: '1', kind: 'door', variant: null },
        { letter: 'H', kind: 'half_wall', variant: null },
      ],
      northEdges: ['W1', '..'],
      westEdges: ['W.H'],
      startingAreas: ['A.'],
      objects: [{ kind: 'sandbags', x: 1, y: 0, turns: 0, variant: null }],
      // A text that states no ground and no roof: every Tile is bare.
      groundMaterials: [],
      ground: ['..'],
      roofs: [],
    };
    expect(combatMapOfText(text, 'custom:1', PIECES)).toEqual({ ok: true, map: tiny });
    // A Combat map with no Tile object need not state `objects`.
    const without = text.replace(/objects:\r\n.*\r\n/, '');
    expect(without).not.toContain('objects');
    expect(combatMapOfText(without, 'custom:1', PIECES)).toEqual({ ok: true, map: { ...tiny, objects: [] } });
  });

  it('Export, Import, and resizing keep the ground and the roofs of a Combat map', () => {
    const material = (id: string, covers: 'ground' | 'roof'): PieceMaterial => ({
      id,
      name: id,
      covers,
      stopsShots: false,
      color: '#808080',
      pattern: 'plain',
      breaksAs: 'masonry',
    });
    const kinds = piecesWith([], [material('test_grass', 'ground'), material('test_roofing', 'roof')]);
    const map: CombatMap = {
      ...BLANK,
      groundMaterials: [
        { letter: 'g', material: 'test_grass' },
        { letter: '2', material: 'test_grass' },
      ],
      ground: ['gg....', 'g.....', '....22', '....22'],
      roofs: [
        { shape: 'flat', x: 0, y: 0, width: 2, depth: 2, material: 'test_roofing' },
        { shape: 'gable', x: 3, y: 1, width: 3, depth: 3, material: 'test_roofing' },
      ],
    };
    const text = combatMapText(map);
    expect(text.split('\n').slice(-12)).toEqual([
      'ground_materials:',
      '  g: test_grass',
      "  '2': test_grass",
      'ground:',
      "  - 'gg....'",
      "  - 'g.....'",
      "  - '....22'",
      "  - '....22'",
      'roofs:',
      '  - { shape: flat, x: 0, y: 0, width: 2, depth: 2, material: test_roofing }',
      '  - { shape: gable, x: 3, y: 1, width: 3, depth: 3, material: test_roofing }',
      '',
    ]);
    expect(combatMapOfText(text, 'custom:9', kinds)).toEqual({ ok: true, map: { ...map, id: 'custom:9' } });
    // A Combat map with bare ground and no roof states neither.
    expect(combatMapText(BLANK)).not.toMatch(/ground|roofs/);
    // What a text names must cover what it is named for, and a roof lies on the Combat map.
    expect(combatMapOfText(text, 'custom:9', PIECES).ok).toBe(false);
    expect(
      combatMapOfText(text.replace('width: 3, depth: 3', 'width: 4, depth: 3'), 'custom:9', kinds).ok,
    ).toBe(false);
    // A stroke of a Brush changes neither.
    const stroke = stroked(map, 'wall', pickNear(map, 2, 1, 'north'));
    expect([stroke.ground, stroke.groundMaterials, stroke.roofs]).toEqual([
      map.ground,
      map.groundMaterials,
      map.roofs,
    ]);
    // A smaller size keeps the ground of the Tiles left, and each roof that still lies on the Combat map.
    const smaller = resizedCombatMap(map, kinds, 5, 3);
    expect(smaller.ground).toEqual(['gg...', 'g....', '....2']);
    expect(smaller.roofs).toEqual([map.roofs[0]]);
    expect(resizedCombatMap(map, kinds, 7, 5).ground).toEqual([
      ...map.ground.map((row) => `${row}.`),
      '.......',
    ]);
    // A Custom Combat map stored before a Combat map had ground and roofs is read with bare ground and no roof.
    const { groundMaterials: _materials, ground: _ground, roofs: _roofs, ...earlier } = BLANK;
    expect(combatMapsOfText(JSON.stringify([earlier]))).toEqual([BLANK]);
    expect(combatMapsOfText(customMapsText([map]))).toEqual([map]);
  });

  it('Import: the Custom Combat map made need not be valid, and gets a name no other has', () => {
    const read = combatMapOfText(combatMapText(BLANK), 'imported', PIECES);
    expect(read.ok).toBe(true);
    if (read.ok) {
      expect(combatMapProblems(read.map, PIECES).length).toBeGreaterThan(0);
      const made = customMapFrom(read.map, read.map.name, BUILT_IN, [BLANK]);
      expect(made.name).toBe('Blank 2');
      expect(isCustomId(made.id)).toBe(true);
      expect(made.id).not.toBe(BLANK.id);
    }
  });

  it('Import: a text that is not one CombatMap with the properties of a CombatMap makes nothing', () => {
    // A Wall on the north Edge of the Tile in column 2 of row 1, and Sandbags on the Tile in column 5 of row 0.
    const good = combatMapText(withObject(put(BLANK, north(2, 1), 'wall'), tile(5, 0)));
    expect(combatMapOfText(good, 'custom:1', PIECES).ok).toBe(true);
    const character = '  A: { kind: wall }';
    const object = '  - { kind: sandbags, x: 5, y: 0 }';
    const areas = "starting_areas:\n  - '......'";
    expect([good.includes(character), good.includes(object), good.includes(areas)]).toEqual([
      true,
      true,
      true,
    ]);
    const wrong: readonly string[] = [
      'Hello there',
      good.replace('type: CombatMap', 'type: Weapon'),
      good.replace('width: 6', 'width: six'),
      good.replace('width: 6', 'width: 7'),
      good.replace('height: 4\n', ''),
      `${good}damage: 3\n`,
      `${good}---\n${good}`,
      good.replace('name: Blank', 'name:'),
      // An Edge with a character that stands for nothing, and a Tile with one that names no Starting area.
      good.replace("  - '......'", "  - '..X...'"),
      good.replace(areas, "starting_areas:\n  - '..X...'"),
      // A character that names no kind of Edge piece of the Game build, or no variant of its kind, that is stated
      // twice, or that is not written with its properties.
      good.replace(character, '  A: { kind: no_such_kind }'),
      good.replace(character, '  A: { kind: sandbags }'),
      good.replace(character, '  A: { kind: wall, variant: no_such_variant }'),
      good.replace(character, '  A: { kind: wall, colour: red }'),
      good.replace(character, '  A: wall'),
      good.replace(character, `${character}\n  A: { kind: door }`),
      // A Tile object of no kind of Tile object, off the Combat map, on a Tile that another fills, on a Tile of a
      // Starting area, or turned by what is no quarter turn.
      good.replace(object, '  - { kind: wall, x: 5, y: 0 }'),
      good.replace(object, '  - { kind: sandbags, x: 6, y: 0 }'),
      good.replace(object, `${object}\n${object}`),
      good.replace(areas, "starting_areas:\n  - '.....A'"),
      good.replace(object, '  - { kind: sandbags, x: 5, y: 0, turns: 4 }'),
      good.replace(object, '  - { kind: sandbags, x: 5 }'),
      // The earlier format, which drew what each Tile holds as `tiles`.
      good.replace('starting_areas:', 'tiles:'),
    ];
    for (const text of wrong) {
      expect(text).not.toBe(good);
      const read = combatMapOfText(text, 'custom:1', PIECES);
      expect(read.ok, text).toBe(false);
      if (!read.ok) {
        // The dialog says what is wrong with it.
        expect(read.message).not.toBe('');
      }
    }
  });
});
