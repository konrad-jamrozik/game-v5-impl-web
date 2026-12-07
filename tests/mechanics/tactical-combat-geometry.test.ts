/**
 * Tests of TCOMBAT: Facing, Step and Lean as far as the ground decides them, Path, Line of sight, Field of view,
 * Bodies, Line of fire, and what a shot hits as far as the ground decides it, i.e. what the ground of a Tactical
 * combat says, whoever stands on it.
 *
 * How long a Step lasts is a Retunable value, so the tests set the times as Fixture values, those of the worked
 * examples of the specification.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  BODY_HEIGHTS,
  KNEELS_UP_BELOW,
  KNEELS_UP_FROM,
  TILE_VOXELS,
  UPRIGHT,
  WEAPON_VOXELS,
  bodyOf,
  bodyShapeOf,
  bodyVoxels,
  directionStep,
  frontOf,
  holdsWeapon,
  weaponPoint,
  type Body,
  type Posture,
} from '../../src/engine/mechanics/combat-v2/bodies.ts';
import type { BrokenPiece } from '../../src/engine/mechanics/combat-v2/explosives.ts';
import {
  aimPointOf,
  chanceToReach,
  hitChanceOf,
  shotLine,
  sightOf,
  traceShot,
  type Seen,
  type ShotEnd,
  type ShotStop,
} from '../../src/engine/mechanics/combat-v2/fire.ts';
import {
  FACINGS,
  facingNearest,
  facingOfStep,
  inFieldOfView,
  inScopedFieldOfView,
  leanAllowed,
  lineOfSight,
  rotatedFacing,
  type Facing,
} from '../../src/engine/mechanics/combat-v2/geometry.ts';
import {
  bodyOn,
  chancesBetween,
  groundOf,
  hasSight,
  kneelsUpAt,
  leanOutAllowed,
  pathField,
  pathTo,
  seesInto,
  tileIndex,
  weaponOn,
} from '../../src/engine/mechanics/combat-v2/ground.ts';
import {
  DIRECTIONS,
  allTiles,
  builtInCombatMaps,
  edgeOf,
  layoutOf,
  type CombatMap,
  type Direction,
  type TilePosition,
} from '../../src/engine/mechanics/combat-v2/map.ts';
import {
  STEP_TYPES,
  groundStep,
  madeRaised,
  stepTypeTimes,
} from '../../src/engine/mechanics/combat-v2/movement.ts';
import type { PieceKind, PiecePart } from '../../src/engine/mechanics/combat-v2/pieces.ts';
import { placedOnEdge, topOfSide } from '../../src/engine/mechanics/combat-v2/voxels.ts';
import { gdrs } from '../helpers/game.ts';
import {
  GAME_PIECES,
  HALF_WALL_TOP,
  LINTEL_FROM,
  PIECES,
  RULES,
  SANDBAGS_TOP,
  WALL_TOP,
  at,
  boxPart,
  layout,
  open,
  piecesWith,
  withObject,
  withPiece,
} from '../helpers/tactical-combat.ts';

describe('TCOMBAT: Glossary, Facing', () => {
  it('has eight Facings, each 45° from the next', () => {
    expect(FACINGS).toHaveLength(8);
    expect(rotatedFacing('north', 1)).toBe('northEast');
    expect(rotatedFacing('north', -1)).toBe('northWest');
    expect(rotatedFacing('northWest', 2)).toBe('northEast');
  });

  it('gives a Step the Facing of the direction it goes, and none to what is no Step', () => {
    expect(facingOfStep(at(3, 3), at(3, 2))).toBe('north');
    expect(facingOfStep(at(3, 3), at(4, 4))).toBe('southEast');
    expect(facingOfStep(at(3, 3), at(2, 3))).toBe('west');
    expect(facingOfStep(at(3, 3), at(3, 3))).toBeNull();
    expect(facingOfStep(at(3, 3), at(5, 3))).toBeNull();
  });
});

describe('TCOMBAT: Step, as far as the ground decides it', () => {
  const map = open(6, 6);

  it('Time: a straight Step and a diagonal Step each have the time of their Step type', () => {
    for (const stepType of STEP_TYPES) {
      const times = stepTypeTimes(RULES, stepType);
      expect(groundStep(layout(map), at(2, 2), at(3, 2), RULES, stepType)).toEqual({
        time: times.stepTime,
        opens: null,
      });
      expect(groundStep(layout(map), at(2, 2), at(3, 3), RULES, stepType)).toEqual({
        time: times.diagonalStepTime,
        opens: null,
      });
      // What is no Step: the Tile itself, a Tile two away, and a Tile off the Combat map.
      expect(groundStep(layout(map), at(2, 2), at(2, 2), RULES, stepType)).toBeNull();
      expect(groundStep(layout(map), at(2, 2), at(4, 2), RULES, stepType)).toBeNull();
      expect(groundStep(layout(map), at(0, 0), at(-1, 0), RULES, stepType)).toBeNull();
    }
    // The three Step types are those of the Glossary, each with the times TacticalCombatParameters gives it.
    expect(STEP_TYPES).toEqual(['cautious', 'standard', 'sprint']);
    expect(stepTypeTimes(RULES, 'cautious')).toBe(RULES.cautiousStep);
    expect(stepTypeTimes(RULES, 'standard')).toBe(RULES.standardStep);
    expect(stepTypeTimes(RULES, 'sprint')).toBe(RULES.sprintStep);
    // The Fixture values tell the three apart.
    expect(RULES.cautiousStep.stepTime).toBeGreaterThan(RULES.standardStep.stepTime);
    expect(RULES.standardStep.stepTime).toBeGreaterThan(RULES.sprintStep.stepTime);
  });

  it('Step type: a Cautious step is made with the weapon raised, and any other with it lowered', () => {
    expect(STEP_TYPES.map((stepType) => madeRaised(stepType))).toEqual([true, false, false]);
  });

  it('Where a Step goes: to a Tile that holds no Tile object', () => {
    for (const stepType of STEP_TYPES) {
      expect(groundStep(layout(withObject(map, at(3, 2))), at(2, 2), at(3, 2), RULES, stepType)).toBeNull();
    }
  });

  it('Straight Step: across an Edge that holds no Edge piece or one whose Movement is Open', () => {
    for (const stepType of STEP_TYPES) {
      for (const piece of ['wall', 'wall_with_window', 'half_wall'] as const) {
        expect(
          groundStep(layout(withPiece(map, at(2, 2), 'east', piece)), at(2, 2), at(3, 2), RULES, stepType),
        ).toBeNull();
      }
      const doorway = withPiece(map, at(2, 2), 'east', 'doorway');
      expect(groundStep(layout(doorway), at(2, 2), at(3, 2), RULES, stepType)).toEqual({
        time: stepTypeTimes(RULES, stepType).stepTime,
        opens: null,
      });
    }
  });

  it('Doors: a straight Step across a Door opens it, and lasts door_opening_time longer', () => {
    const door = withPiece(map, at(2, 2), 'east', 'door');
    const edge = edgeOf(at(2, 2), 'east');
    for (const stepType of STEP_TYPES) {
      const time = stepTypeTimes(RULES, stepType).stepTime + RULES.doorOpeningTime;
      expect(groundStep(layout(door), at(2, 2), at(3, 2), RULES, stepType)).toEqual({ time, opens: edge });
      expect(groundStep(layout(door), at(3, 2), at(2, 2), RULES, stepType)).toEqual({ time, opens: edge });
    }
  });

  it('Diagonal Step: no Edge piece at the corner, and no Tile object on the two other Tiles there', () => {
    for (const stepType of STEP_TYPES) {
      // Each of the four Edges that meet at the corner between (2,2) and (3,3) forbids it, whatever the Edge piece.
      for (const [tile, side] of [
        [at(2, 2), 'east'],
        [at(2, 2), 'south'],
        [at(3, 3), 'north'],
        [at(3, 3), 'west'],
      ] as const) {
        expect(
          groundStep(layout(withPiece(map, tile, side, 'doorway')), at(2, 2), at(3, 3), RULES, stepType),
        ).toBeNull();
      }
      for (const other of [at(3, 2), at(2, 3)]) {
        expect(groundStep(layout(withObject(map, other)), at(2, 2), at(3, 3), RULES, stepType)).toBeNull();
      }
    }
  });
});

describe('TCOMBAT: Path', () => {
  it('has the time of its Steps: the worked example of 3 straight Steps and 2 diagonal Steps', () => {
    // From (0,0) to (5,2): the least time is that of 2 diagonal Steps and 3 straight Steps, 23.4 Time Units.
    const ground = groundOf(open(8, 8), [], RULES, [], PIECES);
    const field = pathField(ground, 'standard', tileIndex(ground, at(0, 0)), null);
    const target = tileIndex(ground, at(5, 2));
    expect(field.time[target]).toBe(
      3 * RULES.standardStep.stepTime + 2 * RULES.standardStep.diagonalStepTime,
    );
    expect(pathTo(field, target)).toHaveLength(5);
  });

  it('is of one Step type, by whose times it is the least and has its time', () => {
    const ground = groundOf(open(8, 8), [], RULES, [], PIECES);
    const target = tileIndex(ground, at(5, 2));
    for (const stepType of STEP_TYPES) {
      const times = stepTypeTimes(RULES, stepType);
      const field = pathField(ground, stepType, tileIndex(ground, at(0, 0)), null);
      // 5 Tiles east and 2 south: 2 diagonal Steps and 3 straight Steps, as a diagonal Step lasts less than two
      // straight ones.
      expect(times.diagonalStepTime).toBeLessThan(2 * times.stepTime);
      expect(field.time[target], stepType).toBe(3 * times.stepTime + 2 * times.diagonalStepTime);
      expect(pathTo(field, target), stepType).toHaveLength(5);
    }
  });

  it('goes around a Wall by the least time, through a Door when that is sooner, and enters no closed Tile', () => {
    // A line of Walls across the Combat map between the columns 2 and 3, with a Door in row 0.
    let map = open(6, 3);
    for (let y = 1; y < 3; y += 1) {
      map = withPiece(map, at(2, y), 'east', 'wall');
    }
    map = withPiece(map, at(2, 0), 'east', 'door');
    const ground = groundOf(map, [], RULES, [], PIECES);
    const start = tileIndex(ground, at(2, 0));
    const beyond = tileIndex(ground, at(3, 0));
    const opened = groundOf(map, [edgeOf(at(2, 0), 'east')], RULES, [], PIECES);
    for (const stepType of STEP_TYPES) {
      const { stepTime } = stepTypeTimes(RULES, stepType);
      expect(pathField(ground, stepType, start, null).time[beyond]).toBe(stepTime + RULES.doorOpeningTime);
      // With the Door an Open Door, the Step lasts no longer than any other.
      expect(pathField(opened, stepType, start, null).time[beyond]).toBe(stepTime);
      // A Path enters no Tile that is closed to it, so none leads past a closed Tile in the only passage.
      const closed = new Uint8Array(ground.size);
      closed[beyond] = 1;
      expect(pathTo(pathField(ground, stepType, start, closed), tileIndex(ground, at(4, 0)))).toEqual([]);
      // No Path is later than its limit.
      expect(pathTo(pathField(ground, stepType, start, null, stepTime), beyond)).toEqual([]);
    }
  });
});

describe('TCOMBAT: Line of sight', () => {
  const sees = (map: CombatMap, a: TilePosition, b: TilePosition): boolean => {
    const there = lineOfSight(layout(map), a, b);
    // One answer for both.
    expect(lineOfSight(layout(map), b, a)).toBe(there);
    return there;
  };

  it('holds over open ground, and for a Tile and itself', () => {
    const map = open(9, 9);
    expect(sees(map, at(0, 0), at(8, 8))).toBe(true);
    expect(sees(map, at(0, 4), at(8, 4))).toBe(true);
    expect(sees(map, at(1, 0), at(6, 8))).toBe(true);
    expect(sees(map, at(3, 3), at(3, 3))).toBe(true);
  });

  it('Edges: the line is blocked where it crosses an Edge whose Edge piece has Sight Blocked', () => {
    const between = (piece: string): boolean =>
      sees(withPiece(open(6, 3), at(2, 1), 'east', piece), at(0, 1), at(5, 1));
    expect(between('wall')).toBe(false);
    expect(between('door')).toBe(false);
    expect(between('wall_with_window')).toBe(true);
    expect(between('doorway')).toBe(true);
    expect(between('half_wall')).toBe(true);
  });

  it('Edges: only the Edges the line crosses count', () => {
    // From the Tile in column 0 of row 0 to the one in column 4 of row 2, the line leaves row 0 in column 1 and
    // enters row 2 in column 3; in column 2 it crosses the middle row from side to side.
    const line = (tile: TilePosition, side: Direction) =>
      sees(withPiece(open(5, 3), tile, side, 'wall'), at(0, 0), at(4, 2));
    expect(line(at(1, 0), 'south')).toBe(false);
    expect(line(at(2, 1), 'west')).toBe(false);
    expect(line(at(2, 1), 'east')).toBe(false);
    expect(line(at(3, 2), 'north')).toBe(false);
    // Edges beside the line.
    expect(line(at(2, 1), 'north')).toBe(true);
    expect(line(at(2, 1), 'south')).toBe(true);
    expect(line(at(0, 0), 'south')).toBe(true);
    expect(line(at(4, 2), 'north')).toBe(true);
  });

  it('Corners: the line is blocked at a corner only when both ways around it are blocked', () => {
    // From the Tile in column 0 of row 0 to the one in column 1 of row 1, through the corner the four Tiles share.
    const a = at(0, 0);
    const b = at(1, 1);
    const walls = (...edges: (readonly [TilePosition, Direction])[]) =>
      sees(
        edges.reduce((map, [tile, side]) => withPiece(map, tile, side, 'wall'), open(2, 2)),
        a,
        b,
      );
    expect(walls()).toBe(true);
    // One Wall that ends at the corner leaves the other way free.
    expect(walls([a, 'east'])).toBe(true);
    expect(walls([a, 'south'])).toBe(true);
    // The outer corner of a building on the Tile in column 1 of row 0: its west Wall and its south Wall meet there,
    // both on one way, and the other way stays free.
    expect(walls([at(1, 0), 'west'], [at(1, 0), 'south'])).toBe(true);
    expect(walls([at(0, 1), 'north'], [at(0, 1), 'east'])).toBe(true);
    // A Wall that runs on straight through the corner, from north to south and from west to east.
    expect(walls([a, 'east'], [b, 'west'])).toBe(false);
    expect(walls([a, 'south'], [b, 'north'])).toBe(false);
    // The corner of a room around either of the two Tiles the line joins.
    expect(walls([a, 'east'], [a, 'south'])).toBe(false);
    expect(walls([b, 'north'], [b, 'west'])).toBe(false);
  });

  it('Corners: the rule holds on a longer line and for the other diagonal', () => {
    // From column 0 of row 3 to column 3 of row 0, the line passes two corners.
    const map = withPiece(withPiece(open(4, 4), at(1, 1), 'south', 'wall'), at(1, 2), 'east', 'wall');
    // The two Walls are the south side and the east side around the corner the line passes second.
    expect(sees(open(4, 4), at(0, 3), at(3, 0))).toBe(true);
    expect(sees(map, at(0, 3), at(3, 0))).toBe(false);
    expect(sees(withPiece(open(4, 4), at(1, 1), 'south', 'wall'), at(0, 3), at(3, 0))).toBe(true);
  });

  it('Sandbags, whose Sight is Open, block no line that passes over them', () => {
    const map = withObject(open(5, 1), at(2, 0));
    expect(sees(map, at(0, 0), at(4, 0))).toBe(true);
  });

  it('is mutual between the Tiles of every Combat map of the Game build', () => {
    for (const map of builtInCombatMaps(gdrs, GAME_PIECES)) {
      const stands = layoutOf(map, GAME_PIECES);
      // Every third Tile of every third row, so that the pairs stay few.
      const tiles = allTiles(map).filter((tile) => tile.x % 3 === 0 && tile.y % 3 === 0);
      let seen = 0;
      for (const a of tiles) {
        for (const b of tiles) {
          const there = lineOfSight(stands, a, b);
          seen += there ? 1 : 0;
          if (there !== lineOfSight(stands, b, a)) {
            throw new Error(`Line of sight differs between ${a.x},${a.y} and ${b.x},${b.y} of ${map.id}`);
          }
        }
      }
      // A Combat map on which every Tile sees every other, or none does, would check nothing.
      expect(seen).toBeGreaterThan(tiles.length);
      expect(seen).toBeLessThan(tiles.length * tiles.length);
    }
  });
});

/** A part of a kind of Edge piece that a test makes: a box along its whole Edge, from one height up to another. */
const along = (from: number, to: number, material = 'test_stone'): PiecePart =>
  boxPart([-1, from, -1], [TILE_VOXELS + 1, to, 1], material);

