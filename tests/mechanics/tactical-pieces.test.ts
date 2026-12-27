/**
 * Tests of TCOMBAT: Pieces, PieceKind, and PieceMaterial: the Voxels of a kind of Piece and where they stand, a Tile
 * object on several Tiles in every rule that asks what a Tile holds, a Door and its Open Door, the limits of the two
 * Types of GDR, and `session.combatSimulator.getPieceKinds()`, `getPieceMaterials()`, and `getPieceVoxels()`.
 *
 * The kinds of these tests are Fixture kinds, which the tests make, so that no test depends on the kinds of the Game
 * build.
 */
import { describe, expect, it } from 'vite-plus/test';
import { breakingOf, burnedTiles, middleOf } from '../../src/engine/mechanics/combat-v2/blast.ts';
import {
  openedDoor,
  standingLayout,
  type BrokenPiece,
} from '../../src/engine/mechanics/combat-v2/explosives.ts';
import { traceShot } from '../../src/engine/mechanics/combat-v2/fire.ts';
import { wouldHaveInSight, sheltersAgainst } from '../../src/engine/mechanics/combat-v2/geometry.ts';
import { groundOf, pathField, tileIndex } from '../../src/engine/mechanics/combat-v2/ground.ts';
import {
  edgeOf,
  edgePieceOn,
  layoutOf,
  objectBeside,
  startingAreaTiles,
  tileObjectAt,
  type CombatMap,
} from '../../src/engine/mechanics/combat-v2/map.ts';
import { groundStep } from '../../src/engine/mechanics/combat-v2/movement.ts';
import {
  TILE_VOXELS,
  pieceCatalogOf,
  pieceKindOf,
  pieceMaterialOf,
  pieceVoxelsOf,
  shownMaterial,
  turnedPlace,
  unturnedPlace,
  type PieceCatalog,
  type PieceKind,
  type PiecePart,
  type PiecePlace,
  type PieceVoxels,
} from '../../src/engine/mechanics/combat-v2/pieces.ts';
import {
  columnAt,
  columnPlace,
  pieceHolding,
  placedOnEdge,
  placedOnTile,
} from '../../src/engine/mechanics/combat-v2/voxels.ts';
import { MAP_GENERATOR_WALL, RAW_GDR_FILES, buildGdrCatalog } from '../../src/gdr/index.ts';
import { ok, startEngine } from '../helpers/engine.ts';
import { gdrs } from '../helpers/game.ts';
import {
  GROUND_RULES,
  CONTENT,
  HALF_WALL_TOP,
  LINTEL_FROM,
  PIECES,
  RULES,
  SANDBAGS_TOP,
  SEED,
  WALL_TOP,
  at,
  begunByHand,
  after,
  boxPart,
  combatant,
  combatants,
  field,
  goTo,
  layout,
  open,
  ordered,
  piecesWith,
  startedAsDrawn,
  withArea,
  withObject,
  withPiece,
  STEPS,
} from '../helpers/tactical-combat.ts';
import { isRejection } from '../../src/engine/result.ts';
import { applyTacticalInput } from '../../src/engine/mechanics/combat-v2/tactical-combat.ts';

/** A part of a Fixture kind: a solid of a shape between two opposite corners. */
const part = (
  shape: PiecePart['shape'],
  from: PiecePlace,
  to: PiecePlace,
  values: Partial<Pick<PiecePart, 'axis' | 'taper' | 'material'>> = {},
): PiecePart => ({ shape, from, to, axis: null, taper: null, material: 'test_stone', ...values });

/** A Fixture kind of Tile object of these parts, on a number of Tiles from west to east and from north to south. */
const objectKind = (
  id: string,
  parts: readonly PiecePart[],
  size: readonly [number, number] = [1, 1],
  values: Partial<Pick<PieceKind, 'sight' | 'shelters'>> = {},
): PieceKind => ({
  id,
  name: id,
  standsOn: 'tiles',
  size,
  movement: null,
  sight: 'open',
  shelters: true,
  opensAs: null,
  parts,
  variants: [],
  ...values,
});

/** A Fixture kind of Edge piece of these parts, which blocks Movement and no Line of sight. */
const edgeKind = (id: string, parts: readonly PiecePart[]): PieceKind => ({
  id,
  name: id,
  standsOn: 'edge',
  size: null,
  movement: 'blocked',
  sight: 'open',
  shelters: true,
  opensAs: null,
  parts,
  variants: [],
});

/** The PieceMaterial of the Voxel at a place of the frame of a kind, or null where the kind has none there. */
function materialAt(voxels: PieceVoxels, l: number, y: number, w: number): string | null {
  const column = voxels.columns.find((each) => each.l === l && each.w === w);
  const run = column?.runs.find(([from, to]) => y >= from && y < to);
  return run === undefined ? null : (voxels.materials[run[2]] ?? null);
}

/** How many Voxels a kind has. */
const voxelCount = (voxels: PieceVoxels): number =>
  voxels.columns.reduce(
    (sum, column) => sum + column.runs.reduce((all, [from, to]) => all + to - from, 0),
    0,
  );

/** How many Voxels a kind has at each height, from the ground up. */
const layersOf = (voxels: PieceVoxels): number[] =>
  Array.from(
    { length: voxels.height },
    (_, y) => voxels.columns.filter((column) => column.runs.some(([from, to]) => y >= from && y < to)).length,
  );

/** The Voxels of a kind of Tile object made of one part. */
const voxelsOfPart = (one: PiecePart): PieceVoxels => pieceVoxelsOf(objectKind('solid', [one]));

/**
 * Checks each Voxel of the box that bounds a part against a rule that says whether a point lies in the part, given as
 * the shares of the way from the middle of the box to its sides along `l`, `y`, and `w`.
 */
function expectVoxels(one: PiecePart, holds: (l: number, y: number, w: number) => boolean): number {
  const voxels = voxelsOfPart(one);
  let count = 0;
  let wrong = 0;
  for (let l = Math.floor(one.from[0]); l < Math.ceil(one.to[0]); l += 1) {
    for (let y = Math.floor(one.from[1]); y < Math.ceil(one.to[1]); y += 1) {
      for (let w = Math.floor(one.from[2]); w < Math.ceil(one.to[2]); w += 1) {
        const share = (middle: number, place: 0 | 1 | 2): number =>
          (middle - (one.from[place] + one.to[place]) / 2) / ((one.to[place] - one.from[place]) / 2);
        const expected = holds(share(l + 0.5, 0), share(y + 0.5, 1), share(w + 0.5, 2));
        count += expected ? 1 : 0;
        wrong += expected === (materialAt(voxels, l, y, w) !== null) ? 0 : 1;
      }
    }
  }
  expect(wrong).toBe(0);
  expect(voxelCount(voxels)).toBe(count);
  return count;
}

