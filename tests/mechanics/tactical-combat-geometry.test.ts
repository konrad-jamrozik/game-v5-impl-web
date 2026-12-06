/**
 * Tests of TCOMBAT: Facing, Step as far as the ground decides it, Path, Line of sight, Cover, and Cone, i.e. what the
 * ground of a Tactical combat says, whoever stands on it.
 *
 * How long a Step lasts is a Retunable value, so the tests set the times as Fixture values, those of the worked
 * examples of the specification.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  FACINGS,
  coverAgainst,
  coverOfSide,
  coverOfSides,
  facingOfStep,
  inCone,
  lineOfSight,
  rotatedFacing,
  type Facing,
} from '../../src/engine/mechanics/combat-v2/geometry.ts';
import {
  coverBetween,
  groundOf,
  hasSight,
  pathField,
  pathTo,
  tileIndex,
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

/** TCOMBAT, Cover: what a Piece counts with a half_cover of 0.3, a full_cover of 0.5, and an adjacent_cover_factor of 1.5. */
const COUNTS = [0, 30, 50, 45, 75] as const;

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

describe('TCOMBAT: Cover', () => {
  it('Cover of a side: the greater of the Edge piece on its Edge and the Tile object beyond it', () => {
    const tile = at(2, 2);
    const side = (map: CombatMap) => coverOfSide(map, tile, 'north');
    expect(side(open(5, 5))).toBe('none');
    expect(side(withPiece(open(5, 5), tile, 'north', 'wall'))).toBe('full');
    expect(side(withPiece(open(5, 5), tile, 'north', 'wallWithWindow'))).toBe('half');
    expect(side(withPiece(open(5, 5), tile, 'north', 'halfWall'))).toBe('half');
    expect(side(withPiece(open(5, 5), tile, 'north', 'door'))).toBe('full');
    expect(side(withPiece(open(5, 5), tile, 'north', 'doorway'))).toBe('none');
    // Sandbags give their cover to the four Tiles that share an Edge with their Tile.
    const sandbags = withTileObject(open(5, 5), at(2, 1), 'sandbags');
    expect(side(sandbags)).toBe('half');
    expect(coverOfSides(sandbags, at(2, 2))).toEqual({
      north: 'half',
      east: 'none',
      south: 'none',
      west: 'none',
    });
    expect(coverOfSide(sandbags, at(1, 1), 'east')).toBe('half');
    expect(coverOfSide(sandbags, at(1, 0), 'east')).toBe('none');
    // Both on one side: the greater.
    expect(side(withPiece(sandbags, tile, 'north', 'wall'))).toBe('full');
    expect(side(withPiece(sandbags, tile, 'north', 'doorway'))).toBe('half');
    // The rim of the Combat map gives none.
    expect(coverOfSide(open(5, 5), at(0, 0), 'north')).toBe('none');
  });

  it('Cover against a Tile: the worked example of Sandbags on the line of a shot along a row', () => {
    const shooter = at(0, 0);
    const target = at(10, 0);
    const row = open(11, 1);
    const besideTarget = withTileObject(row, at(9, 0), 'sandbags');
    // Beside the target: its cover value times adjacent_cover_factor.
    expect(coverAgainst(besideTarget, COUNTS, target, shooter)).toBe(45);
    // Beside the shooter: nothing.
    expect(coverAgainst(withTileObject(row, at(1, 0), 'sandbags'), COUNTS, target, shooter)).toBe(0);
    // Elsewhere: its cover value.
    expect(coverAgainst(withTileObject(row, at(5, 0), 'sandbags'), COUNTS, target, shooter)).toBe(30);
    // The greatest of what the Pieces on the line count.
    expect(coverAgainst(withTileObject(besideTarget, at(5, 0), 'sandbags'), COUNTS, target, shooter)).toBe(
      45,
    );
    // The line is the same both ways, and the cover is not: the Sandbags shield the one who stands at them.
    expect(coverAgainst(besideTarget, COUNTS, shooter, target)).toBe(0);
    expect(coverAgainst(row, COUNTS, target, shooter)).toBe(0);
    expect(coverAgainst(row, COUNTS, target, target)).toBe(0);
  });

  it('Cover against a Tile: an Edge piece counts where the line crosses its Edge, by whom it is beside', () => {
    const tile = at(4, 4);
    const map = withPiece(open(12, 9), tile, 'north', 'halfWall');
    // A shot from straight north crosses the Half-wall, which is beside the target.
    expect(coverAgainst(map, COUNTS, tile, at(4, 0))).toBe(45);
    // From the Tile north of it the shooter stands at the Half-wall.
    expect(coverAgainst(map, COUNTS, tile, at(4, 3))).toBe(0);
    // A line that does not cross that Edge finds nothing, also from a row further north.
    expect(coverAgainst(map, COUNTS, tile, at(11, 3))).toBe(0);
    expect(coverAgainst(map, COUNTS, tile, at(11, 4))).toBe(0);
    expect(coverAgainst(map, COUNTS, tile, at(4, 8))).toBe(0);
    // The Half-wall is beside the Tile north of it too, and beside neither Tile of a longer line.
    expect(coverAgainst(map, COUNTS, at(4, 3), at(4, 8))).toBe(45);
    expect(coverAgainst(map, COUNTS, at(4, 0), at(4, 8))).toBe(30);
  });

  it('Corners: a corner counts the lesser of its two ways', () => {
    // The line from (0, 0) to (3, 3) passes the corner between (1, 1) and (2, 2), around which the ways lead over
    // (1, 2) and over (2, 1).
    const oneWay = withTileObject(open(4, 4), at(1, 2), 'sandbags');
    expect(coverAgainst(oneWay, COUNTS, at(3, 3), at(0, 0))).toBe(0);
    const bothWays = withTileObject(oneWay, at(2, 1), 'sandbags');
    expect(coverAgainst(bothWays, COUNTS, at(3, 3), at(0, 0))).toBe(30);
  });
});

