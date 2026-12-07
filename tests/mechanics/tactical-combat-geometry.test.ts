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
  BODY_PARTS,
  TILE_VOXELS,
  UPRIGHT,
  bodyHeight,
  bodyOf,
  frontOf,
  weaponPoint,
  type Body,
  type Posture,
} from '../../src/engine/mechanics/combat-v2/bodies.ts';
import {
  chanceToReach,
  hitChanceOf,
  holdsWeapon,
  shotLine,
  sightOf,
  sightsOf,
  traceShot,
  type Seen,
} from '../../src/engine/mechanics/combat-v2/fire.ts';
import {
  FACINGS,
  facingNearest,
  facingOfStep,
  heightOfSide,
  heightOfSides,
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
  leanOutAllowed,
  pathField,
  pathTo,
  seesInto,
  tileIndex,
  weaponOn,
} from '../../src/engine/mechanics/combat-v2/ground.ts';
import {
  allTiles,
  builtInCombatMaps,
  edgeOf,
  withTileObject,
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
import type { PieceKindId } from '../../src/engine/mechanics/combat-v2/pieces.ts';
import { gdrs } from '../helpers/game.ts';
import { RULES, at, open, withPiece } from '../helpers/tactical-combat.ts';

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
      expect(groundStep(map, at(2, 2), at(3, 2), RULES, stepType)).toEqual({
        time: times.stepTime,
        opens: null,
      });
      expect(groundStep(map, at(2, 2), at(3, 3), RULES, stepType)).toEqual({
        time: times.diagonalStepTime,
        opens: null,
      });
      // What is no Step: the Tile itself, a Tile two away, and a Tile off the Combat map.
      expect(groundStep(map, at(2, 2), at(2, 2), RULES, stepType)).toBeNull();
      expect(groundStep(map, at(2, 2), at(4, 2), RULES, stepType)).toBeNull();
      expect(groundStep(map, at(0, 0), at(-1, 0), RULES, stepType)).toBeNull();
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
      expect(
        groundStep(withTileObject(map, at(3, 2), 'sandbags'), at(2, 2), at(3, 2), RULES, stepType),
      ).toBeNull();
    }
  });

  it('Straight Step: across an Edge that holds no Edge piece or one whose Movement is Open', () => {
    for (const stepType of STEP_TYPES) {
      for (const piece of ['wall', 'wallWithWindow', 'halfWall'] as const) {
        expect(
          groundStep(withPiece(map, at(2, 2), 'east', piece), at(2, 2), at(3, 2), RULES, stepType),
        ).toBeNull();
      }
      const doorway = withPiece(map, at(2, 2), 'east', 'doorway');
      expect(groundStep(doorway, at(2, 2), at(3, 2), RULES, stepType)).toEqual({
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
      expect(groundStep(door, at(2, 2), at(3, 2), RULES, stepType)).toEqual({ time, opens: edge });
      expect(groundStep(door, at(3, 2), at(2, 2), RULES, stepType)).toEqual({ time, opens: edge });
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
          groundStep(withPiece(map, tile, side, 'doorway'), at(2, 2), at(3, 3), RULES, stepType),
        ).toBeNull();
      }
      for (const other of [at(3, 2), at(2, 3)]) {
        expect(
          groundStep(withTileObject(map, other, 'sandbags'), at(2, 2), at(3, 3), RULES, stepType),
        ).toBeNull();
      }
    }
  });
});