/** A kind of Edge piece that a test makes, which blocks Movement and no Line of sight. */
const edgeKindOf = (id: string, parts: readonly PiecePart[]): PieceKind => ({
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

/** A kind of Tile object that a test makes, on a number of Tiles from west to east and from north to south. */
const objectKindOf = (
  id: string,
  size: readonly [number, number],
  parts: readonly PiecePart[],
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
});

describe('TCOMBAT: Pieces, the top of a Piece', () => {
  it('is the height of its highest standing Voxel that stops a shot, and 0 where it has none', () => {
    expect(PIECES.form('wall').top).toBe(WALL_TOP);
    expect(PIECES.form('half_wall').top).toBe(HALF_WALL_TOP);
    expect(PIECES.form('sandbags').top).toBe(SANDBAGS_TOP);
    // The lintel of a Doorway and of a Wall with window is their highest Voxel.
    expect(PIECES.form('doorway').top).toBe(WALL_TOP);
    expect(PIECES.form('wall_with_window').top).toBe(WALL_TOP);
    const sill = 11;
    const pieces = piecesWith([
      // A Voxel that stops no shot does not count: a pane over a sill, and a Piece of panes alone.
      edgeKindOf('glazed', [along(0, sill), along(sill, sill + 9, 'test_pane')]),
      edgeKindOf('pane', [along(0, 20, 'test_pane')]),
      // A low wall with a post at the north or west end of its Edge.
      edgeKindOf('posted', [
        along(0, SANDBAGS_TOP),
        boxPart([-1, 0, -1], [2, HALF_WALL_TOP, 1], 'test_stone'),
      ]),
    ]);
    expect(pieces.form('glazed').top).toBe(sill);
    expect(pieces.form('pane').top).toBe(0);
    expect(pieces.form('posted').top).toBe(HALF_WALL_TOP);
    // Standing: a Piece of which the highest Voxel columns are broken has the top of those that stand.
    const edge = edgeOf(at(2, 2), 'north');
    const map = withPiece(open(5, 5), at(2, 2), 'north', 'posted');
    const top = (broken: readonly BrokenPiece[]): number | undefined =>
      placedOnEdge(groundOf(map, [], RULES, broken, pieces).fire, edge)?.top;
    expect(top([])).toBe(HALF_WALL_TOP);
    // The post fills the first three places along the Edge, in both rows of Voxels across it.
    const post = pieces
      .form('posted')
      .voxels.columns.filter(({ l }) => l < 2)
      .map(({ column }) => column);
    expect(post).toHaveLength(6);
    expect(top([{ edge, columns: post }])).toBe(SANDBAGS_TOP);
  });

  it('a side of a Tile has the greater of the top of the Edge piece on its Edge and of the Tile object beyond it', () => {
    const tile = at(2, 2);
    const side = (map: CombatMap, of: TilePosition = tile, dx = 0, dy = -1): number =>
      topOfSide(groundOf(map, [], RULES, [], PIECES).fire, of.x, of.y, dx, dy);
    expect(side(open(5, 5))).toBe(0);
    expect(side(withPiece(open(5, 5), tile, 'north', 'wall'))).toBe(WALL_TOP);
    expect(side(withPiece(open(5, 5), tile, 'north', 'half_wall'))).toBe(HALF_WALL_TOP);
    // Sandbags are beside the four Tiles that share an Edge with their Tile.
    const sandbags = withObject(open(5, 5), at(2, 1));
    expect(side(sandbags)).toBe(SANDBAGS_TOP);
    expect(side(sandbags, tile, 1, 0)).toBe(0);
    expect(side(sandbags, at(1, 1), 1, 0)).toBe(SANDBAGS_TOP);
    expect(side(sandbags, at(1, 0), 1, 0)).toBe(0);
    // Both on one side: the greater.
    expect(side(withPiece(sandbags, tile, 'north', 'wall'))).toBe(WALL_TOP);
    expect(side(withPiece(sandbags, tile, 'north', 'half_wall'))).toBe(HALF_WALL_TOP);
    // The rim of the Combat map has none.
    expect(side(open(5, 5), at(0, 0))).toBe(0);
  });
});

describe('TCOMBAT: Kneeling and Lean, as far as the ground decides it', () => {
  it('Lean out: across an Edge with no Edge piece or one whose Movement and Sight are both Open, toward a Tile that holds no Tile object', () => {
    const tile = at(2, 2);
    expect(leanAllowed(layout(open(5, 5)), tile, 'north')).toBe(true);
    expect(leanAllowed(layout(withPiece(open(5, 5), tile, 'north', 'doorway')), tile, 'north')).toBe(true);
    // A Door lets a Combatant pass and blocks a Line of sight; a Half-wall and a Wall with window do the reverse.
    for (const piece of ['wall', 'wall_with_window', 'door', 'half_wall'] as const) {
      expect(leanAllowed(layout(withPiece(open(5, 5), tile, 'north', piece)), tile, 'north')).toBe(false);
      // Each other side of the Tile stays open.
      expect(leanAllowed(layout(withPiece(open(5, 5), tile, 'north', piece)), tile, 'east')).toBe(true);
    }
    expect(leanAllowed(layout(withObject(open(5, 5), at(2, 1))), tile, 'north')).toBe(false);
    // No Lean goes past the rim of the Combat map.
    expect(leanAllowed(layout(open(5, 5)), at(0, 0), 'north')).toBe(false);
    expect(leanAllowed(layout(open(5, 5)), at(0, 0), 'west')).toBe(false);
    expect(leanAllowed(layout(open(5, 5)), at(0, 0), 'east')).toBe(true);
  });

  it('Lean out: a Tile object fills every Tile of its rectangle, so no Lean goes toward any of them', () => {
    const pieces = piecesWith([
      objectKindOf(
        'long_crate',
        [3, 1],
        [boxPart([0, 0, 0], [3 * TILE_VOXELS, 10, TILE_VOXELS], 'test_stone')],
      ),
    ]);
    const lying = layoutOf(withObject(open(5, 5), at(1, 1), 'long_crate', 0, pieces), pieces);
    expect([0, 1, 2, 3, 4].map((x) => leanAllowed(lying, at(x, 2), 'north'))).toEqual([
      true,
      false,
      false,
      false,
      true,
    ]);
    // Turned by a quarter turn, it fills three Tiles of one column.
    const turned = layoutOf(withObject(open(5, 5), at(1, 1), 'long_crate', 1, pieces), pieces);
    expect([0, 1, 2, 3, 4].map((y) => leanAllowed(turned, at(0, y), 'east'))).toEqual([
      true,
      false,
      false,
      false,
      true,
    ]);
    expect(leanAllowed(turned, at(2, 2), 'north')).toBe(true);
  });

  it('Doors: an Open Door is a Doorway, so a Lean out crosses it', () => {
    const map = withPiece(open(4, 1), at(1, 0), 'east', 'door');
    const closed = groundOf(map, [], RULES, [], PIECES);
    const opened = groundOf(map, [edgeOf(at(1, 0), 'east')], RULES, [], PIECES);
    expect(leanOutAllowed(closed, tileIndex(closed, at(1, 0)), 'east')).toBe(false);
    expect(leanOutAllowed(opened, tileIndex(opened, at(1, 0)), 'east')).toBe(true);
    expect(leanOutAllowed(opened, tileIndex(opened, at(2, 0)), 'west')).toBe(true);
  });
});

describe('TCOMBAT: Field of view', () => {
  const tile = at(10, 10);
  const off = (east: number, south: number): TilePosition => at(tile.x + east, tile.y + south);

  it('holds its own Tile and every Tile at most 60° from the Facing: the worked example', () => {
    expect(inFieldOfView(tile, 'north', tile)).toBe(true);
    expect(inFieldOfView(tile, 'north', off(0, -5))).toBe(true);
    // 2 rows to the north and 3 columns to the east lies 56.3° from north.
    expect(inFieldOfView(tile, 'north', off(3, -2))).toBe(true);
    expect(inFieldOfView(tile, 'north', off(-3, -2))).toBe(true);
    // 1 row to the north and 2 columns to the east lies 63.4° from it.
    expect(inFieldOfView(tile, 'north', off(2, -1))).toBe(false);
    expect(inFieldOfView(tile, 'north', off(-2, -1))).toBe(false);
    // Beside it and behind it.
    expect(inFieldOfView(tile, 'north', off(4, 0))).toBe(false);
    expect(inFieldOfView(tile, 'north', off(0, 3))).toBe(false);
  });

  it('is 120° wide around a diagonal Facing too', () => {
    // East and north each lie 45° from north-east.
    expect(inFieldOfView(tile, 'northEast', off(3, 0))).toBe(true);
    expect(inFieldOfView(tile, 'northEast', off(0, -3))).toBe(true);
    expect(inFieldOfView(tile, 'northEast', off(4, -4))).toBe(true);
    // South-east and north-west lie 90° from it.
    expect(inFieldOfView(tile, 'northEast', off(3, 3))).toBe(false);
    expect(inFieldOfView(tile, 'northEast', off(-3, -3))).toBe(false);
    // 1 column to the east and 4 rows to the south lies 121° from it; 4 to the east and 1 to the south lies 59°.
    expect(inFieldOfView(tile, 'northEast', off(4, 1))).toBe(true);
    expect(inFieldOfView(tile, 'northEast', off(1, 4))).toBe(false);
  });

  it('turns with the Facing: each Facing holds the Tile it points at and not the one behind', () => {
    for (const facing of FACINGS) {
      const ahead = { north: off(0, -2), east: off(2, 0), south: off(0, 2), west: off(-2, 0) };
      const toward: Record<Facing, TilePosition> = {
        ...ahead,
        northEast: off(2, -2),
        southEast: off(2, 2),
        southWest: off(-2, 2),
        northWest: off(-2, -2),
      };
      expect(inFieldOfView(tile, facing, toward[facing])).toBe(true);
      expect(inFieldOfView(tile, rotatedFacing(facing, 4), toward[facing])).toBe(false);
    }
  });

  it('during the Aim of a Scoped shot holds its own Tile and only the Tiles at most scoped_field_of_view from the direction to the target', () => {
    const target = off(10, 0);
    // With a scoped_field_of_view of 15: 2 rows off at 10 columns lies 11.3° away, and 3 rows off 16.7°.
    expect(inScopedFieldOfView(tile, target, tile, 15)).toBe(true);
    expect(inScopedFieldOfView(tile, target, target, 15)).toBe(true);
    expect(inScopedFieldOfView(tile, target, off(10, 2), 15)).toBe(true);
    expect(inScopedFieldOfView(tile, target, off(10, -2), 15)).toBe(true);
    expect(inScopedFieldOfView(tile, target, off(10, 3), 15)).toBe(false);
    expect(inScopedFieldOfView(tile, target, off(10, -3), 15)).toBe(false);
    // Nearer than the target and beyond it, along the line.
    expect(inScopedFieldOfView(tile, target, off(3, 0), 15)).toBe(true);
    expect(inScopedFieldOfView(tile, target, off(15, 0), 15)).toBe(true);
    // Beside the shooter and behind it.
    expect(inScopedFieldOfView(tile, target, off(0, 1), 15)).toBe(false);
    expect(inScopedFieldOfView(tile, target, off(-5, 0), 15)).toBe(false);
    // The target lies in it wherever it stands, e.g. on a line that is no row, column, or diagonal.
    for (const there of [off(7, 3), off(-2, 9), off(-6, -1), off(1, -8)]) {
      expect(inScopedFieldOfView(tile, there, there, 15)).toBe(true);
      expect(inScopedFieldOfView(tile, there, there, 0.01)).toBe(true);
    }
    // At 60° it holds what the Field of view of a Combatant that faces the target holds.
    expect(inScopedFieldOfView(tile, off(0, -5), off(3, -2), 60)).toBe(true);
    expect(inScopedFieldOfView(tile, off(0, -5), off(2, -1), 60)).toBe(false);
  });
});

describe('TCOMBAT: Bodies', () => {
  const tile = at(4, 2);
  const kneeling: Posture = { kneeling: true, lean: null };
  /** The middle of the Tile, in Voxels. */
  const middle = { x: tile.x * TILE_VOXELS + TILE_VOXELS / 2, y: tile.y * TILE_VOXELS + TILE_VOXELS / 2 };
  /** Standing, Kneeling, and kneeling up: how a body is held, and whether it kneels up. */
  const HELD: readonly (readonly [boolean, boolean])[] = [
    [false, false],
    [true, false],
    [true, true],
  ];

  it('Height: a standing body is 27 Voxels high, a Kneeling one 17, and one that kneels up 20, whatever its Facing', () => {
    expect(TILE_VOXELS).toBe(15);
    expect(BODY_HEIGHTS).toEqual({ standing: 27, kneeling: 17, kneelingUp: 20 });
    for (const facing of FACINGS) {
      expect(bodyOf(tile, UPRIGHT, facing, false).shape.top).toBe(BODY_HEIGHTS.standing);
      expect(bodyOf(tile, kneeling, facing, false).shape.top).toBe(BODY_HEIGHTS.kneeling);
      expect(bodyOf(tile, kneeling, facing, true).shape.top).toBe(BODY_HEIGHTS.kneelingUp);
      // Only a Kneeling body kneels up.
      expect(bodyOf(tile, UPRIGHT, facing, true)).toEqual(bodyOf(tile, UPRIGHT, facing, false));
    }
  });

  it('Body: the Voxels of a person on the middle of its Tile, which stand over that Tile while it has no Lean', () => {
    for (const facing of FACINGS) {
      for (const [kneels, kneelsUp] of HELD) {
        const body = bodyOf(tile, { kneeling: kneels, lean: null }, facing, kneelsUp);
        expect([body.midX, body.midY]).toEqual([middle.x, middle.y]);
        const voxels = bodyVoxels(body);
        expect(voxels).toHaveLength(3 * body.shape.voxels);
        let outside = 0;
        let overMiddle = 0;
        let highest = 0;
        for (let voxel = 0; voxel < voxels.length; voxel += 3) {
          const x = voxels[voxel]! - tile.x * TILE_VOXELS;
          const y = voxels[voxel + 1]! - tile.y * TILE_VOXELS;
          outside += x < 0 || y < 0 || x > TILE_VOXELS || y > TILE_VOXELS ? 1 : 0;
          overMiddle += Math.abs(x - TILE_VOXELS / 2) <= 1 && Math.abs(y - TILE_VOXELS / 2) <= 1 ? 1 : 0;
          highest = Math.max(highest, voxels[voxel + 2]!);
        }
        expect(outside).toBe(0);
        expect(overMiddle).toBeGreaterThan(0);
        // A height is counted from the ground: the middle of its highest Voxel lies half a Voxel below its top.
        expect(highest).toBe(body.shape.top - 0.5);
      }
    }
  });

  it('Body: a shot passes between its legs and past its head', () => {
    const body = bodyOf(tile, UPRIGHT, 'north', false);
    const ground = groundOf(open(8, 5), [], RULES, [], PIECES).fire;
    /** What a level line toward the north meets that starts south of the body, `aside` Voxels east of its middle. */
    const northward = (aside: number, z: number): string =>
      traceShot(ground, { x: middle.x + aside, y: middle.y + TILE_VOXELS, z }, { dx: 0, dy: -1, dz: 0 }, [
        body,
      ]).stop.kind;
    // At the height of its shins a line through its middle passes, and one on either side of it meets a leg.
    const legs = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5].filter((aside) => northward(aside, 2.5) === 'body');
    expect(northward(0, 2.5)).toBe('rim');
    expect(legs.some((aside) => aside < 0)).toBe(true);
    expect(legs.some((aside) => aside > 0)).toBe(true);
    // At the height of its chest the line through its middle meets it.
    expect(northward(0, 17.5)).toBe('body');
    // Its head is narrower than its shoulders: a line that the shoulders stop passes beside the head.
    const widthAt = (z: number): number =>
      [-7, -6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7].filter((aside) => northward(aside, z) === 'body')
        .length;
    expect(widthAt(BODY_HEIGHTS.standing - 2.5)).toBeGreaterThan(0);
    expect(widthAt(BODY_HEIGHTS.standing - 2.5)).toBeLessThan(widthAt(19.5));
    // Over its head nothing stops a line.
    expect(widthAt(BODY_HEIGHTS.standing + 0.5)).toBe(0);
  });

  it('Kneeling up: a Kneeling Combatant kneels up while the top of some Piece beside its Tile is at least 12 Voxels and less than 15', () => {
    expect([KNEELS_UP_FROM, KNEELS_UP_BELOW]).toEqual([12, 15]);
    const tops = [11, 12, 13, 14, 15];
    const block = (top: number): PiecePart =>
      boxPart([0, 0, 0], [TILE_VOXELS, top, TILE_VOXELS], 'test_stone');
    const pieces = piecesWith([
      ...tops.map((top) => edgeKindOf(`low_${top}`, [along(0, top)])),
      ...tops.map((top) => objectKindOf(`block_${top}`, [1, 1], [block(top)])),
      // A sill of 11 Voxels with a pane over it, which stops no shot and so adds nothing to its top.
      edgeKindOf('glazed', [along(0, 11), along(11, 14, 'test_pane')]),
      // A low wall with a post at the north or west end of its Edge.
      edgeKindOf('posted', [
        along(0, SANDBAGS_TOP),
        boxPart([-1, 0, -1], [2, HALF_WALL_TOP, 1], 'test_stone'),
      ]),
    ]);
    const kneelsUp = (
      map: CombatMap,
      on: TilePosition = tile,
      broken: readonly BrokenPiece[] = [],
    ): boolean => kneelsUpAt(groundOf(map, [], RULES, broken, pieces), on);
    for (const top of tops) {
      const expected = top >= 12 && top < 15;
      // An Edge piece is beside the two Tiles of its Edge.
      const edged = withPiece(open(8, 5), tile, 'north', `low_${top}`);
      expect(kneelsUp(edged)).toBe(expected);
      expect(kneelsUp(edged, at(4, 1))).toBe(expected);
      expect(kneelsUp(edged, at(5, 2))).toBe(false);
      // A Tile object is beside each Tile that shares an Edge with a Tile it fills.
      const blocked = withObject(open(8, 5), at(5, 2), `block_${top}`, 0, pieces);
      expect(kneelsUp(blocked)).toBe(expected);
      expect(kneelsUp(blocked, at(5, 1))).toBe(expected);
      expect(kneelsUp(blocked, at(4, 1))).toBe(false);
      // The body and the Weapon voxel of a Kneeling Combatant follow, and those of a standing one do not.
      const ground = groundOf(edged, [], RULES, [], pieces);
      const stance = expected ? 'kneelingUp' : 'kneeling';
      expect(bodyOn(ground, tile, kneeling, 'north').shape.top).toBe(BODY_HEIGHTS[stance]);
      expect(weaponOn(ground, tile, kneeling, 'north').z).toBe(WEAPON_VOXELS[stance] - 0.5);
      expect(bodyOn(ground, tile, UPRIGHT, 'north').shape.top).toBe(BODY_HEIGHTS.standing);
      expect(weaponOn(ground, tile, UPRIGHT, 'north').z).toBe(WEAPON_VOXELS.standing - 0.5);
    }
    expect(kneelsUp(open(8, 5))).toBe(false);
    // Some Piece: one of the tops beside the Tile is enough.
    expect(kneelsUp(withPiece(withPiece(open(8, 5), tile, 'north', 'wall'), tile, 'east', 'low_13'))).toBe(
      true,
    );
    // The Fixture kinds: beside a Half-wall, and not beside Sandbags, which are lower, or a Wall, which is higher.
    expect(kneelsUp(withPiece(open(8, 5), tile, 'north', 'half_wall'))).toBe(true);
    expect(kneelsUp(withObject(open(8, 5), at(5, 2)))).toBe(false);
    expect(kneelsUp(withPiece(open(8, 5), tile, 'north', 'wall'))).toBe(false);
    // The top of a Wall with window is that of its lintel.
    expect(kneelsUp(withPiece(open(8, 5), tile, 'west', 'wall_with_window'))).toBe(false);
    // A Voxel that stops no shot counts for no top.
    expect(kneelsUp(withPiece(open(8, 5), tile, 'north', 'glazed'))).toBe(false);
    // The top is that of the Voxel columns that stand: with its post broken, the low wall is too low.
    const posted = withPiece(open(8, 5), tile, 'north', 'posted');
    const post = pieces
      .form('posted')
      .voxels.columns.filter(({ l }) => l < 2)
      .map(({ column }) => column);
    expect(kneelsUp(posted)).toBe(true);
    expect(kneelsUp(posted, tile, [{ edge: edgeOf(tile, 'north'), columns: post }])).toBe(false);
  });

  it('Weapon voxel: over the middle of its Tile, the 22nd Voxel from the ground standing, the 12th Kneeling, and the 15th kneeling up', () => {
    expect(WEAPON_VOXELS).toEqual({ standing: 22, kneeling: 12, kneelingUp: 15 });
    for (const facing of FACINGS) {
      // The 22nd Voxel from the ground fills the heights from 21 to 22, so its middle lies at 21.5.
      expect(weaponPoint(tile, UPRIGHT, facing, false)).toEqual({ ...middle, z: 21.5 });
      expect(weaponPoint(tile, kneeling, facing, false)).toEqual({ ...middle, z: 11.5 });
      expect(weaponPoint(tile, kneeling, facing, true)).toEqual({ ...middle, z: 14.5 });
    }
  });

  it('Lean: the Weapon voxel stands 10 Voxels toward the Lean, i.e. over the next Tile, and 4 Voxels toward the front', () => {
    // The worked example: leaning east and facing north-east, the Weapon voxel stands over the Tile to the east, in
    // the third column of its Voxels from the west, 4 Voxels north of the middle row.
    const weapon = weaponPoint(tile, { kneeling: false, lean: 'east' }, 'northEast', false);
    expect(weapon).toEqual({ x: middle.x + 10, y: middle.y - 4, z: 21.5 });
    expect(Math.floor(weapon.x / TILE_VOXELS)).toBe(tile.x + 1);
    expect(Math.floor(weapon.x) - (tile.x + 1) * TILE_VOXELS).toBe(2);
    expect(Math.floor(middle.y) - Math.floor(weapon.y)).toBe(4);
    // The front: of the two directions square to the Lean, the one nearer to the Facing.
    expect(frontOf('east', 'northEast')).toBe('north');
    expect(frontOf('east', 'north')).toBe('north');
    expect(frontOf('east', 'southWest')).toBe('south');
    expect(frontOf('north', 'east')).toBe('east');
    expect(frontOf('south', 'northWest')).toBe('west');
    // Neither when the Facing lies along the Lean or against it.
    expect(frontOf('east', 'east')).toBeNull();
    expect(frontOf('east', 'west')).toBeNull();
    expect(frontOf('north', 'south')).toBeNull();
    expect(weaponPoint(tile, { kneeling: false, lean: 'east' }, 'east', false)).toEqual({
      x: middle.x + 10,
      y: middle.y,
      z: 21.5,
    });
    expect(weaponPoint(tile, { kneeling: true, lean: 'south' }, 'southWest', false)).toEqual({
      x: middle.x - 4,
      y: middle.y + 10,
      z: 11.5,
    });
    expect(weaponPoint(tile, { kneeling: true, lean: 'north' }, 'west', true)).toEqual({
      x: middle.x - 4,
      y: middle.y - 10,
      z: 14.5,
    });
  });

  it('Lean: a body with a Lean bends out across the Edge of its Lean', () => {
    for (const lean of DIRECTIONS) {
      const toward = directionStep(lean);
      for (const facing of FACINGS) {
        for (const [kneels, kneelsUp] of HELD) {
          const voxels = bodyVoxels(bodyOf(tile, { kneeling: kneels, lean }, facing, kneelsUp));
          let beyond = 0;
          let own = 0;
          for (let voxel = 0; voxel < voxels.length; voxel += 3) {
            const x = Math.floor(voxels[voxel]! / TILE_VOXELS) - tile.x;
            const y = Math.floor(voxels[voxel + 1]! / TILE_VOXELS) - tile.y;
            beyond += x === toward.x && y === toward.y ? 1 : 0;
            own += x === 0 && y === 0 ? 1 : 0;
          }
          // Some of it stands over the Tile toward which it leans, and some over its own.
          expect(beyond).toBeGreaterThan(0);
          expect(own).toBeGreaterThan(0);
        }
      }
    }
  });
});