describe('TCOMBAT: PieceKind, the Voxels of a kind', () => {
  it('box: fills the box that bounds it, and a Voxel belongs to it when its middle lies in it', () => {
    const whole = voxelsOfPart(part('box', [0, 0, 0], [TILE_VOXELS, 6, TILE_VOXELS]));
    expect(voxelCount(whole)).toBe(TILE_VOXELS * 6 * TILE_VOXELS);
    expect(whole.height).toBe(6);
    // Corners that are no whole numbers: the middles 3.5, 4.5, and 5.5 lie from 2.6 to 6.4 along `l`, the middles
    // 0.5 and 1.5 below 2.4, and the middle 4.5 from 3.6 to 5.2 along `w`.
    const cut = voxelsOfPart(part('box', [2.6, 0, 3.6], [6.4, 2.4, 5.2]));
    expect(voxelCount(cut)).toBe(3 * 2 * 1);
    for (const l of [3, 4, 5]) {
      for (const y of [0, 1]) {
        expect(materialAt(cut, l, y, 4)).toBe('test_stone');
      }
    }
    expect(materialAt(cut, 2, 0, 4)).toBeNull();
    expect(materialAt(cut, 6, 0, 4)).toBeNull();
    expect(materialAt(cut, 3, 2, 4)).toBeNull();
    expect(materialAt(cut, 3, 0, 3)).toBeNull();
    expect(materialAt(cut, 3, 0, 5)).toBeNull();
  });

  it('cylinder: the largest that fits into its box, along its axis', () => {
    // Upright, 4 Voxels across: of the 16 Voxel columns of its box, the 4 at the corners have their middles outside.
    const post = voxelsOfPart(part('cylinder', [0, 0, 0], [4, 10, 4], { axis: 'y' }));
    expect(voxelCount(post)).toBe(12 * 10);
    for (const [l, w] of [
      [0, 0],
      [3, 0],
      [0, 3],
      [3, 3],
    ] as const) {
      expect(materialAt(post, l, 5, w)).toBeNull();
    }
    expect(materialAt(post, 1, 0, 0)).toBe('test_stone');
    expect(materialAt(post, 3, 9, 2)).toBe('test_stone');
    // Along each axis, the two other directions are round, and the largest that fit: an ellipse where the box is
    // not square.
    const round = (a: number, b: number): boolean => a * a + b * b <= 1;
    const upright = expectVoxels(part('cylinder', [0, 0, 0], [15, 10, 15], { axis: 'y' }), (l, _y, w) =>
      round(l, w),
    );
    expect(upright % 10).toBe(0);
    expectVoxels(part('cylinder', [0, 0, 0], [15, 10, 6], { axis: 'l' }), (_l, y, w) => round(y, w));
    expectVoxels(part('cylinder', [0, 0, 0], [6, 10, 15], { axis: 'w' }), (l, y) => round(l, y));
    // A log that lies along `l` is the same from one end to the other.
    const log = voxelsOfPart(part('cylinder', [0, 0, 0], [15, 6, 6], { axis: 'l' }));
    for (let l = 1; l < 15; l += 1) {
      for (let y = 0; y < 6; y += 1) {
        for (let w = 0; w < 6; w += 1) {
          expect(materialAt(log, l, y, w)).toBe(materialAt(log, 0, y, w));
        }
      }
    }
    expect(materialAt(log, 0, 0, 0)).toBeNull();
    expect(materialAt(log, 0, 0, 2)).toBe('test_stone');
  });

  it('ellipsoid: the largest that fits into its box', () => {
    const count = expectVoxels(
      part('ellipsoid', [0, 0, 0], [15, 15, 15]),
      (l, y, w) => l * l + y * y + w * w <= 1,
    );
    // A ball fills a little more than half of its box.
    expect(count).toBeGreaterThan(0.5 * 15 ** 3);
    expect(count).toBeLessThan(0.55 * 15 ** 3);
    const ball = voxelsOfPart(part('ellipsoid', [0, 0, 0], [15, 15, 15]));
    for (const l of [0, 14]) {
      for (const y of [0, 14]) {
        for (const w of [0, 14]) {
          expect(materialAt(ball, l, y, w)).toBeNull();
        }
      }
    }
    expect(materialAt(ball, 7, 7, 7)).toBe('test_stone');
    expect(materialAt(ball, 7, 0, 7)).toBe('test_stone');
    expect(materialAt(ball, 0, 7, 7)).toBe('test_stone');
    // In a box that is no cube it is as flat as the box.
    expectVoxels(part('ellipsoid', [0, 4, 0], [30, 12, 9]), (l, y, w) => l * l + y * y + w * w <= 1);
  });

  it('taper: a box or an upright cylinder narrows evenly from its bottom to its top, toward its middle', () => {
    // `[1, 0]` makes a box a roof whose ridge runs along `l`: 12 Voxels wide and 6 high, each layer of it is 2 Voxels
    // narrower than the one below, and as long as the box.
    const roof = voxelsOfPart(part('box', [0, 0, 0], [15, 6, 12], { taper: [1, 0] }));
    expect(layersOf(roof)).toEqual([12, 10, 8, 6, 4, 2].map((width) => 15 * width));
    expect(materialAt(roof, 0, 5, 5)).toBe('test_stone');
    expect(materialAt(roof, 14, 5, 6)).toBe('test_stone');
    expect(materialAt(roof, 7, 5, 4)).toBeNull();
    expect(materialAt(roof, 7, 0, 0)).toBe('test_stone');
    // `[0.5, 0.5]` keeps half of each length at its top: 8 by 8 at the ground, and 4 by 4 in its highest layer, whose
    // middle lies seven eighths of the way up.
    const stump = voxelsOfPart(part('box', [0, 0, 0], [8, 4, 8], { taper: [0.5, 0.5] }));
    expect(layersOf(stump)[0]).toBe(64);
    expect(layersOf(stump)[3]).toBe(16);
    // `[0, 0]` makes a cylinder a cone: each layer is at most as wide as the one below, and its tip is thinner than a
    // Voxel.
    const cone = voxelsOfPart(part('cylinder', [0, 0, 0], [10, 10, 10], { axis: 'y', taper: [0, 0] }));
    const layers = layersOf(cone);
    layers.forEach((layer, y) => {
      expect(layer).toBeLessThanOrEqual(layers[y - 1] ?? Infinity);
    });
    expect(layers[0]).toBeGreaterThan(60);
    // The layer whose middle lies at the height 8.5 is 1.5 Voxels across: the 4 Voxels around the middle.
    expect(cone.height).toBe(9);
    expect(layers[8]).toBe(4);
    expectVoxels(part('cylinder', [0, 0, 0], [10, 10, 10], { axis: 'y', taper: [0, 0] }), (l, y, w) => {
      const narrowed = 1 - (y + 1) / 2;
      return narrowed > 0 && (l / narrowed) ** 2 + (w / narrowed) ** 2 <= 1;
    });
  });

  it('parts that overlap: a Voxel belongs to the last of them in the list', () => {
    const block = part('box', [0, 0, 0], [15, 10, 15]);
    const pane = part('box', [5, 4, 5], [10, 6, 10], { material: 'test_pane' });
    const glazed = pieceVoxelsOf(objectKind('glazed', [block, pane]));
    const solid = pieceVoxelsOf(objectKind('solid', [pane, block]));
    // As many Voxels either way, each of one PieceMaterial.
    expect(voxelCount(glazed)).toBe(15 * 10 * 15);
    expect(voxelCount(solid)).toBe(15 * 10 * 15);
    expect(materialAt(glazed, 7, 5, 7)).toBe('test_pane');
    expect(materialAt(glazed, 7, 3, 7)).toBe('test_stone');
    expect(materialAt(glazed, 7, 6, 7)).toBe('test_stone');
    expect(materialAt(glazed, 4, 5, 7)).toBe('test_stone');
    expect(materialAt(solid, 7, 5, 7)).toBe('test_stone');
    // The PieceMaterials of a kind stand in the order in which its parts first name them.
    expect(glazed.materials).toEqual(['test_stone', 'test_pane']);
    expect(solid.materials).toEqual(['test_pane', 'test_stone']);
    // The Voxels of one Voxel column that stand over one another, from the ground up.
    expect(glazed.columns.find((column) => column.l === 7 && column.w === 7)?.runs).toEqual([
      [0, 4, 0],
      [4, 6, 1],
      [6, 10, 0],
    ]);
    // What stops a shot follows the PieceMaterial of each Voxel: the pane leaves a hole in the block.
    const pieces = piecesWith([objectKind('glazed', [block, pane])]);
    const ground = groundOf(
      withObject(open(3, 1), at(1, 0), 'glazed', 0, pieces),
      [],
      GROUND_RULES,
      [],
      pieces,
    ).fire;
    expect(pieceHolding(ground, TILE_VOXELS + 7, 7, 5)).toBeNull();
    expect(pieceHolding(ground, TILE_VOXELS + 7, 7, 3)).not.toBeNull();
    expect(pieces.form('glazed').top).toBe(10);
  });

  it('every kind has at least one Voxel, so a kind whose parts hold no middle of a Voxel is a defect', () => {
    const sliver = objectKind('sliver', [part('box', [0.1, 0, 0.1], [0.4, 0.4, 0.4])]);
    expect(pieceVoxelsOf(sliver).columns).toEqual([]);
    expect(() => piecesWith([sliver])).toThrow(/sliver has no Voxel/);
    // A thin spire has Voxels near the ground and none in its middle, and is no defect.
    const spire = objectKind('spire', [part('box', [7, 0, 7], [9, 10, 9], { taper: [0, 0] })]);
    expect(materialAt(pieceVoxelsOf(spire), 8, 0, 8)).toBe('test_stone');
    expect(materialAt(pieceVoxelsOf(spire), 8, 5, 8)).toBeNull();
    expect(() => piecesWith([spire])).not.toThrow();
  });

  it('a catalogue forms the Voxels of a kind when they are first asked for, and once', () => {
    const formed: string[] = [];
    const low = objectKind('low', [part('box', [0, 0, 0], [15, 5, 15])]);
    const high = objectKind('high', [part('box', [0, 0, 0], [15, 30, 15])]);
    const pieces = pieceCatalogOf([low, high], PIECES.materials, (kind) => {
      formed.push(kind.id);
      return pieceVoxelsOf(kind);
    });
    expect(formed).toEqual([]);
    expect(pieces.form('high').top).toBe(30);
    expect(pieces.form('high')).toBe(pieces.form('high'));
    expect(formed).toEqual(['high']);
  });
});

