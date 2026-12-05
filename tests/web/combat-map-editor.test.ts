/**
 * Tests of MAPED: Custom Combat maps, Opening the Map editor, Map controls, Brushes, Strokes, Undo and redo, Checks, and
 * Export and import, on the modules that decide them without a browser.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import {
  COMBAT_MAP_MAX_SIZE,
  PIECE_KINDS,
  STARTING_AREA_MIN_TILES,
  combatMapProblems,
  combatMapsOfText,
  edgePieceOn,
  emptyCombatMap,
  resizedCombatMap,
  startingAreaAt,
  startingAreaTiles,
  tileObjectAt,
  withEdgePiece,
  withStartingArea,
  withTileObject,
  type CombatMap,
  type EdgePosition,
  type TilePosition,
} from '../../src/engine/index.ts';
import { combatMapOf } from '../../src/engine/mechanics/combat-v2/map.ts';
import { SETTINGS } from '../../src/engine/session/global-configuration.ts';
import { EDIT_MAP_KEY, editMapButtonLabel } from '../../src/web/combat-simulator-v2.ts';
import { floorPointAt, moved, openingView, turned } from '../../src/web/combat-v2/camera.ts';
import {
  BRUSHES,
  COPY_SUFFIX,
  CUSTOM_MAPS_SETTING,
  ERASE_EDGE_REACH,
  HISTORY_STEPS,
  NEW_MAP_HEIGHT,
  NEW_MAP_NAME,
  NEW_MAP_WIDTH,
  OPENING_BRUSH,
  brushOf,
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

const BUILT_IN: readonly CombatMap[] = gdrs.combatMaps.map(combatMapOf);

/** A Combat map 6 Tiles wide and 4 high that holds nothing. */
const BLANK = emptyCombatMap('custom:1', 'Blank', 6, 4);

const tile = (x: number, y: number): TilePosition => ({ x, y });
const north = (x: number, y: number): EdgePosition => ({ line: 'north', x, y });
const west = (x: number, y: number): EdgePosition => ({ line: 'west', x, y });

/** The pointer over the middle of a Tile, a little toward one of its Edges, which is then the nearest. */
function pickNear(map: CombatMap, x: number, y: number, toward: 'north' | 'east' | 'south' | 'west'): Pick {
  const offset = { north: [0.5, 0.2], east: [0.8, 0.5], south: [0.5, 0.8], west: [0.2, 0.5] }[toward];
  return pickAt(map, x + offset[0]!, y + offset[1]!);
}

/** The Combat map after one Stroke of a Brush from one pick to another. */
function stroked(map: CombatMap, brush: BrushId, from: Pick, to: Pick = from): CombatMap {
  return strokeApplied(map, strokeMoved(strokeStarted(brushOf(brush), from), to));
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
        const piece = edgePieceOn(map, edge);
        if (piece !== null) {
          found.push(`${edge.line} ${edge.x},${edge.y} ${piece.id}`);
        }
      }
    }
  }
  return sorted(found);
}