/**
 * What a Combatant on `from` sees of the body of one on `to`, each holding its body as said. The shooter faces the
 * target, and the target the shooter, unless another Facing is given for it.
 */
function seenOn(
  map: CombatMap,
  from: TilePosition,
  to: TilePosition,
  values: { shooter?: Posture; target?: Posture; facing?: Facing; others?: readonly Body[] } = {},
): Seen {
  const ground = groundOf(map, [], RULES, [], PIECES);
  return sightOf(
    ground.fire,
    weaponOn(ground, from, values.shooter ?? UPRIGHT, facingNearest(to.x - from.x, to.y - from.y)),
    bodyOn(
      ground,
      to,
      values.target ?? UPRIGHT,
      values.facing ?? facingNearest(from.x - to.x, from.y - to.y),
    ),
    values.others ?? [],
  );
}

/** The height at which the lowest line that reaches a body in a slice of what a shooter sees passes a distance ahead. */
function lowestSeenAt(seen: Seen, slice: number, ahead: number): number | null {
  const mask = seen.masks[slice]!;
  if (mask === 0) {
    return null;
  }
  const lowest = 31 - Math.clz32(mask & -mask);
  return seen.weapon.z + (seen.low + (lowest + 0.5) * seen.rise) * ahead;
}

describe('TCOMBAT: Line of fire', () => {
  const kneeling: Posture = { kneeling: true, lean: null };
  const row = open(13, 1);

  it('holds in the open, where a shooter sees the whole of the body', () => {
    const seen = seenOn(row, at(0, 0), at(10, 0));
    expect(seen.visible).toBe(true);
    expect(seen.share).toBeCloseTo(1, 6);
    expect(seenOn(row, at(0, 0), at(10, 0), { shooter: kneeling, target: kneeling }).share).toBeCloseTo(1, 6);
  });

  it('Pieces: a Piece stops a line where a standing Voxel of it that stops a shot stands, and nowhere else', () => {
    const behind = (piece: string): Seen =>
      seenOn(withPiece(row, at(5, 0), 'east', piece), at(0, 0), at(10, 0));
    expect(behind('wall').visible).toBe(false);
    expect(behind('wall').share).toBe(0);
    expect(behind('door').visible).toBe(false);
    // Between the posts of a Doorway and under its lintel the whole body shows.
    expect(behind('doorway').share).toBeCloseTo(1, 6);
    // A Half-wall hides the legs, and the sill of a Wall with window hides as much: its pane stops no line.
    expect(behind('half_wall').visible).toBe(true);
    expect(behind('half_wall').share).toBeLessThan(0.95);
    expect(behind('wall_with_window').share).toBeCloseTo(behind('half_wall').share, 9);
  });

  it('Pieces: a line passes under a table and through the glass of a window, and is stopped by the sill', () => {
    // Kinds that the test makes: a table on one Tile, whose top fills the heights from 10 to 12 on four legs, a
    // window with a sill up to 13, a pane up to 30, and a lintel, and a hedge of what stops no shot.
    const [topFrom, topTo] = [10, 12];
    const leg = (l: number, w: number): PiecePart =>
      boxPart([l, 0, w], [l + 2, topFrom, w + 2], 'test_stone');
    const pieces = piecesWith([
      objectKindOf(
        'table',
        [1, 1],
        [
          boxPart([0, topFrom, 0], [TILE_VOXELS, topTo, TILE_VOXELS], 'test_stone'),
          leg(0, 0),
          leg(TILE_VOXELS - 2, 0),
          leg(0, TILE_VOXELS - 2),
          leg(TILE_VOXELS - 2, TILE_VOXELS - 2),
        ],
      ),
      edgeKindOf('window', [
        along(0, HALF_WALL_TOP),
        along(HALF_WALL_TOP, LINTEL_FROM, 'test_pane'),
        along(LINTEL_FROM, WALL_TOP),
      ]),
      objectKindOf('hedge', [1, 1], [boxPart([0, 0, 0], [TILE_VOXELS, 20, TILE_VOXELS], 'test_pane')]),
    ]);
    let map = withObject(open(9, 1), at(2, 0), 'table', 0, pieces);
    map = withPiece(map, at(5, 0), 'east', 'window');
    map = withObject(map, at(7, 0), 'hedge', 0, pieces);
    const ground = groundOf(map, [], RULES, [], pieces).fire;
    /** Where a level line toward the east ends that starts in the west Tile, at a height, on a row of Voxels. */
    const level = (z: number, y = TILE_VOXELS / 2): ShotEnd =>
      traceShot(ground, { x: 1, y, z }, { dx: 1, dy: 0, dz: 0 }, []);
    const table: ShotStop = { kind: 'tile', tile: at(2, 0), piece: 'table' };
    const window: ShotStop = { kind: 'edge', edge: edgeOf(at(5, 0), 'east'), piece: 'window' };
    // Under the table, between its legs, the line passes it, and the sill of the window stops it.
    expect(level(5)).toEqual({ at: { x: 6 * TILE_VOXELS - 1, y: TILE_VOXELS / 2, z: 5 }, stop: window });
    // A leg stops a line along the north rim of the Tile, and the top a line at its height.
    expect(level(5, 0.5)).toEqual({ at: { x: 2 * TILE_VOXELS, y: 0.5, z: 5 }, stop: table });
    expect(level(topFrom + 1).stop).toEqual(table);
    // Over the table the line meets the window: its sill stops a line, and so does its lintel.
    expect(level(HALF_WALL_TOP - 0.5).stop).toEqual(window);
    expect(level(LINTEL_FROM + 0.5).stop).toEqual(window);
    // Between the two it passes through the glass, and then through the hedge, to the rim of the Combat map.
    expect(level(HALF_WALL_TOP + 0.5)).toEqual({
      at: { x: 9 * TILE_VOXELS, y: TILE_VOXELS / 2, z: HALF_WALL_TOP + 0.5 },
      stop: { kind: 'rim' },
    });
    expect(level(LINTEL_FROM - 0.5).stop).toEqual({ kind: 'rim' });
    // So a shooter sees through the window what stands over the sill of a Combatant behind it.
    const target = bodyOf(at(8, 0), UPRIGHT, 'west', false);
    const seen = sightOf(ground, weaponPoint(at(0, 0), UPRIGHT, 'east', false), target, []);
    expect(seen.visible).toBe(true);
    expect(seen.share).toBeLessThan(0.95);
    const beyondSill = 6 * TILE_VOXELS + 1 - seen.weapon.x;
    for (let slice = 0; slice < seen.masks.length; slice += 1) {
      const height = lowestSeenAt(seen, slice, beyondSill);
      expect(height === null || height >= HALF_WALL_TOP).toBe(true);
    }
  });

  it('Pieces: Sandbags hide half of a Kneeling body, and less of a standing one', () => {
    const sandbags = withObject(row, at(9, 0));
    const kneelingBehind = seenOn(sandbags, at(0, 0), at(10, 0), { target: kneeling });
    expect(kneelingBehind.visible).toBe(true);
    expect(kneelingBehind.share).toBeGreaterThan(0.4);
    expect(kneelingBehind.share).toBeLessThan(0.65);
    const standingBehind = seenOn(sandbags, at(0, 0), at(10, 0));
    expect(standingBehind.share).toBeGreaterThan(kneelingBehind.share + 0.1);
    expect(standingBehind.share).toBeLessThan(0.95);
    // A Half-wall hides more of a standing body than Sandbags do.
    const behindHalfWall = seenOn(withPiece(row, at(10, 0), 'west', 'half_wall'), at(0, 0), at(10, 0));
    expect(behindHalfWall.visible).toBe(true);
    expect(behindHalfWall.share).toBeLessThan(standingBehind.share - 0.1);
    // The Aim point is the middle of what shows: higher than that of the whole body.
    expect(kneelingBehind.aimB).toBeGreaterThan(seenOn(row, at(0, 0), at(10, 0), { target: kneeling }).aimB);
  });

  it('Pieces: an Edge piece on the Edge that a body touches is met before the body', () => {
    // A body that faces west reaches the west rim of its Tile, where the Half-wall on that Edge has a row of Voxels.
    const map = withPiece(row, at(10, 0), 'west', 'half_wall');
    const ground = groundOf(map, [], RULES, [], PIECES);
    expect(bodyOn(ground, at(10, 0), UPRIGHT, 'west').x).toBe(10 * TILE_VOXELS);
    const seen = seenOn(map, at(0, 0), at(10, 0));
    const open = seenOn(row, at(0, 0), at(10, 0));
    // Where the far side of the Half-wall stands, no line that reaches the body passes lower than its top.
    const ahead = 10 * TILE_VOXELS + 1 - seen.weapon.x;
    let slices = 0;
    for (let slice = 0; slice < seen.masks.length; slice += 1) {
      const height = lowestSeenAt(seen, slice, ahead);
      if (height !== null) {
        slices += 1;
        expect(height).toBeGreaterThanOrEqual(HALF_WALL_TOP);
      }
    }
    expect(slices).toBeGreaterThan(0);
    // In the open the same body shows down to its feet.
    const lowest = Math.min(
      ...Array.from(open.masks, (_, slice) => lowestSeenAt(open, slice, ahead) ?? Infinity),
    );
    expect(lowest).toBeLessThan(2);
  });

  it('Pieces: a Kneeling Combatant beside a Half-wall kneels up, and sees and shoots over it', () => {
    const map = withPiece(row, at(0, 0), 'east', 'half_wall');
    // Kneeling in the open, its Weapon voxel is lower than the top of a Half-wall; beside one, it is higher.
    expect(WEAPON_VOXELS.kneeling).toBeLessThan(HALF_WALL_TOP);
    const weapon = weaponOn(groundOf(map, [], RULES, [], PIECES), at(0, 0), kneeling, 'east');
    expect(weapon.z).toBe(WEAPON_VOXELS.kneelingUp - 0.5);
    expect(weapon.z).toBeGreaterThan(HALF_WALL_TOP);
    const seen = seenOn(map, at(0, 0), at(10, 0), { shooter: kneeling });
    expect(seen.visible).toBe(true);
    expect(seen.share).toBeGreaterThan(0.9);
  });

  it('Bodies: the body of every other Combatant Able to fight stops a line', () => {
    const ground = groundOf(row, [], RULES, [], PIECES);
    const between = (posture: Posture): Seen =>
      seenOn(row, at(0, 0), at(10, 0), { others: [bodyOn(ground, at(5, 0), posture, 'west')] });
    // A standing body hides nearly all of one of its size behind it: what shows, shows between its legs and past
    // its head. A Kneeling body hides the lower part of it.
    expect(between(UPRIGHT).share).toBeLessThan(0.15);
    expect(between(kneeling).visible).toBe(true);
    expect(between(kneeling).share).toBeGreaterThan(0.5);
    expect(between(kneeling).share).toBeLessThan(0.9);
    // A body beside the line stops none of it.
    const beside = sightOf(
      groundOf(open(13, 5), [], RULES, [], PIECES).fire,
      weaponPoint(at(0, 2), UPRIGHT, 'east', false),
      bodyOf(at(10, 2), UPRIGHT, 'west', false),
      [bodyOf(at(5, 0), UPRIGHT, 'south', false)],
    );
    expect(beside.share).toBeCloseTo(1, 6);
  });

  /**
   * A Wall from north to south on the east side of column 2, from row 2 to the south rim: the Tile (2, 2) stands
   * behind its north corner.
   */
  const cornered = (): CombatMap => {
    let map = open(8, 7);
    for (let y = 2; y < 7; y += 1) {
      map = withPiece(map, at(2, y), 'east', 'wall');
    }
    return map;
  };

  it('a shooter that leans past a corner reaches what the Tile it stands on does not see', () => {
    const map = cornered();
    // The Wall is 2 Voxels thick and reaches a Voxel past the end of its Edge, so the Weapon voxel of the Lean, which
    // stands 2.5 Voxels north of that Edge, looks past it only along the row to the north of the Wall.
    const target = at(6, 2);
    expect(lineOfSight(layout(map), at(2, 2), target)).toBe(false);
    expect(seenOn(map, at(2, 2), target).visible).toBe(false);
    expect(seenOn(map, at(2, 2), target, { shooter: kneeling }).visible).toBe(false);
    const leaning = seenOn(map, at(2, 2), target, { shooter: { kneeling: false, lean: 'north' } });
    expect(leaning.visible).toBe(true);
    expect(leaning.share).toBeGreaterThan(0.5);
    // A Lean the other way stays behind the Wall.
    expect(seenOn(map, at(2, 2), target, { shooter: { kneeling: false, lean: 'south' } }).visible).toBe(
      false,
    );
    // The one it sees then sees the part of its body that stands over the next Tile.
    const back = seenOn(map, target, at(2, 2), { target: { kneeling: false, lean: 'north' } });
    expect(back.visible).toBe(true);
    expect(back.share).toBeLessThan(0.7);
    expect(seenOn(map, target, at(2, 2)).visible).toBe(false);
  });

  it('runs one way: a shooter may see the side of a Combatant whose own Weapon voxel sees nothing of it', () => {
    // A Wall from west to east on the north side of row 4, from the west rim to column 5: of a Combatant on (6, 4),
    // just past its end, a shooter on (2, 0) sees the side that shows past the Wall.
    let map = open(8, 6);
    for (let x = 0; x < 6; x += 1) {
      map = withPiece(map, at(x, 4), 'north', 'wall');
    }
    const there = seenOn(map, at(2, 0), at(6, 4));
    expect(there.visible).toBe(true);
    expect(there.share).toBeLessThan(0.5);
    expect(seenOn(map, at(6, 4), at(2, 0)).visible).toBe(false);
    // The Tiles of the two have Line of sight or have none, the same for both.
    expect(lineOfSight(layout(map), at(2, 0), at(6, 4))).toBe(lineOfSight(layout(map), at(6, 4), at(2, 0)));
  });

  describe('Bodies: a body in which the Weapon voxel of another Combatant lies', () => {
    const leaning: Posture = { kneeling: false, lean: 'east' };
    const ground = groundOf(row, [], RULES, [], PIECES);
    // A Lean toward the Tile on which another Combatant stands, which faces the one that leans, puts the Weapon voxel
    // within its body.
    const weapon = weaponOn(ground, at(4, 0), leaning, 'east');
    const leanedOver = bodyOn(ground, at(5, 0), UPRIGHT, 'west');
    /** A ground three rows high, on whose middle row a Combatant leans. */
    const ground3 = groundOf(open(13, 3), [], RULES, [], PIECES);

    it('holds it: the Weapon voxel is one of its Voxels', () => {
      expect(holdsWeapon(leanedOver, weapon)).toBe(true);
      expect(bodyVoxels(leanedOver)).toHaveLength(3 * leanedOver.shape.voxels);
      const voxels = bodyVoxels(leanedOver);
      let found = false;
      for (let voxel = 0; voxel < voxels.length; voxel += 3) {
        found ||=
          voxels[voxel] === weapon.x && voxels[voxel + 1] === weapon.y && voxels[voxel + 2] === weapon.z;
      }
      expect(found).toBe(true);
      // A Kneeling body is lower than the Weapon voxel of a shooter that is not Kneeling, whatever its Facing.
      for (const facing of FACINGS) {
        expect(holdsWeapon(bodyOn(ground, at(5, 0), kneeling, facing), weapon)).toBe(false);
        // Without the Lean the Weapon voxel stands over its own Tile, and a body a Tile further on holds none.
        expect(
          holdsWeapon(bodyOn(ground, at(5, 0), UPRIGHT, facing), weaponOn(ground, at(4, 0), UPRIGHT, 'east')),
        ).toBe(false);
        expect(holdsWeapon(bodyOn(ground, at(6, 0), UPRIGHT, facing), weapon)).toBe(false);
      }
    });

    it('stops no line from that Weapon voxel, so the shooter keeps its Line of fire past it', () => {
      const alone = seenOn(row, at(4, 0), at(10, 0), { shooter: leaning });
      const past = seenOn(row, at(4, 0), at(10, 0), { shooter: leaning, others: [leanedOver] });
      expect(past.visible).toBe(true);
      expect(past.share).toBeCloseTo(alone.share, 9);
      expect(past.aimA).toBeCloseTo(alone.aimA, 9);
      expect(past.aimB).toBeCloseTo(alone.aimB, 9);
      expect(hitChanceOf(past, 6)).toBe(hitChanceOf(alone, 6));
      // A body a Tile further on, in which the Weapon voxel does not lie, hides nearly all of the target as ever.
      expect(
        seenOn(row, at(4, 0), at(10, 0), {
          shooter: leaning,
          others: [bodyOn(ground, at(6, 0), UPRIGHT, 'west')],
        }).share,
      ).toBeLessThan(0.3);
    });

    it('is reached by no line from that Weapon voxel: the shooter sees nothing of it', () => {
      const seen = seenOn(row, at(4, 0), at(5, 0), { shooter: leaning });
      expect(seen.visible).toBe(false);
      expect(seen.share).toBe(0);
      expect(hitChanceOf(seen, 60)).toBe(0);
      // The one leaned over sees the shooter all the same: its own Weapon voxel lies in no body.
      expect(seenOn(row, at(5, 0), at(4, 0), { target: leaning }).visible).toBe(true);
    });

    it('is not hit by a shot from that Weapon voxel, which hits what stands behind it', () => {
      const target = bodyOn(ground, at(10, 0), UPRIGHT, 'west');
      const seen = sightOf(ground.fire, weapon, target, [leanedOver]);
      const line = shotLine(seen, 5, 0, 0);
      expect(traceShot(ground.fire, weapon, line, [leanedOver, target]).stop).toEqual({
        kind: 'body',
        body: 1,
      });
      // With no target behind it, the shot flies on to the rim of the Combat map.
      expect(traceShot(ground.fire, weapon, line, [leanedOver]).stop.kind).not.toBe('body');
      // From the Weapon voxel of a shooter that does not lean, the same body stops the same line.
      const upright = weaponOn(ground, at(4, 0), UPRIGHT, 'east');
      expect(traceShot(ground.fire, upright, line, [leanedOver, target]).stop).toEqual({
        kind: 'body',
        body: 0,
      });
    });

    it('a body that stands lower than the Weapon voxel over it stops the lines that come down onto it', () => {
      const low = bodyOn(ground, at(5, 0), kneeling, 'west');
      // A line that falls steeply ends on the Kneeling body, and a level one passes over it.
      const steep = traceShot(ground.fire, weapon, { dx: 1, dy: 0, dz: -2 }, [low]);
      expect(steep.stop).toEqual({ kind: 'body', body: 0 });
      expect(steep.at.z).toBeLessThanOrEqual(low.shape.top);
      expect(steep.at.z).toBeGreaterThan(0);
      expect(traceShot(ground.fire, weapon, { dx: 1, dy: 0, dz: 0 }, [low]).stop).toEqual({ kind: 'rim' });
      // So it hides the foot of a target close behind it.
      const near = seenOn(row, at(4, 0), at(6, 0), { shooter: leaning, others: [low] });
      expect(near.visible).toBe(true);
      expect(near.share).toBeLessThan(seenOn(row, at(4, 0), at(6, 0), { shooter: leaning }).share);
    });

    it('a body beside the Weapon voxel that does not hold it is seen, and a shot hits it', () => {
      // The one on the next Tile leans north: its body bends away from the Weapon voxel of the shooter.
      const beside = bodyOn(ground3, at(5, 1), { kneeling: false, lean: 'north' }, 'west');
      const from = weaponOn(ground3, at(4, 1), leaning, 'east');
      expect(holdsWeapon(beside, from)).toBe(false);
      const seen = sightOf(ground3.fire, from, beside, []);
      expect(seen.visible).toBe(true);
      expect(seen.share).toBeGreaterThan(0);
      expect(hitChanceOf(seen, 10)).toBeGreaterThan(0);
      // A shot along the line to its Aim point hits it.
      expect(traceShot(ground3.fire, from, shotLine(seen, 10, 0, 0), [beside]).stop).toEqual({
        kind: 'body',
        body: 0,
      });
    });
  });
});

