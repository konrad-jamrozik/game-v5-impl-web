/**
 * Tests of TCOMBAT: Course of a Tactical combat, Time Units, Move, Rotation, Line of sight, Cover, Cone, and
 * TacticalCombatParameters, with the four Tactical combat operations of `session.combatSimulator`.
 *
 * What a Tactical action costs is a Retunable value, so the tests of the rules set the costs as Fixture values, those
 * of the worked examples of the specification, and the tests of the Game build read them from its GDR.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  FACINGS,
  coverAgainst,
  coverOfSide,
  coverOfSides,
  eighthsBetween,
  facingNearest,
  facingOfStep,
  inCone,
  lineOfSight,
  rotatedFacing,
  sidesBeyond,
  type Facing,
} from '../../src/engine/mechanics/combat-v2/geometry.ts';
import {
  allTiles,
  builtInCombatMaps,
  edgeOf,
  emptyCombatMap,
  startingAreaTiles,
  withEdgePiece,
  withStartingArea,
  withTileObject,
  type CombatMap,
  type Direction,
  type TilePosition,
} from '../../src/engine/mechanics/combat-v2/map.ts';
import { groundStep, reachFrom } from '../../src/engine/mechanics/combat-v2/movement.ts';
import type { PieceKindId } from '../../src/engine/mechanics/combat-v2/pieces.ts';
import {
  TACTICAL_SPEED_MAX,
  applyTacticalAction,
  groundOf,
  maxTimeUnits,
  startTacticalCombat,
  tacticalCombatStateOf,
  tacticalOptions,
  tacticalOutlook,
  tacticalRulesOf,
  timeUnitsText,
  type TacticalAction,
  type TacticalCombatState,
  type TacticalCombatant,
  type TacticalOptions,
  type TacticalOutlook,
} from '../../src/engine/mechanics/combat-v2/tactical-combat.ts';
import { isRejection, type Rejection } from '../../src/engine/result.ts';
import { EngineDefect } from '../../src/kernel/index.ts';
import { RAW_GDR_FILES, buildGdrCatalog, type TacticalCombatParametersGdr } from '../../src/gdr/index.ts';
import { ok, startEngine } from '../helpers/engine.ts';
import { gdrs } from '../helpers/game.ts';

/** The values of the worked examples of TCOMBAT, in hundredths. */
const PARAMETERS: TacticalCombatParametersGdr = {
  type: 'TacticalCombatParameters',
  id: 'tactical_combat_parameters',
  timeUnitsBase: 4000,
  timeUnitsPerSpeed: 25,
  stepCost: 400,
  diagonalStepCost: 570,
  doorOpeningCost: 400,
  rotationCost: 100,
};
const RULES = tacticalRulesOf(PARAMETERS);

const at = (x: number, y: number): TilePosition => ({ x, y });

/** A Combat map that holds nothing. */
const open = (width: number, height: number): CombatMap =>
  emptyCombatMap('test_map', 'Test map', width, height);

const withPiece = (map: CombatMap, tile: TilePosition, side: Direction, piece: PieceKindId): CombatMap =>
  withEdgePiece(map, edgeOf(tile, side), piece);

/**
 * A Combat map 12 Tiles wide and 8 high that holds nothing but its two Starting areas: the first two columns of its
 * first four rows for the Agents' side, and the last two columns of those rows for the Enemies' side.
 */
function field(): CombatMap {
  let map = open(12, 8);
  for (let y = 0; y < 4; y += 1) {
    for (const x of [0, 1]) {
      map = withStartingArea(map, at(x, y), 'agents');
      map = withStartingArea(map, at(10 + x, y), 'enemies');
    }
  }
  return map;
}

const combatants = (count: number, speed = 60) =>
  Array.from({ length: count }, (_, index) => ({ name: `Combatant ${index + 1}`, speed }));

function started(map: CombatMap = field(), agents = 2, enemies = 2, speed = 60): TacticalCombatState {
  const state = startTacticalCombat(PARAMETERS, {
    map,
    agents: combatants(agents, speed),
    enemies: combatants(enemies, speed),
  });
  if (isRejection(state)) {
    throw new Error(state.message);
  }
  return state;
}

function applied(state: TacticalCombatState, action: TacticalAction): TacticalCombatState {
  const next = applyTacticalAction(state, action);
  if (isRejection(next)) {
    throw new Error(`${action.kind}: ${next.message}`);
  }
  return next;
}

/** The reason a Tactical action is rejected for. */
function rejected(state: TacticalCombatState, action: unknown): string {
  const next = applyTacticalAction(state, action);
  if (!isRejection(next)) {
    throw new Error('The Tactical action was not rejected.');
  }
  return next.reason;
}

const begun = (state: TacticalCombatState): TacticalCombatState => applied(state, { kind: 'begin' });

const combatant = (state: TacticalCombatState, id: string): TacticalCombatant =>
  state.combatants.find((item) => item.id === id)!;

const optionsOf = (state: TacticalCombatState, id: string): TacticalOptions =>
  tacticalOptions(state, id) as TacticalOptions;

const reasonOf = (value: unknown): string => (value as Rejection).reason;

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