describe('MAPED: Custom Combat maps', () => {
  it('keeps them as a Global configuration setting whose Game build default is an empty list', () => {
    const setting = SETTINGS.find((item) => item.setting === CUSTOM_MAPS_SETTING)!;
    expect(setting.name).toBe('Custom Combat maps');
    expect(customMapsOf(setting.gameBuildDefault)).toEqual([]);
    expect(setting.isPermitted(setting.gameBuildDefault)).toBe(true);
  });

  it('permits a list of Combat maps, each with the size and the texts of a CombatMap and a name no other has', () => {
    const setting = SETTINGS.find((item) => item.setting === CUSTOM_MAPS_SETTING)!;
    const second = { ...BLANK, id: 'custom:2', name: 'Second' };
    const stored = customMapsText([BLANK, second]);
    expect(setting.isPermitted(stored)).toBe(true);
    // What is stored is read back as it was.
    expect(customMapsOf(stored)).toEqual([BLANK, second]);
    // Two of one name, a text of the wrong length, and a value that is no list are not permitted.
    expect(setting.isPermitted(customMapsText([BLANK, { ...second, name: BLANK.name }]))).toBe(false);
    expect(setting.isPermitted(customMapsText([{ ...BLANK, tiles: ['.'] }]))).toBe(false);
    expect(setting.isPermitted('{}')).toBe(false);
    expect(setting.isPermitted('not JSON')).toBe(false);
    expect(setting.isPermitted(7)).toBe(false);
    // A value the setting does not permit gives no Custom Combat map.
    expect(customMapsOf('not JSON')).toEqual([]);
  });

  it('need not be a valid Combat map', () => {
    // A Combat map that holds nothing has no Starting area, so it is not valid, and it is permitted.
    expect(combatMapProblems(BLANK).length).toBeGreaterThan(0);
    expect(combatMapsOfText(customMapsText([BLANK]))).toEqual([BLANK]);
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
    const setting = SETTINGS.find((item) => item.setting === CUSTOM_MAPS_SETTING)!;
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
    expect(made.tiles.every((text) => text === '.'.repeat(40))).toBe(true);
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
    let map = withEdgePiece(BLANK, north(1, 0), 'wall');
    map = withEdgePiece(map, west(5, 3), 'door');
    map = withTileObject(map, tile(0, 0), 'sandbags');
    map = withStartingArea(map, tile(5, 3), 'agents');
    // Smaller: the Wall and the Sandbags near the corner stay, and the Door and the Starting area are dropped.
    const smaller = resizedCombatMap(map, 3, 2);
    expect([smaller.width, smaller.height]).toEqual([3, 2]);
    expect(piecesOf(smaller)).toEqual(['north 1,0 wall']);
    expect(tileObjectAt(smaller, tile(0, 0))?.id).toBe('sandbags');
    expect(startingAreaTiles(smaller, 'agents')).toEqual([]);
    expect(combatMapProblems(smaller).filter((problem) => problem.kind === 'shape')).toEqual([]);
    // Larger: everything stays where it was, and the new Tiles and Edges hold nothing.
    const larger = resizedCombatMap(map, 9, 7);
    expect(piecesOf(larger)).toEqual(piecesOf(map));
    expect(tileObjectAt(larger, tile(0, 0))?.id).toBe('sandbags');
    expect(startingAreaTiles(larger, 'agents')).toEqual([tile(5, 3)]);
    expect(tileObjectAt(larger, tile(8, 6))).toBeNull();
    expect(combatMapProblems(larger).filter((problem) => problem.kind === 'shape')).toEqual([]);
    // Each of the two is a whole number from 1 to 100.
    expect(COMBAT_MAP_MAX_SIZE).toBe(100);
    expect(resizedCombatMap(map, 0, 4)).toBe(map);
    expect(resizedCombatMap(map, 6, 101)).toBe(map);
    expect(resizedCombatMap(map, 2.5, 4)).toBe(map);
  });
});