describe('TCOMBAT: What a shot hits, as far as the ground decides it', () => {
  const kneeling: Posture = { kneeling: true, lean: null };
  const DOWN = -Math.PI / 2;
  const UP = Math.PI / 2;

  it('Aim point: the middle of what the shooter sees of its target', () => {
    const row = open(13, 1);
    const ground = groundOf(row, [], RULES, [], PIECES);
    const whole = seenOn(row, at(0, 0), at(10, 0));
    const body = bodyOn(ground, at(10, 0), UPRIGHT, 'west');
    // Of a whole body, seen from the height of a Weapon voxel: a point of the body, near the middle of its height
    // and of its width, and so below the line of the eye.
    const aim = aimPointOf(whole)!;
    expect(whole.aimB).toBeLessThan(0);
    expect(Math.abs(aim.z - BODY_HEIGHTS.standing / 2)).toBeLessThan(3);
    expect(Math.abs(aim.y - TILE_VOXELS / 2)).toBeLessThan(2);
    expect(aim.x).toBeGreaterThanOrEqual(body.x);
    expect(aim.x).toBeLessThanOrEqual(body.x + body.shape.width);
    // A shot along the line to it hits the body, on its near side.
    const end = traceShot(ground.fire, whole.weapon, shotLine(whole, 5, 0, 0), [body]);
    expect(end.stop).toEqual({ kind: 'body', body: 0 });
    expect(end.at.x).toBeGreaterThanOrEqual(body.x);
    expect(end.at.x).toBeLessThanOrEqual(aim.x);
    expect(Math.abs(end.at.z - aim.z)).toBeLessThan(1);
  });

  it('Aim point: where that middle lies on no Voxel that the shooter sees, the middle of the Voxel that appears nearest to it', () => {
    // A Fixture body of two walls of Voxels across the line of the shooter, 27 Voxels high: one over the 2 north
    // rows of its Tile and one over its 5 south rows. The middle of the two lies in the gap between them, nearer to
    // the wider one.
    const places = Array.from({ length: TILE_VOXELS }, (_, rowAt) => (rowAt < 2 || rowAt >= 10 ? '0r' : ''));
    const shape = bodyShapeOf(`7,0,1,${TILE_VOXELS}:${places.join(',')}`);
    expect(shape.top).toBe(BODY_HEIGHTS.standing);
    const body: Body = {
      shape,
      x: 10 * TILE_VOXELS + shape.x0,
      y: shape.y0,
      midX: 10 * TILE_VOXELS + TILE_VOXELS / 2,
      midY: TILE_VOXELS / 2,
    };
    const ground = groundOf(open(13, 1), [], RULES, [], PIECES);
    const seen = sightOf(ground.fire, weaponOn(ground, at(0, 0), UPRIGHT, 'east'), body, []);
    expect(seen.share).toBeCloseTo(1, 6);
    const aim = aimPointOf(seen)!;
    // The nearest Voxel column of the wider wall is its north one, in the row 10 of the Tile.
    expect(aim.x).toBe(10 * TILE_VOXELS + 7.5);
    expect(aim.y).toBe(10.5);
    // The middle of a Voxel, near the middle of the height of the body.
    expect(aim.z % 1).toBe(0.5);
    expect(Math.abs(aim.z - BODY_HEIGHTS.standing / 2)).toBeLessThanOrEqual(1);
    // A shot along the line to it hits the body.
    expect(traceShot(ground.fire, seen.weapon, shotLine(seen, 0, 0, 0), [body]).stop).toEqual({
      kind: 'body',
      body: 0,
    });
  });

  it('What it hits: the worked example of a target that kneels behind Sandbags', () => {
    const map = withObject(open(14, 1), at(9, 0));
    const ground = groundOf(map, [], RULES, [], PIECES);
    const seen = seenOn(map, at(0, 0), at(10, 0), { target: kneeling });
    const bodies = [bodyOn(ground, at(10, 0), kneeling, 'west'), bodyOn(ground, at(12, 0), UPRIGHT, 'west')];
    const shot = (distance: number, bearing: number): ShotStop =>
      traceShot(ground.fire, seen.weapon, shotLine(seen, 4, distance, bearing), bodies).stop;
    // Aimed at the middle of the half that shows over them, it hits the target.
    expect(aimPointOf(seen)!.z).toBeGreaterThan(SANDBAGS_TOP);
    expect(shot(0, 0)).toEqual({ kind: 'body', body: 0 });
    // One that strays low ends in the Sandbags.
    expect(shot(1, DOWN)).toEqual({ kind: 'tile', tile: at(9, 0), piece: 'sandbags' });
    // One that strays high flies on, and hits a Combatant that stands behind the target in its way.
    expect(shot(1, UP)).toEqual({ kind: 'body', body: 1 });
    // One that strays wide passes both, and ends at the rim of the Combat map or on the ground.
    expect(['rim', 'ground']).toContain(shot(1, 0).kind);
    expect(['rim', 'ground']).toContain(shot(1, Math.PI).kind);
  });

  it('What it hits: an Edge piece, the ground, or nothing, i.e. the rim of the Combat map', () => {
    const map = withPiece(open(13, 3), at(5, 1), 'east', 'half_wall');
    const ground = groundOf(map, [], RULES, [], PIECES);
    const seen = seenOn(map, at(0, 1), at(10, 1));
    const bodies = [bodyOn(ground, at(10, 1), UPRIGHT, 'west')];
    const shot = (spread: number, bearing: number): ShotEnd =>
      traceShot(ground.fire, seen.weapon, shotLine(seen, spread, 1, bearing), bodies);
    // Low enough to meet the Half-wall below its top: on its near side, a Voxel before its Edge.
    expect(shot(8, DOWN).stop).toEqual({ kind: 'edge', edge: edgeOf(at(5, 1), 'east'), piece: 'half_wall' });
    expect(shot(8, DOWN).at.x).toBeCloseTo(6 * TILE_VOXELS - 1, 6);
    expect(shot(8, DOWN).at.z).toBeLessThan(HALF_WALL_TOP);
    // Lower still, it ends on the ground before the Half-wall.
    const grounded = shot(40, DOWN);
    expect(grounded.stop).toEqual({ kind: 'ground' });
    expect(grounded.at.z).toBeCloseTo(0, 6);
    expect(grounded.at.x).toBeLessThan(6 * TILE_VOXELS - 1);
    // High over everything, nothing stops it: it ends at the rim of the Combat map.
    const flown = shot(20, UP);
    expect(flown.stop).toEqual({ kind: 'rim' });
    expect(flown.at.x).toBeCloseTo(13 * TILE_VOXELS, 6);
    // A shot hits a Combatant of either side that stands in its way: the first body on its line.
    const first = traceShot(ground.fire, seen.weapon, shotLine(seen, 5, 0, 0), [
      ...bodies,
      bodyOn(ground, at(8, 1), UPRIGHT, 'west'),
    ]);
    expect(first.stop).toEqual({ kind: 'body', body: 1 });
  });

  it('Hit chance: a shot that cannot stray hits what it is aimed at, and one that strays far seldom does', () => {
    const seen = seenOn(open(22, 1), at(0, 0), at(20, 0));
    expect(hitChanceOf(seen, 0)).toBe(1000);
    expect(hitChanceOf(seen, 0.1)).toBe(1000);
    // The wider the Spread, the less the Hit chance.
    let last = 1000;
    for (const spread of [0.5, 1, 2, 4, 8, 16, 32, 64]) {
      const chance = hitChanceOf(seen, spread);
      expect(chance).toBeLessThanOrEqual(last);
      last = chance;
    }
    expect(last).toBeLessThan(20);
    // No Line of fire: no Hit chance.
    expect(
      hitChanceOf(seenOn(withPiece(open(22, 1), at(5, 0), 'east', 'wall'), at(0, 0), at(20, 0)), 1),
    ).toBe(0);
  });

  it('Direction: half of all shots go into the middle quarter of what the Spread allows', () => {
    // A body 20 Tiles away, at a Spread whose disc is far wider than the body. What the shooter sees of it fills
    // an area of the plane: the directions of its slices and slopes that reach the body.
    const seen = seenOn(open(22, 1), at(0, 0), at(20, 0));
    let directions = 0;
    for (const mask of seen.masks) {
      for (let left = mask; left !== 0; left &= left - 1) {
        directions += 1;
      }
    }
    const area = directions * seen.step * seen.rise;
    const radius = Math.tan((60 * Math.PI) / 180);
    const disc = Math.PI * radius * radius;
    // Aimed at the body, the body lies within the inner disc, of half the radius, which half of all shots go into.
    // The area is measured at fewer places than the body has slices, so it is the same to within a twentieth.
    const within = chanceToReach(seen, seen.aimA, seen.aimB, 60);
    expect(within / ((0.5 * area) / (disc / 4))).toBeCloseTo(1, 1);
    // Aimed three quarters of the radius beside it, the body lies in the ring around the inner disc, which the other
    // half go into: for its size, the ring holds a third of what the inner disc holds.
    const beside = chanceToReach(seen, seen.aimA + 0.75 * radius, seen.aimB, 60);
    expect(beside / ((0.5 * area) / ((3 * disc) / 4))).toBeCloseTo(1, 1);
    expect(within / beside).toBeCloseTo(3, 6);
    // Aimed farther away than the Spread allows, no shot reaches it.
    expect(chanceToReach(seen, seen.aimA + 1.25 * radius, seen.aimB, 60)).toBe(0);
  });
});