describe('TCOMBAT: Cone', () => {
  const tile = at(10, 10);
  const off = (east: number, south: number): TilePosition => at(tile.x + east, tile.y + south);

  it('holds its own Tile and every Tile at most 60° from the Facing: the worked example', () => {
    expect(inCone(tile, 'north', tile)).toBe(true);
    expect(inCone(tile, 'north', off(0, -5))).toBe(true);
    // 2 rows to the north and 3 columns to the east lies 56.3° from north.
    expect(inCone(tile, 'north', off(3, -2))).toBe(true);
    expect(inCone(tile, 'north', off(-3, -2))).toBe(true);
    // 1 row to the north and 2 columns to the east lies 63.4° from it.
    expect(inCone(tile, 'north', off(2, -1))).toBe(false);
    expect(inCone(tile, 'north', off(-2, -1))).toBe(false);
    // Beside it and behind it.
    expect(inCone(tile, 'north', off(4, 0))).toBe(false);
    expect(inCone(tile, 'north', off(0, 3))).toBe(false);
  });

  it('is 120° wide around a diagonal Facing too', () => {
    // East and north each lie 45° from north-east.
    expect(inCone(tile, 'northEast', off(3, 0))).toBe(true);
    expect(inCone(tile, 'northEast', off(0, -3))).toBe(true);
    expect(inCone(tile, 'northEast', off(4, -4))).toBe(true);
    // South-east and north-west lie 90° from it.
    expect(inCone(tile, 'northEast', off(3, 3))).toBe(false);
    expect(inCone(tile, 'northEast', off(-3, -3))).toBe(false);
    // 1 column to the east and 4 rows to the south lies 121° from it; 4 to the east and 1 to the south lies 59°.
    expect(inCone(tile, 'northEast', off(4, 1))).toBe(true);
    expect(inCone(tile, 'northEast', off(1, 4))).toBe(false);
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
      expect(inCone(tile, facing, toward[facing])).toBe(true);
      expect(inCone(tile, rotatedFacing(facing, 4), toward[facing])).toBe(false);
    }
  });
});

describe('TCOMBAT: the ground as it stands', () => {
  it('gives the Line of sight and the cover of the rules, on every Combat map of the Game build', () => {
    for (const map of builtInCombatMaps(gdrs)) {
      const ground = groundOf(map, [], RULES);
      const tiles = allTiles(map).filter((tile) => tile.x % 4 === 0 && tile.y % 4 === 0);
      for (const a of tiles) {
        for (const b of tiles) {
          if (hasSight(ground, tileIndex(ground, a), tileIndex(ground, b)) !== lineOfSight(map, a, b)) {
            throw new Error(`Line of sight differs between ${a.x},${a.y} and ${b.x},${b.y} of ${map.id}`);
          }
          if (
            coverBetween(ground, COUNTS, tileIndex(ground, a), tileIndex(ground, b)) !==
            coverAgainst(map, COUNTS, a, b)
          ) {
            throw new Error(`Cover differs for ${a.x},${a.y} against ${b.x},${b.y} of ${map.id}`);
          }
        }
      }
      expect(tiles.length).toBeGreaterThan(1);
    }
  });

  it('Doors: an Open Door acts as a Doorway: it is seen through and gives no cover', () => {
    const map = withPiece(open(4, 1), at(1, 0), 'east', 'door');
    const closed = groundOf(map, [], RULES);
    const opened = groundOf(map, [edgeOf(at(1, 0), 'east')], RULES);
    const [west, east] = [tileIndex(closed, at(0, 0)), tileIndex(closed, at(3, 0))];
    expect(hasSight(closed, west, east)).toBe(false);
    expect(hasSight(opened, west, east)).toBe(true);
    expect(coverBetween(closed, COUNTS, tileIndex(closed, at(1, 0)), east)).toBe(75);
    expect(coverBetween(opened, COUNTS, tileIndex(opened, at(1, 0)), east)).toBe(0);
  });
});
