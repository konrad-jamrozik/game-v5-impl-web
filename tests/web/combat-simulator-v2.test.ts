/**
 * Tests of CSIM2: Opening the Combat simulator V2, the legend of Layout, and of the Map view its Drawing of the
 * Pieces, its Camera, and Walls cut down, on the modules that decide them without a browser.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  BODY_HEIGHT,
  COMBAT_MAP_FORMAT,
  PIECE_KINDS,
  SIDES,
  TILE_SIZE_METRES,
  pieceKind,
  type CombatMap,
  type GlobalConfigurationReport,
  type PieceKindId,
} from '../../src/engine/index.ts';
import { EMPTY_LETTER, combatMapOf } from '../../src/engine/mechanics/combat-v2/map.ts';
import { SETTINGS } from '../../src/engine/session/global-configuration.ts';
import {
  COMBAT_SIMULATOR_V2_QUERY,
  combatSimulatorV2ButtonShown,
  LEGEND_KEY,
  WALLS_KEY,
  blastLegendEntries,
  legendHeading,
  legendEntries,
  musicPlaysAt,
  opensAtCombatSimulatorV2,
  wallsButtonLabel,
} from '../../src/web/combat-simulator-v2.ts';
import {
  CLICK_TRAVEL_PIXELS,
  CLOSEST_VIEW_TILES,
  ELEVATION,
  KEY_TURN_RATE,
  keyTurn,
  keyTurnDirection,
  OPENING_AZIMUTH,
  ZOOM_STEP,
  cameraDragOf,
  cameraPosition,
  mouseButtonOf,
  moved,
  openingView,
  staysClick,
  turned,
  viewDirection,
  wholeMapViewHeight,
  zoomed,
} from '../../src/web/combat-v2/camera.ts';
import {
  COMBATANT_HEIGHT,
  EDGE_THICKNESS,
  DOOR_HEIGHT,
  HALF_WALL_HEIGHT,
  SANDBAGS_HEIGHT,
  STUB_HEIGHT,
  WALL_HEIGHT,
  WINDOW_HEAD,
  WINDOW_SILL,
  edgeParts,
  heightOfVoxels,
  indoorTiles,
  mapBoxes,
  startingAreaTints,
  viewQuarter,
  type Box,
} from '../../src/web/combat-v2/map-model.ts';
import { MAP_PALETTE } from '../../src/web/combat-v2/palette.ts';
import { gdrs } from '../helpers/game.ts';

const letterOf = (id: PieceKindId): string => pieceKind(id).letter;

/** The four kinds of Piece that Walls cut down names, and the two that are never cut down. */
const CUT_DOWN_KINDS: readonly PieceKindId[] = ['wall', 'wallWithWindow', 'door', 'doorway'];

/**
 * A Combat map `width` by `height` that holds one room: the Tiles from column `left` to `right` and from row `top` to
 * `bottom`, counted from 0, closed in by `piece` on every Edge around them.
 */
function roomMap(
  size: { width: number; height: number },
  room: { left: number; right: number; top: number; bottom: number },
  piece: PieceKindId = 'wall',
): CombatMap {
  const empty = (count: number, length: number): string[][] =>
    Array.from({ length: count }, () => Array.from({ length }, () => EMPTY_LETTER));
  const north = empty(size.height + 1, size.width);
  const west = empty(size.height, size.width + 1);
  for (let x = room.left; x <= room.right; x += 1) {
    north[room.top]![x] = letterOf(piece);
    north[room.bottom + 1]![x] = letterOf(piece);
  }
  for (let y = room.top; y <= room.bottom; y += 1) {
    west[y]![room.left] = letterOf(piece);
    west[y]![room.right + 1] = letterOf(piece);
  }
  return {
    format: COMBAT_MAP_FORMAT,
    id: 'test_map',
    name: 'Test map',
    width: size.width,
    height: size.height,
    northEdges: north.map((row) => row.join('')),
    westEdges: west.map((row) => row.join('')),
    tiles: empty(size.height, size.width).map((row) => row.join('')),
  };
}

/** The same Combat map with one character of one of its texts replaced. */
function withLetter(
  map: CombatMap,
  list: 'northEdges' | 'westEdges' | 'tiles',
  row: number,
  column: number,
  letter: string,
): CombatMap {
  const texts = [...map[list]];
  texts[row] = texts[row]!.slice(0, column) + letter + texts[row]!.slice(column + 1);
  return { ...map, [list]: texts };
}

/** A Combat map 5 by 5 whose middle Tile is a room of one Tile. */
const ONE_ROOM = roomMap({ width: 5, height: 5 }, { left: 2, right: 2, top: 2, bottom: 2 });