describe('TCOMBAT: Pieces, where the Voxels of a Piece stand', () => {
  it('Edge piece: astride its Edge, 2 Voxels thick, and it may reach 1 Voxel past each end of its Edge', () => {
    // The frame of every kind of Edge piece: 17 places along the Edge, from 1 before its west or north end, and 2
    // across it.
    const wall = PIECES.form('wall');
    expect(wall.columns).toHaveLength((TILE_VOXELS + 2) * 2);
    expect([wall.fromL, wall.fromW, wall.lengthL, wall.lengthW]).toEqual([-1, -1, TILE_VOXELS + 2, 2]);
    // A kind whose parts end with its Edge has a Voxel column less at each end, in each row.
    const short = piecesWith([edgeKind('short', [boxPart([0, 0, -1], [TILE_VOXELS, 10, 1], 'test_stone')])]);
    expect(short.form('short').columns).toHaveLength(TILE_VOXELS * 2);
    expect(short.form('short').lengthL).toBe(TILE_VOXELS + 2);
    // A Wall on the north Edge of the Tile in column 2 of row 3, and one on its west Edge.
    const tile = at(2, 3);
    const map = withPiece(withPiece(open(6, 6), tile, 'north', 'wall'), tile, 'west', 'wall');
    const ground = groundOf(map, [], GROUND_RULES, [], PIECES).fire;
    const [cornerX, cornerY] = [tile.x * TILE_VOXELS, tile.y * TILE_VOXELS];
    const north = placedOnEdge(ground, edgeOf(tile, 'north'))!;
    expect([north.minX, north.maxX, north.minY, north.maxY]).toEqual([
      cornerX - 1,
      cornerX + TILE_VOXELS + 1,
      cornerY - 1,
      cornerY + 1,
    ]);
    const west = placedOnEdge(ground, edgeOf(tile, 'west'))!;
    expect([west.minX, west.maxX, west.minY, west.maxY]).toEqual([
      cornerX - 1,
      cornerX + 1,
      cornerY - 1,
      cornerY + TILE_VOXELS + 1,
    ]);
    // One row of its Voxels stands in each Tile of its Edge, from the ground to its top.
    const holds = (x: number, y: number, z = 5): string | null =>
      pieceHolding(ground, x, y, z)?.form.kind.id ?? null;
    expect(holds(cornerX + 7, cornerY - 1)).toBe('wall');
    expect(holds(cornerX + 7, cornerY)).toBe('wall');
    expect(holds(cornerX + 7, cornerY - 2)).toBeNull();
    expect(holds(cornerX + 7, cornerY + 1)).toBeNull();
    expect(holds(cornerX + 7, cornerY, WALL_TOP - 1)).toBe('wall');
    expect(holds(cornerX + 7, cornerY, WALL_TOP)).toBeNull();
    // It reaches a Voxel past each end of its Edge, so the two Walls close the corner at which they meet.
    expect(holds(cornerX + TILE_VOXELS, cornerY)).toBe('wall');
    expect(holds(cornerX + TILE_VOXELS + 1, cornerY)).toBeNull();
    for (const [x, y] of [
      [cornerX - 1, cornerY - 1],
      [cornerX, cornerY - 1],
      [cornerX - 1, cornerY],
      [cornerX, cornerY],
    ] as const) {
      expect(holds(x, y)).toBe('wall');
    }
    // A Voxel column has one number in the frame of its kind, whichever way its Edge runs.
    for (const piece of [north, west]) {
      for (const column of piece.form.columns) {
        const [x, y] = columnPlace(piece, column);
        expect(columnAt(piece, x, y)).toBe(column);
      }
    }
    // The first place along the Edge is the one before its west end, and before its north end.
    expect(columnPlace(north, 0)).toEqual([cornerX - 1, cornerY - 1]);
    expect(columnPlace(west, 0)).toEqual([cornerX - 1, cornerY - 1]);
    expect(columnPlace(north, TILE_VOXELS + 2)).toEqual([cornerX - 1, cornerY]);
    expect(columnPlace(west, TILE_VOXELS + 2)).toEqual([cornerX, cornerY - 1]);
  });

  /** A kind of 2 by 1 Tiles: a low slab over both Tiles, and a post over the north-west corner of its west Tile. */
  const POST = 3;
  const marker = objectKind(
    'marker',
    [
      boxPart([0, 0, 0], [2 * TILE_VOXELS, 4, TILE_VOXELS], 'test_stone'),
      boxPart([0, 0, 0], [POST, 20, POST], 'test_stone'),
    ],
    [2, 1],
  );
  const markers = piecesWith([marker]);

  /** The Voxel columns of the ground that hold a Voxel at the height 15, which only the post of a marker reaches. */
  function postOf(map: CombatMap, broken: readonly BrokenPiece[] = []): string[] {
    const ground = groundOf(map, [], GROUND_RULES, broken, markers).fire;
    const found: string[] = [];
    for (let y = 0; y < map.height * TILE_VOXELS; y += 1) {
      for (let x = 0; x < map.width * TILE_VOXELS; x += 1) {
        if (pieceHolding(ground, x, y, 15) !== null) {
          found.push(`${x},${y}`);
        }
      }
    }
    return found.sort();
  }

  /** The Voxel columns of a square of 3 by 3 whose north-west one is given. */
  const square = (x: number, y: number): string[] =>
    [0, 1, 2].flatMap((dx) => [0, 1, 2].map((dy) => `${x + dx},${y + dy}`)).sort();

  it('Tile object: over the Tiles it fills, turned by its quarter turns, clockwise as seen from above', () => {
    const tile = at(3, 3);
    const [x, y] = [tile.x * TILE_VOXELS, tile.y * TILE_VOXELS];
    const placed = (turns: 0 | 1 | 2 | 3): CombatMap =>
      withObject(open(8, 8), tile, 'marker', turns, markers);
    // Not turned, it fills 2 Tiles from west to east, and its post stands over the north-west corner.
    expect(postOf(placed(0))).toEqual(square(x, y));
    expect(tileObjectAt(layoutOf(placed(0), markers), at(4, 3))).not.toBeNull();
    expect(tileObjectAt(layoutOf(placed(0), markers), at(3, 4))).toBeNull();
    // One quarter turn: it fills 2 Tiles from north to south, and what pointed west points north, so the post stands
    // over the north-east corner of its north Tile.
    expect(postOf(placed(1))).toEqual(square(x + TILE_VOXELS - POST, y));
    expect(tileObjectAt(layoutOf(placed(1), markers), at(4, 3))).toBeNull();
    expect(tileObjectAt(layoutOf(placed(1), markers), at(3, 4))).not.toBeNull();
    // Two: over the south-east corner of its east Tile. Three: over the south-west corner of its south Tile.
    expect(postOf(placed(2))).toEqual(square(x + 2 * TILE_VOXELS - POST, y + TILE_VOXELS - POST));
    expect(postOf(placed(3))).toEqual(square(x, y + 2 * TILE_VOXELS - POST));
    // The low slab lies over every Tile it fills, and over no other.
    const slab = groundOf(placed(1), [], GROUND_RULES, [], markers).fire;
    expect(pieceHolding(slab, x + 7, y + TILE_VOXELS + 7, 2)).not.toBeNull();
    expect(pieceHolding(slab, x + TILE_VOXELS + 7, y + 7, 2)).toBeNull();
    // Where a Voxel column of the frame stands once turned, and back.
    for (const turns of [0, 1, 2, 3]) {
      for (const [l, w] of [
        [0, 0],
        [29, 0],
        [0, 14],
        [17, 6],
      ] as const) {
        const [toX, toY] = turnedPlace(marker, turns, l, w);
        expect(unturnedPlace(marker, turns, toX, toY)).toEqual([l, w]);
      }
    }
    expect(turnedPlace(marker, 1, 0, 0)).toEqual([TILE_VOXELS - 1, 0]);
    expect(turnedPlace(marker, 2, 0, 0)).toEqual([2 * TILE_VOXELS - 1, TILE_VOXELS - 1]);
    expect(turnedPlace(marker, 3, 0, 0)).toEqual([0, 2 * TILE_VOXELS - 1]);
  });

  it('Tile object: its broken Voxel columns are named in the frame of its kind, as it is before it is turned', () => {
    const tile = at(3, 3);
    const map = withObject(open(8, 8), tile, 'marker', 1, markers);
    // The Voxel columns of the post: the first 3 places of the first 3 rows of the frame.
    const post = markers
      .form('marker')
      .voxels.columns.filter(({ l, w }) => l < POST && w < POST)
      .map(({ column }) => column);
    expect(post).toHaveLength(POST * POST);
    expect(postOf(map, [{ tile, columns: post }])).toEqual([]);
    // A Voxel column breaks as a whole: the slab under the post is gone with it, and the rest of the slab stands.
    const ground = groundOf(map, [], GROUND_RULES, [{ tile, columns: post }], markers).fire;
    const [x, y] = [tile.x * TILE_VOXELS, tile.y * TILE_VOXELS];
    expect(pieceHolding(ground, x + TILE_VOXELS - 1, y, 2)).toBeNull();
    expect(pieceHolding(ground, x + TILE_VOXELS - POST - 1, y, 2)).not.toBeNull();
    expect(placedOnTile(ground, 3, 4)?.top).toBe(4);
  });

  it('Tile object: its Voxels may reach out over the Tiles around them, and those Tiles stay free', () => {
    // A tree: a trunk on its Tile, and a crown from 15 to 40 Voxels high that reaches 10 Voxels out on every side.
    const tree = objectKind('tree', [
      boxPart([6, 0, 6], [9, 20, 9], 'test_stone'),
      part('ellipsoid', [-10, 15, -10], [25, 40, 25]),
    ]);
    const pieces = piecesWith([tree]);
    const tile = at(3, 3);
    const map = withObject(open(7, 7), tile, 'tree', 0, pieces);
    const stands = layoutOf(map, pieces);
    const ground = groundOf(map, [], GROUND_RULES, [], pieces);
    const beside = at(4, 3);
    // The Tile beside it holds no Tile object: a Step goes there, and a Line of sight crosses it.
    expect(tileObjectAt(stands, beside)).toBeNull();
    expect(groundStep(stands, at(5, 3), beside, RULES, 'standard')).not.toBeNull();
    expect(groundStep(stands, beside, tile, RULES, 'standard')).toBeNull();
    // Over that Tile the crown stops a line at its height, and under the crown the line passes.
    const level = (z: number) =>
      traceShot(
        ground.fire,
        { x: 7 * TILE_VOXELS - 1, y: 3 * TILE_VOXELS + 7.5, z },
        { dx: -1, dy: 0, dz: 0 },
        [],
      );
    expect(level(27.5).stop).toEqual({ kind: 'tile', tile, piece: 'tree' });
    expect(level(27.5).at.x).toBeGreaterThan(4 * TILE_VOXELS);
    expect(level(27.5).at.x).toBeLessThan(5 * TILE_VOXELS);
    // Lower than the crown, the trunk stops it, on the Tile of the tree.
    expect(level(5).stop).toEqual({ kind: 'tile', tile, piece: 'tree' });
    expect(level(5).at.x).toBe(3 * TILE_VOXELS + 9);
    // Beside the trunk, under the crown, nothing does.
    expect(
      traceShot(
        ground.fire,
        { x: 7 * TILE_VOXELS - 1, y: 3 * TILE_VOXELS + 2.5, z: 5 },
        { dx: -1, dy: 0, dz: 0 },
        [],
      ).stop,
    ).toEqual({ kind: 'rim' });
  });
});