describe('MAPED: Brushes', () => {
  it('lists one Brush for each kind of Piece, each Starting area, the two that erase, and Room', () => {
    expect(BRUSHES.map((brush) => brush.name)).toEqual([
      ...PIECE_KINDS.filter((kind) => kind.standsOn === 'edge').map((kind) => kind.name),
      'Erase Edge',
      'Room',
      ...PIECE_KINDS.filter((kind) => kind.standsOn === 'tile').map((kind) => kind.name),
      "Starting area of the Agents' side",
      "Starting area of the Enemies' side",
      'Erase Tile',
    ]);
    expect(new Set(BRUSHES.map((brush) => brush.id)).size).toBe(BRUSHES.length);
  });

  it('opens with Wall', () => {
    expect(brushOf(OPENING_BRUSH).name).toBe('Wall');
  });

  it('stands each Brush that puts something beside what it puts, whose colour of the Map view it has', () => {
    for (const brush of BRUSHES) {
      if (brush.puts === null) {
        expect(brush.name.startsWith('Erase')).toBe(true);
      } else if (brush.puts.kind === 'piece') {
        expect(MAP_PALETTE.pieces[brush.puts.piece]).toMatch(/^#[0-9a-f]{6}$/);
      } else {
        expect(MAP_PALETTE.areas[brush.puts.side]).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
  });

  it('an Edge piece Brush puts its Edge piece on each Edge it covers, in place of what the Edge held', () => {
    for (const kind of PIECE_KINDS.filter((item) => item.standsOn === 'edge')) {
      const before = withEdgePiece(BLANK, north(2, 1), kind.id === 'wall' ? 'door' : 'wall');
      const after = stroked(before, kind.id, pickNear(before, 2, 1, 'north'));
      expect(piecesOf(after)).toEqual([`north 2,1 ${kind.id}`]);
    }
  });

  it('Erase Edge removes the Edge piece of each Edge it covers', () => {
    let map = withEdgePiece(BLANK, north(2, 1), 'wall');
    map = withEdgePiece(map, north(3, 1), 'halfWall');
    map = withEdgePiece(map, north(4, 1), 'door');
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
    expect(after.tiles).toEqual(BLANK.tiles);
  });

  it('Sandbags, a Starting area, and Erase Tile each replace what a Tile held', () => {
    const at = pickAt(BLANK, 2.5, 1.5);
    const sandbags = stroked(BLANK, 'sandbags', at);
    expect(tileObjectAt(sandbags, tile(2, 1))?.id).toBe('sandbags');
    // A Starting area in place of the Sandbags, and the other Starting area in place of that one.
    const agents = stroked(sandbags, 'agents', at);
    expect(tileObjectAt(agents, tile(2, 1))).toBeNull();
    expect(startingAreaAt(agents, tile(2, 1))).toBe('agents');
    const enemies = stroked(agents, 'enemies', at);
    expect(startingAreaAt(enemies, tile(2, 1))).toBe('enemies');
    // Sandbags in place of a Starting area: a Tile that holds a Tile object belongs to neither.
    const again = stroked(enemies, 'sandbags', at);
    expect(startingAreaAt(again, tile(2, 1))).toBeNull();
    // Erase Tile removes the Tile object, and takes a Tile out of its Starting area.
    expect(stroked(again, 'eraseTile', at)).toEqual(BLANK);
    expect(stroked(enemies, 'eraseTile', at)).toEqual(BLANK);
  });
});

describe('MAPED: Strokes', () => {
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
    const wall = brushOf('wall');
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
    const room = strokeMoved(
      strokeStarted(brushOf('room'), pickAt(BLANK, 4.5, 2.5)),
      pickAt(BLANK, 3.5, 0.5),
    );
    expect(tilesOf(strokeCover(room).tiles)).toEqual(
      tilesOf([tile(3, 0), tile(4, 0), tile(3, 1), tile(4, 1), tile(3, 2), tile(4, 2)]),
    );
    // A press without a drag is a room of one Tile, closed in by its four Edges.
    const one = hoverCover(brushOf('room'), pickAt(BLANK, 2.5, 1.5));
    expect(tilesOf(one.tiles)).toEqual(['2,1']);
    expect(edgesOf(one.edges)).toEqual(edgesOf([north(2, 1), north(2, 2), west(2, 1), west(3, 1)]));
  });

  it('Tiles: covers every Tile the pointer passes over, also between two places far apart', () => {
    let stroke = strokeStarted(brushOf('sandbags'), pickAt(BLANK, 0.5, 0.5));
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
    expect(combatMapProblems(after).filter((problem) => problem.kind === 'shape')).toEqual([]);
  });
});

describe('MAPED: Erasing by click', () => {
  // A Tile that holds Sandbags, with a Wall on its north Edge and a Door on its west Edge.
  const walled = withEdgePiece(withEdgePiece(BLANK, north(2, 1), 'wall'), west(2, 1), 'door');
  const full = withTileObject(walled, tile(2, 1), 'sandbags');
  /** A click on the Tile (2, 1), by how far it is from its north Edge and from its west Edge. */
  const click = (map: CombatMap, fromNorth: number, fromWest: number): CombatMap =>
    clickErased(map, 2 + fromWest, 1 + fromNorth);
  /** A distance from an Edge at which the Edge counts as nearby, and one at which it does not. */
  const near = ERASE_EDGE_REACH / 2;
  const far = (ERASE_EDGE_REACH + 0.5) / 2;

  it('Edge nearby: erases the Edge piece of the Edge under the pointer while the pointer is near that Edge', () => {
    // Near the north Edge, the Wall goes, and the Sandbags and the Door stay.
    const after = click(full, near, 0.5);
    expect(edgePieceOn(after, north(2, 1))).toBeNull();
    expect(tileObjectAt(after, tile(2, 1))?.id).toBe('sandbags');
    expect(edgePieceOn(after, west(2, 1))?.id).toBe('door');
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
    expect(clickErased(full, 2.5, 2 - near)).toEqual(walled);
    // A Tile of a Starting area is taken out of it.
    const area = withStartingArea(walled, tile(2, 1), 'enemies');
    expect(startingAreaAt(area, tile(2, 1))).toBe('enemies');
    expect(click(area, far, 0.5)).toEqual(walled);
    expect(click(area, far, 0.5)).toEqual(stroked(area, 'eraseTile', pickAt(area, 2.5, 1.5)));
  });

  it('Edge: erases the Edge piece of the Edge under the pointer when the Tile holds nothing', () => {
    // Farther than a quarter of a Tile from the north Edge, which is still the nearest, over a Tile that holds nothing.
    expect(piecesOf(click(walled, far, 0.5))).toEqual(['west 2,1 door']);
    // The Edge that the Tile to the north shares is erased from that Tile as well.
    expect(piecesOf(clickErased(walled, 2.5, 1 - far))).toEqual(['west 2,1 door']);
  });

  it('changes nothing when nothing is under the pointer, and nothing off the Combat map', () => {
    expect(clickErased(BLANK, 2.5, 1.5)).toBe(BLANK);
    // The Edge under the pointer holds nothing, and neither does the Tile: the Wall of another Edge stays.
    expect(clickErased(walled, 2.5, 2 - near)).toBe(walled);
    // Off the Combat map, the Tile of the rim is not under the pointer.
    const rim = withTileObject(withEdgePiece(BLANK, north(0, 0), 'wall'), tile(0, 0), 'sandbags');
    expect(clickErased(rim, -0.1, 0.1)).toBe(rim);
    expect(clickErased(rim, 0.5, -0.1)).toBe(rim);
    expect(clickErased(rim, BLANK.width + 0.1, 0.5)).toBe(rim);
    expect(clickErased(rim, 0.5, BLANK.height + 0.1)).toBe(rim);
  });

  it('is one step of undo, and a click that erases nothing is none', () => {
    const history = stepped(historyOf(full), click(full, near, 0.5));
    expect(canUndo(history)).toBe(true);
    expect(undone(history).present).toEqual(full);
    expect(redone(undone(history)).present).toEqual(click(full, near, 0.5));
    // Two clicks are two steps, each taken back alone.
    const twice = stepped(history, click(history.present, far, 0.5));
    expect(twice.present).toEqual(withEdgePiece(BLANK, west(2, 1), 'door'));
    expect(undone(twice).present).toEqual(history.present);
    const blank = historyOf(BLANK);
    expect(stepped(blank, clickErased(BLANK, 2.5, 1.5))).toBe(blank);
  });
});

describe('MAPED: Undo and redo', () => {
  const first = withEdgePiece(BLANK, north(0, 0), 'wall');
  const second = withEdgePiece(first, north(1, 0), 'wall');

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
    const other = withEdgePiece(first, west(0, 0), 'door');
    const next = stepped(history, other);
    expect(canRedo(next)).toBe(false);
    expect(undone(next).present).toEqual(first);
  });

  it('a new name is one step, and a change that changes nothing is none', () => {
    const history = historyOf(BLANK);
    expect(stepped(history, { ...BLANK })).toBe(history);
    const renamed = stepped(history, { ...BLANK, name: 'Other' });
    expect(undone(renamed).present.name).toBe('Blank');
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
      map = withStartingArea(map, tile(x, 0), 'agents');
      map = withStartingArea(map, tile(x, 3), 'enemies');
    }
    return map;
  }

  it('lists Room to stand once for each side and One ground, each with "✓" while it holds', () => {
    const checks = mapChecks(valid());
    expect(checks.map(checkLine)).toEqual([
      "Room to stand, Agents' side ✓",
      "Room to stand, Enemies' side ✓",
      'One ground ✓',
    ]);
    expect(markedTiles(valid())).toEqual([]);
  });

  it('a check that fails reads its count, and its Tiles are marked', () => {
    // The Agents' side loses a Tile of its Starting area, which then has one fewer than it needs.
    let map = stroked(valid(), 'eraseTile', pickAt(BLANK, 0.5, 0.5));
    // A room of one Tile, closed by Walls, cuts its Tile off from the rest.
    map = stroked(map, 'room', pickAt(map, 9.5, 1.5));
    const fewer = STARTING_AREA_MIN_TILES - 1;
    expect(mapChecks(map).map(checkLine)).toEqual([
      `Room to stand, Agents' side: ${fewer} of ${STARTING_AREA_MIN_TILES} Tiles`,
      "Room to stand, Enemies' side ✓",
      'One ground: 1 open Tile cut off',
    ]);
    // Every Tile of the Starting area that has too few, and the open Tile cut off from the largest ground.
    expect(tilesOf(markedTiles(map))).toEqual(tilesOf([...startingAreaTiles(map, 'agents'), tile(9, 1)]));
  });

  it('counts the open Tiles cut off from the largest ground', () => {
    // A room 2 Tiles wide and 1 high holds 2 open Tiles, fewer than the rest of the Combat map.
    const map = stroked(valid(), 'room', pickAt(BLANK, 4.5, 1.5), pickAt(BLANK, 5.5, 1.5));
    expect(checkLine(mapChecks(map)[2]!)).toBe('One ground: 2 open Tiles cut off');
    expect(tilesOf(markedTiles(map))).toEqual(tilesOf([tile(4, 1), tile(5, 1)]));
  });

  it('marks a Tile once that two failed checks are about', () => {
    // The Starting area of the Agents' side is one Tile, and that Tile is walled in.
    let map = emptyCombatMap('custom:1', 'Both', 6, 4);
    map = stroked(map, 'agents', pickAt(map, 2.5, 1.5));
    map = stroked(map, 'room', pickAt(map, 2.5, 1.5));
    expect(tilesOf(markedTiles(map))).toEqual(['2,1']);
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

  it('Import: reads the text that Export writes, with the name the text gives', () => {
    let map = stroked(BLANK, 'room', pickAt(BLANK, 1.5, 1.5), pickAt(BLANK, 3.5, 2.5));
    map = stroked(map, 'door', pickNear(map, 2, 1, 'north'));
    map = stroked(map, 'sandbags', pickAt(map, 5.5, 0.5));
    map = stroked(map, 'enemies', pickAt(map, 0.5, 3.5), pickAt(map, 4.5, 3.5));
    for (const name of ['Blank', "Agents' last stand: part 2", 'true', '42']) {
      const read = combatMapOfText(combatMapText({ ...map, name }), 'custom:9');
      expect(read).toEqual({ ok: true, map: { ...map, id: 'custom:9', name } });
    }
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
      'north_edges:',
      '  - "WD"',
      '  - ..',
      'west_edges:',
      "  - 'W.H'",
      'tiles:',
      '  - AE',
      '',
    ].join('\r\n');
    const read = combatMapOfText(text, 'custom:1');
    expect(read.ok).toBe(true);
    if (read.ok) {
      expect(read.map).toEqual({
        format: BLANK.format,
        id: 'custom:1',
        name: 'Tiny',
        width: 2,
        height: 1,
        northEdges: ['WD', '..'],
        westEdges: ['W.H'],
        tiles: ['AE'],
      });
    }
  });

  it('Import: the Custom Combat map made need not be valid, and gets a name no other has', () => {
    const read = combatMapOfText(combatMapText(BLANK), 'imported');
    expect(read.ok).toBe(true);
    if (read.ok) {
      expect(combatMapProblems(read.map).length).toBeGreaterThan(0);
      const made = customMapFrom(read.map, read.map.name, BUILT_IN, [BLANK]);
      expect(made.name).toBe('Blank 2');
      expect(isCustomId(made.id)).toBe(true);
      expect(made.id).not.toBe(BLANK.id);
    }
  });

  it('Import: a text that is not one CombatMap with the size and the texts of a CombatMap makes nothing', () => {
    const good = combatMapText(BLANK);
    const wrong: readonly string[] = [
      'Hello there',
      good.replace('type: CombatMap', 'type: Weapon'),
      good.replace('width: 6', 'width: six'),
      good.replace('width: 6', 'width: 7'),
      good.replace('height: 4\n', ''),
      good.replace("  - '......'", "  - '..X...'"),
      `${good}damage: 3\n`,
      `${good}---\n${good}`,
      good.replace('name: Blank', 'name:'),
    ];
    for (const text of wrong) {
      const read = combatMapOfText(text, 'custom:1');
      expect(read.ok).toBe(false);
      if (!read.ok) {
        // The dialog says what is wrong with it.
        expect(read.message).not.toBe('');
      }
    }
  });
});