const indoorsOf = (map: CombatMap): string[] =>
  indoorTiles(map).flatMap((indoors, index) =>
    indoors ? [`${index % map.width},${Math.floor(index / map.width)}`] : [],
  );

const top = (box: Box): number => box.y + box.sizeY / 2;
const bottom = (box: Box): number => box.y - box.sizeY / 2;

/** A corner post is the box that stands on a corner of the grid of Tiles, as thick as an Edge piece each way. */
const isPost = (box: Box): boolean =>
  Number.isInteger(box.x) &&
  Number.isInteger(box.z) &&
  box.sizeX === EDGE_THICKNESS &&
  box.sizeZ === EDGE_THICKNESS;
const withoutPosts = (boxes: readonly Box[]): Box[] => boxes.filter((box) => !isPost(box));
/** The corner posts as text, each by its corner, its colour, and its height. */
const postsOf = (boxes: readonly Box[]): string[] =>
  boxes.filter(isPost).map((box) => `${box.x},${box.z} ${box.colour} ${top(box)}`);

/** Whether two boxes share more than a face. */
function overlap(first: Box, second: Box): boolean {
  const slack = 1e-9;
  const along = (a: number, sizeA: number, b: number, sizeB: number): boolean =>
    Math.abs(a - b) < (sizeA + sizeB) / 2 - slack;
  return (
    along(first.x, first.sizeX, second.x, second.sizeX) &&
    along(first.y, first.sizeY, second.y, second.sizeY) &&
    along(first.z, first.sizeZ, second.z, second.sizeZ)
  );
}

function configuration(values: Readonly<Record<string, boolean>>): GlobalConfigurationReport {
  return {
    settings: SETTINGS.map((descriptor) => ({
      setting: descriptor.setting,
      name: descriptor.name,
      effectiveValue: values[descriptor.setting] ?? descriptor.gameBuildDefault,
      gameBuildDefault: descriptor.gameBuildDefault,
      stored: descriptor.setting in values,
      permitted: descriptor.permitted,
    })),
    problems: [],
  };
}

describe('CSIM2: Opening the Combat simulator V2', () => {
  it('has the setting Combat simulator V2 shown, which is off by default', () => {
    const setting = SETTINGS.find((item) => item.setting === 'combatSimulatorV2Shown')!;
    expect(setting.name).toBe('Combat simulator V2 shown');
    expect(setting.gameBuildDefault).toBe(false);
    expect(setting.isPermitted(true)).toBe(true);
    expect(setting.isPermitted('yes')).toBe(false);
  });

  it('shows the button of the Main menu only while its setting and the setting Dev mode on are both on', () => {
    expect(combatSimulatorV2ButtonShown(configuration({}))).toBe(false);
    expect(combatSimulatorV2ButtonShown(configuration({ combatSimulatorV2Shown: true }))).toBe(false);
    expect(combatSimulatorV2ButtonShown(configuration({ devModeOn: true }))).toBe(false);
    expect(
      combatSimulatorV2ButtonShown(configuration({ combatSimulatorV2Shown: true, devModeOn: true })),
    ).toBe(true);
  });

  it('opens at the screen for an address whose query holds combat-simulator-v2, and for no other', () => {
    expect(COMBAT_SIMULATOR_V2_QUERY).toBe('combat-simulator-v2');
    expect(opensAtCombatSimulatorV2('?combat-simulator-v2')).toBe(true);
    expect(opensAtCombatSimulatorV2('?seed=1&combat-simulator-v2')).toBe(true);
    expect(opensAtCombatSimulatorV2('?combat-simulator')).toBe(false);
    expect(opensAtCombatSimulatorV2('')).toBe(false);
    // The query of the Combat simulator stays its own.
    expect(new URLSearchParams('?combat-simulator-v2').has('combat-simulator')).toBe(false);
  });
});

describe('MUSIC: Playback', () => {
  it('Silent address: a GUI opened at the Combat simulator V2 plays no music, whatever Music on is', () => {
    expect(musicPlaysAt('?combat-simulator-v2', true)).toBe(false);
    expect(musicPlaysAt('?combat-simulator-v2', false)).toBe(false);
    // Every other address follows Music on.
    expect(musicPlaysAt('', true)).toBe(true);
    expect(musicPlaysAt('?combat-simulator', true)).toBe(true);
    expect(musicPlaysAt('', false)).toBe(false);
  });
});