describe('TCOMBAT: Time Units', () => {
  it('Maximum Time Units: the base and the Tactical speed times its share, rounded down to a tenth', () => {
    // The worked example: 40 + 61 × 0.25 = 55.25, so 55.2.
    expect(maxTimeUnits(RULES, 61)).toBe(5520);
    expect(maxTimeUnits(RULES, 60)).toBe(5500);
    expect(maxTimeUnits(RULES, 0)).toBe(RULES.timeUnitsBase);
    // A share of 0.33 for each point: 40 + 7 × 0.33 = 42.31, so 42.3.
    expect(maxTimeUnits({ ...RULES, timeUnitsPerSpeed: 33 }, 7)).toBe(4230);
  });

  it('are shown with one decimal place', () => {
    expect(timeUnitsText(5520)).toBe('55.2');
    expect(timeUnitsText(5500)).toBe('55.0');
    expect(timeUnitsText(570)).toBe('5.7');
    expect(timeUnitsText(0)).toBe('0.0');
  });

  it('Supply: a Combatant has its Maximum Time Units at the start of each Tactical phase of its side', () => {
    let state = begun(started());
    const max = combatant(state, 'agents-1').maxTimeUnits;
    state = applied(state, { kind: 'rotate', combatant: 'agents-1', facing: 'south' });
    expect(combatant(state, 'agents-1').timeUnits).toBeLessThan(max);
    state = applied(state, { kind: 'endPhase' });
    // What it had left is lost only when its own Tactical phase starts again.
    expect(combatant(state, 'agents-1').timeUnits).toBeLessThan(max);
    state = applied(state, { kind: 'rotate', combatant: 'enemies-1', facing: 'north' });
    state = applied(state, { kind: 'endPhase' });
    expect(combatant(state, 'agents-1').timeUnits).toBe(max);
    expect(combatant(state, 'enemies-1').timeUnits).toBeLessThan(max);
  });
});