describe('TCOMBAT: Path', () => {
  it('has the time of its Steps: the worked example of 3 straight Steps and 2 diagonal Steps', () => {
    // From (0,0) to (5,2): the least time is that of 2 diagonal Steps and 3 straight Steps, 23.4 Time Units.
    const ground = groundOf(open(8, 8), [], RULES);
    const field = pathField(ground, 'standard', tileIndex(ground, at(0, 0)), null);
    const target = tileIndex(ground, at(5, 2));
    expect(field.time[target]).toBe(
      3 * RULES.standardStep.stepTime + 2 * RULES.standardStep.diagonalStepTime,
    );
    expect(pathTo(field, target)).toHaveLength(5);
  });

  it('is of one Step type, by whose times it is the least and has its time', () => {
    const ground = groundOf(open(8, 8), [], RULES);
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
    const ground = groundOf(map, [], RULES);
    const start = tileIndex(ground, at(2, 0));
    const beyond = tileIndex(ground, at(3, 0));
    const opened = groundOf(map, [edgeOf(at(2, 0), 'east')], RULES);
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
    const there = lineOfSight(map, a, b);
    // One answer for both.
    expect(lineOfSight(map, b, a)).toBe(there);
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
    const between = (piece: PieceKindId) =>
      sees(withPiece(open(6, 3), at(2, 1), 'east', piece), at(0, 1), at(5, 1));
    expect(between('wall')).toBe(false);
    expect(between('door')).toBe(false);
    expect(between('wallWithWindow')).toBe(true);
    expect(between('doorway')).toBe(true);
    expect(between('halfWall')).toBe(true);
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
    const map = withTileObject(open(5, 1), at(2, 0), 'sandbags');
    expect(sees(map, at(0, 0), at(4, 0))).toBe(true);
  });

  it('is mutual between the Tiles of every Combat map of the Game build', () => {
    for (const map of builtInCombatMaps(gdrs)) {
      // Every third Tile of every third row, so that the pairs stay few.
      const tiles = allTiles(map).filter((tile) => tile.x % 3 === 0 && tile.y % 3 === 0);
      let seen = 0;
      for (const a of tiles) {
        for (const b of tiles) {
          const there = lineOfSight(map, a, b);
          seen += there ? 1 : 0;
          if (there !== lineOfSight(map, b, a)) {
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

describe('TCOMBAT: Pieces, the Height of a side of a Tile', () => {
  it('is the greater of the Height of the Edge piece on its Edge and of the Tile object beyond it', () => {
    const tile = at(2, 2);
    const side = (map: CombatMap) => heightOfSide(map, tile, 'north');
    expect(side(open(5, 5))).toBe('none');
    expect(side(withPiece(open(5, 5), tile, 'north', 'wall'))).toBe('full');
    expect(side(withPiece(open(5, 5), tile, 'north', 'wallWithWindow'))).toBe(11);
    expect(side(withPiece(open(5, 5), tile, 'north', 'halfWall'))).toBe(11);
    expect(side(withPiece(open(5, 5), tile, 'north', 'door'))).toBe('full');
    expect(side(withPiece(open(5, 5), tile, 'north', 'doorway'))).toBe('none');
    // Sandbags are beside the four Tiles that share an Edge with their Tile.
    const sandbags = withTileObject(open(5, 5), at(2, 1), 'sandbags');
    expect(side(sandbags)).toBe(7);
    expect(heightOfSides(sandbags, at(2, 2))).toEqual({
      north: 7,
      east: 'none',
      south: 'none',
      west: 'none',
    });
    expect(heightOfSide(sandbags, at(1, 1), 'east')).toBe(7);
    expect(heightOfSide(sandbags, at(1, 0), 'east')).toBe('none');
    // Both on one side: the greater.
    expect(side(withPiece(sandbags, tile, 'north', 'wall'))).toBe('full');
    expect(side(withPiece(sandbags, tile, 'north', 'halfWall'))).toBe(11);
    expect(side(withPiece(sandbags, tile, 'north', 'doorway'))).toBe(7);
    // The rim of the Combat map has none.
    expect(heightOfSide(open(5, 5), at(0, 0), 'north')).toBe('none');
  });
});

describe('TCOMBAT: Kneeling and Lean, as far as the ground decides it', () => {
  it('Lean out: across an Edge with no Edge piece or one whose Height is None, toward a Tile that holds no Tile object', () => {
    const tile = at(2, 2);
    expect(leanAllowed(open(5, 5), tile, 'north')).toBe(true);
    expect(leanAllowed(withPiece(open(5, 5), tile, 'north', 'doorway'), tile, 'north')).toBe(true);
    for (const piece of ['wall', 'wallWithWindow', 'door', 'halfWall'] as const) {
      expect(leanAllowed(withPiece(open(5, 5), tile, 'north', piece), tile, 'north')).toBe(false);
      // Each other side of the Tile stays open.
      expect(leanAllowed(withPiece(open(5, 5), tile, 'north', piece), tile, 'east')).toBe(true);
    }
    expect(leanAllowed(withTileObject(open(5, 5), at(2, 1), 'sandbags'), tile, 'north')).toBe(false);
    // No Lean goes past the rim of the Combat map.
    expect(leanAllowed(open(5, 5), at(0, 0), 'north')).toBe(false);
    expect(leanAllowed(open(5, 5), at(0, 0), 'west')).toBe(false);
    expect(leanAllowed(open(5, 5), at(0, 0), 'east')).toBe(true);
  });

  it('Doors: an Open Door acts as a Doorway, so a Lean out crosses it', () => {
    const map = withPiece(open(4, 1), at(1, 0), 'east', 'door');
    const closed = groundOf(map, [], RULES);
    const opened = groundOf(map, [edgeOf(at(1, 0), 'east')], RULES);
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
  const upright: Posture = { kneeling: false, lean: null };
  const kneeling: Posture = { kneeling: true, lean: null };

  it('Body: an upright column on the middle of its Tile, 7 Voxels across and 22 high', () => {
    expect(TILE_VOXELS).toBe(7);
    expect(bodyOf(tile, upright, 0)).toEqual({ x: 4 * 7 + 3.5, y: 2 * 7 + 3.5, height: 22 });
    // Seen from above: rows of 3, 5, 7, 7, 7, 5, and 3 Voxels, as three rectangles around the middle.
    const rows = Array.from({ length: 7 }, (_, row) => {
      const fromMiddle = Math.abs(row + 0.5 - 3.5);
      return Math.max(...BODY_PARTS.filter(([, halfY]) => fromMiddle < halfY).map(([halfX]) => 2 * halfX));
    });
    expect(rows).toEqual([3, 5, 7, 7, 7, 5, 3]);
  });

  it('Kneeling: 14 Voxels high, and at least 5 Voxels higher than the highest Piece beside its Tile whose Height is a number', () => {
    expect(bodyHeight(false, 0)).toBe(22);
    expect(bodyHeight(false, 11)).toBe(22);
    expect(bodyHeight(true, 0)).toBe(14);
    // Sandbags, 7 high, hide half of it.
    expect(bodyHeight(true, 7)).toBe(14);
    // Beside a Half-wall, 11 high, it is 16 Voxels high.
    expect(bodyHeight(true, 11)).toBe(16);
    const on = (map: CombatMap, posture: Posture) => bodyOn(groundOf(map, [], RULES), tile, posture).height;
    expect(on(open(8, 5), kneeling)).toBe(14);
    expect(on(withPiece(open(8, 5), tile, 'north', 'halfWall'), kneeling)).toBe(16);
    expect(on(withPiece(open(8, 5), tile, 'west', 'wallWithWindow'), kneeling)).toBe(16);
    expect(on(withTileObject(open(8, 5), at(5, 2), 'sandbags'), kneeling)).toBe(14);
    // A Piece of Full Height is no low Piece, and one that is not beside the Tile does not count.
    expect(on(withPiece(open(8, 5), tile, 'north', 'wall'), kneeling)).toBe(14);
    expect(on(withPiece(open(8, 5), at(5, 2), 'east', 'halfWall'), kneeling)).toBe(14);
    expect(on(withPiece(open(8, 5), tile, 'north', 'halfWall'), upright)).toBe(22);
  });

  it('Weapon voxel: in the middle of the body, 4 Voxels below its top', () => {
    // The 18th Voxel from the ground, whose middle lies 17.5 Voxels above it.
    expect(weaponPoint(tile, upright, 'north', 0)).toEqual({ x: 31.5, y: 17.5, z: 17.5 });
    // The 10th for a Kneeling Combatant in the open, and the 12th beside a Half-wall.
    expect(weaponPoint(tile, kneeling, 'east', 0)).toEqual({ x: 31.5, y: 17.5, z: 9.5 });
    expect(weaponPoint(tile, kneeling, 'east', 11).z).toBe(11.5);
  });

  it('Lean: moves the body 3 Voxels toward its direction, and the Weapon voxel 2 further and 2 toward the front', () => {
    expect(bodyOf(tile, { kneeling: false, lean: 'east' }, 0)).toEqual({ x: 34.5, y: 17.5, height: 22 });
    expect(bodyOf(tile, { kneeling: true, lean: 'north' }, 0)).toEqual({ x: 31.5, y: 14.5, height: 14 });
    // The worked example: leaning east and facing north-east, the Weapon voxel stands over the Tile to the east, in
    // the second column of its Voxels from the west, 2 Voxels north of the middle row.
    const weapon = weaponPoint(tile, { kneeling: false, lean: 'east' }, 'northEast', 0);
    expect(weapon).toEqual({ x: 5 * 7 + 1.5, y: 2 * 7 + 3.5 - 2, z: 17.5 });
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
    expect(weaponPoint(tile, { kneeling: false, lean: 'east' }, 'east', 0)).toEqual({
      x: 5 * 7 + 1.5,
      y: 2 * 7 + 3.5,
      z: 17.5,
    });
    expect(weaponPoint(tile, { kneeling: true, lean: 'south' }, 'southWest', 0)).toEqual({
      x: 31.5 - 2,
      y: 17.5 + 5,
      z: 9.5,
    });
  });
});

/** What a Combatant on `from` sees of the body of one on `to`, each holding its body as said, facing it. */
function seenOn(
  map: CombatMap,
  from: TilePosition,
  to: TilePosition,
  values: { shooter?: Posture; target?: Posture; others?: readonly Body[] } = {},
): Seen {
  const ground = groundOf(map, [], RULES);
  const facing = facingNearest(to.x - from.x, to.y - from.y);
  return sightOf(
    ground.fire,
    weaponOn(ground, from, values.shooter ?? UPRIGHT, facing),
    bodyOn(ground, to, values.target ?? UPRIGHT),
    values.others ?? [],
  );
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

  it('Pieces: a Piece of Full Height stops every line, and one whose Height is None stops none', () => {
    const behind = (piece: PieceKindId) =>
      seenOn(withPiece(row, at(5, 0), 'east', piece), at(0, 0), at(10, 0));
    expect(behind('wall').visible).toBe(false);
    expect(behind('wall').share).toBe(0);
    expect(behind('door').visible).toBe(false);
    expect(behind('doorway').share).toBeCloseTo(1, 6);
  });

  it('Pieces: a Piece stops a line that meets it lower than its Height, so Sandbags hide half of a Kneeling body', () => {
    const sandbags = withTileObject(row, at(9, 0), 'sandbags');
    const kneelingBehind = seenOn(sandbags, at(0, 0), at(10, 0), { target: kneeling });
    expect(kneelingBehind.visible).toBe(true);
    expect(kneelingBehind.share).toBeGreaterThan(0.45);
    expect(kneelingBehind.share).toBeLessThan(0.6);
    // Of a body that is not Kneeling they hide less.
    const standingBehind = seenOn(sandbags, at(0, 0), at(10, 0));
    expect(standingBehind.share).toBeGreaterThan(0.65);
    expect(standingBehind.share).toBeLessThan(0.8);
    // A Half-wall, 11 Voxels high, hides half of a body that is not Kneeling, and a Wall with window does the same.
    for (const piece of ['halfWall', 'wallWithWindow'] as const) {
      const seen = seenOn(withPiece(row, at(10, 0), 'west', piece), at(0, 0), at(10, 0));
      expect(seen.share).toBeGreaterThan(0.4);
      expect(seen.share).toBeLessThan(0.6);
    }
    // The Aim point is the middle of what shows: higher than that of the whole body.
    expect(kneelingBehind.aimB).toBeGreaterThan(seenOn(row, at(0, 0), at(10, 0), { target: kneeling }).aimB);
  });

  it('Pieces: an Edge piece on the Edge that a body touches is met before the body', () => {
    // The body reaches the rim of its Tile in its middle rows, where it touches the Half-wall on that Edge.
    const map = withPiece(row, at(10, 0), 'west', 'halfWall');
    const seen = seenOn(map, at(0, 0), at(10, 0));
    const middle = Math.floor(seen.lo.length / 2);
    // In the middle slice the body shows only above the Half-wall, as it does in every other.
    const lowest = seenOn(row, at(0, 0), at(10, 0)).lo[middle]!;
    expect(seen.lo[middle]!).toBeGreaterThan(lowest + 0.05);
    for (let slice = 0; slice < seen.lo.length; slice += 1) {
      expect(seen.lo[slice]!).toBeGreaterThan(lowest + 0.05);
    }
  });

  it('Pieces: a Kneeling Combatant beside a low Piece sees and shoots over it', () => {
    const map = withPiece(row, at(0, 0), 'east', 'halfWall');
    // Kneeling in the open, its Weapon voxel is lower than a Half-wall; beside one, it kneels up.
    expect(weaponOn(groundOf(map, [], RULES), at(0, 0), kneeling, 'east').z).toBe(11.5);
    const seen = seenOn(map, at(0, 0), at(10, 0), { shooter: kneeling });
    expect(seen.visible).toBe(true);
    expect(seen.share).toBeGreaterThan(0.45);
  });

  it('Bodies: the body of every other Combatant Able to fight stops a line', () => {
    const ground = groundOf(row, [], RULES);
    const between = (posture: Posture) =>
      seenOn(row, at(0, 0), at(10, 0), { others: [bodyOn(ground, at(5, 0), posture)] });
    // A body that is not Kneeling hides one of its size behind it, and a Kneeling body the lower part of it.
    expect(between(UPRIGHT).visible).toBe(false);
    expect(between(kneeling).visible).toBe(true);
    expect(between(kneeling).share).toBeGreaterThan(0.2);
    expect(between(kneeling).share).toBeLessThan(0.8);
    // A body beside the line stops none of it.
    const beside = sightOf(
      groundOf(open(13, 5), [], RULES).fire,
      weaponPoint(at(0, 2), UPRIGHT, 'east', 0),
      bodyOf(at(10, 2), UPRIGHT, 0),
      [bodyOf(at(5, 0), UPRIGHT, 0)],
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
    expect(lineOfSight(map, at(2, 2), at(6, 4))).toBe(false);
    expect(seenOn(map, at(2, 2), at(6, 4)).visible).toBe(false);
    expect(seenOn(map, at(2, 2), at(6, 4), { shooter: kneeling }).visible).toBe(false);
    const leaning = seenOn(map, at(2, 2), at(6, 4), { shooter: { kneeling: false, lean: 'north' } });
    expect(leaning.visible).toBe(true);
    expect(leaning.share).toBeGreaterThan(0.5);
    // A Lean the other way stays behind the Wall.
    expect(seenOn(map, at(2, 2), at(6, 4), { shooter: { kneeling: false, lean: 'south' } }).visible).toBe(
      false,
    );
    // The one it sees then sees the part of its body that stands over the next Tile.
    const back = seenOn(map, at(6, 4), at(2, 2), { target: { kneeling: false, lean: 'north' } });
    expect(back.visible).toBe(true);
    expect(back.share).toBeLessThan(0.7);
    expect(seenOn(map, at(6, 4), at(2, 2)).visible).toBe(false);
  });

  it('runs one way: a shooter may see the side of a Combatant whose own Weapon voxel sees nothing of it', () => {
    // A Wall from west to east on the north side of row 1, from the west rim to column 5: of a Combatant on (6, 1),
    // just past its end, a shooter on (0, 0) sees the side that shows past the Wall.
    let map = open(8, 3);
    for (let x = 0; x < 6; x += 1) {
      map = withPiece(map, at(x, 1), 'north', 'wall');
    }
    const there = seenOn(map, at(0, 0), at(6, 1));
    expect(there.visible).toBe(true);
    expect(there.share).toBeLessThan(0.5);
    expect(seenOn(map, at(6, 1), at(0, 0)).visible).toBe(false);
    // The Tiles of the two have Line of sight or have none, the same for both.
    expect(lineOfSight(map, at(0, 0), at(6, 1))).toBe(lineOfSight(map, at(6, 1), at(0, 0)));
  });

  describe('Bodies: a body in which the Weapon voxel of another Combatant lies', () => {
    const leaning: Posture = { kneeling: false, lean: 'east' };
    const ground = groundOf(row, [], RULES);
    // A Lean toward the Tile on which another Combatant stands puts the Weapon voxel within its body.
    const weapon = weaponOn(ground, at(4, 0), leaning, 'east');
    const leanedOver = bodyOn(ground, at(5, 0), UPRIGHT);
    /** A ground three rows high, on whose middle row a Combatant leans north or south. */
    const ground3 = groundOf(open(13, 3), [], RULES);

    it('holds it: the Weapon voxel is one of its Voxels, seen from above and by its height', () => {
      expect(holdsWeapon(leanedOver, weapon)).toBe(true);
      // Whichever way the shooter faces, its Weapon voxel stands over the Tile toward which it leans.
      for (const facing of ['northEast', 'southEast'] as const) {
        expect(holdsWeapon(leanedOver, weaponOn(ground, at(4, 0), leaning, facing))).toBe(true);
      }
      // A Kneeling body is lower than the Weapon voxel of a shooter that is not Kneeling.
      expect(holdsWeapon(bodyOn(ground, at(5, 0), kneeling), weapon)).toBe(false);
      expect(
        holdsWeapon(leanedOver, weaponOn(ground, at(4, 0), { kneeling: true, lean: 'east' }, 'east')),
      ).toBe(true);
      // Without the Lean the Weapon voxel stands over its own Tile, and a body a Tile further on holds none.
      expect(holdsWeapon(leanedOver, weaponOn(ground, at(4, 0), UPRIGHT, 'east'))).toBe(false);
      expect(holdsWeapon(bodyOn(ground, at(6, 0), UPRIGHT), weapon)).toBe(false);
    });

    it('stops no line from that Weapon voxel, so the shooter keeps its Line of fire past it', () => {
      const alone = seenOn(row, at(4, 0), at(10, 0), { shooter: leaning });
      const past = seenOn(row, at(4, 0), at(10, 0), { shooter: leaning, others: [leanedOver] });
      expect(past.visible).toBe(true);
      expect(past.share).toBeCloseTo(alone.share, 9);
      expect(past.aimA).toBeCloseTo(alone.aimA, 9);
      expect(past.aimB).toBeCloseTo(alone.aimB, 9);
      expect(hitChanceOf(past, 6)).toBe(hitChanceOf(alone, 6));
      // A body a Tile further on, in which the Weapon voxel does not lie, hides the target as ever.
      expect(
        seenOn(row, at(4, 0), at(10, 0), { shooter: leaning, others: [bodyOn(ground, at(6, 0), UPRIGHT)] })
          .visible,
      ).toBe(false);
    });

    it('is reached by no line from that Weapon voxel: the shooter sees nothing of it', () => {
      const seen = seenOn(row, at(4, 0), at(5, 0), { shooter: leaning });
      expect(seen.visible).toBe(false);
      expect(seen.share).toBe(0);
      expect(hitChanceOf(seen, 60)).toBe(0);
      // The one leaned over sees the shooter all the same: its own Weapon voxel lies in no body.
      expect(seenOn(row, at(5, 0), at(4, 0), { target: leaning }).visible).toBe(true);
      // Worked out for a Kneeling body and one that is not in one walk, it is the same.
      const together = sightsOf(ground.fire, [weapon], [leanedOver]);
      expect(together.map((found) => found.visible)).toEqual([false]);
    });

    it('is not hit by a shot from that Weapon voxel, which hits what stands behind it', () => {
      const target = bodyOn(ground, at(10, 0), UPRIGHT);
      const seen = sightOf(ground.fire, weapon, target, [leanedOver]);
      const along = shotLine(seen, 5, 0, 0);
      expect(traceShot(ground.fire, weapon, along, [leanedOver, target]).stop).toEqual({
        kind: 'body',
        body: 1,
      });
      // With no target behind it, the shot flies on to the rim of the Combat map.
      expect(traceShot(ground.fire, weapon, along, [leanedOver]).stop.kind).not.toBe('body');
      // From the Weapon voxel of a shooter that does not lean, the same body stops the same line.
      const upright = weaponOn(ground, at(4, 0), UPRIGHT, 'east');
      expect(traceShot(ground.fire, upright, along, [leanedOver, target]).stop).toEqual({
        kind: 'body',
        body: 0,
      });
    });

    it('a body that stands lower than the Weapon voxel over it stops the lines that come down onto it', () => {
      const low = bodyOn(ground, at(5, 0), kneeling);
      // A line that falls steeply ends on the top of the Kneeling body, and a level one passes over it.
      const steep = traceShot(ground.fire, weapon, { dx: 1, dy: 0, dz: -2 }, [low]);
      expect(steep.stop).toEqual({ kind: 'body', body: 0 });
      expect(steep.at.z).toBeCloseTo(low.height, 6);
      expect(traceShot(ground.fire, weapon, { dx: 1, dy: 0, dz: 0 }, [low]).stop).toEqual({ kind: 'rim' });
      // So it hides the foot of a target close behind it, and nothing of one far away.
      const near = seenOn(row, at(4, 0), at(6, 0), { shooter: leaning, others: [low] });
      expect(near.visible).toBe(true);
      expect(near.share).toBeLessThan(seenOn(row, at(4, 0), at(6, 0), { shooter: leaning }).share);
    });

    it('a body that touches the Weapon voxel without holding it is seen, by the part of it that lies ahead', () => {
      // The one on the next Tile leans north: its body stands half a Voxel beside the Weapon voxel of the shooter.
      const beside = bodyOn(ground3, at(5, 1), { kneeling: false, lean: 'north' });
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
    // Of a whole body, seen from the height of a Weapon voxel: its middle as it appears from there, which lies
    // below the line of the eye, between the middle of its near side and the middle of the column.
    const whole = seenOn(row, at(0, 0), at(10, 0));
    expect(whole.aimA).toBeCloseTo(0, 9);
    expect(whole.aimB).toBeGreaterThan((11 - 17.5) / 66.5);
    expect(whole.aimB).toBeLessThan((11 - 17.5) / 70);
    // A shot along the line to it hits the body.
    const ground = groundOf(row, [], RULES);
    const end = traceShot(ground.fire, whole.weapon, shotLine(whole, 5, 0, 0), [
      bodyOn(ground, at(10, 0), UPRIGHT),
    ]);
    expect(end.stop).toEqual({ kind: 'body', body: 0 });
    // Where it ended: on the near side of the body, at the height of its middle.
    expect(end.at.x).toBeCloseTo(70, 6);
    expect(end.at.y).toBeCloseTo(3.5, 6);
    expect(end.at.z).toBeCloseTo(17.5 + whole.aimB * 66.5, 6);
  });

  it('What it hits: the worked example of a target that kneels behind Sandbags', () => {
    const map = withTileObject(open(14, 1), at(9, 0), 'sandbags');
    const ground = groundOf(map, [], RULES);
    const seen = seenOn(map, at(0, 0), at(10, 0), { target: kneeling });
    const bodies = [bodyOn(ground, at(10, 0), kneeling), bodyOn(ground, at(12, 0), UPRIGHT)];
    const shot = (distance: number, bearing: number) =>
      traceShot(ground.fire, seen.weapon, shotLine(seen, 4, distance, bearing), bodies).stop;
    // Aimed at the middle of the half that shows over them, it hits the target.
    expect(shot(0, 0)).toEqual({ kind: 'body', body: 0 });
    // One that strays low ends in the Sandbags.
    expect(shot(1, DOWN)).toEqual({ kind: 'tile', tile: at(9, 0) });
    // One that strays high flies on, and hits a Combatant that stands behind the target in its way.
    expect(shot(1, UP)).toEqual({ kind: 'body', body: 1 });
    // One that strays wide passes both, and ends at the rim of the Combat map or on the ground.
    expect(['rim', 'ground']).toContain(shot(1, 0).kind);
  });

  it('What it hits: an Edge piece, the ground, or nothing, i.e. the rim of the Combat map', () => {
    const map = withPiece(open(13, 3), at(5, 1), 'east', 'halfWall');
    const ground = groundOf(map, [], RULES);
    const seen = seenOn(map, at(0, 1), at(10, 1));
    const bodies = [bodyOn(ground, at(10, 1), UPRIGHT)];
    const shot = (spread: number, bearing: number) =>
      traceShot(ground.fire, seen.weapon, shotLine(seen, spread, 1, bearing), bodies);
    // Low enough to meet the Half-wall below its Height.
    expect(shot(8, DOWN).stop).toEqual({ kind: 'edge', edge: edgeOf(at(5, 1), 'east') });
    expect(shot(8, DOWN).at.x).toBeCloseTo(42, 6);
    expect(shot(8, DOWN).at.z).toBeLessThan(11);
    // Lower still, it ends on the ground before the Half-wall.
    const grounded = shot(40, DOWN);
    expect(grounded.stop).toEqual({ kind: 'ground' });
    expect(grounded.at.z).toBeCloseTo(0, 6);
    expect(grounded.at.x).toBeLessThan(42);
    // High over everything, nothing stops it: it ends at the rim of the Combat map.
    const flown = shot(20, UP);
    expect(flown.stop).toEqual({ kind: 'rim' });
    expect(flown.at.x).toBeCloseTo(13 * 7, 6);
    // A shot hits a Combatant of either side that stands in its way: the first body on its line.
    const first = traceShot(ground.fire, seen.weapon, shotLine(seen, 5, 0, 0), [
      ...bodies,
      bodyOn(ground, at(8, 1), UPRIGHT),
    ]);
    expect(first.stop).toEqual({ kind: 'body', body: 1 });
  });

  it('Hit chance: a shot that cannot stray hits what it is aimed at, and one that strays far seldom does', () => {
    const seen = seenOn(open(22, 1), at(0, 0), at(20, 0));
    expect(hitChanceOf(seen, 0)).toBe(1000);
    expect(hitChanceOf(seen, 0.5)).toBe(1000);
    // The wider the Spread, the less the Hit chance.
    let last = 1000;
    for (const spread of [1, 2, 4, 8, 16, 32, 64]) {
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

  it('Hit chance: a shot with a Spread of 9° at a Combatant 20 Tiles away in the open hits nearly one time in five', () => {
    const chance = hitChanceOf(seenOn(open(22, 1), at(0, 0), at(20, 0)), 9);
    expect(chance).toBeGreaterThanOrEqual(185);
    expect(chance).toBeLessThanOrEqual(205);
  });

  it('Direction: half of all shots go into the middle quarter of what the Spread allows', () => {
    // A target that fills the inner disc and nothing of the ring around it: a body 2 Tiles away, at a Spread whose
    // disc is far wider than the body. The Hit chance weighs what the inner disc holds three times as much for its
    // size as what the ring holds.
    const seen = seenOn(open(22, 1), at(0, 0), at(20, 0));
    const whole = chanceToReach(seen, seen.aimA, seen.aimB, 60);
    const body = (7 * 22) / (140 * 140);
    const radius = Math.tan((60 * Math.PI) / 180);
    // The body lies within the inner disc, of half the radius, which half of all shots go into.
    expect(whole).toBeCloseTo((3 * body) / (1.5 * Math.PI * radius * radius), 3);
  });
});

describe('TCOMBAT: the ground as it stands', () => {
  it('gives the Line of sight of the rules, on every Combat map of the Game build', () => {
    for (const map of builtInCombatMaps(gdrs)) {
      const ground = groundOf(map, [], RULES);
      const tiles = allTiles(map).filter((tile) => tile.x % 4 === 0 && tile.y % 4 === 0);
      for (const a of tiles) {
        for (const b of tiles) {
          if (hasSight(ground, tileIndex(ground, a), tileIndex(ground, b)) !== lineOfSight(map, a, b)) {
            throw new Error(`Line of sight differs between ${a.x},${a.y} and ${b.x},${b.y} of ${map.id}`);
          }
        }
      }
      expect(tiles.length).toBeGreaterThan(1);
    }
  });

  it('Doors: an Open Door acts as a Doorway: it is seen through and stops no line', () => {
    const map = withPiece(open(4, 1), at(1, 0), 'east', 'door');
    const closed = groundOf(map, [], RULES);
    const opened = groundOf(map, [edgeOf(at(1, 0), 'east')], RULES);
    const [west, east] = [tileIndex(closed, at(0, 0)), tileIndex(closed, at(3, 0))];
    expect(hasSight(closed, west, east)).toBe(false);
    expect(hasSight(opened, west, east)).toBe(true);
    const seenThrough = (ground: typeof closed) =>
      sightOf(
        ground.fire,
        weaponOn(ground, at(0, 0), UPRIGHT, 'east'),
        bodyOn(ground, at(3, 0), UPRIGHT),
        [],
      );
    expect(seenThrough(closed).visible).toBe(false);
    expect(seenThrough(opened).share).toBeCloseTo(1, 6);
  });

  it('works out a Kneeling body and one that is not in one walk, each as it is worked out alone', () => {
    let map = withTileObject(open(12, 6), at(7, 2), 'sandbags');
    map = withPiece(map, at(4, 3), 'east', 'halfWall');
    map = withPiece(map, at(4, 1), 'east', 'wall');
    const ground = groundOf(map, [], RULES);
    const kneeling: Posture = { kneeling: true, lean: null };
    for (const [from, to] of [
      [at(0, 2), at(10, 2)],
      [at(1, 3), at(9, 3)],
      [at(0, 1), at(10, 4)],
      [at(3, 5), at(8, 0)],
    ] as const) {
      const facing = facingNearest(to.x - from.x, to.y - from.y);
      const weapons = [UPRIGHT, kneeling].map((posture) => weaponOn(ground, from, posture, facing));
      const bodies = [UPRIGHT, kneeling].map((posture) => bodyOn(ground, to, posture));
      const together = sightsOf(ground.fire, weapons, bodies);
      weapons.forEach((weapon, w) => {
        bodies.forEach((body, b) => {
          const alone = sightOf(ground.fire, weapon, body, []);
          const found = together[bodies.length * w + b]!;
          expect(found.visible).toBe(alone.visible);
          expect(found.share).toBeCloseTo(alone.share, 9);
          expect(found.aimA).toBeCloseTo(alone.aimA, 9);
          expect(found.aimB).toBeCloseTo(alone.aimB, 9);
          expect(hitChanceOf(found, 6)).toBe(hitChanceOf(alone, 6));
        });
      });
    }
  });

  it('never takes two Tiles to be hidden from each other between which a Line of fire holds', () => {
    for (const map of builtInCombatMaps(gdrs)) {
      const ground = groundOf(map, [], RULES);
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