describe('CSIM2: Layout', () => {
  it('Walls: the button reads what pressing it does, and the W key presses it', () => {
    expect(wallsButtonLabel(true)).toBe('Show all walls');
    expect(wallsButtonLabel(false)).toBe('Cut walls');
    expect(WALLS_KEY).toBe('W');
  });

  it('the heading of the legend has an arrow that says whether it is expanded, and the L key presses it', () => {
    expect(legendHeading(true)).toBe('▾ Legend');
    expect(legendHeading(false)).toBe('▸ Legend');
    expect(LEGEND_KEY).toBe('L');
  });

  it('names each kind of Piece and each Starting area in the legend, each beside a colour of its own', () => {
    const legend = legendEntries(MAP_PALETTE);
    expect(legend.map((entry) => entry.name)).toEqual([
      ...PIECE_KINDS.map((kind) => kind.name),
      "Starting area of the Agents' side",
      "Starting area of the Enemies' side",
    ]);
    expect(new Set(legend.map((entry) => entry.colour)).size).toBe(PIECE_KINDS.length + SIDES.length);
  });

  it('names what a Blast leaves on the Map view in the legend, each beside its colour', () => {
    const legend = blastLegendEntries(MAP_PALETTE);
    expect(legend.map((entry) => entry.name)).toEqual([
      'Burning Tile',
      'Scorched floor',
      'Soot on a broken Piece',
    ]);
    // The flames over a Burning Tile are in Accent, and the scorch and the soot have their own dark colours.
    expect(legend.map((entry) => entry.colour)).toEqual([
      MAP_PALETTE.combat.burning,
      MAP_PALETTE.combat.blast.scorch,
      MAP_PALETTE.combat.blast.soot,
    ]);
    expect(MAP_PALETTE.combat.burning).not.toBe(MAP_PALETTE.combat.blast.scorch);
    // Each has a key of its own among all entries of the legend, and none is a line.
    const keys = [...legendEntries(MAP_PALETTE), ...legend].map((entry) => entry.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(legend.every((entry) => entry.line === null && entry.opacity === 1)).toBe(true);
    // The scorch and the soot are about as dark as the legend itself: their patches have an outline to be seen by.
    expect(legend.map((entry) => entry.dark === true)).toEqual([false, true, true]);
    expect(legendEntries(MAP_PALETTE).some((entry) => entry.dark === true)).toBe(false);
  });
});

describe('CSIM2: Drawing of the Pieces', () => {
  const reach = (parts: ReturnType<typeof edgeParts>) => ({
    bottom: Math.min(...parts.map((part) => part.bottom)),
    top: Math.max(...parts.map((part) => part.top)),
  });
  /** Whether no part stands in the middle of the Edge between two heights. */
  const openBetween = (parts: ReturnType<typeof edgeParts>, low: number, high: number): boolean =>
    parts.every(
      (part) =>
        part.to <= TILE_SIZE_METRES / 2 ||
        part.from >= TILE_SIZE_METRES / 2 ||
        part.top <= low ||
        part.bottom >= high,
    );

  it('draws a Wall as one box 2.5 metres high along its Edge', () => {
    expect(WALL_HEIGHT).toBe(2.5);
    const parts = edgeParts('wall', false);
    expect(parts).toHaveLength(1);
    expect(reach(parts)).toEqual({ bottom: 0, top: WALL_HEIGHT });
    // It runs from the corner post at one end of its Edge to the corner post at the other.
    expect(parts[0]!.from).toBeCloseTo(EDGE_THICKNESS / 2);
    expect(parts[0]!.to).toBeCloseTo(TILE_SIZE_METRES - EDGE_THICKNESS / 2);
  });

  it('draws every height of the rules to its figures: the 22 Voxels of a Combatant are the height of a figure', () => {
    expect(heightOfVoxels(BODY_HEIGHT)).toBe(COMBATANT_HEIGHT);
    expect(heightOfVoxels(BODY_HEIGHT / 2)).toBe(COMBATANT_HEIGHT / 2);
    // A Half-wall is half as high as a figure, and Sandbags about a third: each as high as its Height.
    const voxelsOf = (id: PieceKindId): number => Number(pieceKind(id).stops);
    expect(HALF_WALL_HEIGHT).toBe(heightOfVoxels(voxelsOf('halfWall')));
    expect(HALF_WALL_HEIGHT).toBe(COMBATANT_HEIGHT / 2);
    expect(SANDBAGS_HEIGHT).toBe(heightOfVoxels(voxelsOf('sandbags')));
    expect(Math.round((SANDBAGS_HEIGHT / COMBATANT_HEIGHT) * 3)).toBe(1);
  });

  it('draws a Wall with window as a Wall with an opening from the height of a Half-wall to 2 metres above the floor', () => {
    expect([WINDOW_SILL, WINDOW_HEAD]).toEqual([HALF_WALL_HEIGHT, 2]);
    const parts = edgeParts('wallWithWindow', false);
    expect(reach(parts)).toEqual({ bottom: 0, top: WALL_HEIGHT });
    expect(openBetween(parts, WINDOW_SILL, WINDOW_HEAD)).toBe(true);
    expect(openBetween(parts, 0, WINDOW_SILL)).toBe(false);
    expect(openBetween(parts, WINDOW_HEAD, WALL_HEIGHT)).toBe(false);
  });

  it('draws a Door as a panel 2 metres high in Accent, between posts and under a lintel as high as a Wall', () => {
    expect(DOOR_HEIGHT).toBe(2);
    const parts = edgeParts('door', false);
    const panel = parts.filter((part) => part.colour === 'door');
    expect(panel).toHaveLength(1);
    expect([panel[0]!.bottom, panel[0]!.top]).toEqual([0, DOOR_HEIGHT]);
    expect(reach(parts)).toEqual({ bottom: 0, top: WALL_HEIGHT });
    expect(openBetween(parts, 0, DOOR_HEIGHT)).toBe(false);
    // VIS, Colours: Accent.
    expect(MAP_PALETTE.pieces.door).toBe('#ff7a1a');
  });

  it('draws a Doorway as the posts and the lintel of a Door, with nothing between them', () => {
    const door = edgeParts('door', false).filter((part) => part.colour !== 'door');
    const doorway = edgeParts('doorway', false);
    const shape = (parts: typeof door) =>
      parts.map(({ from, to, bottom: low, top: high }) => [from, to, low, high]);
    expect(shape(doorway)).toEqual(shape(door));
    expect(openBetween(doorway, 0, DOOR_HEIGHT)).toBe(true);
  });

  it('draws a Half-wall as one box along its Edge, half as high as a figure', () => {
    const parts = edgeParts('halfWall', false);
    expect(parts).toHaveLength(1);
    expect(reach(parts)).toEqual({ bottom: 0, top: HALF_WALL_HEIGHT });
  });

  it('places the box of an Edge piece on its Edge, and of Sandbags on their Tile', () => {
    const blank = roomMap({ width: 4, height: 3 }, { left: 0, right: -1, top: 0, bottom: -1 });
    // The north Edge of the Tile in column 3 of row 2, the west Edge of the Tile in column 2 of row 3, and
    // Sandbags on the Tile in column 4 of row 1.
    let map = withLetter(blank, 'northEdges', 1, 2, letterOf('wall'));
    map = withLetter(map, 'westEdges', 2, 1, letterOf('halfWall'));
    map = withLetter(map, 'tiles', 0, 3, letterOf('sandbags'));
    const boxes = mapBoxes(map, { cutWalls: false, view: { x: -1, z: -1 } });
    const pieces = withoutPosts(boxes);
    expect(pieces).toHaveLength(3);
    const [wall, halfWall, sandbags] = pieces as [Box, Box, Box];
    const between = TILE_SIZE_METRES - EDGE_THICKNESS;
    expect([wall.colour, wall.x, wall.z]).toEqual(['wall', 2.5, 1]);
    expect(wall.sizeX).toBeCloseTo(between);
    expect(wall.sizeZ).toBe(EDGE_THICKNESS);
    expect([halfWall.colour, halfWall.x, halfWall.z]).toEqual(['halfWall', 1, 2.5]);
    expect(halfWall.sizeZ).toBeCloseTo(between);
    expect(halfWall.sizeX).toBe(EDGE_THICKNESS);
    expect([sandbags.colour, sandbags.x, sandbags.z]).toEqual(['sandbags', 3.5, 0.5]);
    // Sandbags are a third as high as a figure.
    expect(bottom(sandbags)).toBeCloseTo(0, 9);
    expect(top(sandbags)).toBeCloseTo(SANDBAGS_HEIGHT, 9);
    // A corner post stands at each end of each Edge piece, as high as it, in its colour.
    expect(postsOf(boxes).sort()).toEqual(
      [
        `2,1 wall ${WALL_HEIGHT}`,
        `3,1 wall ${WALL_HEIGHT}`,
        `1,2 halfWall ${HALF_WALL_HEIGHT}`,
        `1,3 halfWall ${HALF_WALL_HEIGHT}`,
      ].sort(),
    );
  });

  it('stands a corner post where Edge pieces end, as high as the highest of them and in its colour', () => {
    const blank = roomMap({ width: 4, height: 3 }, { left: 0, right: -1, top: 0, bottom: -1 });
    // Along one line, from the west: a Half-wall, a Wall, a Door, and a Doorway.
    let map = blank;
    (['halfWall', 'wall', 'door', 'doorway'] as const).forEach((kind, column) => {
      map = withLetter(map, 'northEdges', 1, column, letterOf(kind));
    });
    expect(postsOf(mapBoxes(map, { cutWalls: false, view: { x: -1, z: -1 } }))).toEqual([
      `0,1 halfWall ${HALF_WALL_HEIGHT}`,
      // A Wall is higher than a Half-wall.
      `1,1 wall ${WALL_HEIGHT}`,
      // The posts of a Door are a Wall's.
      `2,1 wall ${WALL_HEIGHT}`,
      // A Door and a Doorway are as high as each other, and the Wall, whose colour the posts of a Door have, comes
      // first in the table of Pieces.
      `3,1 wall ${WALL_HEIGHT}`,
      `4,1 doorway ${WALL_HEIGHT}`,
    ]);
  });

  it('draws no two boxes of a Combat map of the Game build into each other, from any side', () => {
    for (const map of gdrs.combatMaps.map(combatMapOf)) {
      for (const cutWalls of [false, true]) {
        for (const view of [
          { x: -1, z: -1 },
          { x: 1, z: -1 },
          { x: 1, z: 1 },
          { x: -1, z: 1 },
        ]) {
          // Along each axis, the boxes are sorted so that only those that may reach each other are compared.
          const boxes = mapBoxes(map, { cutWalls, view }).sort(
            (a, b) => a.x - a.sizeX / 2 - (b.x - b.sizeX / 2),
          );
          const clashes: string[] = [];
          boxes.forEach((box, at) => {
            for (let next = at + 1; next < boxes.length; next += 1) {
              const other = boxes[next]!;
              if (other.x - other.sizeX / 2 >= box.x + box.sizeX / 2) {
                break;
              }
              if (overlap(box, other)) {
                clashes.push(
                  `${box.colour} at ${box.x},${box.z} and ${other.colour} at ${other.x},${other.z}`,
                );
              }
            }
          });
          expect(clashes).toEqual([]);
        }
      }
    }
  });

  it('draws an Edge piece on the south rim and on the east rim of the Combat map', () => {
    const blank = roomMap({ width: 4, height: 3 }, { left: 0, right: -1, top: 0, bottom: -1 });
    const south = mapBoxes(withLetter(blank, 'northEdges', 3, 0, letterOf('wall')), {
      cutWalls: true,
      view: { x: -1, z: -1 },
    });
    expect(withoutPosts(south).map((box) => [box.x, box.z, top(box)])).toEqual([[0.5, 3, WALL_HEIGHT]]);
    const east = mapBoxes(withLetter(blank, 'westEdges', 1, 4, letterOf('wall')), {
      cutWalls: true,
      view: { x: -1, z: -1 },
    });
    expect(withoutPosts(east).map((box) => [box.x, box.z, top(box)])).toEqual([[4, 1.5, WALL_HEIGHT]]);
  });

  it('tints the floor of the Tiles of each Starting area', () => {
    const blank = roomMap({ width: 3, height: 2 }, { left: 0, right: -1, top: 0, bottom: -1 });
    const map = { ...blank, tiles: ['A.E', 'A..'] };
    expect(startingAreaTints(map)).toEqual([
      { side: 'agents', tile: { x: 0, y: 0 } },
      { side: 'enemies', tile: { x: 2, y: 0 } },
      { side: 'agents', tile: { x: 0, y: 1 } },
    ]);
  });
});

describe('CSIM2: Walls cut down', () => {
  it('a Tile is indoors when every way from it to the rim crosses one of the four', () => {
    for (const kind of PIECE_KINDS.filter((item) => item.standsOn === 'edge')) {
      const map = roomMap({ width: 5, height: 5 }, { left: 2, right: 2, top: 2, bottom: 2 }, kind.id);
      expect(indoorsOf(map)).toEqual(CUT_DOWN_KINDS.includes(kind.id) ? ['2,2'] : []);
    }
  });

  it('a room with a gap in its walls is outdoors, and Sandbags close no gap', () => {
    const room = roomMap({ width: 6, height: 5 }, { left: 1, right: 3, top: 1, bottom: 3 });
    expect(indoorsOf(room)).toHaveLength(9);
    const gap = withLetter(room, 'westEdges', 2, 1, EMPTY_LETTER);
    expect(indoorsOf(gap)).toEqual([]);
    // Sandbags on the Tile outside the gap leave the room outdoors.
    expect(indoorsOf(withLetter(gap, 'tiles', 2, 0, letterOf('sandbags')))).toEqual([]);
    // A Half-wall in the gap does not close it, and a Doorway does.
    expect(indoorsOf(withLetter(gap, 'westEdges', 2, 1, letterOf('halfWall')))).toEqual([]);
    expect(indoorsOf(withLetter(gap, 'westEdges', 2, 1, letterOf('doorway')))).toHaveLength(9);
  });

  it('a room against the rim of the Combat map is indoors', () => {
    const map = roomMap({ width: 4, height: 4 }, { left: 0, right: 1, top: 0, bottom: 1 });
    expect(indoorsOf(map)).toEqual(['0,0', '1,0', '0,1', '1,1']);
  });

  it('cuts down the walls between the camera and the room, and leaves the walls behind it standing', () => {
    // The camera stands in the south-east and looks to the north-west.
    const boxes = mapBoxes(ONE_ROOM, { cutWalls: true, view: { x: -1, z: -1 } });
    const heightAt = (x: number, z: number) => top(boxes.find((box) => box.x === x && box.z === z)!);
    expect(STUB_HEIGHT).toBe(0.3);
    // South and east of the room: the Tile on the side away from the camera is the room.
    expect(heightAt(2.5, 3)).toBe(STUB_HEIGHT);
    expect(heightAt(3, 2.5)).toBe(STUB_HEIGHT);
    // North and west of the room: the Tile on the side away from the camera is outdoors.
    expect(heightAt(2.5, 2)).toBe(WALL_HEIGHT);
    expect(heightAt(2, 2.5)).toBe(WALL_HEIGHT);
  });

  it('follows the camera as it turns', () => {
    const fromNorthWest = mapBoxes(ONE_ROOM, { cutWalls: true, view: { x: 1, z: 1 } });
    const heightAt = (x: number, z: number) => top(fromNorthWest.find((box) => box.x === x && box.z === z)!);
    expect(heightAt(2.5, 2)).toBe(STUB_HEIGHT);
    expect(heightAt(2, 2.5)).toBe(STUB_HEIGHT);
    expect(heightAt(2.5, 3)).toBe(WALL_HEIGHT);
    expect(heightAt(3, 2.5)).toBe(WALL_HEIGHT);
    // The boxes change only when the camera crosses a quarter.
    expect(viewQuarter({ x: 0.9, z: 0.1 })).toBe(viewQuarter({ x: 0.1, z: 0.9 }));
    expect(viewQuarter({ x: 0.1, z: 0.9 })).not.toBe(viewQuarter({ x: -0.1, z: 0.9 }));
  });

  it('cuts down each of the four to a stub, and never a Half-wall', () => {
    for (const kind of PIECE_KINDS.filter((item) => item.standsOn === 'edge')) {
      // A room of Walls whose south Edge holds this kind of Piece instead.
      const map = withLetter(ONE_ROOM, 'northEdges', 3, 2, kind.letter);
      const south = withoutPosts(mapBoxes(map, { cutWalls: true, view: { x: -1, z: -1 } })).filter(
        (box) => box.z === 3 && box.sizeZ <= EDGE_THICKNESS,
      );
      const highest = Math.max(...south.map(top));
      if (CUT_DOWN_KINDS.includes(kind.id)) {
        expect(highest).toBe(STUB_HEIGHT);
      } else {
        // The Half-wall leaves the Tile outdoors, and stands as it is.
        expect(highest).toBe(HALF_WALL_HEIGHT);
      }
    }
  });

  it('cuts nothing down while Cut walls is unchecked', () => {
    const boxes = mapBoxes(ONE_ROOM, { cutWalls: false, view: { x: -1, z: -1 } });
    expect(withoutPosts(boxes)).toHaveLength(4);
    expect(boxes.every((box) => top(box) === WALL_HEIGHT)).toBe(true);
  });

  it('cuts a corner post down only where every Edge piece that ends at it is cut down', () => {
    // The camera stands in the south-east: the south and the east wall of the room are cut down.
    const posts = postsOf(mapBoxes(ONE_ROOM, { cutWalls: true, view: { x: -1, z: -1 } }));
    expect(posts.sort()).toEqual(
      [
        `2,2 wall ${WALL_HEIGHT}`,
        `3,2 wall ${WALL_HEIGHT}`,
        `2,3 wall ${WALL_HEIGHT}`,
        `3,3 wall ${STUB_HEIGHT}`,
      ].sort(),
    );
  });

  it('cuts nothing down across the way the camera looks along', () => {
    // The camera looks straight to the north, up to the rounding of its angle: the south wall is cut down, and the
    // east and the west wall, which it sees from their ends, stand.
    const boxes = mapBoxes(ONE_ROOM, { cutWalls: true, view: { x: -6e-17, z: -1 } });
    const heightAt = (x: number, z: number) => top(boxes.find((box) => box.x === x && box.z === z)!);
    expect(heightAt(2.5, 3)).toBe(STUB_HEIGHT);
    expect(heightAt(2, 2.5)).toBe(WALL_HEIGHT);
    expect(heightAt(3, 2.5)).toBe(WALL_HEIGHT);
    expect(viewQuarter({ x: -6e-17, z: -1 })).toBe(viewQuarter({ x: 6e-17, z: -1 }));
  });
});

describe('CSIM2: Camera', () => {
  const size = { width: 40, height: 32 };
  const aspect = 16 / 9;

  it('pans with the primary and the middle mouse button, and turns with the secondary one', () => {
    expect(mouseButtonOf(0)).toBe('primary');
    expect(mouseButtonOf(1)).toBe('middle');
    expect(mouseButtonOf(2)).toBe('secondary');
    // A fourth button of a mouse does nothing on the Map view.
    expect(mouseButtonOf(3)).toBeNull();
    expect(cameraDragOf('primary')).toBe('pan');
    expect(cameraDragOf('middle')).toBe('pan');
    expect(cameraDragOf('secondary')).toBe('turn');
  });

  it('tells a click from a drag: a click stays within 4 pixels of where the button was pressed', () => {
    expect(CLICK_TRAVEL_PIXELS).toBe(4);
    expect(staysClick(0, 0)).toBe(true);
    // Exactly 4 pixels away is not more than 4 pixels.
    expect(staysClick(4, 0)).toBe(true);
    expect(staysClick(0, -4)).toBe(true);
    expect(staysClick(5, 0)).toBe(false);
    expect(staysClick(0, 5)).toBe(false);
    // The distance counts, not each direction alone: 3 right and 3 down is √18 pixels, more than 4.
    expect(staysClick(3, 3)).toBe(false);
    // And 2 left and 3 up is √13 pixels, less than 4.
    expect(staysClick(-2, -3)).toBe(true);
  });

  it('opens at the centre of the Combat map, from the south-east, at the isometric angle', () => {
    const view = openingView(size, aspect);
    expect([view.targetX, view.targetZ]).toEqual([size.width / 2, size.height / 2]);
    expect(view.azimuth).toBe(OPENING_AZIMUTH);
    const position = cameraPosition(view, 100);
    // South-east of the point it looks at: east is +x and south is +z.
    expect(position.x - view.targetX).toBeGreaterThan(0);
    expect(position.z - view.targetZ).toBeCloseTo(position.x - view.targetX);
    // Down along the diagonal of a cube: as high as it is far along each of the two level axes.
    expect(position.y).toBeCloseTo(position.x - view.targetX);
    expect(ELEVATION).toBeCloseTo(Math.atan(1 / Math.SQRT2));
    expect(Math.hypot(position.x - view.targetX, position.y, position.z - view.targetZ)).toBeCloseTo(100);
  });

  it('has the whole Combat map in view in the opening view, from every side', () => {
    for (const ratio of [aspect, 1, 0.5]) {
      const view = openingView(size, ratio);
      for (let turn = 0; turn < 8; turn += 1) {
        const camera = turned(view, (turn * Math.PI) / 4);
        const ahead = viewDirection(camera);
        const right = { x: Math.sin(camera.azimuth), z: -Math.cos(camera.azimuth) };
        for (const corner of [
          { x: 0, z: 0 },
          { x: size.width, z: 0 },
          { x: 0, z: size.height },
          { x: size.width, z: size.height },
        ]) {
          for (const height of [0, WALL_HEIGHT]) {
            const dx = corner.x - camera.targetX;
            const dz = corner.z - camera.targetZ;
            const across = dx * right.x + dz * right.z;
            const up = (dx * ahead.x + dz * ahead.z) * Math.sin(ELEVATION) + height * Math.cos(ELEVATION);
            expect(Math.abs(across)).toBeLessThanOrEqual((camera.viewHeight * ratio) / 2);
            expect(Math.abs(up)).toBeLessThanOrEqual(camera.viewHeight / 2);
          }
        }
      }
    }
  });

  it('turns at a steady 90° a second while the Q key or the E key is held, and not while both are', () => {
    expect(KEY_TURN_RATE).toBeCloseTo(Math.PI / 2);
    // Q turns it to the left, E to the right, and both or none not at all.
    expect(keyTurnDirection({ left: true, right: false })).toBe(1);
    expect(keyTurnDirection({ left: false, right: true })).toBe(-1);
    expect(keyTurnDirection({ left: true, right: true })).toBe(0);
    expect(keyTurnDirection({ left: false, right: false })).toBe(0);
    // 90° a second: half a second is 45°, and one frame of a 60 Hz display 1.5°.
    expect(keyTurn(1, 0.5)).toBeCloseTo(Math.PI / 4);
    expect(keyTurn(-1, 0.5)).toBeCloseTo(-Math.PI / 4);
    expect(keyTurn(1, 1 / 60)).toBeCloseTo((1.5 * Math.PI) / 180);
    expect(keyTurn(0, 3)).toBeCloseTo(0);
    // By time, not by frame: thirty frames of a sixtieth of a second turn as far as one step of half a second.
    let frames = 0;
    for (let frame = 0; frame < 30; frame += 1) {
      frames += keyTurn(1, 1 / 60);
    }
    expect(frames).toBeCloseTo(keyTurn(1, 0.5));
    // A clock that steps back turns nothing.
    expect(keyTurn(1, -1)).toBeCloseTo(0);
  });

  it('turns around the point it looks at', () => {
    const KEY_TURN = Math.PI / 4;
    const view = openingView(size, aspect);
    const left = turned(view, KEY_TURN);
    expect([left.targetX, left.targetZ, left.viewHeight]).toEqual([
      view.targetX,
      view.targetZ,
      view.viewHeight,
    ]);
    expect(left.azimuth).toBeCloseTo(OPENING_AZIMUTH + Math.PI / 4);
    expect(turned(left, -KEY_TURN).azimuth).toBeCloseTo(view.azimuth);
    // Eight steps come round, and the angle stays within one turn.
    let round = view;
    for (let step = 0; step < 8; step += 1) {
      round = turned(round, KEY_TURN);
      expect(round.azimuth).toBeGreaterThanOrEqual(0);
      expect(round.azimuth).toBeLessThan(2 * Math.PI);
    }
    expect(Math.cos(round.azimuth)).toBeCloseTo(Math.cos(view.azimuth));
    expect(Math.sin(round.azimuth)).toBeCloseTo(Math.sin(view.azimuth));
  });

  it('zooms between the whole Combat map in view and 6 Tiles across the height of the Map view', () => {
    expect(CLOSEST_VIEW_TILES).toBe(6);
    const view = openingView(size, aspect);
    const whole = wholeMapViewHeight(size, aspect);
    expect(zoomed(view, -5, size, aspect).viewHeight).toBe(whole);
    expect(zoomed(view, 1, size, aspect).viewHeight).toBeCloseTo(whole / ZOOM_STEP);
    expect(zoomed(view, 1000, size, aspect).viewHeight).toBe(CLOSEST_VIEW_TILES);
    expect(zoomed(zoomed(view, 3, size, aspect), -3, size, aspect).viewHeight).toBeCloseTo(whole);
  });

  it('moves the point it looks at so that the floor follows the pointer', () => {
    // Looking north from the south: the camera's right is east.
    const south = { ...openingView(size, aspect), azimuth: Math.PI / 2, viewHeight: 10 };
    const pixels = 1000;
    const right = moved(south, 100, 0, pixels, size);
    // A drag of 100 pixels is 1 metre across; the floor goes right, so the point looked at goes west.
    expect(right.targetX).toBeCloseTo(south.targetX - 1);
    expect(right.targetZ).toBeCloseTo(south.targetZ);
    // A drag down pulls the floor toward the camera, so the point looked at goes north, by more than a metre.
    const down = moved(south, 0, 100, pixels, size);
    expect(down.targetX).toBeCloseTo(south.targetX);
    expect(down.targetZ).toBeCloseTo(south.targetZ - 1 / Math.sin(ELEVATION));
  });

  it('never moves the point it looks at past the rim of the Combat map', () => {
    const view = { ...openingView(size, aspect), viewHeight: 10 };
    for (const [dx, dy] of [
      [1e6, 0],
      [-1e6, 0],
      [0, 1e6],
      [0, -1e6],
      [1e6, -1e6],
    ] as const) {
      const far = moved(view, dx, dy, 1000, size);
      expect(far.targetX).toBeGreaterThanOrEqual(0);
      expect(far.targetX).toBeLessThanOrEqual(size.width);
      expect(far.targetZ).toBeGreaterThanOrEqual(0);
      expect(far.targetZ).toBeLessThanOrEqual(size.height);
    }
  });
});