describe('TCOMBAT: Course of a Tactical combat', () => {
  it('Combatants: each side has at least 1 and at most as many as its Starting area has Tiles', () => {
    const map = field();
    const room = startingAreaTiles(map, 'agents').length;
    const start = (agents: unknown, enemies: unknown) =>
      startTacticalCombat(PARAMETERS, { map, agents, enemies });
    expect(isRejection(start(combatants(room), combatants(1)))).toBe(false);
    expect(reasonOf(start(combatants(room + 1), combatants(1)))).toBe('no_room_to_stand');
    expect(reasonOf(start(combatants(1), []))).toBe('empty_side');
    expect(reasonOf(start([{ name: 'A', speed: TACTICAL_SPEED_MAX + 1 }], combatants(1)))).toBe(
      'value_out_of_range',
    );
    expect(reasonOf(start([{ name: 'A', speed: 1.5 }], combatants(1)))).toBe('value_out_of_range');
    expect(reasonOf(start([{ name: ' ', speed: 60 }], combatants(1)))).toBe('value_out_of_range');
    expect(isRejection(start([{ name: 'A', speed: TACTICAL_SPEED_MAX }], combatants(1)))).toBe(false);
  });

  it('is fought only on a valid Combat map', () => {
    // No Starting area: neither side has room to stand.
    const state = startTacticalCombat(PARAMETERS, {
      map: open(6, 6),
      agents: combatants(1),
      enemies: combatants(1),
    });
    expect(reasonOf(state)).toBe('invalid_combat_map');
  });

  it('Placement, Start: each side stands on its Starting area row by row, facing the other', () => {
    const state = started(field(), 3, 3);
    expect(state.stage).toBe('placement');
    expect(state.round).toBe(0);
    expect(state.phase).toBeNull();
    const tilesOf = (side: string) =>
      state.combatants.filter((item) => item.side === side).map((item) => item.tile);
    // Row by row from the north, each row from the west.
    expect(tilesOf('agents')).toEqual([at(0, 0), at(1, 0), at(0, 1)]);
    expect(tilesOf('enemies')).toEqual([at(10, 0), at(11, 0), at(10, 1)]);
    // The Starting areas lie in the same rows, the Enemies' to the east.
    expect(combatant(state, 'agents-1').facing).toBe('east');
    expect(combatant(state, 'enemies-3').facing).toBe('west');
    expect(state.combatants.every((item) => item.timeUnits === item.maxTimeUnits)).toBe(true);
  });

  it('Placement, Start: the Facing is the one nearest to the direction between the two middles', () => {
    expect(facingNearest(1, 0)).toBe('east');
    expect(facingNearest(0, -4)).toBe('north');
    expect(facingNearest(3, 3)).toBe('southEast');
    // 2 in 5 lies 21.8° from east, nearer to east; 3 in 5 lies 31° from it, nearer to the diagonal.
    expect(facingNearest(5, -2)).toBe('east');
    expect(facingNearest(5, -3)).toBe('northEast');
    expect(facingNearest(-2, 5)).toBe('south');
    expect(facingNearest(-3, 5)).toBe('southWest');
    // The two middles are one point.
    expect(facingNearest(0, 0)).toBe('north');
  });

  it('Placement, Place: puts a Combatant on a free Tile of the Starting area of its side, at no cost', () => {
    const state = started();
    const placed = applied(state, { kind: 'place', combatant: 'agents-1', tile: at(1, 3), facing: 'south' });
    expect(combatant(placed, 'agents-1')).toMatchObject({ tile: at(1, 3), facing: 'south' });
    expect(combatant(placed, 'agents-1').timeUnits).toBe(combatant(state, 'agents-1').timeUnits);
    // Where it stands, with another Facing.
    const turned = applied(placed, { kind: 'place', combatant: 'agents-1', tile: at(1, 3), facing: 'west' });
    expect(combatant(turned, 'agents-1')).toMatchObject({ tile: at(1, 3), facing: 'west' });
    // Either side, in any order.
    applied(turned, { kind: 'place', combatant: 'enemies-2', tile: at(10, 3), facing: 'north' });
    // Not outside its Starting area, not on the other side's, and not on a Tile another Combatant stands on.
    const place = (tile: TilePosition) => ({ kind: 'place', combatant: 'agents-1', tile, facing: 'north' });
    expect(rejected(state, place(at(5, 5)))).toBe('outside_starting_area');
    expect(rejected(state, place(at(10, 3)))).toBe('outside_starting_area');
    expect(rejected(state, place(combatant(state, 'agents-2').tile))).toBe('tile_taken');
    // The rejected Tactical action changed nothing.
    expect(combatant(state, 'agents-1').tile).toEqual(at(0, 0));
  });

  it('Placement, Begin: ends Placement, and no Combatant is placed or acts on the wrong side of it', () => {
    const state = started();
    const move = { kind: 'move', combatant: 'agents-1', path: [at(0, 4)] };
    expect(rejected(state, move)).toBe('placement_not_ended');
    expect(rejected(state, { kind: 'endPhase' })).toBe('placement_not_ended');
    const first = begun(state);
    expect(first).toMatchObject({ stage: 'rounds', round: 1, phase: 'agents' });
    expect(rejected(first, { kind: 'begin' })).toBe('placement_ended');
    expect(rejected(first, { kind: 'place', combatant: 'agents-1', tile: at(1, 3), facing: 'north' })).toBe(
      'placement_ended',
    );
  });

  it('Tactical rounds: the Tactical phase of the Agents, then that of the Enemies, then the next round', () => {
    let state = begun(started());
    expect(rejected(state, { kind: 'rotate', combatant: 'enemies-1', facing: 'north' })).toBe(
      'not_its_tactical_phase',
    );
    // In any order, and each any number of times.
    state = applied(state, { kind: 'rotate', combatant: 'agents-2', facing: 'south' });
    state = applied(state, { kind: 'rotate', combatant: 'agents-1', facing: 'south' });
    state = applied(state, { kind: 'rotate', combatant: 'agents-2', facing: 'east' });
    state = applied(state, { kind: 'endPhase' });
    expect(state).toMatchObject({ round: 1, phase: 'enemies' });
    expect(rejected(state, { kind: 'rotate', combatant: 'agents-1', facing: 'north' })).toBe(
      'not_its_tactical_phase',
    );
    state = applied(state, { kind: 'endPhase' });
    expect(state).toMatchObject({ round: 2, phase: 'agents' });
  });

  it('rejects what is no Tactical action, and a state that is none', () => {
    const state = begun(started());
    expect(rejected(state, { kind: 'fly' })).toBe('malformed_input');
    expect(rejected(state, null)).toBe('malformed_input');
    expect(rejected(state, { kind: 'move', combatant: 'nobody', path: [at(0, 4)] })).toBe(
      'unknown_combatant',
    );
    expect(reasonOf(applyTacticalAction({ ...state, format: 0 }, { kind: 'endPhase' }))).toBe(
      'malformed_input',
    );
    // Two Combatants on one Tile.
    const stacked = {
      ...state,
      combatants: state.combatants.map((item) => ({ ...item, tile: at(0, 0) })),
    };
    expect(tacticalCombatStateOf(stacked)).toBeNull();
    expect(tacticalCombatStateOf(state)).toEqual(state);
  });

  it('gives the same state from the same state and Tactical action, also after the state was written as JSON', () => {
    const state = begun(started());
    const action: TacticalAction = { kind: 'move', combatant: 'agents-1', path: [at(0, 1), at(1, 2)] };
    const once = applied(state, action);
    expect(applied(state, action)).toEqual(once);
    expect(applied(JSON.parse(JSON.stringify(state)) as TacticalCombatState, action)).toEqual(once);
    // The state handed in is left as it was.
    expect(combatant(state, 'agents-1').tile).toEqual(at(0, 0));
  });
});