describe('TCOMBAT: Pieces, a Tile object on several Tiles', () => {
  /** A van of 3 by 2 Tiles that a Line of sight does not cross, and a pallet of 2 by 1 Tiles that it crosses. */
  const van = objectKind(
    'van',
    [boxPart([0, 0, 0], [3 * TILE_VOXELS, 30, 2 * TILE_VOXELS], 'test_stone')],
    [3, 2],
    {
      sight: 'blocked',
    },
  );
  const pallet = objectKind(
    'pallet',
    [boxPart([0, 0, 0], [2 * TILE_VOXELS, 5, TILE_VOXELS], 'test_stone')],
    [2, 1],
    {
      shelters: false,
    },
  );
  const pieces: PieceCatalog = piecesWith([van, pallet]);
  /** A van whose north-west Tile lies in column 3 of row 3: it fills the columns 3 to 5 of the rows 3 and 4. */
  const parked = withObject(open(9, 9), at(3, 3), 'van', 0, pieces);
  const stands = layoutOf(parked, pieces);
  const filled = [3, 4].flatMap((y) => [3, 4, 5].map((x) => at(x, y)));

  it('fills each Tile of its rectangle: no Step goes to any of them, and a Path leads around the whole of it', () => {
    for (const tile of filled) {
      expect(tileObjectAt(stands, tile)).toBe(stands.objects[0]);
    }
    // From the Tiles west of it, north of it, and south of it.
    expect(groundStep(stands, at(2, 3), at(3, 3), RULES, 'standard')).toBeNull();
    expect(groundStep(stands, at(4, 2), at(4, 3), RULES, 'standard')).toBeNull();
    expect(groundStep(stands, at(5, 5), at(5, 4), RULES, 'standard')).toBeNull();
    expect(groundStep(stands, at(2, 3), at(2, 4), RULES, 'standard')).not.toBeNull();
    // From the Tile west of its middle row to the Tile east of it: around its north side or its south side.
    const ground = groundOf(parked, [], GROUND_RULES, [], pieces);
    const steps = pathField(ground, ground.steps.standard, tileIndex(ground, at(2, 3)), null);
    const { straight, diagonal } = STEPS.standard;
    // 1 Step north, 4 east along the row north of it, and 1 south: the diagonal Step at each of its two corners
    // passes a Tile that it fills, so none is made there.
    expect(steps.time[tileIndex(ground, at(6, 3))]).toBe(6 * straight);
    expect(diagonal).toBeLessThan(2 * straight);
  });

  it('Diagonal Step: neither of the two other Tiles at the corner holds a Tile object, whichever Tile of it that is', () => {
    // Past its north-west corner, its north-east one, and its south-east one.
    expect(groundStep(stands, at(2, 3), at(3, 2), RULES, 'standard')).toBeNull();
    expect(groundStep(stands, at(5, 2), at(6, 3), RULES, 'standard')).toBeNull();
    expect(groundStep(stands, at(6, 4), at(5, 5), RULES, 'standard')).toBeNull();
    // A Tile farther from it: the corner is free.
    expect(groundStep(stands, at(1, 3), at(2, 2), RULES, 'standard')).not.toBeNull();
  });

  it('Line of sight: the line is blocked where it passes over any Tile of a Tile object with Sight Blocked', () => {
    expect(wouldHaveInSight(stands, at(0, 3), at(8, 3))).toBe(false);
    expect(wouldHaveInSight(stands, at(0, 4), at(8, 4))).toBe(false);
    expect(wouldHaveInSight(stands, at(4, 0), at(4, 8))).toBe(false);
    expect(wouldHaveInSight(stands, at(0, 2), at(8, 2))).toBe(true);
    expect(wouldHaveInSight(stands, at(0, 5), at(8, 5))).toBe(true);
    // A pallet, whose Sight is Open, blocks none.
    const low = layoutOf(withObject(open(9, 9), at(3, 3), 'pallet', 0, pieces), pieces);
    expect(wouldHaveInSight(low, at(0, 3), at(8, 3))).toBe(true);
  });

  it('is beside each Tile that shares an Edge with a Tile it fills, and beside none of its own', () => {
    const object = stands.objects[0]!;
    const beside: string[] = [];
    for (let y = 0; y < parked.height; y += 1) {
      for (let x = 0; x < parked.width; x += 1) {
        if (objectBeside(object, x, y)) {
          beside.push(`${x},${y}`);
        }
      }
    }
    // 3 Tiles north of it, 3 south of it, 2 west of it, and 2 east of it: none at its corners.
    expect(beside.sort()).toEqual(
      ['3,2', '4,2', '5,2', '3,5', '4,5', '5,5', '2,3', '2,4', '6,3', '6,4'].sort(),
    );
  });

  it('TAI, How a Combatant does their Job: a Piece shelters where its kind says so', () => {
    // A Combatant east of the van is sheltered from the west, and one east of a pallet, whose kind shelters not, is
    // not.
    expect(sheltersAgainst(stands, at(6, 3), at(0, 3))).toBe(true);
    const low = layoutOf(withObject(open(9, 9), at(3, 3), 'pallet', 0, pieces), pieces);
    expect(sheltersAgainst(low, at(5, 3), at(0, 3))).toBe(false);
    // The Fixture Doorway shelters not, and the Fixture Half-wall does.
    const edged = (kind: string) => layout(withPiece(open(9, 9), at(5, 3), 'west', kind));
    expect(sheltersAgainst(edged('doorway'), at(5, 3), at(0, 3))).toBe(false);
    expect(sheltersAgainst(edged('half_wall'), at(5, 3), at(0, 3))).toBe(true);
  });

  it('Starting areas and Placement: a Tile that it fills belongs to neither Starting area, and no Combatant is placed there', () => {
    // A field whose Starting area of the Agents is its first three columns of four rows, with a pallet on two of
    // those Tiles.
    let wide = field();
    for (let y = 0; y < 4; y += 1) {
      wide = withArea(wide, at(2, y), 'agents');
    }
    const map = withObject(wide, at(0, 1), 'pallet', 0, pieces);
    const area = startingAreaTiles(layoutOf(map, pieces), 'agents').map((tile) => `${tile.x},${tile.y}`);
    expect(area).toHaveLength(3 * 4 - 2);
    expect(area).not.toContain('0,1');
    expect(area).not.toContain('1,1');
    const content = { ...CONTENT, pieces };
    const state = startedAsDrawn(map, combatants(2), combatants(2), SEED, content);
    for (const item of state.combatants.filter((each) => each.side === 'agents')) {
      expect(area).toContain(`${item.tile.x},${item.tile.y}`);
    }
    const agent = state.combatants[0]!;
    const refused = applyTacticalInput(content, state, {
      kind: 'place',
      combatant: agent.id,
      tile: at(1, 1),
      facing: 'east',
    });
    expect(isRejection(refused)).toBe(true);
  });

  it('is on the Combat map while any of its Voxel columns stands, and gone with all its Tiles when none does', () => {
    const tile = at(3, 3);
    const all = pieces.form('van').columns;
    expect(all).toHaveLength(3 * TILE_VOXELS * 2 * TILE_VOXELS);
    // With all but one of its Voxel columns broken it fills its six Tiles still.
    const nearlyGone: BrokenPiece[] = [{ tile, columns: all.slice(1) }];
    const left = standingLayout(stands, [], nearlyGone, pieces);
    for (const each of filled) {
      expect(tileObjectAt(left, each)).not.toBeNull();
    }
    expect(groundStep(left, at(2, 3), at(3, 3), RULES, 'standard')).toBeNull();
    expect(wouldHaveInSight(left, at(0, 4), at(8, 4))).toBe(false);
    // With none it is gone from all of them: a Step goes there, and the Line of sight holds.
    const gone = standingLayout(stands, [], [{ tile, columns: all }], pieces);
    for (const each of filled) {
      expect(tileObjectAt(gone, each)).toBeNull();
    }
    expect(gone.objects).toEqual([]);
    expect(groundStep(gone, at(2, 3), at(3, 3), RULES, 'standard')).not.toBeNull();
    expect(wouldHaveInSight(gone, at(0, 4), at(8, 4))).toBe(true);
  });

  it('Blast: breaks the Voxel columns within its breach_radius, wherever on its Tiles they stand, and it falls with more than half', () => {
    const tile = at(3, 3);
    const ground = groundOf(parked, [], GROUND_RULES, [], pieces);
    // A Blast point on the middle of its east Tile of the north row, with a radius of 1 Tile.
    const point = middleOf(at(5, 3));
    const small = breakingOf(ground, [], point, 100);
    expect(small.pieces).toHaveLength(1);
    expect(small.pieces[0]).toMatchObject({ edge: null, tile, piece: 'van', fell: false });
    // Each broken Voxel column lies within the radius, and each that stands lies farther.
    const object = placedOnTile(ground.fire, 3, 3)!;
    const within = (column: number): boolean => {
      const [x, y] = columnPlace(object, column);
      return Math.hypot(x + 0.5 - point.x, y + 0.5 - point.y) <= TILE_VOXELS;
    };
    const expected = pieces.form('van').columns.filter(within);
    expect(small.pieces[0]!.columns).toEqual(expected);
    expect(2 * expected.length).toBeLessThan(pieces.form('van').columns.length);
    expect(tileObjectAt(standingLayout(stands, [], small.broken, pieces), tile)).not.toBeNull();
    // A radius of 2.5 Tiles from the middle of the van reaches more than half of them: it falls, with every Tile.
    const middle = { x: 4.5 * TILE_VOXELS, y: 4 * TILE_VOXELS, z: 0 };
    const large = breakingOf(ground, [], middle, 250);
    expect(large.pieces[0]).toMatchObject({ tile, fell: true });
    expect(large.pieces[0]!.columns).toEqual(pieces.form('van').columns);
    expect(standingLayout(stands, [], large.broken, pieces).objects).toEqual([]);
  });

  it('Burning Tiles: the flames enter no Tile that it fills, and every one of them once it has fallen', () => {
    const ground = groundOf(parked, [], GROUND_RULES, [], pieces);
    // Flames with a burn_radius of 2.5 Tiles that start on the Tile west of its north row.
    const from = at(2, 3);
    const burning = burnedTiles(ground, [], from, middleOf(from), 250);
    for (const each of filled) {
      expect(burning).not.toContain(tileIndex(ground, each));
    }
    expect(burning).toContain(tileIndex(ground, at(2, 2)));
    // The same flames once the van fell in the first step of the Blast: they enter the Tiles it filled.
    const fell = [
      { edge: null, tile: at(3, 3), piece: 'van', columns: pieces.form('van').columns, fell: true },
    ];
    const after = burnedTiles(ground, fell, from, middleOf(from), 250);
    expect(after).toContain(tileIndex(ground, at(3, 3)));
    expect(after).toContain(tileIndex(ground, at(4, 4)));
    // And over the ground that step left, with nothing more said of what fell.
    const left = groundOf(
      parked,
      [],
      GROUND_RULES,
      [{ tile: at(3, 3), columns: pieces.form('van').columns }],
      pieces,
    );
    expect([...burnedTiles(left, [], from, middleOf(from), 250)].sort()).toEqual([...after].sort());
  });
});

