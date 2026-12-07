/**
 * Tests of CSIM2: Opening the Combat simulator V2, the legend of Layout, and of the Map view its Drawing of the
 * Pieces, its Camera, and Walls cut down, on the modules that decide them without a browser.
 *
 * The kinds of Piece of these tests are Fixture kinds, so that no test depends on the kinds of the Game build.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  BODY_HEIGHT,
  TILE_SIZE_METRES,
  TILE_VOXELS,
  edgeOf,
  type BrokenPiece,
  type CombatMap,
  type EdgePosition,
  type GlobalConfigurationReport,
  type PieceCatalog,
  type PieceKind,
} from '../../src/engine/index.ts';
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
  riseOf,
  staysClick,
  turned,
  viewDirection,
  wholeMapViewHeight,
  zoomed,
} from '../../src/web/combat-v2/camera.ts';
import {
  COMBATANT_HEIGHT,
  STUB_HEIGHT,
  VOXEL,
  colourOfKind,
  heightOfVoxels,
  indoorTiles,
  legendPieces,
  mapBoxes,
  mapShown,
  mapSizeOf,
  pieceCatalogOfTools,
  startingAreaTints,
  viewQuarter,
  type Box,
  type DrawOptions,
} from '../../src/web/combat-v2/map-model.ts';
import { MAP_PALETTE } from '../../src/web/combat-v2/palette.ts';
import { ok, startEngine } from '../helpers/engine.ts';
import {
  GAME_PIECES,
  HALF_WALL_TOP,
  LINTEL_FROM,
  PIECES,
  SANDBAGS_TOP,
  TEST_KINDS,
  TEST_MATERIALS,
  WALL_TOP,
  at,
  boxPart,
  open,
  piecesWith,
  withArea,
  withObject,
  withPiece,
} from '../helpers/tactical-combat.ts';
import { gdrs } from '../helpers/game.ts';
import { combatMapOf } from '../../src/engine/mechanics/combat-v2/map.ts';
import { pieceCatalogOf, pieceVoxelsOf } from '../../src/engine/mechanics/combat-v2/pieces.ts';

/** The colour of a Fixture PieceMaterial. */
const colourOf = (id: string): string => TEST_MATERIALS.find((material) => material.id === id)!.color;
const STONE = colourOf('test_stone');
const PLASTER = colourOf('test_plaster');
const PANE = colourOf('test_pane');
const LEAF = colourOf('test_leaf');
const SACK = colourOf('test_sack');

/** The Fixture kinds of Edge piece. */
const EDGE_KINDS = TEST_KINDS.filter((kind) => kind.standsOn === 'edge');

/** Every Piece at its full height, seen from the south-east. */
const STANDING: DrawOptions = { cutWalls: false, view: { x: -1, z: -1 } };
/** Walls cut down, seen from the south-east. */
const CUT: DrawOptions = { cutWalls: true, view: { x: -1, z: -1 } };

/** The boxes of the Pieces of a Combat map. */
const boxesOf = (
  map: CombatMap,
  options: DrawOptions = STANDING,
  openDoors: readonly EdgePosition[] = [],
  broken: readonly BrokenPiece[] = [],
  pieces: PieceCatalog = PIECES,
): Box[] => mapBoxes(mapShown(map, pieces, openDoors, broken), options);

/**
 * A Combat map `width` by `height` that holds one room: the Tiles from column `left` to `right` and from row `top` to
 * `bottom`, counted from 0, closed in by an Edge piece of one kind on every Edge around them.
 */
function roomMap(
  size: { width: number; height: number },
  room: { left: number; right: number; top: number; bottom: number },
  kind = 'wall',
): CombatMap {
  let map = open(size.width, size.height);
  for (let x = room.left; x <= room.right; x += 1) {
    map = withPiece(map, at(x, room.top), 'north', kind);
    map = withPiece(map, at(x, room.bottom), 'south', kind);
  }
  for (let y = room.top; y <= room.bottom; y += 1) {
    map = withPiece(map, at(room.left, y), 'west', kind);
    map = withPiece(map, at(room.right, y), 'east', kind);
  }
  return map;
}

/** A Combat map 5 by 5 whose middle Tile is a room of one Tile. */
const ONE_ROOM = roomMap({ width: 5, height: 5 }, { left: 2, right: 2, top: 2, bottom: 2 });

const indoorsOf = (
  map: CombatMap,
  openDoors: readonly EdgePosition[] = [],
  broken: readonly BrokenPiece[] = [],
  pieces: PieceCatalog = PIECES,
): string[] =>
  indoorTiles(mapShown(map, pieces, openDoors, broken)).flatMap((indoors, index) =>
    indoors ? [`${index % map.width},${Math.floor(index / map.width)}`] : [],
  );

const top = (box: Box): number => box.y + box.sizeY / 2;
const bottom = (box: Box): number => box.y - box.sizeY / 2;

/** Where a box lies, in Voxels: from west to east, from north to south, and from the ground up. */
const reachOf = (box: Box): number[] =>
  [
    box.x - box.sizeX / 2,
    box.x + box.sizeX / 2,
    box.z - box.sizeZ / 2,
    box.z + box.sizeZ / 2,
    bottom(box),
    top(box),
  ].map((metres) => Math.round((metres / VOXEL) * 1e6) / 1e6);