describe('TCOMBAT: the ground as it stands', () => {
  it('gives the Line of sight of the rules, on every Combat map of the Game build', () => {
    for (const map of builtInCombatMaps(gdrs, GAME_PIECES)) {
      const ground = groundOf(map, [], RULES, [], GAME_PIECES);
      const stands = layoutOf(map, GAME_PIECES);
      const tiles = allTiles(map).filter((tile) => tile.x % 4 === 0 && tile.y % 4 === 0);
      for (const a of tiles) {
        for (const b of tiles) {
          if (hasSight(ground, tileIndex(ground, a), tileIndex(ground, b)) !== lineOfSight(stands, a, b)) {
            throw new Error(`Line of sight differs between ${a.x},${a.y} and ${b.x},${b.y} of ${map.id}`);
          }
        }
      }
      expect(tiles.length).toBeGreaterThan(1);
    }
  });

  it('Doors: an Open Door is a Doorway: it is seen through, and a line passes between its posts', () => {
    const map = withPiece(open(4, 1), at(1, 0), 'east', 'door');
    const closed = groundOf(map, [], RULES, [], PIECES);
    const opened = groundOf(map, [edgeOf(at(1, 0), 'east')], RULES, [], PIECES);
    const [west, east] = [tileIndex(closed, at(0, 0)), tileIndex(closed, at(3, 0))];
    expect(hasSight(closed, west, east)).toBe(false);
    expect(hasSight(opened, west, east)).toBe(true);
    const seenThrough = (ground: typeof closed): Seen =>
      sightOf(
        ground.fire,
        weaponOn(ground, at(0, 0), UPRIGHT, 'east'),
        bodyOn(ground, at(3, 0), UPRIGHT, 'west'),
        [],
      );
    expect(seenThrough(closed).visible).toBe(false);
    expect(seenThrough(opened).share).toBeCloseTo(1, 6);
    // Its posts and its lintel still stop a line: one along the north rim of the row, and one over the opening.
    const level = (ground: typeof closed, y: number, z: number): ShotStop =>
      traceShot(ground.fire, { x: 1, y, z }, { dx: 1, dy: 0, dz: 0 }, []).stop;
    const doorway: ShotStop = { kind: 'edge', edge: edgeOf(at(1, 0), 'east'), piece: 'doorway' };
    expect(level(opened, 0.5, 5)).toEqual(doorway);
    expect(level(opened, TILE_VOXELS / 2, LINTEL_FROM + 0.5)).toEqual(doorway);
    expect(level(opened, TILE_VOXELS / 2, 5)).toEqual({ kind: 'rim' });
    expect(level(closed, TILE_VOXELS / 2, 5)).toEqual({ ...doorway, piece: 'door' });
  });

  it('never takes two Tiles to be hidden from each other between which a Line of fire holds', () => {
    for (const map of builtInCombatMaps(gdrs, GAME_PIECES)) {
      const ground = groundOf(map, [], RULES, [], GAME_PIECES);
      const tiles = allTiles(map)
        .filter((tile) => tile.x % 5 === 2 && tile.y % 5 === 2)
        .map((tile) => tileIndex(ground, tile));
      let held = 0;
      let hidden = 0;
      for (const from of tiles) {
        for (const to of tiles) {
          if (from === to) {
            continue;
          }
          const into = seesInto(ground, from, to);
          hidden += into ? 0 : 1;
          // A body that neither kneels nor leans, and a Kneeling one, each at the other.
          for (const posture of [0, 5]) {
            if (chancesBetween(ground, from, posture, to, posture) !== null) {
              held += 1;
              if (!into) {
                throw new Error(`A Line of fire holds between the Tiles ${from} and ${to} of ${map.id}`);
              }
            }
          }
        }
      }
      // A Combat map on which no pair is hidden, or none has a Line of fire, would check nothing.
      expect(held).toBeGreaterThan(0);
      expect(hidden).toBeGreaterThan(0);
    }
  });
});