describe('TCOMBAT: Step, Doors', () => {
  /** A Door that opens as a Doorway, each with a variant of the same `id`, and a gate that opens as a kind with none. */
  const variants = [{ id: 'plaster', name: 'Plaster', materials: [['test_stone', 'test_plaster']] as const }];
  const frame = [boxPart([-1, 0, -1], [1, LINTEL_FROM, 1], 'test_stone')];
  const gate: PieceKind = {
    ...edgeKind('gate', [...frame, boxPart([1, 0, -1], [16, LINTEL_FROM, 1], 'test_leaf')]),
    movement: 'open',
    sight: 'blocked',
    opensAs: 'gateway',
    variants,
  };
  const gateway: PieceKind = { ...edgeKind('gateway', frame), movement: 'open', shelters: false };
  const pieces = piecesWith([gate, gateway]);

  it('a Door is a Piece of a kind with opens_as, and an Open Door a Piece of that other kind, which keeps its variant where that kind has it', () => {
    const edge = edgeOf(at(1, 0), 'east');
    const map = withPiece(open(4, 1), at(1, 0), 'east', 'door', 'plaster');
    const closed = edgePieceOn(layout(map), edge)!;
    expect(closed).toMatchObject({ variant: 'plaster', open: false });
    expect(closed.kind.opensAs).toBe('doorway');
    const opened = edgePieceOn(standingLayout(layout(map), [edge], [], PIECES), edge)!;
    expect(opened.kind).toBe(PIECES.kind('doorway'));
    expect(opened).toMatchObject({ variant: 'plaster', open: true });
    // It has the Movement, the Sight, and the Voxels of that kind.
    expect([opened.kind.movement, opened.kind.sight]).toEqual(['open', 'open']);
    expect(wouldHaveInSight(layout(map), at(0, 0), at(3, 0))).toBe(false);
    expect(wouldHaveInSight(standingLayout(layout(map), [edge], [], PIECES), at(0, 0), at(3, 0))).toBe(true);
    // A Piece that is no Door opens as nothing, and an Edge named as open that holds no Door changes nothing.
    expect(
      openedDoor(edgePieceOn(layout(withPiece(open(4, 1), at(1, 0), 'east', 'wall')), edge)!, PIECES),
    ).toBeNull();
    const walled = layout(withPiece(open(4, 1), at(1, 0), 'east', 'wall'));
    expect(edgePieceOn(standingLayout(walled, [edge], [], PIECES), edge)?.kind.id).toBe('wall');
    // The kind it opens as has no variant with that `id`: the Open Door has none.
    const gated = layoutOf(withPiece(open(4, 1), at(1, 0), 'east', 'gate', 'plaster'), pieces);
    expect(edgePieceOn(gated, edge)).toMatchObject({ variant: 'plaster' });
    const gateOpened = edgePieceOn(standingLayout(gated, [edge], [], pieces), edge)!;
    expect(gateOpened.kind.id).toBe('gateway');
    expect(gateOpened).toMatchObject({ variant: null, open: true });
    // A variant changes how a Piece looks and nothing else: the PieceMaterial that it shows in place of another.
    expect(shownMaterial(closed.kind, 'plaster', 'test_stone')).toBe('test_plaster');
    expect(shownMaterial(closed.kind, 'plaster', 'test_leaf')).toBe('test_leaf');
    expect(shownMaterial(closed.kind, null, 'test_stone')).toBe('test_stone');
  });

  it('an Open Door has the Voxels of the kind it opens as, less the Voxel columns that are broken', () => {
    const edge = edgeOf(at(1, 0), 'east');
    const map = withPiece(open(4, 1), at(1, 0), 'east', 'door');
    // The Voxel columns of the north post of the Door, in both rows across the Edge.
    const post = PIECES.form('door')
      .voxels.columns.filter(({ l }) => l < 1)
      .map(({ column }) => column);
    expect(post).toHaveLength(4);
    const broken: BrokenPiece[] = [{ edge, columns: post }];
    const level = (ground: ReturnType<typeof groundOf>, y: number, z = 5): string =>
      traceShot(ground.fire, { x: 1, y, z }, { dx: 1, dy: 0, dz: 0 }, []).stop.kind;
    const closed = groundOf(map, [], GROUND_RULES, broken, PIECES);
    const opened = groundOf(map, [edge], GROUND_RULES, broken, PIECES);
    // Closed: a line passes where the post is broken, and the leaf stops it.
    expect(level(closed, 0.5)).toBe('rim');
    expect(level(closed, 7.5)).toBe('edge');
    // Open: the same Voxel columns are broken, by the same numbers, and the leaf is gone.
    expect(level(opened, 0.5)).toBe('rim');
    expect(level(opened, 7.5)).toBe('rim');
    expect(level(opened, TILE_VOXELS - 0.5)).toBe('edge');
    expect(level(opened, 7.5, LINTEL_FROM + 0.5)).toBe('edge');
    expect(level(groundOf(map, [edge], GROUND_RULES, [], PIECES), 0.5)).toBe('edge');
    // The top of what stands of each: the lintel of both.
    expect(placedOnEdge(opened.fire, edge)?.top).toBe(WALL_TOP);
    expect(placedOnEdge(opened.fire, edge)?.form.kind.id).toBe('doorway');
  });

  it('a straight Step across the Edge of a Door opens it, and from then on it is a Piece of the kind it opens as', () => {
    // A field with a line of Walls on the east side of column 1, and a Door in the line in row 0.
    let map = field();
    for (let y = 0; y < map.height; y += 1) {
      map = withPiece(map, at(1, y), 'east', y === 0 ? 'door' : 'wall');
    }
    const edge = edgeOf(at(1, 0), 'east');
    let state = begunByHand(startedAsDrawn(map, combatants(1), combatants(1)));
    const agent = state.combatants[0]!.id;
    state = {
      ...state,
      combatants: state.combatants.map((item) => (item.id === agent ? { ...item, tile: at(1, 0) } : item)),
    };
    state = ordered(state, agent, goTo(at(2, 0)));
    expect(state.openDoors).toEqual([]);
    state = after(state, RULES.doorOpeningTime + 1);
    expect(state.openDoors).toEqual([edge]);
    state = after(state, STEPS.standard.straight);
    expect(combatant(state, agent).tile).toEqual(at(2, 0));
    const stands = standingLayout(layout(state.map), state.openDoors, state.broken, PIECES);
    expect(edgePieceOn(stands, edge)).toMatchObject({ open: true });
    expect(edgePieceOn(stands, edge)?.kind.id).toBe('doorway');
  });
});