/** How many Voxels some boxes hold. */
const voxelsIn = (boxes: readonly Box[]): number =>
  Math.round(boxes.reduce((sum, box) => sum + box.sizeX * box.sizeY * box.sizeZ, 0) / VOXEL ** 3);

/** How high the boxes over a point of the floor reach, in metres; 0 where none stands there. */
const heightAt = (boxes: readonly Box[], x: number, z: number): number =>
  Math.max(
    0,
    ...boxes
      .filter((box) => Math.abs(box.x - x) < box.sizeX / 2 && Math.abs(box.z - z) < box.sizeZ / 2)
      .map(top),
  );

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

/** The pairs of boxes that are drawn into each other, as text. */
function clashesOf(drawn: readonly Box[]): string[] {
  // Along one axis, the boxes are sorted so that only those that may reach each other are compared.
  const boxes = [...drawn].sort((a, b) => a.x - a.sizeX / 2 - (b.x - b.sizeX / 2));
  const clashes: string[] = [];
  boxes.forEach((box, index) => {
    for (let next = index + 1; next < boxes.length; next += 1) {
      const other = boxes[next]!;
      if (other.x - other.sizeX / 2 >= box.x + box.sizeX / 2) {
        break;
      }
      if (overlap(box, other)) {
        clashes.push(`${box.colour} at ${box.x},${box.z} and ${other.colour} at ${other.x},${other.z}`);
      }
    }
  });
  return clashes;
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

  it('names each kind of Piece that stands on the Combat map shown, in the order of the kinds, and each Starting area', () => {
    // A Wall with window, Sandbags, and a Half-wall: three of the Fixture kinds.
    let map = withPiece(open(4, 3), at(1, 1), 'north', 'wall_with_window');
    map = withObject(map, at(3, 0));
    map = withPiece(map, at(1, 2), 'west', 'half_wall');
    const pieces = legendPieces(mapShown(map, PIECES));
    const standing = ['half_wall', 'sandbags', 'wall_with_window'];
    expect(pieces.map((piece) => piece.id)).toEqual(
      PIECES.kinds.map((kind) => kind.id).filter((id) => standing.includes(id)),
    );
    const legend = legendEntries(MAP_PALETTE, pieces);
    expect(legend.map((entry) => entry.name)).toEqual([
      ...pieces.map((piece) => PIECES.kind(piece.id)!.name),
      "Starting area of the Agents' side",
      "Starting area of the Enemies' side",
    ]);
    expect(legend.map((entry) => entry.colour)).toEqual([
      ...pieces.map((piece) => piece.colour),
      MAP_PALETTE.startingAreas.agents,
      MAP_PALETTE.startingAreas.enemies,
    ]);
    // A Starting area is shown as it is drawn: in stripes.
    expect(legend.map((entry) => entry.striped === true)).toEqual([false, false, false, true, true]);
    // A Combat map that holds no Piece names the two Starting areas alone.
    expect(legendEntries(MAP_PALETTE, legendPieces(mapShown(open(4, 3), PIECES)))).toHaveLength(2);
  });

  it('shows a kind of Piece in the colour of most of its Voxels', () => {
    // A Wall with window has more Voxels of its stone than of its pane, and a Door more of its leaf than of its
    // posts and its lintel.
    expect(colourOfKind(PIECES, PIECES.kind('wall_with_window')!)).toBe(STONE);
    expect(colourOfKind(PIECES, PIECES.kind('door')!)).toBe(LEAF);
    expect(colourOfKind(PIECES, PIECES.kind('sandbags')!)).toBe(SACK);
    // A kind that is a pane with a thin frame is shown in the colour of the pane.
    const glazed: PieceKind = {
      ...PIECES.kind('wall')!,
      id: 'glazed',
      name: 'Glazed',
      variants: [],
      parts: [
        boxPart([-1, 0, -1], [16, WALL_TOP, 1], 'test_stone'),
        boxPart([0, 1, -1], [15, WALL_TOP - 1, 1], 'test_pane'),
      ],
    };
    const pieces = piecesWith([glazed]);
    expect(colourOfKind(pieces, glazed)).toBe(PANE);
    const map = withPiece(open(3, 3), at(1, 1), 'north', 'glazed');
    expect(legendPieces(mapShown(map, pieces))).toEqual([{ id: 'glazed', name: 'Glazed', colour: PANE }]);
  });

  it('names an Open Door by the kind it is once opened, and no Piece that fell', () => {
    const edge = edgeOf(at(1, 1), 'north');
    const map = withPiece(open(3, 3), at(1, 1), 'north', 'door');
    const idsOf = (openDoors: readonly EdgePosition[], broken: readonly BrokenPiece[]): string[] =>
      legendPieces(mapShown(map, PIECES, openDoors, broken)).map((piece) => piece.id);
    expect(idsOf([], [])).toEqual(['door']);
    expect(idsOf([edge], [])).toEqual(['doorway']);
    // A Door of which some Voxel columns are broken stands, and one of which none stands is gone.
    const columns = PIECES.form('door').columns;
    expect(idsOf([], [{ edge, columns: columns.slice(1) }])).toEqual(['door']);
    expect(idsOf([], [{ edge, columns }])).toEqual([]);
  });

  it('reads the kinds of Piece of the Game build through the Session API, each with its Voxels', async () => {
    const { engine } = await startEngine();
    const pieces = pieceCatalogOfTools(engine.session.combatSimulator);
    expect(pieces.kinds).toEqual(ok(engine.session.combatSimulator.getPieceKinds()));
    expect(pieces.materials).toEqual(ok(engine.session.combatSimulator.getPieceMaterials()));
    for (const kind of pieces.kinds) {
      // The very Voxels that `getPieceVoxels` returned, so that the screen forms none again.
      expect(pieces.form(kind.id).voxels).toBe(ok(engine.session.combatSimulator.getPieceVoxels(kind.id)));
    }
    // Every kind of the legend of a CombatMap of the Game build has a name and a colour of a PieceMaterial.
    for (const map of ok(engine.session.combatSimulator.getCombatMaps())) {
      const legend = legendPieces(mapShown(map, pieces));
      expect(legend.length).toBeGreaterThan(0);
      for (const piece of legend) {
        expect(piece.name).not.toBe('');
        expect(pieces.materials.map((material) => material.color)).toContain(piece.colour);
      }
    }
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
    const pieces = legendPieces(mapShown(ONE_ROOM, PIECES));
    const keys = [...legendEntries(MAP_PALETTE, pieces), ...legend].map((entry) => entry.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(legend.every((entry) => entry.line === null && entry.opacity === 1)).toBe(true);
    // The scorch and the soot are about as dark as the legend itself: their patches have an outline to be seen by.
    expect(legend.map((entry) => entry.dark === true)).toEqual([false, true, true]);
    expect(legendEntries(MAP_PALETTE, pieces).some((entry) => entry.dark === true)).toBe(false);
  });
});