describe('TCOMBAT: Move', () => {
  const step = (map: CombatMap, from: TilePosition, to: TilePosition) => groundStep(map, from, to, RULES);

  it('Cost: a straight Step and a diagonal Step each have their cost', () => {
    const map = open(4, 4);
    expect(step(map, at(1, 1), at(1, 0))).toEqual({ cost: RULES.stepCost, opens: null });
    expect(step(map, at(1, 1), at(2, 2))).toEqual({ cost: RULES.diagonalStepCost, opens: null });
    // What is no Step, and a Step off the Combat map.
    expect(step(map, at(1, 1), at(3, 1))).toBeNull();
    expect(step(map, at(0, 0), at(-1, 0))).toBeNull();
  });

  it('Where a Step goes: to a Tile that holds no Tile object', () => {
    const map = withTileObject(open(4, 4), at(2, 1), 'sandbags');
    expect(step(map, at(1, 1), at(2, 1))).toBeNull();
    expect(step(map, at(1, 0), at(2, 1))).toBeNull();
  });

  it('Straight Step: across an Edge that holds no Edge piece or one whose Movement is Open', () => {
    const crossing = (piece: PieceKindId) =>
      step(withPiece(open(4, 4), at(1, 1), 'east', piece), at(1, 1), at(2, 1));
    expect(crossing('wall')).toBeNull();
    expect(crossing('wallWithWindow')).toBeNull();
    expect(crossing('halfWall')).toBeNull();
    expect(crossing('doorway')).toEqual({ cost: RULES.stepCost, opens: null });
    // From the other side too.
    expect(step(withPiece(open(4, 4), at(1, 1), 'east', 'wall'), at(2, 1), at(1, 1))).toBeNull();
  });

  it('Doors: a straight Step across a Door opens it, at the cost of opening more', () => {
    const map = withPiece(open(4, 4), at(1, 1), 'south', 'door');
    expect(step(map, at(1, 1), at(1, 2))).toEqual({
      cost: RULES.stepCost + RULES.doorOpeningCost,
      opens: edgeOf(at(1, 1), 'south'),
    });
  });

  it('Diagonal Step: no Edge piece at the corner, and no Tile object on the two other Tiles there', () => {
    const from = at(1, 1);
    const to = at(2, 2);
    // Each of the four Edges that meet at the corner between the two Tiles, with any Edge piece, also a Doorway.
    for (const [tile, side] of [
      [from, 'east'],
      [from, 'south'],
      [to, 'north'],
      [to, 'west'],
    ] as const) {
      expect(step(withPiece(open(4, 4), tile, side, 'doorway'), from, to)).toBeNull();
      expect(step(withPiece(open(4, 4), tile, side, 'halfWall'), to, from)).toBeNull();
    }
    // An Edge that does not meet at that corner changes nothing.
    expect(step(withPiece(open(4, 4), from, 'north', 'wall'), from, to)).not.toBeNull();
    expect(step(withTileObject(open(4, 4), at(2, 1), 'sandbags'), from, to)).toBeNull();
    expect(step(withTileObject(open(4, 4), at(1, 2), 'sandbags'), from, to)).toBeNull();
  });

  it('costs the sum of its Steps: the worked example of 3 straight Steps and 2 diagonal Steps', () => {
    const reach = reachFrom(open(8, 8), at(0, 0), 10_000, RULES, [], []);
    const target = reach.find((item) => item.tile.x === 5 && item.tile.y === 2)!;
    // 3 × 4 + 2 × 5.7 = 23.4 Time Units.
    expect(target.cost).toBe(3 * RULES.stepCost + 2 * RULES.diagonalStepCost);
    expect(target.cost).toBe(2340);
    expect(target.path).toHaveLength(5);
    expect(target.path.at(-1)).toEqual(at(5, 2));
  });

  it('reaches every Tile within the Time Units it has, and none beyond', () => {
    const tiles = (budget: number) =>
      reachFrom(open(5, 5), at(2, 2), budget, RULES, [], []).map((item) => `${item.tile.x},${item.tile.y}`);
    expect(tiles(RULES.stepCost - 10)).toEqual([]);
    expect(tiles(RULES.stepCost).sort()).toEqual(['1,2', '2,1', '2,3', '3,2']);
    // The four diagonal Tiles join once a diagonal Step is paid for.
    expect(tiles(RULES.diagonalStepCost)).toHaveLength(8);
  });

  it('goes around a wall at the cost of the way around', () => {
    // A Wall three Tiles long between column 1 and column 2, in rows 0 to 2; the way round is by row 3.
    let map = open(4, 5);
    for (let y = 0; y < 3; y += 1) {
      map = withPiece(map, at(1, y), 'east', 'wall');
    }
    const reach = reachFrom(map, at(1, 0), 10_000, RULES, [], []);
    const across = reach.find((item) => item.tile.x === 2 && item.tile.y === 0)!;
    // Three Steps south, one east below the end of the Wall, three north: no corner of the Wall is cut.
    expect(across.cost).toBe(7 * RULES.stepCost);
  });

  it('passes Tiles of its own side, ends on none, and enters none of the other side', () => {
    const corridor = open(5, 1);
    const tiles = (passable: TilePosition[], closed: TilePosition[]) =>
      reachFrom(corridor, at(0, 0), 10_000, RULES, passable, closed).map((item) => item.tile.x);
    expect(tiles([], [])).toEqual([1, 2, 3, 4]);
    expect(tiles([at(2, 0)], [])).toEqual([1, 3, 4]);
    expect(tiles([], [at(2, 0)])).toEqual([1]);
  });

  it('takes the Combatant along its Path at once, for the cost of its Steps, facing as it last went', () => {
    const state = begun(started());
    const before = combatant(state, 'agents-1');
    // A Step south, a diagonal Step to the south-east, and a Step east.
    const moved = applied(state, {
      kind: 'move',
      combatant: 'agents-1',
      path: [at(0, 1), at(1, 2), at(2, 2)],
    });
    expect(combatant(moved, 'agents-1')).toMatchObject({
      tile: at(2, 2),
      facing: 'east',
      timeUnits: before.timeUnits - 2 * RULES.stepCost - RULES.diagonalStepCost,
    });
  });

  it('rejects a Path the rules do not allow, and changes nothing', () => {
    let map = field();
    map = withPiece(map, at(0, 3), 'south', 'wall');
    const state = begun(started(map));
    const move = (path: TilePosition[], who = 'agents-1') => ({ kind: 'move', combatant: who, path });
    expect(rejected(state, move([]))).toBe('malformed_input');
    // Across a Wall, to a Tile that is no Step away, and off the Combat map.
    expect(rejected(state, move([at(0, 1), at(0, 2), at(0, 3), at(0, 4)]))).toBe('step_not_allowed');
    expect(rejected(state, move([at(0, 4)]))).toBe('step_not_allowed');
    expect(rejected(state, move([at(1, -1)], 'agents-2'))).toBe('step_not_allowed');
    // The same Path without the Wall is a Move.
    applied(begun(started()), {
      kind: 'move',
      combatant: 'agents-1',
      path: [at(0, 1), at(0, 2), at(0, 3), at(0, 4)],
    });
    expect(combatant(state, 'agents-1').tile).toEqual(at(0, 0));
  });

  it('ends on a Tile on which no other Combatant stands, and passes its own side', () => {
    const state = begun(started(field(), 3, 1));
    // agents-1 on (0,0), agents-2 on (1,0), agents-3 on (0,1).
    expect(rejected(state, { kind: 'move', combatant: 'agents-1', path: [at(1, 0)] })).toBe('tile_taken');
    const passed = applied(state, { kind: 'move', combatant: 'agents-1', path: [at(1, 0), at(2, 0)] });
    expect(combatant(passed, 'agents-1').tile).toEqual(at(2, 0));
  });

  it('enters no Tile of a Combatant of the other side', () => {
    // A corridor one Tile high: 8 Tiles of each Starting area, and one Tile between them.
    let map = open(17, 1);
    for (let x = 0; x < 8; x += 1) {
      map = withStartingArea(map, at(x, 0), 'agents');
      map = withStartingArea(map, at(9 + x, 0), 'enemies');
    }
    let state = started(map, 1, 1);
    state = applied(state, { kind: 'place', combatant: 'agents-1', tile: at(7, 0), facing: 'east' });
    state = begun(state);
    expect(combatant(state, 'enemies-1').tile).toEqual(at(9, 0));
    expect(rejected(state, { kind: 'move', combatant: 'agents-1', path: [at(8, 0), at(9, 0)] })).toBe(
      'tile_taken',
    );
    expect(
      rejected(state, { kind: 'move', combatant: 'agents-1', path: [at(8, 0), at(9, 0), at(10, 0)] }),
    ).toBe('tile_taken');
    expect(optionsOf(state, 'agents-1').moves.map((move) => move.tile.x)).not.toContain(10);
  });

  it('needs the Time Units of its whole Path', () => {
    // A Tactical speed of 0 leaves the base of 40 Time Units: ten straight Steps and not eleven.
    const state = begun(started(field(), 1, 1, 0));
    const down = (count: number) => Array.from({ length: count }, (_, index) => at(index + 1, 4));
    const start = applied(state, {
      kind: 'move',
      combatant: 'agents-1',
      path: [at(0, 1), at(0, 2), at(0, 3), at(0, 4)],
    });
    expect(combatant(start, 'agents-1').timeUnits).toBe(RULES.timeUnitsBase - 4 * RULES.stepCost);
    expect(rejected(start, { kind: 'move', combatant: 'agents-1', path: down(7) })).toBe(
      'not_enough_time_units',
    );
    const spent = applied(start, { kind: 'move', combatant: 'agents-1', path: down(6) });
    expect(combatant(spent, 'agents-1').timeUnits).toBe(0);
  });

  it('Doors: the Door a Step opens is an Open Door until the Tactical combat ends, and acts as a Doorway', () => {
    const map = withPiece(field(), at(0, 3), 'south', 'door');
    const door = edgeOf(at(0, 3), 'south');
    let state = begun(started(map, 1, 1));
    state = applied(state, { kind: 'move', combatant: 'agents-1', path: [at(0, 1), at(0, 2), at(0, 3)] });
    const before = combatant(state, 'agents-1').timeUnits;
    expect(lineOfSight(groundOf(state), at(0, 3), at(0, 4))).toBe(false);
    expect(coverOfSide(groundOf(state), at(0, 3), 'south')).toBe('full');
    // Through the Door, back, and through again in one Path: it is opened once.
    state = applied(state, { kind: 'move', combatant: 'agents-1', path: [at(0, 4), at(0, 3), at(0, 4)] });
    expect(combatant(state, 'agents-1').timeUnits).toBe(before - 3 * RULES.stepCost - RULES.doorOpeningCost);
    expect(state.openDoors).toEqual([door]);
    // Its Movement and its Sight are Open and its Cover is None.
    expect(lineOfSight(groundOf(state), at(0, 3), at(0, 4))).toBe(true);
    expect(coverOfSide(groundOf(state), at(0, 3), 'south')).toBe('none');
    // The Combat map of the state stays as it was at the start.
    expect(state.map).toEqual(map);
    // It stays open in the Tactical rounds that follow.
    state = applied(applied(state, { kind: 'endPhase' }), { kind: 'endPhase' });
    const back = combatant(state, 'agents-1').timeUnits;
    state = applied(state, { kind: 'move', combatant: 'agents-1', path: [at(0, 3)] });
    expect(combatant(state, 'agents-1').timeUnits).toBe(back - RULES.stepCost);
    expect(state.openDoors).toEqual([door]);
  });
});