describe('TCOMBAT: PieceKind and PieceMaterial as GDRs', () => {
  type Raw = Record<string, unknown>;
  const entries = (values: Record<string, unknown>) => ({ $entries: Object.entries(values) });
  /** A part, as a GDR file holds a mapping. */
  const rawPart = (values: Record<string, unknown>) =>
    entries({ shape: 'box', from: [0, 0, -1], to: [15, 10, 1], material: STONE, ...values });
  /** Builds the Game build with one GDR of a Type changed, the one with an identifier where one is given. */
  const buildWith = (type: string, change: (gdr: Raw, all: Raw[]) => void, id?: string) => () => {
    const files = structuredClone(RAW_GDR_FILES) as { path: string; gdrs: Raw[] }[];
    const all = files.flatMap((file) => file.gdrs);
    change(
      all.find((gdr) => gdr['type'] === type && (id === undefined || gdr['id'] === id))!,
      all,
    );
    return buildGdrCatalog(files);
  };
  /**
   * A kind of Edge piece and a kind of Tile object of 1 by 1 Tiles of the Game build, and two of its PieceMaterials.
   * The kind of Edge piece is one whose variants no Biome names, so that a test may change its variants and leave every
   * Biome whole.
   */
  const variantsNamed = new Set([
    MAP_GENERATOR_WALL,
    ...gdrs.biomes.flatMap((biome) =>
      biome.pieces.filter((entry) => entry.variant !== null).map((entry) => entry.kind),
    ),
  ]);
  const EDGE = gdrs.pieceKinds.find(
    (kind) => kind.standsOn === 'edge' && kind.opensAs === null && !variantsNamed.has(kind.id),
  )!.id;
  const DOOR = gdrs.pieceKinds.find((kind) => kind.opensAs !== null)!.id;
  const OBJECT = gdrs.pieceKinds.find(
    (kind) => kind.standsOn === 'tiles' && kind.size?.[0] === 1 && kind.size[1] === 1,
  )!.id;
  const STONE = gdrs.pieceMaterials.find((material) => material.stopsShots)!.id;
  const kindWith = (id: string, values: Record<string, unknown>) =>
    buildWith(
      'PieceKind',
      (gdr) => {
        for (const [property, value] of Object.entries(values)) {
          if (value === undefined) {
            delete gdr[property];
          } else {
            gdr[property] = value;
          }
        }
      },
      id,
    );
  const edgeWith = (values: Record<string, unknown>) => kindWith(EDGE, values);
  const objectWith = (values: Record<string, unknown>) => kindWith(OBJECT, values);
  const edgeParts = (...parts: Record<string, unknown>[]) =>
    edgeWith({ parts: parts.map(rawPart), variants: undefined });
  const objectParts = (...parts: Record<string, unknown>[]) =>
    objectWith({
      parts: parts.map((values) => rawPart({ from: [0, 0, 0], to: [15, 10, 15], ...values })),
      variants: undefined,
    });
  const materialWith = (values: Record<string, unknown>) =>
    buildWith('PieceMaterial', (gdr) => Object.assign(gdr, values));

  it('the Game build holds kinds of Edge piece and of Tile object, a Door, and PieceMaterials that stop a shot and that do not', () => {
    expect(gdrs.pieceKinds.some((kind) => kind.standsOn === 'edge')).toBe(true);
    expect(gdrs.pieceKinds.some((kind) => kind.standsOn === 'tiles')).toBe(true);
    expect(gdrs.pieceMaterials.some((material) => material.stopsShots)).toBe(true);
    expect(gdrs.pieceMaterials.some((material) => !material.stopsShots)).toBe(true);
    const ids = gdrs.pieceKinds.map((kind) => kind.id);
    expect(ids).toEqual([...ids].sort());
    for (const kind of gdrs.pieceKinds) {
      // A kind of Edge piece has a `movement` and no `size`, and a kind of Tile object a `size`, 1 by 1 without one.
      expect(kind.movement === null).toBe(kind.standsOn === 'tiles');
      expect(kind.size === null).toBe(kind.standsOn === 'edge');
      expect(kind.parts.length).toBeGreaterThan(0);
      if (kind.opensAs !== null) {
        const opened = gdrs.pieceKinds.find((other) => other.id === kind.opensAs)!;
        expect([opened.standsOn, opened.opensAs]).toEqual(['edge', null]);
      }
    }
    expect(edgeWith({})).not.toThrow();
  });

  it('PieceKind: stands_on, size, movement, sight, shelters, and opens_as keep within what each property states', () => {
    expect(edgeWith({ name: '' })).toThrow();
    expect(edgeWith({ stands_on: 'ground' })).toThrow();
    expect(edgeWith({ sight: 'half' })).toThrow();
    expect(edgeWith({ shelters: undefined })).toThrow();
    expect(edgeWith({ shelters: 'yes' })).toThrow();
    // A kind of Edge piece has a `movement` and no `size`.
    expect(edgeWith({ movement: undefined })).toThrow(
      /movement must be present exactly for a kind of Edge piece/,
    );
    expect(edgeWith({ size: [1, 1] })).toThrow(/only a kind of Tile object has a size/);
    // A kind of Tile object has neither a `movement` nor an `opens_as`, and a `size` of two whole numbers from 1 to 12.
    expect(objectWith({ movement: 'blocked' })).toThrow(/movement must be present exactly/);
    expect(objectWith({ opens_as: EDGE })).toThrow(/only a kind of Edge piece has opens_as/);
    expect(objectWith({ size: [12, 12] })).not.toThrow();
    for (const size of [[0, 1], [13, 1], [1, 13], [2], [1, 2, 3], [{ $decimal: '1.5' }, 1]]) {
      expect(objectWith({ size })).toThrow();
    }
    // `opens_as` names a kind of Edge piece without `opens_as`.
    expect(edgeWith({ opens_as: OBJECT })).toThrow(/is not a kind of Edge piece without opens_as/);
    expect(edgeWith({ opens_as: DOOR })).toThrow(/is not a kind of Edge piece without opens_as/);
    expect(edgeWith({ opens_as: 'no_such_kind' })).toThrow(/is not a kind of Edge piece without opens_as/);
    expect(kindWith(DOOR, { opens_as: EDGE })).not.toThrow();
    // A property that a PieceKind does not have.
    expect(edgeWith({ height: 3 })).toThrow();
  });

  it('PieceKind: each part lies in the frame of its kind, from the ground up to 120 Voxels, with from the lesser along each of the three', () => {
    expect(edgeParts({})).not.toThrow();
    expect(edgeWith({ parts: [] })).toThrow();
    // Edge piece: a part lies within −1 to 16 along `l`, and within −1 to 1 across the Edge.
    expect(edgeParts({ from: [-1, 0, -1], to: [16, 120, 1] })).not.toThrow();
    expect(edgeParts({ from: [-2, 0, -1] })).toThrow(
      /must lie within -1 to 16 along l and within -1 to 1 along w/,
    );
    expect(edgeParts({ to: [17, 10, 1] })).toThrow(/must lie within/);
    expect(edgeParts({ to: [15, 10, 2] })).toThrow(/must lie within/);
    expect(edgeParts({ to: [15, 121, 1] })).toThrow(/at most 120 Voxels/);
    expect(edgeParts({ from: [0, -1, -1] })).toThrow(/from the ground up/);
    // Tile object: a part lies at most 30 Voxels outside its Tiles.
    expect(objectParts({ from: [-30, 0, -30], to: [45, 10, 45] })).not.toThrow();
    expect(objectParts({ from: [-31, 0, 0] })).toThrow(/must lie within -30 to 45/);
    expect(objectParts({ to: [15, 10, 46] })).toThrow(/must lie within/);
    // `from` has the lesser number along each of the three.
    expect(edgeParts({ from: [15, 0, -1], to: [0, 10, 1] })).toThrow(/must have from with the lesser number/);
    expect(edgeParts({ from: [0, 10, -1], to: [15, 10, 1] })).toThrow(
      /must have from with the lesser number/,
    );
    // A place need not be whole.
    expect(
      edgeParts({ from: [{ $decimal: '0.5' }, 0, -1], to: [{ $decimal: '14.5' }, 10, 1] }),
    ).not.toThrow();
  });

  it('PieceKind: a shape is a box, a cylinder with its axis, or an ellipsoid, and a taper belongs to a box or an upright cylinder', () => {
    expect(edgeParts({ shape: 'cone' })).toThrow();
    expect(edgeParts({ shape: 'ellipsoid' })).not.toThrow();
    for (const axis of ['l', 'y', 'w']) {
      expect(edgeParts({ shape: 'cylinder', axis })).not.toThrow();
    }
    expect(edgeParts({ shape: 'cylinder' })).toThrow(/axis must be present exactly for a cylinder/);
    expect(edgeParts({ shape: 'box', axis: 'y' })).toThrow(/axis must be present exactly for a cylinder/);
    expect(edgeParts({ shape: 'cylinder', axis: 'x' })).toThrow();
    // `taper`: two numbers from 0 to 1.
    const half = { $decimal: '0.5' };
    expect(edgeParts({ taper: [1, 0] })).not.toThrow();
    expect(edgeParts({ taper: [half, half] })).not.toThrow();
    expect(edgeParts({ shape: 'cylinder', axis: 'y', taper: [0, 0] })).not.toThrow();
    expect(edgeParts({ shape: 'cylinder', axis: 'l', taper: [0, 0] })).toThrow(
      /only a box, or a cylinder whose axis is y/,
    );
    expect(edgeParts({ shape: 'ellipsoid', taper: [0, 0] })).toThrow(
      /only a box, or a cylinder whose axis is y/,
    );
    expect(edgeParts({ taper: [{ $decimal: '1.5' }, 0] })).toThrow(
      /each number of taper must be from 0 to 1/,
    );
    expect(edgeParts({ taper: [0, -1] })).toThrow(/each number of taper must be from 0 to 1/);
    expect(edgeParts({ taper: [1] })).toThrow();
  });

  it('PieceKind: a part names a PieceMaterial, and a variant puts only one with the same stops_shots in place of one of the parts', () => {
    const passed = gdrs.pieceMaterials.find((material) => !material.stopsShots)!.id;
    const other = gdrs.pieceMaterials.find((material) => material.stopsShots && material.id !== STONE)!.id;
    expect(edgeParts({ material: 'no_such_material' })).toThrow(/is not a PieceMaterial/);
    const variant = (id: string, materials: Record<string, string>) =>
      entries({ id, name: 'Other look', materials: entries(materials) });
    const withVariants = (...variants: unknown[]) => edgeWith({ parts: [rawPart({})], variants });
    expect(withVariants(variant('other', { [STONE]: other }))).not.toThrow();
    // Only a PieceMaterial with the same `stops_shots`.
    expect(withVariants(variant('other', { [STONE]: passed }))).toThrow(/must have the stops_shots of/);
    expect(withVariants(variant('other', { [STONE]: 'no_such_material' }))).toThrow(/is not a PieceMaterial/);
    // Only in place of a PieceMaterial of the parts, each once.
    expect(withVariants(variant('other', { [other]: STONE }))).toThrow(/is no PieceMaterial of the parts/);
    // Each variant of a kind has an `id` of its own.
    expect(withVariants(variant('other', { [STONE]: other }), variant('other', { [STONE]: other }))).toThrow(
      /another variant of the kind has that id/,
    );
    expect(withVariants(entries({ id: 'other', materials: entries({ [STONE]: other }) }))).toThrow();
  });

  it('PieceMaterial: stops_shots, color, pattern, and breaks_as keep within what each property states', () => {
    expect(materialWith({})).not.toThrow();
    expect(materialWith({ name: '' })).toThrow();
    expect(materialWith({ stops_shots: 'yes' })).toThrow();
    for (const color of ['#12ab9F', '#000000']) {
      expect(materialWith({ color })).not.toThrow();
    }
    for (const color of ['red', '#fff', '12ab9f', '#12ab9g', '#12ab9f0']) {
      expect(materialWith({ color })).toThrow();
    }
    for (const pattern of ['plain', 'brick', 'wire_mesh', 'hazard_stripes', 'roller_door']) {
      expect(materialWith({ pattern })).not.toThrow();
    }
    expect(materialWith({ pattern: 'marble' })).toThrow();
    for (const rubble of ['masonry', 'wood', 'metal', 'glass', 'foliage', 'soft']) {
      expect(materialWith({ breaks_as: rubble })).not.toThrow();
    }
    expect(materialWith({ breaks_as: 'dust' })).toThrow();
    expect(materialWith({ texture: 'rough' })).toThrow();
  });

  it('PieceMaterial: covers is piece, ground, or roof, and piece without it; a part and a variant name only one that covers piece, and one that covers ground or roof stops no shot', () => {
    const ground = gdrs.pieceMaterials.find((material) => material.covers === 'ground')!.id;
    const roof = gdrs.pieceMaterials.find((material) => material.covers === 'roof')!.id;
    // The first PieceMaterial of the Game build states no `covers`, stops a shot, and is one of the parts of a kind.
    const first = gdrs.pieceMaterials[0]!;
    const raw = RAW_GDR_FILES.flatMap((file) => file.gdrs as Raw[]).find((gdr) => gdr['id'] === first.id)!;
    expect(['covers' in raw, first.covers, first.stopsShots]).toEqual([false, 'piece', true]);
    expect(materialWith({ covers: 'piece' })).not.toThrow();
    expect(materialWith({ covers: 'wall' })).toThrow();
    // `stops_shots` is `false` where the PieceMaterial covers `ground` or `roof`.
    for (const covers of ['ground', 'roof']) {
      expect(materialWith({ covers })).toThrow(
        new RegExp(`stops_shots must be false where it covers ${covers}`),
      );
      expect(gdrs.pieceMaterials.some((material) => material.covers === covers && material.stopsShots)).toBe(
        false,
      );
    }
    // A part names only a PieceMaterial that covers `piece`, and so does a variant.
    expect(edgeParts({ material: ground })).toThrow(/covers ground, not piece/);
    expect(edgeParts({ material: roof })).toThrow(/covers roof, not piece/);
    const variant = entries({ id: 'other', name: 'Other look', materials: entries({ [STONE]: ground }) });
    expect(edgeWith({ parts: [rawPart({})], variants: [variant] })).toThrow(/covers ground, not piece/);
    // What the ground and a roof show.
    for (const pattern of [
      'grass',
      'asphalt',
      'paving',
      'dirt',
      'gravel',
      'floorboards',
      'floor_tiles',
      'roof_tiles',
    ]) {
      expect(materialWith({ pattern })).not.toThrow();
    }
  });

  it('getPieceKinds, getPieceMaterials, and getPieceVoxels return the kinds of Piece of the Game build and their Voxels', async () => {
    const { engine } = await startEngine();
    const { combatSimulator } = engine.session;
    const kinds = ok(combatSimulator.getPieceKinds());
    expect(kinds).toEqual(gdrs.pieceKinds.map(pieceKindOf));
    expect(kinds.map((kind) => kind.id)).toEqual([...kinds.map((kind) => kind.id)].sort());
    // In their authored order.
    expect(ok(combatSimulator.getPieceMaterials())).toEqual(gdrs.pieceMaterials.map(pieceMaterialOf));
    for (const kind of kinds) {
      const voxels = ok(combatSimulator.getPieceVoxels(kind.id));
      expect(voxels).toEqual(pieceVoxelsOf(kind));
      // Each Voxel has its place in the frame of the kind and a PieceMaterial of its parts.
      expect(voxels.kind).toBe(kind.id);
      expect(voxels.columns.length).toBeGreaterThan(0);
      expect([...voxels.materials].sort()).toEqual(
        [...new Set(kind.parts.map((each) => each.material))].sort(),
      );
      for (const column of voxels.columns) {
        expect(column.column).toBe((column.w - voxels.fromW) * voxels.lengthL + (column.l - voxels.fromL));
        expect(column.runs.length).toBeGreaterThan(0);
      }
      // Asked again, they are formed no second time.
      expect(ok(combatSimulator.getPieceVoxels(kind.id))).toBe(voxels);
    }
    // A kind that the Game build has not, and what is no identifier.
    expect(combatSimulator.getPieceVoxels('no_such_kind').ok).toBe(false);
    expect(combatSimulator.getPieceVoxels(7 as unknown as string).ok).toBe(false);
    // They need no Current campaign.
    expect(ok(engine.session.getStatus()).hasCurrentCampaign).toBe(false);
  });

  it('the kinds of which the rules and their examples speak have the tops their Glossary gives them', () => {
    // TCOMBAT, Bodies: a Kneeling Combatant kneels up beside a Half-wall, and Sandbags hide half of a Kneeling body.
    const half = gdrs.pieceKinds.find((kind) => kind.id === 'half_wall');
    const sandbags = gdrs.pieceKinds.find((kind) => kind.id === 'sandbags');
    expect(half).toBeDefined();
    expect(sandbags).toBeDefined();
    expect(HALF_WALL_TOP).toBeGreaterThanOrEqual(12);
    expect(SANDBAGS_TOP).toBeLessThan(12);
  });
});