describe('CSIM2: Drawing of the Pieces', () => {
  /** How many Voxels a kind has. */
  const voxelsOf = (pieces: PieceCatalog, kind: string): number =>
    pieces
      .form(kind)
      .voxels.columns.reduce(
        (sum, column) => sum + column.runs.reduce((all, [from, to]) => all + to - from, 0),
        0,
      );

  it('draws the rules to scale: a Voxel is a cube of one fifteenth of a metre, and a figure is as high as a standing body', () => {
    expect(TILE_VOXELS).toBe(15);
    expect(VOXEL).toBe(TILE_SIZE_METRES / 15);
    expect(heightOfVoxels(TILE_VOXELS)).toBe(TILE_SIZE_METRES);
    expect(BODY_HEIGHT).toBe(27);
    expect(COMBATANT_HEIGHT).toBe(heightOfVoxels(BODY_HEIGHT));
  });

  it('draws a Piece as the Voxels of its kind: an Edge piece astride its Edge, and a Tile object over its Tile', () => {
    // A Wall on the north Edge of the Tile in column 2 of row 1, a Half-wall on the west Edge of the Tile in column
    // 1 of row 2, and Sandbags on the Tile in column 3 of row 0.
    let map = withPiece(open(4, 3), at(2, 1), 'north', 'wall');
    map = withPiece(map, at(1, 2), 'west', 'half_wall');
    map = withObject(map, at(3, 0));
    const boxes = boxesOf(map);
    // The faces of neighbouring Voxels are joined: each of the three is one box.
    expect(boxes).toHaveLength(3);
    const [halfWall, wall, sandbags] = boxes as [Box, Box, Box];
    const T = TILE_VOXELS;
    // 2 Voxels thick, and a Voxel past each end of its Edge.
    expect(reachOf(wall)).toEqual([2 * T - 1, 3 * T + 1, T - 1, T + 1, 0, WALL_TOP]);
    expect(reachOf(halfWall)).toEqual([T - 1, T + 1, 2 * T - 1, 3 * T + 1, 0, HALF_WALL_TOP]);
    expect(reachOf(sandbags)).toEqual([3 * T, 4 * T, 0, T, 0, SANDBAGS_TOP]);
    // Each in the `color` of its PieceMaterial, and none of them seen through.
    expect(boxes.map((box) => box.colour)).toEqual([STONE, STONE, SACK]);
    expect(boxes.some((box) => box.seeThrough)).toBe(false);
    // In metres: the Wall is as high as its Voxels are, and its middle lies on the middle of its Edge.
    expect(top(wall)).toBeCloseTo(heightOfVoxels(WALL_TOP), 9);
    expect(bottom(wall)).toBeCloseTo(0, 9);
    expect(wall.x).toBeCloseTo(2.5, 9);
    expect(wall.z).toBeCloseTo(1, 9);
  });

  it('draws each Voxel in the color of its PieceMaterial, and a pattern of glass, window, or wire mesh is seen through', () => {
    const map = withPiece(open(3, 3), at(1, 1), 'north', 'wall_with_window');
    const boxes = boxesOf(map);
    const T = TILE_VOXELS;
    // The pane, between the sill and the lintel and between the two posts.
    const panes = boxes.filter((box) => box.seeThrough);
    expect(panes).toHaveLength(1);
    expect(panes[0]!.colour).toBe(PANE);
    expect(reachOf(panes[0]!)).toEqual([T + 2, T + 13, T - 1, T + 1, HALF_WALL_TOP, LINTEL_FROM]);
    // Everything else is its stone: the two posts from the ground to the top, the sill, and the lintel.
    const stone = boxes.filter((box) => !box.seeThrough);
    expect(stone.every((box) => box.colour === STONE)).toBe(true);
    expect(stone.map(reachOf)).toEqual(
      expect.arrayContaining([
        [T - 1, T + 2, T - 1, T + 1, 0, WALL_TOP],
        [T + 13, T + 16, T - 1, T + 1, 0, WALL_TOP],
        [T + 2, T + 13, T - 1, T + 1, 0, HALF_WALL_TOP],
        [T + 2, T + 13, T - 1, T + 1, LINTEL_FROM, WALL_TOP],
      ]),
    );
    expect(boxes).toHaveLength(5);
    // No Voxel is drawn twice, and none is left out.
    expect(voxelsIn(boxes)).toBe(voxelsOf(PIECES, 'wall_with_window'));
    expect(clashesOf(boxes)).toEqual([]);
    // Each of the three patterns that are seen through, and one that is not.
    for (const pattern of ['glass', 'window', 'wire_mesh', 'concrete'] as const) {
      const pieces = piecesWith(
        [
          {
            ...PIECES.kind('wall')!,
            id: 'screen',
            variants: [],
            parts: [boxPart([0, 0, -1], [15, 20, 1], 'test_screen')],
          },
        ],
        [{ ...TEST_MATERIALS[0]!, id: 'test_screen', pattern }],
      );
      const [screen] = boxesOf(withPiece(open(3, 3), at(1, 1), 'north', 'screen'), STANDING, [], [], pieces);
      expect(screen!.seeThrough).toBe(pattern !== 'concrete');
    }
  });

  it('draws a Piece with a variant in the color of the PieceMaterial that the variant puts in place of the one of its part', () => {
    const plain = boxesOf(withPiece(open(3, 3), at(1, 1), 'north', 'wall_with_window'));
    const plastered = boxesOf(withPiece(open(3, 3), at(1, 1), 'north', 'wall_with_window', 'plaster'));
    // The same boxes, with its stone in the colour of plaster, and its pane as it was.
    expect(plastered.map(reachOf)).toEqual(plain.map(reachOf));
    expect(plastered.map((box) => box.colour)).toEqual(
      plain.map((box) => (box.colour === STONE ? PLASTER : box.colour)),
    );
    expect(plastered.some((box) => box.colour === PANE)).toBe(true);
  });

  it('draws a Tile object over the Tiles it fills, turned by its quarter turns', () => {
    // A kind of 2 by 1 Tiles: a low slab over both, and a post over the north-west corner of its west Tile.
    const marker: PieceKind = {
      ...PIECES.kind('sandbags')!,
      id: 'marker',
      size: [2, 1],
      parts: [
        boxPart([0, 0, 0], [2 * TILE_VOXELS, 4, TILE_VOXELS], 'test_sack'),
        boxPart([0, 4, 0], [3, 20, 3], 'test_stone'),
      ],
    };
    const pieces = piecesWith([marker]);
    const T = TILE_VOXELS;
    const drawn = (turns: 0 | 1 | 2 | 3): Box[] =>
      boxesOf(withObject(open(6, 6), at(2, 2), 'marker', turns, pieces), STANDING, [], [], pieces);
    const postOf = (boxes: readonly Box[]): number[] => reachOf(boxes.find((box) => box.colour === STONE)!);
    const slabOf = (boxes: readonly Box[]): number[] => {
      const slab = boxes.filter((box) => box.colour === SACK);
      return [
        Math.min(...slab.map((box) => reachOf(box)[0]!)),
        Math.max(...slab.map((box) => reachOf(box)[1]!)),
        Math.min(...slab.map((box) => reachOf(box)[2]!)),
        Math.max(...slab.map((box) => reachOf(box)[3]!)),
      ];
    };
    // Not turned: 2 Tiles from west to east, with the post at the north-west.
    expect(slabOf(drawn(0))).toEqual([2 * T, 4 * T, 2 * T, 3 * T]);
    expect(postOf(drawn(0))).toEqual([2 * T, 2 * T + 3, 2 * T, 2 * T + 3, 4, 20]);
    // One quarter turn, clockwise as seen from above: 2 Tiles from north to south, with the post at the north-east.
    expect(slabOf(drawn(1))).toEqual([2 * T, 3 * T, 2 * T, 4 * T]);
    expect(postOf(drawn(1))).toEqual([3 * T - 3, 3 * T, 2 * T, 2 * T + 3, 4, 20]);
    // Two: the post at the south-east of its east Tile. Three: at the south-west of its south Tile.
    expect(postOf(drawn(2))).toEqual([4 * T - 3, 4 * T, 3 * T - 3, 3 * T, 4, 20]);
    expect(postOf(drawn(3))).toEqual([2 * T, 2 * T + 3, 4 * T - 3, 4 * T, 4, 20]);
    for (const turns of [0, 1, 2, 3] as const) {
      expect(voxelsIn(drawn(turns))).toBe(voxelsOf(pieces, 'marker'));
      expect(clashesOf(drawn(turns))).toEqual([]);
    }
  });

  it('draws a Voxel that two Edge pieces share at a corner once', () => {
    // Along one line, from the west: a Half-wall, a Wall, a Door, and a Doorway, and a Wall that runs south from the
    // west end of the line. Each reaches a Voxel past the ends of its Edge.
    let map = open(5, 3);
    (['half_wall', 'wall', 'door', 'doorway'] as const).forEach((kind, column) => {
      map = withPiece(map, at(column, 1), 'north', kind);
    });
    map = withPiece(map, at(0, 1), 'west', 'wall');
    const boxes = boxesOf(map);
    expect(clashesOf(boxes)).toEqual([]);
    // Where a low Piece and a high one meet, the Voxels of the high one stand over the corner.
    expect(heightAt(boxes, 1, 1)).toBeCloseTo(heightOfVoxels(WALL_TOP), 9);
    expect(heightAt(boxes, 0.5, 1)).toBeCloseTo(heightOfVoxels(HALF_WALL_TOP), 9);
    expect(heightAt(boxes, 0, 1)).toBeCloseTo(heightOfVoxels(WALL_TOP), 9);
    // As many Voxels as the five have, less those that two of them have: 2 by 2 Voxel columns at each corner at
    // which two meet, as high as the lower of the two.
    const all = ['half_wall', 'wall', 'door', 'doorway', 'wall'].reduce(
      (sum, kind) => sum + voxelsOf(PIECES, kind),
      0,
    );
    const shared = 4 * (HALF_WALL_TOP + HALF_WALL_TOP + WALL_TOP + WALL_TOP);
    expect(voxelsIn(boxes)).toBe(all - shared);
  });

  it('joins the faces of neighbouring Voxels, so that a large Combat map is a few boxes for each Piece', () => {
    // A Combat map of 64 by 48 Tiles with, on every fourth Tile of every second row, a Wall on its north Edge and a
    // Wall with window on its west Edge, and Sandbags on the Tile 2 Tiles east of it, which no Edge piece reaches.
    let map = open(64, 48);
    let tiles = 0;
    for (let y = 1; y < 48; y += 2) {
      for (let x = 1; x < 64; x += 4) {
        map = withPiece(map, at(x, y), 'north', 'wall');
        map = withPiece(map, at(x, y), 'west', 'wall_with_window');
        map = withObject(map, at(x + 2, y));
        tiles += 1;
      }
    }
    expect(3 * tiles).toBeGreaterThan(1000);
    const boxes = boxesOf(map);
    // A Wall with window is 5 boxes, and a Wall and Sandbags are 1 each, whatever number of Voxels each has.
    expect(boxes).toHaveLength(tiles * (5 + 1 + 1));
    expect(clashesOf(boxes)).toEqual([]);
  });

  it('draws no two boxes of a Combat map of the Game build into each other, from any side, and leaves no Voxel out', () => {
    // A Tile object may reach outside its Tiles, e.g. the crown of a tree over the hedge beside it, and there its
    // boxes may lie in those of its neighbour. So each kind of Tile object is taken with the Voxel columns of its own
    // Tiles alone, which no other Piece may reach into.
    const within = pieceCatalogOf(GAME_PIECES.kinds, GAME_PIECES.materials, (kind) => {
      const voxels = pieceVoxelsOf(kind);
      const [tilesL, tilesW] = kind.size ?? [0, 0];
      return kind.standsOn === 'edge'
        ? voxels
        : {
            ...voxels,
            columns: voxels.columns.filter(
              ({ l, w }) => l >= 0 && l < tilesL * TILE_VOXELS && w >= 0 && w < tilesW * TILE_VOXELS,
            ),
          };
    });
    for (const map of gdrs.combatMaps.map(combatMapOf)) {
      for (const cutWalls of [false, true]) {
        for (const view of [
          { x: -1, z: -1 },
          { x: 1, z: -1 },
          { x: 1, z: 1 },
          { x: -1, z: 1 },
        ]) {
          const boxes = boxesOf(map, { cutWalls, view }, [], [], within);
          expect(boxes.length).toBeGreaterThan(0);
          expect(clashesOf(boxes)).toEqual([]);
        }
      }
    }
  });

  it('draws an Edge piece on the south rim and on the east rim of the Combat map', () => {
    const T = TILE_VOXELS;
    const south = boxesOf(withPiece(open(4, 3), at(0, 2), 'south', 'wall'), CUT);
    expect(south.map(reachOf)).toEqual([[-1, T + 1, 3 * T - 1, 3 * T + 1, 0, WALL_TOP]]);
    const east = boxesOf(withPiece(open(4, 3), at(3, 1), 'east', 'wall'), CUT);
    expect(east.map(reachOf)).toEqual([[4 * T - 1, 4 * T + 1, T - 1, 2 * T + 1, 0, WALL_TOP]]);
  });

  it('Open Door: the Voxels of the kind it is once opened, and its leaf swung open against the Edge piece beside it', () => {
    const T = TILE_VOXELS;
    // A Door on the north Edge of the Tile in column 2 of row 1, with a Wall on the Edge west of it on its line.
    const edge = edgeOf(at(2, 1), 'north');
    const map = withPiece(withPiece(open(5, 3), at(2, 1), 'north', 'door'), at(1, 1), 'north', 'wall');
    const closed = boxesOf(map);
    const opened = boxesOf(map, STANDING, [edge]);
    const leafOf = (boxes: readonly Box[]): number[][] =>
      boxes.filter((box) => box.colour === LEAF).map(reachOf);
    // Closed, its leaf stands between its posts, under its lintel.
    expect(leafOf(closed)).toEqual([[2 * T + 1, 2 * T + 14, T - 1, T + 1, 0, LINTEL_FROM]]);
    // Open, the leaf has made half a turn around its west end: it lies flat against the south face of the Wall.
    expect(leafOf(opened)).toEqual([[2 * T - 12, 2 * T + 1, T + 1, T + 3, 0, LINTEL_FROM]]);
    // What is left on its Edge is what a Doorway is: nothing stands between its posts under its lintel.
    const doorway = boxesOf(
      withPiece(withPiece(open(5, 3), at(2, 1), 'north', 'doorway'), at(1, 1), 'north', 'wall'),
    );
    expect(opened.filter((box) => box.colour !== LEAF).map(reachOf)).toEqual(doorway.map(reachOf));
    expect(heightAt(opened, 2.5, 1)).toBeCloseTo(heightOfVoxels(WALL_TOP), 9);
    const overMiddle = opened.filter(
      (box) => Math.abs(box.x - 2.5) < box.sizeX / 2 && Math.abs(box.z - 1) < box.sizeZ / 2,
    );
    expect(overMiddle.map(reachOf)).toEqual([[2 * T + 1, 2 * T + 14, T - 1, T + 1, LINTEL_FROM, WALL_TOP]]);
    // As many Voxels as when it is closed.
    expect(voxelsIn(opened)).toBe(voxelsIn(closed));
    expect(clashesOf(opened)).toEqual([]);
    // With no Edge piece west of it and one east of it, the leaf turns around its east end.
    const eastward = withPiece(withPiece(open(5, 3), at(2, 1), 'north', 'door'), at(3, 1), 'north', 'wall');
    expect(leafOf(boxesOf(eastward, STANDING, [edge]))).toEqual([
      [3 * T - 1, 3 * T + 12, T + 1, T + 3, 0, LINTEL_FROM],
    ]);
    // A Door with a variant opens as a Doorway with it, where that kind has it.
    const plastered = withPiece(open(5, 3), at(2, 1), 'north', 'door', 'plaster');
    const colours = new Set(boxesOf(plastered, STANDING, [edge]).map((box) => box.colour));
    expect([...colours].sort()).toEqual([LEAF, PLASTER].sort());
  });

  it('tints the floor of the Tiles of each Starting area', () => {
    let map = withArea(open(3, 2), at(0, 0), 'agents');
    map = withArea(map, at(2, 0), 'enemies');
    map = withArea(map, at(0, 1), 'agents');
    expect(startingAreaTints(mapShown(map, PIECES).layout)).toEqual([
      { side: 'agents', tile: { x: 0, y: 0 } },
      { side: 'enemies', tile: { x: 2, y: 0 } },
      { side: 'agents', tile: { x: 0, y: 1 } },
    ]);
  });
});