describe('TCOMBAT: Rotation', () => {
  it('counts the 45° between two Facings the shorter way round', () => {
    expect(eighthsBetween('north', 'northEast')).toBe(1);
    expect(eighthsBetween('north', 'south')).toBe(4);
    expect(eighthsBetween('north', 'northWest')).toBe(1);
    expect(eighthsBetween('northWest', 'east')).toBe(3);
    expect(eighthsBetween('west', 'west')).toBe(0);
  });

  it('gives a Combatant another Facing for the cost of each 45°', () => {
    const state = begun(started());
    const before = combatant(state, 'agents-1');
    expect(before.facing).toBe('east');
    const turned = applied(state, { kind: 'rotate', combatant: 'agents-1', facing: 'west' });
    expect(combatant(turned, 'agents-1')).toMatchObject({
      facing: 'west',
      tile: before.tile,
      timeUnits: before.timeUnits - 4 * RULES.rotationCost,
    });
    const again = applied(turned, { kind: 'rotate', combatant: 'agents-1', facing: 'southWest' });
    expect(combatant(again, 'agents-1').timeUnits).toBe(before.timeUnits - 5 * RULES.rotationCost);
    // A Rotation gives a Facing other than the one the Combatant has.
    expect(rejected(state, { kind: 'rotate', combatant: 'agents-1', facing: 'east' })).toBe('same_facing');
    expect(rejected(state, { kind: 'rotate', combatant: 'agents-1', facing: 'up' })).toBe('malformed_input');
  });

  it('needs the Time Units of its cost', () => {
    // A rotation_cost of 12 Time Units for each 45°, so that 40 Time Units pay for three of them and not four.
    const rules = { ...RULES, rotationCost: 1200 };
    const state = { ...begun(started(field(), 1, 1, 0)), rules };
    expect(rejected(state, { kind: 'rotate', combatant: 'agents-1', facing: 'west' })).toBe(
      'not_enough_time_units',
    );
    const turned = applied(state, { kind: 'rotate', combatant: 'agents-1', facing: 'northWest' });
    expect(combatant(turned, 'agents-1').timeUnits).toBe(RULES.timeUnitsBase - 3 * 1200);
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

  it('Beyond a side: a Tile lies beyond at most two sides of another, and beyond none of its own', () => {
    const tile = at(4, 4);
    expect(sidesBeyond(tile, at(4, 0))).toEqual(['north']);
    expect(sidesBeyond(tile, at(9, 4))).toEqual(['east']);
    expect(sidesBeyond(tile, at(9, 3))).toEqual(['north', 'east']);
    expect(sidesBeyond(tile, at(0, 9))).toEqual(['south', 'west']);
    expect(sidesBeyond(tile, tile)).toEqual([]);
  });

  it('Cover against a Tile: the worked example of a Half-wall on the north Edge', () => {
    const tile = at(4, 4);
    const map = withPiece(open(12, 9), tile, 'north', 'halfWall');
    // Against every Tile in a row further north, also one far to the east of it.
    expect(coverAgainst(map, tile, at(4, 0))).toBe('half');
    expect(coverAgainst(map, tile, at(11, 3))).toBe('half');
    expect(coverAgainst(map, tile, at(0, 3))).toBe('half');
    // None against every Tile of its own row and of the rows further south.
    expect(coverAgainst(map, tile, at(11, 4))).toBe('none');
    expect(coverAgainst(map, tile, at(0, 4))).toBe('none');
    expect(coverAgainst(map, tile, at(4, 8))).toBe('none');
    expect(coverAgainst(map, tile, tile)).toBe('none');
  });

  it('Cover against a Tile: the greatest cover among the sides the other Tile lies beyond', () => {
    const tile = at(4, 4);
    const map = withPiece(withPiece(open(9, 9), tile, 'north', 'halfWall'), tile, 'east', 'wall');
    expect(coverAgainst(map, tile, at(8, 0))).toBe('full');
    expect(coverAgainst(map, tile, at(8, 4))).toBe('full');
    expect(coverAgainst(map, tile, at(0, 0))).toBe('half');
    expect(coverAgainst(map, tile, at(0, 8))).toBe('none');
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

describe('TCOMBAT: Tactical combat in the Session API', () => {
  it('getTacticalOptions: where a Move can end, each with a Path of the least cost that the Move takes', () => {
    const map = withPiece(withTileObject(field(), at(3, 1), 'sandbags'), at(2, 0), 'east', 'wall');
    const state = begun(started(map, 2, 2, 0));
    const actor = combatant(state, 'agents-1');
    const { moves, rotations } = optionsOf(state, actor.id);
    expect(moves.length).toBeGreaterThan(0);
    const ends = new Set<string>();
    for (const move of moves) {
      expect(move.cost).toBeLessThanOrEqual(actor.timeUnits);
      expect(move.timeUnitsLeft).toBe(actor.timeUnits - move.cost);
      expect(move.path.at(-1)).toEqual(move.tile);
      ends.add(`${move.tile.x},${move.tile.y}`);
      // The Move along the Path is allowed and costs what the option says.
      const moved = applied(state, { kind: 'move', combatant: actor.id, path: move.path });
      expect(combatant(moved, actor.id)).toMatchObject({ tile: move.tile, timeUnits: move.timeUnitsLeft });
    }
    // Each Tile once; not its own Tile, not the Tile of another Combatant, and not the Tile of the Sandbags.
    expect(ends.size).toBe(moves.length);
    expect(ends.has('0,0')).toBe(false);
    expect(ends.has('1,0')).toBe(false);
    expect(ends.has('3,1')).toBe(false);
    // Every other Facing whose Rotation it has the Time Units for: each costs its 45°.
    expect(rotations.map((rotation) => rotation.facing).sort()).toEqual(
      FACINGS.filter((facing) => facing !== actor.facing).sort(),
    );
    for (const rotation of rotations) {
      expect(rotation.cost).toBe(eighthsBetween(actor.facing, rotation.facing) * RULES.rotationCost);
    }
  });

  it('getTacticalOptions: no Path is cheaper than the one returned', () => {
    // Every Tile a Move ends on is reached from one of the Tiles around it, by a Step, at no less than its cost.
    const map = withPiece(withTileObject(field(), at(3, 1), 'sandbags'), at(2, 0), 'east', 'wall');
    const state = begun(started(map, 1, 1));
    const { moves } = optionsOf(state, 'agents-1');
    const costs = new Map(moves.map((move) => [`${move.tile.x},${move.tile.y}`, move.cost]));
    costs.set('0,0', 0);
    for (const move of moves) {
      for (const [key, cost] of costs) {
        const [x, y] = key.split(',').map(Number);
        const step = groundStep(groundOf(state), at(x!, y!), move.tile, RULES);
        if (step !== null) {
          expect(move.cost).toBeLessThanOrEqual(cost + step.cost);
        }
      }
    }
  });

  it('getTacticalOptions: outside the Tactical phase of its side a Combatant can do nothing', () => {
    const placing = started();
    expect(optionsOf(placing, 'agents-1')).toEqual({ moves: [], rotations: [] });
    expect(optionsOf(begun(placing), 'enemies-1')).toEqual({ moves: [], rotations: [] });
    expect(reasonOf(tacticalOptions(placing, 'nobody'))).toBe('unknown_combatant');
  });

  it('getTacticalOptions: only the Rotations the Combatant has the Time Units for', () => {
    const state = { ...begun(started(field(), 1, 1, 0)), rules: { ...RULES, rotationCost: 1200 } };
    // 40 Time Units pay for three times 45° at 12 each, to either side.
    expect(
      optionsOf(state, 'agents-1')
        .rotations.map((rotation) => rotation.cost)
        .sort(),
    ).toEqual([1200, 1200, 2400, 2400, 3600, 3600].sort());
  });

  it('getTacticalOutlook: the cover of each side of a Tile, and whom it sees with what cover', () => {
    // A Half-wall on the east Edge of the Tile in column 5 of row 1, and a Wall that hides the Tile from the south.
    let map = withPiece(field(), at(5, 1), 'east', 'halfWall');
    map = withPiece(map, at(5, 1), 'south', 'wall');
    let state = started(map, 1, 2);
    // One Enemy in row 0, facing west toward the Tile; the other moved out of sight behind a Wall of its own.
    state = applied(state, { kind: 'place', combatant: 'enemies-1', tile: at(10, 0), facing: 'west' });
    state = applied(state, { kind: 'place', combatant: 'enemies-2', tile: at(10, 3), facing: 'east' });
    const outlook = tacticalOutlook(state, 'agents', at(5, 1)) as TacticalOutlook;
    expect(outlook.cover).toEqual({ north: 'none', east: 'half', south: 'full', west: 'none' });
    expect(outlook.sighted).toEqual([
      { combatant: 'enemies-1', cover: 'half', inItsCone: true },
      // The Tile lies behind an Enemy that faces east, and beyond the east side and the south side of the Tile.
      { combatant: 'enemies-2', cover: 'full', inItsCone: false },
    ]);
    // A Wall on the west Edge of the second Enemy cuts its Line of sight.
    const hidden = { ...state, map: withPiece(map, at(10, 3), 'west', 'wall') };
    const blocked = tacticalOutlook(withWalledRow(hidden), 'agents', at(5, 1)) as TacticalOutlook;
    expect(blocked.sighted.map((sighting) => sighting.combatant)).toEqual(['enemies-1']);
    // The outlook of the other side from the same Tile names Agents.
    const theirs = tacticalOutlook(state, 'enemies', at(5, 1)) as TacticalOutlook;
    expect(theirs.sighted.map((sighting) => sighting.combatant)).toEqual(['agents-1']);
    expect(reasonOf(tacticalOutlook(state, 'agents', at(99, 99)))).toBe('malformed_input');
  });

  it('serves a Tactical combat of the Game build through session.combatSimulator, with its parameters', async () => {
    const { engine } = await startEngine();
    const tools = engine.session.combatSimulator;
    const map = ok(tools.getCombatMaps())[0]!;
    const parameters = gdrs.tacticalCombatParameters;
    const setup = { map, agents: combatants(2, 61), enemies: combatants(3, 0) };
    const state = ok(tools.startTacticalCombat(setup));
    // It needs no Current campaign.
    expect(ok(engine.session.getStatus()).hasCurrentCampaign).toBe(false);
    expect(state.rules).toEqual(tacticalRulesOf(parameters));
    expect(state.combatants.map((item) => item.id)).toEqual([
      'agents-1',
      'agents-2',
      'enemies-1',
      'enemies-2',
      'enemies-3',
    ]);
    // Maximum Time Units, by the formula on the values of the Game build.
    const sum = parameters.timeUnitsBase + 61 * parameters.timeUnitsPerSpeed;
    expect(combatant(state, 'agents-1').maxTimeUnits).toBe(Math.floor(sum / 10) * 10);
    expect(combatant(state, 'enemies-1').maxTimeUnits).toBe(parameters.timeUnitsBase);
    // The same rules as the functions the operations call.
    const first = ok(tools.applyTacticalAction(state, { kind: 'begin' }));
    expect(first).toEqual(applyTacticalAction(state, { kind: 'begin' }));
    expect(ok(tools.getTacticalOptions(first, 'agents-1'))).toEqual(tacticalOptions(first, 'agents-1'));
    const tile = combatant(first, 'agents-1').tile;
    expect(ok(tools.getTacticalOutlook(first, 'agents', tile))).toEqual(
      tacticalOutlook(first, 'agents', tile),
    );
    // A rejection says why, and the operations keep nothing: the state handed in is unchanged.
    const rejection = tools.applyTacticalAction(first, { kind: 'begin' });
    expect(rejection.ok).toBe(false);
    expect(!rejection.ok && rejection.error.reason).toBe('placement_ended');
    expect(first.stage).toBe('rounds');
    const invalid = tools.startTacticalCombat({ ...setup, map: open(4, 4) });
    expect(!invalid.ok && invalid.error.reason).toBe('invalid_combat_map');
  });

  it('never lets a Combatant spend more Time Units than it has, whatever is tried', () => {
    // A fixed run of Tactical actions drawn from the options, and of others that may be rejected.
    const map = builtInCombatMaps(gdrs)[0]!;
    let state = begun(started(map, 4, 4));
    let pick = 7;
    const next = (bound: number): number => {
      // A small generator of whole numbers, the same in every run.
      pick = (pick * 1103515245 + 12345) % 2147483648;
      return pick % bound;
    };
    let accepted = 0;
    for (let count = 0; count < 300; count += 1) {
      const side = state.phase!;
      const actors = state.combatants.filter((item) => item.side === side);
      const actor = actors[next(actors.length)]!;
      const options = optionsOf(state, actor.id);
      const choice = next(10);
      let action: TacticalAction;
      if (choice === 0) {
        action = { kind: 'endPhase' };
      } else if (choice <= 5 && options.moves.length > 0) {
        action = { kind: 'move', combatant: actor.id, path: options.moves[next(options.moves.length)]!.path };
      } else if (choice <= 7) {
        // A Rotation it may not have the Time Units for.
        action = { kind: 'rotate', combatant: actor.id, facing: FACINGS[next(8)]! };
      } else {
        // A Path of Steps taken blindly, which the rules may not allow.
        const path = Array.from({ length: 1 + next(12) }, (_, index) =>
          at(actor.tile.x + index + 1, actor.tile.y),
        );
        action = { kind: 'move', combatant: actor.id, path };
      }
      const result = applyTacticalAction(state, action);
      if (isRejection(result)) {
        continue;
      }
      accepted += 1;
      for (const item of result.combatants) {
        expect(item.timeUnits).toBeGreaterThanOrEqual(0);
        expect(item.timeUnits).toBeLessThanOrEqual(item.maxTimeUnits);
        // Time Units are always a whole multiple of 0.1.
        expect(item.timeUnits % 10).toBe(0);
      }
      // No two Combatants on one Tile.
      expect(new Set(result.combatants.map((item) => `${item.tile.x},${item.tile.y}`)).size).toBe(
        result.combatants.length,
      );
      expect(tacticalCombatStateOf(result)).toEqual(result);
      state = result;
    }
    expect(accepted).toBeGreaterThan(100);
  });
});

/** A state on which the Enemy in row 3 is walled in from the west along its whole column. */
function withWalledRow(state: TacticalCombatState): TacticalCombatState {
  let map = state.map;
  for (let y = 0; y < map.height; y += 1) {
    if (y !== 0) {
      map = withPiece(map, at(10, y), 'west', 'wall');
    }
  }
  return { ...state, map };
}

describe('TCOMBAT: TacticalCombatParameters', () => {
  const defective = (property: string, value: unknown): void => {
    const files = structuredClone(RAW_GDR_FILES) as { path: string; gdrs: Record<string, unknown>[] }[];
    const parameters = files
      .flatMap((file) => file.gdrs)
      .find((gdr) => gdr['type'] === 'TacticalCombatParameters')!;
    parameters[property] = value;
    expect(() => buildGdrCatalog(files)).toThrow(EngineDefect);
  };

  it('each cost of the Game build is a number of Time Units, so a whole multiple of 0.1', () => {
    const parameters = gdrs.tacticalCombatParameters;
    for (const value of [
      parameters.timeUnitsBase,
      parameters.stepCost,
      parameters.diagonalStepCost,
      parameters.doorOpeningCost,
      parameters.rotationCost,
    ]) {
      expect(value % 10).toBe(0);
    }
    expect(parameters.stepCost).toBeGreaterThanOrEqual(10);
    expect(parameters.diagonalStepCost).toBeGreaterThanOrEqual(parameters.stepCost);
  });

  it('a value outside what the table permits is a defect of the Game build', () => {
    defective('step_cost', { $decimal: '4.05' });
    defective('step_cost', 0);
    defective('rotation_cost', { $decimal: '0.25' });
    defective('time_units_per_speed', { $decimal: '0.125' });
    defective('time_units_base', -1);
    // A diagonal Step costs at least a straight one.
    defective('diagonal_step_cost', 1);
  });
});