describe('CSIM2: Walls cut down', () => {
  /** A kind of Edge piece that is one box of a height in Voxels along its Edge. */
  const fence = (height: number): PieceKind => ({
    ...PIECES.kind('half_wall')!,
    id: `fence_${height}`,
    variants: [],
    parts: [boxPart([-1, 0, -1], [16, height, 1], 'test_stone')],
  });

  it('a Tile is indoors when every way from it to the rim crosses an Edge piece whose top is higher than a standing body', () => {
    const room = { left: 2, right: 2, top: 2, bottom: 2 };
    for (const kind of EDGE_KINDS) {
      const map = roomMap({ width: 5, height: 5 }, room, kind.id);
      expect(indoorsOf(map)).toEqual(PIECES.form(kind.id).top > BODY_HEIGHT ? ['2,2'] : []);
    }
    // A Wall, a Door, and a Doorway with its lintel are such Pieces, and a Half-wall is none.
    expect(indoorsOf(roomMap({ width: 5, height: 5 }, room, 'doorway'))).toEqual(['2,2']);
    expect(indoorsOf(roomMap({ width: 5, height: 5 }, room, 'half_wall'))).toEqual([]);
    // As high as a standing body is not higher than it.
    const pieces = piecesWith([fence(BODY_HEIGHT), fence(BODY_HEIGHT + 1)]);
    const fenced = (height: number): string[] =>
      indoorsOf(roomMap({ width: 5, height: 5 }, room, `fence_${height}`), [], [], pieces);
    expect(fenced(BODY_HEIGHT)).toEqual([]);
    expect(fenced(BODY_HEIGHT + 1)).toEqual(['2,2']);
  });

  it('a room with a gap in its walls is outdoors, and Sandbags close no gap', () => {
    const room = roomMap({ width: 6, height: 5 }, { left: 1, right: 3, top: 1, bottom: 3 });
    expect(indoorsOf(room)).toHaveLength(9);
    const gap = withPiece(room, at(1, 2), 'west', null);
    expect(indoorsOf(gap)).toEqual([]);
    // Sandbags on the Tile outside the gap leave the room outdoors.
    expect(indoorsOf(withObject(gap, at(0, 2)))).toEqual([]);
    // A Half-wall in the gap does not close it, and a Doorway does.
    expect(indoorsOf(withPiece(gap, at(1, 2), 'west', 'half_wall'))).toEqual([]);
    expect(indoorsOf(withPiece(gap, at(1, 2), 'west', 'doorway'))).toHaveLength(9);
  });

  it('a room against the rim of the Combat map is indoors', () => {
    const map = roomMap({ width: 4, height: 4 }, { left: 0, right: 1, top: 0, bottom: 1 });
    expect(indoorsOf(map)).toEqual(['0,0', '1,0', '0,1', '1,1']);
  });

  it('what is indoors follows the Pieces as they stand: a room that a Blast opens to the rim is indoors no more', () => {
    const edge = edgeOf(at(2, 2), 'south');
    const columns = PIECES.form('wall').columns;
    // While a Voxel column of the Wall stands, its top is higher than a standing body.
    expect(indoorsOf(ONE_ROOM, [], [{ edge, columns: columns.slice(1) }])).toEqual(['2,2']);
    expect(indoorsOf(ONE_ROOM, [], [{ edge, columns }])).toEqual([]);
    // An Open Door has its lintel still.
    const withDoor = withPiece(ONE_ROOM, at(2, 2), 'south', 'door');
    expect(indoorsOf(withDoor, [edge])).toEqual(['2,2']);
    // A kind that is as low as a Half-wall but for one high post: with the Voxel columns of its post broken, its top
    // is no higher than a standing body.
    const stepped: PieceKind = {
      ...PIECES.kind('wall')!,
      id: 'stepped',
      variants: [],
      parts: [
        boxPart([-1, 0, -1], [16, HALF_WALL_TOP, 1], 'test_stone'),
        boxPart([-1, HALF_WALL_TOP, -1], [2, WALL_TOP, 1], 'test_stone'),
      ],
    };
    const pieces = piecesWith([stepped]);
    const post = pieces
      .form('stepped')
      .voxels.columns.filter(({ l }) => l < 2)
      .map(({ column }) => column);
    const withStep = withPiece(ONE_ROOM, at(2, 2), 'south', 'stepped');
    expect(indoorsOf(withStep, [], [], pieces)).toEqual(['2,2']);
    expect(indoorsOf(withStep, [], [{ edge, columns: post.slice(1) }], pieces)).toEqual(['2,2']);
    expect(indoorsOf(withStep, [], [{ edge, columns: post }], pieces)).toEqual([]);
  });

  it('cuts down the walls between the camera and the room to a stub 0.3 metres high, and leaves the walls behind it standing', () => {
    // The camera stands in the south-east and looks to the north-west.
    const boxes = boxesOf(ONE_ROOM, CUT);
    const full = heightOfVoxels(WALL_TOP);
    expect(STUB_HEIGHT).toBe(0.3);
    // South and east of the room: the Tile on the side away from the camera is the room.
    expect(heightAt(boxes, 2.5, 3)).toBeCloseTo(STUB_HEIGHT, 9);
    expect(heightAt(boxes, 3, 2.5)).toBeCloseTo(STUB_HEIGHT, 9);
    // North and west of the room: the Tile on the side away from the camera is outdoors.
    expect(heightAt(boxes, 2.5, 2)).toBeCloseTo(full, 9);
    expect(heightAt(boxes, 2, 2.5)).toBeCloseTo(full, 9);
    expect(clashesOf(boxes)).toEqual([]);
  });

  it('follows the camera as it turns', () => {
    const fromNorthWest = boxesOf(ONE_ROOM, { cutWalls: true, view: { x: 1, z: 1 } });
    const full = heightOfVoxels(WALL_TOP);
    expect(heightAt(fromNorthWest, 2.5, 2)).toBeCloseTo(STUB_HEIGHT, 9);
    expect(heightAt(fromNorthWest, 2, 2.5)).toBeCloseTo(STUB_HEIGHT, 9);
    expect(heightAt(fromNorthWest, 2.5, 3)).toBeCloseTo(full, 9);
    expect(heightAt(fromNorthWest, 3, 2.5)).toBeCloseTo(full, 9);
    // The boxes change only when the camera crosses a quarter.
    expect(viewQuarter({ x: 0.9, z: 0.1 })).toBe(viewQuarter({ x: 0.1, z: 0.9 }));
    expect(viewQuarter({ x: 0.1, z: 0.9 })).not.toBe(viewQuarter({ x: -0.1, z: 0.9 }));
  });

  it('cuts down each Edge piece whose top is higher than a standing body, and never a Half-wall or a Tile object', () => {
    for (const kind of EDGE_KINDS) {
      // A room of Walls whose south Edge holds this kind of Piece instead.
      const map = withPiece(ONE_ROOM, at(2, 2), 'south', kind.id);
      // How high what stands on that Edge between its ends reaches, e.g. the lintel of a Doorway.
      const highest = (options: DrawOptions): number =>
        Math.max(
          0,
          ...boxesOf(map, options)
            .filter((box) => Math.abs(box.z - 3) < box.sizeZ / 2 && box.x > 2 && box.x < 3)
            .map(top),
        );
      const full = heightOfVoxels(PIECES.form(kind.id).top);
      expect(highest(STANDING)).toBeCloseTo(full, 9);
      if (PIECES.form(kind.id).top > BODY_HEIGHT) {
        // Nothing of it is left above the stub, e.g. no lintel of a Doorway.
        expect(highest(CUT)).toBeLessThanOrEqual(STUB_HEIGHT + 1e-9);
      } else {
        // The Half-wall leaves the Tile outdoors, and stands as it is.
        expect(highest(CUT)).toBeCloseTo(full, 9);
      }
    }
    // A Wall cut down is a stub of 0.3 metres.
    expect(heightAt(boxesOf(ONE_ROOM, CUT), 2.5, 3)).toBeCloseTo(STUB_HEIGHT, 9);
    // A Tile object that is higher than a standing body, in a room of 3 by 3 Tiles: it stands at its full height.
    const cabinet: PieceKind = {
      ...PIECES.kind('sandbags')!,
      id: 'cabinet',
      parts: [boxPart([0, 0, 0], [15, BODY_HEIGHT + 5, 15], 'test_stone')],
    };
    const pieces = piecesWith([cabinet]);
    const room = roomMap({ width: 5, height: 5 }, { left: 1, right: 3, top: 1, bottom: 3 });
    const furnished = boxesOf(withObject(room, at(2, 3), 'cabinet', 0, pieces), CUT, [], [], pieces);
    expect(heightAt(furnished, 2.5, 3.5)).toBeCloseTo(heightOfVoxels(BODY_HEIGHT + 5), 9);
    expect(heightAt(furnished, 2.5, 4)).toBeCloseTo(STUB_HEIGHT, 9);
  });

  it('cuts nothing down while Cut walls is unchecked', () => {
    const boxes = boxesOf(ONE_ROOM, STANDING);
    expect(boxes).toHaveLength(4);
    for (const box of boxes) {
      expect(top(box)).toBeCloseTo(heightOfVoxels(WALL_TOP), 9);
    }
  });

  it('the corner at which a Piece cut down meets one that stands is as high as the one that stands', () => {
    // The camera stands in the south-east: the south and the east wall of the room are cut down.
    const boxes = boxesOf(ONE_ROOM, CUT);
    const full = heightOfVoxels(WALL_TOP);
    expect(heightAt(boxes, 2, 2)).toBeCloseTo(full, 9);
    expect(heightAt(boxes, 3, 2)).toBeCloseTo(full, 9);
    expect(heightAt(boxes, 2, 3)).toBeCloseTo(full, 9);
    // Where the two that are cut down meet, nothing stands higher than a stub.
    expect(heightAt(boxes, 3, 3)).toBeCloseTo(STUB_HEIGHT, 9);
  });

  it('cuts nothing down across the way the camera looks along', () => {
    // The camera looks straight to the north, up to the rounding of its angle: the south wall is cut down, and the
    // east and the west wall, which it sees from their ends, stand.
    const boxes = boxesOf(ONE_ROOM, { cutWalls: true, view: { x: -6e-17, z: -1 } });
    const full = heightOfVoxels(WALL_TOP);
    expect(heightAt(boxes, 2.5, 3)).toBeCloseTo(STUB_HEIGHT, 9);
    expect(heightAt(boxes, 2, 2.5)).toBeCloseTo(full, 9);
    expect(heightAt(boxes, 3, 2.5)).toBeCloseTo(full, 9);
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
          for (const height of [0, heightOfVoxels(WALL_TOP)]) {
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

  it('has a Piece that reaches higher than a Wall in view up to its top, e.g. a tree at the rim of the Combat map', () => {
    const top = 5.5;
    const rim = Math.hypot(size.width, size.height) / 2;
    const tall = { ...size, rise: riseOf(rim, top) };
    expect(wholeMapViewHeight(tall, aspect)).toBeGreaterThan(wholeMapViewHeight(size, aspect));
    // A Piece that is seen no higher than a Wall at the rim leaves the view as it is, e.g. a tree near the centre.
    expect(wholeMapViewHeight({ ...size, rise: riseOf(1, top) }, aspect)).toBe(
      wholeMapViewHeight(size, aspect),
    );
    // What the Map view shows tells how high its Pieces are seen: Sandbags on the Tile at the north-west corner of a
    // ground 4 Tiles wide and high are seen as high as their far corner and their height make it.
    expect(mapSizeOf(mapShown(withObject(open(4, 4), at(0, 0)), PIECES))).toEqual({
      width: 4,
      height: 4,
      rise: riseOf(Math.hypot(2, 2), heightOfVoxels(SANDBAGS_TOP)),
    });
    expect(mapSizeOf(mapShown(open(4, 4), PIECES)).rise).toBe(0);
    const view = openingView(tall, aspect);
    for (let turn = 0; turn < 8; turn += 1) {
      const camera = turned(view, (turn * Math.PI) / 4);
      const ahead = viewDirection(camera);
      for (const corner of [
        { x: 0, z: 0 },
        { x: size.width, z: size.height },
      ]) {
        const along = (corner.x - camera.targetX) * ahead.x + (corner.z - camera.targetZ) * ahead.z;
        const up = along * Math.sin(ELEVATION) + top * Math.cos(ELEVATION);
        expect(Math.abs(up)).toBeLessThanOrEqual(camera.viewHeight / 2);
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
