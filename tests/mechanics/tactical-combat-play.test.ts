/**
 * Tests of TCOMBAT: Combatants, Placement, Time, Step, Rotation, Kneeling and Lean, Tactical orders, Tactical inputs,
 * the End of a Tactical combat, the Tactical log, and Tactical combat in the Session API.
 *
 * Every time and factor of a Tactical combat is a Retunable value, so the tests set them as Fixture values, those of
 * the worked examples of the specification, and derive each expected value from the rule. Most scenes turn the
 * Tactical AI of both sides off, so that each Combatant does only what an Order input has it do.
 */
import { describe, expect, it } from 'vite-plus/test';
import type { CombatMap } from '../../src/engine/index.ts';
import { effectiveSkill } from '../../src/engine/mechanics/agents/agents.ts';
import { damageBounds } from '../../src/engine/mechanics/combat/combat.ts';
import {
  edgeOf,
  startingAreaAt,
  startingAreaTiles,
  withStartingArea,
  withTileObject,
} from '../../src/engine/mechanics/combat-v2/map.ts';
import {
  STEP_TYPES,
  madeRaised,
  stepTypeTimes,
  type StepType,
} from '../../src/engine/mechanics/combat-v2/movement.ts';
import { TICK, aimTime, tileDistance } from '../../src/engine/mechanics/combat-v2/shots.ts';
import {
  ADVANCE_MAX_TICKS,
  advanceTacticalCombat,
  startTacticalCombat,
  middleTiles,
  startingLocation,
  tacticalPath,
  tacticalStateAt,
  type TacticalPath,
} from '../../src/engine/mechanics/combat-v2/tactical-combat.ts';
import {
  combatValuesOf,
  tacticalAiRulesOf,
  tacticalRulesOf,
  timeUnitsOf,
  type TacticalCombatState,
} from '../../src/engine/mechanics/combat-v2/tactical-state.ts';
import { isRejection } from '../../src/engine/result.ts';
import { ok, startEngine } from '../helpers/engine.ts';
import { gdrs } from '../helpers/game.ts';
import {
  CONTENT,
  RULES,
  SEED,
  TEST_CARBINE,
  TEST_RIFLE,
  after,
  applied,
  at,
  begun,
  begunByHand,
  combatant,
  combatants,
  face,
  field,
  firesOf,
  fixedShots,
  goTo,
  open,
  ordered,
  reasonOf,
  rejected,
  shootAt,
  standing,
  started,
  startedAsDrawn,
  startedWith,
  withPiece,
  withValues,
} from '../helpers/tactical-combat.ts';

const A1 = 'agents-1';
const A2 = 'agents-2';
const E1 = 'enemies-1';
const E2 = 'enemies-2';

/** The least and the greatest damage outcome of a hit by a Combatant as `combatants` makes them. */
const BOUNDS = damageBounds(combatants(1)[0]!.effectiveWeaponDamage, gdrs.combatParameters);

/** A Combatant that the least damage outcome of such a hit leaves dead. */
const FRAIL = { currentHealth: BOUNDS.lo, effectiveMaxHealth: BOUNDS.lo };

/** Every shot hits, with the least damage outcome. */
const HITS = fixedShots(true, BOUNDS.lo);

/** When the first Snap shot of a Shoot given at the time 0 to a Combatant with a lowered Test rifle is made. */
const FIRST_FIRE = TEST_RIFLE.raise + aimTime(RULES, TEST_RIFLE, 'snapShot') + TICK;

describe('TCOMBAT: Combatants', () => {
  it('start on Tiles of the Starting area of their side that the seed draws, each with room around it', () => {
    const map = field();
    const seeds = Array.from({ length: 20 }, (_, index) => `placement-${index}`);
    const starts = seeds.map((seed) => startedAsDrawn(map, combatants(2), combatants(2), seed));
    for (const state of starts) {
      expect(state.stage).toBe('placement');
      expect(state.time).toBe(0);
      expect(state.combatants.map((item) => item.id)).toEqual([A1, A2, E1, E2]);
      for (const item of state.combatants) {
        expect(startingAreaAt(map, item.tile)).toBe(item.side);
        // Each faces the middle of the Starting area of the other side, its weapon lowered, with no Tactical order.
        expect(item.facing).toBe(item.side === 'agents' ? 'east' : 'west');
        expect(item).toMatchObject({ raised: false, order: null, action: null, taskTile: item.tile });
        // A Tile leaves it room: no Combatant stands on it or on any of the eight Tiles around it.
        for (const other of state.combatants) {
          if (other !== item) {
            expect(tileDistance(item.tile, other.tile)).toBeGreaterThan(1);
          }
        }
      }
    }
    // One seed gives one start, and other seeds give other Tiles.
    expect(startedAsDrawn(map, combatants(2), combatants(2), seeds[0])).toEqual(starts[0]);
    const tilesOf = (state: TacticalCombatState): string =>
      state.combatants.map((item) => `${item.tile.x},${item.tile.y}`).join(' ');
    expect(new Set(starts.map(tilesOf)).size).toBeGreaterThan(10);
  });

  it('start on any Tile on which no Combatant stands once no Tile leaves them room', () => {
    // A Starting area of 2 columns and 4 rows leaves a third Combatant no room, and 8 Combatants fill it.
    const map = field();
    for (const count of [3, 8]) {
      const state = startedAsDrawn(map, combatants(count), combatants(1));
      const tiles = state.combatants.filter((item) => item.side === 'agents').map((item) => item.tile);
      expect(tiles.every((tile) => startingAreaAt(map, tile) === 'agents')).toBe(true);
      expect(new Set(tiles.map((tile) => `${tile.x},${tile.y}`)).size).toBe(count);
      // The first two were put down with room.
      expect(tileDistance(tiles[0]!, tiles[1]!)).toBeGreaterThan(1);
    }
  });

  /** A Combat map of 12 by 20 Tiles whose Starting areas are its 3 westernmost and its 3 easternmost columns. */
  const strips = (): CombatMap => {
    let map = open(12, 20);
    for (let y = 0; y < 20; y += 1) {
      for (const x of [0, 1, 2]) {
        map = withStartingArea(map, at(x, y), 'agents');
        map = withStartingArea(map, at(9 + x, y), 'enemies');
      }
    }
    return map;
  };

  it('Starting locations: the Tiles of a Starting area at most 6 columns and 6 rows from a Tile of it', () => {
    const area = startingAreaTiles(strips(), 'agents');
    expect(area).toHaveLength(60);
    // Around a Tile in the middle of the strip: 3 columns of the 13 rows from 6 north of it to 6 south of it.
    const middle = startingLocation(area, at(0, 10), 4);
    expect(middle).toHaveLength(39);
    expect(middle.every((tile) => tile.y >= 4 && tile.y <= 16)).toBe(true);
    // Around a Tile at the end of the strip, the Combat map cuts it off.
    expect(startingLocation(area, at(1, 0), 4)).toHaveLength(21);
    // Where those are fewer than 4 Tiles for each Combatant, it reaches further by the least that gives them: 12
    // Combatants need 48 Tiles, which 8 rows either way give and 7 do not.
    expect(startingLocation(area, at(0, 10), 9)).toHaveLength(39);
    expect(startingLocation(area, at(0, 10), 12)).toHaveLength(51);
    // It reaches no further than the whole Starting area.
    expect(startingLocation(area, at(0, 10), 40)).toEqual(area);
    // Start: the Tiles nearest to the middle of the Starting area are the nearest half of them, here 10 of 20 rows.
    const nearest = middleTiles(area);
    expect(nearest).toHaveLength(30);
    expect(nearest.every((tile) => tile.y >= 5 && tile.y <= 14)).toBe(true);
    // Every Tile as near as the farthest of that half is one of them: of 3 Tiles in a row, all are as near as the 2nd.
    expect(middleTiles([at(0, 0), at(1, 0), at(2, 0)])).toEqual([at(0, 0), at(1, 0), at(2, 0)]);
    expect(middleTiles([at(0, 0), at(1, 0), at(2, 0), at(3, 0)])).toEqual([at(1, 0), at(2, 0)]);
  });

  it('start together and spread out, in the Starting location around a Tile near the middle of their Starting area', () => {
    const map = strips();
    const seeds = Array.from({ length: 30 }, (_, index) => `location-${index}`);
    const norths: number[] = [];
    for (const seed of seeds) {
      const state = startedAsDrawn(map, combatants(3), combatants(3), seed);
      for (const side of ['agents', 'enemies'] as const) {
        const tiles = state.combatants.filter((item) => item.side === side).map((item) => item.tile);
        expect(tiles.every((tile) => startingAreaAt(map, tile) === side)).toBe(true);
        // A Starting location spans 13 rows, so no two Combatants of a side start more than 12 rows apart.
        const rows = tiles.map((tile) => tile.y);
        expect(Math.max(...rows) - Math.min(...rows)).toBeLessThanOrEqual(12);
        // Its Tile is one of the 10 middle rows, so the Starting location reaches into every row but the northernmost.
        norths.push(Math.min(...rows));
        // Each has wide room: every other of its side stands more than 2 columns or more than 2 rows away.
        for (const tile of tiles) {
          for (const other of tiles) {
            if (other !== tile) {
              expect(Math.max(Math.abs(tile.x - other.x), Math.abs(tile.y - other.y))).toBeGreaterThan(2);
            }
          }
        }
      }
    }
    // The seed draws the Tile, so the sides do not start in one place.
    expect(new Set(norths).size).toBeGreaterThan(4);
  });

  it('have the values of a Combatant of a Combat, by the rules of Combat', () => {
    const state = startedWith(
      field(),
      combatants(1, { baseSkill: 120, currentHealth: 24, effectiveArmor: 3 }),
      combatants(1, { weapon: TEST_CARBINE.weapon }),
    );
    const agent = combatant(state, A1);
    expect(agent.effectiveSkill).toBe(effectiveSkill(combatValuesOf(agent), gdrs.agentParameters));
    expect([agent.leastDamage, agent.greatestDamage]).toEqual([BOUNDS.lo, BOUNDS.hi]);
    expect(agent).toMatchObject({
      armor: 3,
      currentArmor: 3,
      condition: 'ableToFight',
      handling: TEST_RIFLE,
    });
    // Its Weapon handling is that of its Weapon.
    expect(combatant(state, E1).handling).toEqual(TEST_CARBINE);
  });

  it('are refused where the rules do not allow them', () => {
    const start = (setup: unknown): string => reasonOf(startTacticalCombat(CONTENT, setup));
    const map = field();
    const one = combatants(1);
    expect(start({ map, agents: [], enemies: one, seed: SEED })).toBe('empty_side');
    // The Starting area of a side of the Combat map has 8 Tiles.
    expect(start({ map, agents: combatants(9), enemies: one, seed: SEED })).toBe('no_room_to_stand');
    // A Weapon that no Weapon handling names makes no shot.
    expect(start({ map, agents: combatants(1, { weapon: 'knife' }), enemies: one, seed: SEED })).toBe(
      'no_weapon_handling',
    );
    expect(start({ map, agents: combatants(1, { baseSkill: -1 }), enemies: one, seed: SEED })).toBe(
      'value_out_of_range',
    );
    // A Combat map without Starting areas is not valid.
    expect(start({ map: open(6, 6), agents: one, enemies: one, seed: SEED })).toBe('invalid_combat_map');
    expect(start({ map, agents: one, enemies: one, seed: '' })).toBe('seed_not_permitted');
    expect(start(null)).toBe('malformed_input');
  });
});

describe('TCOMBAT: Placement', () => {
  it('Place: puts a Combatant on any free Tile of the Starting area of its side, with a Facing', () => {
    const state = applied(started(), { kind: 'place', combatant: A1, tile: at(1, 3), facing: 'south' });
    expect(combatant(state, A1)).toMatchObject({ tile: at(1, 3), facing: 'south', taskTile: at(1, 3) });
    const place = (id: string, x: number, y: number, facing = 'south'): string =>
      rejected(state, { kind: 'place', combatant: id, tile: at(x, y), facing });
    expect(place(A1, 2, 0)).toBe('outside_starting_area');
    expect(place(A1, 10, 0)).toBe('outside_starting_area');
    // The second Agent stands there.
    expect(place(A1, 1, 0)).toBe('tile_taken');
    expect(place('agents-9', 1, 1)).toBe('unknown_combatant');
    expect(place(A1, 1, 1, 'up')).toBe('malformed_input');
  });

  it('takes only Place and Begin, and no time passes in it', () => {
    const state = started();
    for (const input of [
      { kind: 'order', combatant: A1, order: face('north') },
      { kind: 'startRetreat' },
      { kind: 'cancelRetreat' },
      { kind: 'setStance', side: 'agents', stance: 'holdPosition' },
      { kind: 'setTacticalAi', side: 'agents', on: false },
    ]) {
      expect(rejected(state, input)).toBe('placement_not_ended');
    }
    expect(reasonOf(advanceTacticalCombat(CONTENT, state, 1))).toBe('placement_not_ended');
  });

  it('Begin: ends Placement and starts the fight at the time 0', () => {
    const placed = applied(started(), { kind: 'place', combatant: A1, tile: at(1, 3), facing: 'south' });
    const state = begun(placed);
    expect(state).toMatchObject({ stage: 'fight', time: 0, aiOn: { agents: true, enemies: true } });
    // The Combatants as Begin found them are kept, so that the Tactical combat is played again.
    expect(state.begun).toEqual(placed.combatants);
    expect(state.log).toEqual([{ time: 0, kind: 'input', input: { kind: 'begin' } }]);
    expect(rejected(state, { kind: 'begin' })).toBe('placement_ended');
    expect(rejected(state, { kind: 'place', combatant: A1, tile: at(0, 0), facing: 'east' })).toBe(
      'placement_ended',
    );
  });

  it('a Tactical combat in which a side has no Combatant Able to fight ends at Begin', () => {
    const state = begun(withValues(started(field(), 1, 1), E1, { healthHundredths: 0 }));
    expect(state).toMatchObject({ stage: 'ended', outcome: 'Won', time: 0 });
  });
});

describe('TCOMBAT: Time', () => {
  it('passes one Tick at a time, of which a Time Unit has 10', () => {
    const state = begunByHand(started());
    expect(after(state, TICK).time).toBe(TICK);
    expect(after(state, 30 * TICK).time).toBe(30 * TICK);
    expect(advanceTacticalCombat(CONTENT, state, 0)).toEqual(state);
    for (const ticks of [-1, 0.5, '3', ADVANCE_MAX_TICKS + 1]) {
      expect(reasonOf(advanceTacticalCombat(CONTENT, state, ticks))).toBe('malformed_input');
    }
    // A time is a whole number of Ticks, and in whole Time Units it is rounded down.
    expect(timeUnitsOf(552)).toBe(55);
    expect(FIRST_FIRE).toBe(61);
    expect(timeUnitsOf(FIRST_FIRE)).toBe(6);
  });

  it('One Tile, several Steps: the Step winner starts its Step, and the others start nothing in that Tick', () => {
    // Two Agents stand one Tile apart, and each is told to go to the Tile between them.
    const placed = standing(started(field(), 2, 1), A2, at(0, 2));
    let state = begunByHand(placed);
    for (const id of [A1, A2]) {
      state = ordered(state, id, goTo(at(0, 1)));
    }
    const next = after(state, TICK);
    const stepping = [A1, A2].filter((id) => combatant(next, id).action?.kind === 'step');
    expect(stepping).toHaveLength(1);
    const winner = stepping[0]!;
    const other = winner === A1 ? A2 : A1;
    expect(combatant(next, other).action).toBeNull();
    // The Step winner derives from the seed alone, so the same Tactical combat has the same one.
    expect(after(state, TICK)).toEqual(next);
    const there = after(state, RULES.standardStep.stepTime);
    expect(combatant(there, winner).tile).toEqual(at(0, 1));
    // No Path leads to a Tile on which a Combatant stands, so the Go to of the other failed.
    expect(combatant(there, other)).toMatchObject({ tile: combatant(placed, other).tile, order: null });
  });
});

describe('TCOMBAT: Step', () => {
  const state = begunByHand(started(field(), 1, 1));

  it('lasts step_time, and until it takes effect the Combatant stands on the Tile it leaves', () => {
    const going = ordered(state, A1, goTo(at(1, 0)));
    expect(combatant(after(going, TICK), A1)).toMatchObject({
      tile: at(0, 0),
      facing: 'east',
      action: {
        kind: 'step',
        started: 0,
        ends: RULES.standardStep.stepTime,
        to: at(1, 0),
        door: null,
        doorOpensAt: null,
      },
    });
    expect(combatant(after(going, RULES.standardStep.stepTime - TICK), A1).tile).toEqual(at(0, 0));
    // The Go to ends when the Combatant stands on the Tile.
    expect(combatant(after(going, RULES.standardStep.stepTime), A1)).toMatchObject({
      tile: at(1, 0),
      action: null,
      order: null,
    });
  });

  it('a diagonal Step lasts diagonal_step_time, and a Step gives the Facing of its direction', () => {
    const going = ordered(state, A1, goTo(at(1, 1)));
    expect(combatant(after(going, TICK), A1)).toMatchObject({
      facing: 'southEast',
      action: { kind: 'step', ends: RULES.standardStep.diagonalStepTime },
    });
    expect(combatant(after(going, RULES.standardStep.diagonalStepTime - TICK), A1).tile).toEqual(at(0, 0));
    expect(combatant(after(going, RULES.standardStep.diagonalStepTime), A1).tile).toEqual(at(1, 1));
  });

  it('Path: a Go to takes a Path of the least time, whose time is the sum of the times of its Steps', () => {
    // The worked example: 3 straight Steps and 2 diagonal Steps.
    const path = tacticalPath(CONTENT, state, A1, at(5, 2), 'standard') as TacticalPath;
    expect(path.time).toBe(3 * RULES.standardStep.stepTime + 2 * RULES.standardStep.diagonalStepTime);
    expect(path.tiles).toHaveLength(5);
    expect(path.tiles.at(-1)).toEqual(at(5, 2));
    const going = ordered(state, A1, goTo(at(5, 2)));
    expect(combatant(after(going, path.time - TICK), A1).tile).not.toEqual(at(5, 2));
    expect(combatant(after(going, path.time), A1)).toMatchObject({ tile: at(5, 2), order: null });
    // The Tile it stands on needs no Step, and no Path leads to a Tile on which a Combatant stands.
    expect(tacticalPath(CONTENT, state, A1, at(0, 0), 'standard')).toEqual({ tiles: [], time: 0 });
    expect(tacticalPath(CONTENT, state, A1, combatant(state, E1).tile, 'standard')).toBeNull();
    expect(reasonOf(tacticalPath(CONTENT, state, 'agents-9', at(1, 1), 'standard'))).toBe(
      'unknown_combatant',
    );
    expect(reasonOf(tacticalPath(CONTENT, state, A1, at(99, 0), 'standard'))).toBe('malformed_input');
  });

  it('Doors: a Step across a Door opens it, which lasts door_opening_time longer, and it stays an Open Door', () => {
    // A line of Walls across the Combat map, with one Door.
    let map = field();
    for (let y = 1; y < map.height; y += 1) {
      map = withPiece(map, at(5, y), 'east', 'wall');
    }
    map = withPiece(map, at(5, 0), 'east', 'door');
    const door = edgeOf(at(5, 0), 'east');
    const through = RULES.standardStep.stepTime + RULES.doorOpeningTime;
    const going = ordered(begunByHand(standing(started(map, 1, 1), A1, at(5, 0))), A1, goTo(at(6, 0)));
    const opening = after(going, RULES.doorOpeningTime - TICK);
    expect(opening.openDoors).toEqual([]);
    expect(combatant(opening, A1).action).toMatchObject({
      kind: 'step',
      door,
      doorOpensAt: RULES.doorOpeningTime,
      ends: through,
    });
    // The Door is an Open Door once door_opening_time of the Step has passed, while the Combatant still stands.
    const opened = after(going, RULES.doorOpeningTime);
    expect(opened.openDoors).toEqual([door]);
    expect(combatant(opened, A1).tile).toEqual(at(5, 0));
    const beyond = after(going, through);
    expect(combatant(beyond, A1).tile).toEqual(at(6, 0));
    // A Step across an Open Door lasts no longer than any other.
    const back = after(ordered(beyond, A1, goTo(at(5, 0))), TICK);
    expect(combatant(back, A1).action).toMatchObject({
      kind: 'step',
      door: null,
      ends: through + RULES.standardStep.stepTime,
    });
    expect(back.openDoors).toEqual([door]);
  });
});

describe('TCOMBAT: Step type', () => {
  const state = begunByHand(started(field(), 1, 1));
  const raised = begunByHand(withValues(started(field(), 1, 1), A1, { raised: true }));
  /** The time a Go to of a Combatant whose weapon is lowered spends before its first Step: that of the Raise. */
  const before = (stepType: StepType): number => (madeRaised(stepType) ? TEST_RIFLE.raise : 0);

  it('a Step lasts the step_time of its Step type, or its diagonal_step_time, and is made by that Step type', () => {
    for (const stepType of STEP_TYPES) {
      const times = stepTypeTimes(RULES, stepType);
      const starts = before(stepType);
      const straight = ordered(state, A1, goTo(at(1, 0), stepType));
      expect(combatant(after(straight, starts + TICK), A1).action, stepType).toEqual({
        kind: 'step',
        stepType,
        started: starts,
        ends: starts + times.stepTime,
        to: at(1, 0),
        door: null,
        doorOpensAt: null,
      });
      expect(combatant(after(straight, starts + times.stepTime - TICK), A1).tile).toEqual(at(0, 0));
      expect(combatant(after(straight, starts + times.stepTime), A1)).toMatchObject({
        tile: at(1, 0),
        order: null,
      });
      const diagonal = ordered(state, A1, goTo(at(1, 1), stepType));
      expect(combatant(after(diagonal, starts + TICK), A1).action, stepType).toMatchObject({
        kind: 'step',
        stepType,
        started: starts,
        ends: starts + times.diagonalStepTime,
      });
    }
  });

  it('Cautious step: a Go to starts with a Raise when the weapon is lowered, and each Step is made with it raised', () => {
    const going = ordered(state, A1, goTo(at(2, 0), 'cautious'));
    expect(combatant(after(going, TICK), A1).action).toEqual({
      kind: 'raise',
      started: 0,
      ends: TEST_RIFLE.raise,
    });
    const first = TEST_RIFLE.raise + RULES.cautiousStep.stepTime;
    for (const time of [TEST_RIFLE.raise + TICK, first, first + TICK]) {
      expect(combatant(after(going, time), A1).raised, `${time}`).toBe(true);
    }
    // The Go to ends with the weapon raised.
    expect(combatant(after(going, first + RULES.cautiousStep.stepTime), A1)).toMatchObject({
      tile: at(2, 0),
      raised: true,
      order: null,
      action: null,
    });
    // A Combatant whose weapon is raised starts with the Step.
    expect(combatant(after(ordered(raised, A1, goTo(at(1, 0), 'cautious')), TICK), A1)).toMatchObject({
      raised: true,
      action: { kind: 'step', stepType: 'cautious', started: 0 },
    });
  });

  it('Standard step and Sprint step: a Go to starts with a Lower when the weapon is raised, and each Step is made with it lowered', () => {
    for (const stepType of ['standard', 'sprint'] as const) {
      const going = ordered(raised, A1, goTo(at(1, 0), stepType));
      expect(combatant(after(going, TICK), A1).action, stepType).toEqual({
        kind: 'lower',
        started: 0,
        ends: TEST_RIFLE.lower,
      });
      expect(combatant(after(going, TEST_RIFLE.lower + TICK), A1), stepType).toMatchObject({
        raised: false,
        action: { kind: 'step', stepType, started: TEST_RIFLE.lower },
      });
      // A Combatant whose weapon is lowered starts with the Step.
      expect(
        combatant(after(ordered(state, A1, goTo(at(1, 0), stepType)), TICK), A1),
        stepType,
      ).toMatchObject({
        raised: false,
        action: { kind: 'step', stepType, started: 0 },
      });
    }
  });

  it('Path: is of the Step type that is asked for, by whose times it has its time', () => {
    for (const stepType of STEP_TYPES) {
      const times = stepTypeTimes(RULES, stepType);
      // The worked example: 3 straight Steps and 2 diagonal Steps.
      const path = tacticalPath(CONTENT, state, A1, at(5, 2), stepType) as TacticalPath;
      expect(path.time, stepType).toBe(3 * times.stepTime + 2 * times.diagonalStepTime);
      expect(path.tiles).toHaveLength(5);
      // A Go to with the Step type takes the time of the Path after the Raise it starts with, when it starts with one.
      const going = ordered(state, A1, goTo(at(5, 2), stepType));
      const there = before(stepType) + path.time;
      expect(combatant(after(going, there - TICK), A1).tile, stepType).not.toEqual(at(5, 2));
      expect(combatant(after(going, there), A1), stepType).toMatchObject({ tile: at(5, 2), order: null });
    }
    for (const stepType of ['crawl', undefined, null]) {
      expect(reasonOf(tacticalPath(CONTENT, state, A1, at(5, 2), stepType))).toBe('malformed_input');
    }
  });

  it('a Step under way keeps its Step type, and the Go to that follows it starts with its own Raise or Lower', () => {
    // A Standard step under way, when the Combatant is given a Go to that names the Cautious step.
    const stepping = after(ordered(state, A1, goTo(at(3, 0))), TICK);
    const careful = ordered(stepping, A1, goTo(at(3, 0), 'cautious'));
    const stepped = RULES.standardStep.stepTime;
    expect(combatant(careful, A1).action).toMatchObject({
      kind: 'step',
      stepType: 'standard',
      ends: stepped,
    });
    expect(combatant(after(careful, stepped), A1)).toMatchObject({
      tile: at(1, 0),
      raised: false,
      action: { kind: 'raise', started: stepped, ends: stepped + TEST_RIFLE.raise },
    });
    expect(combatant(after(careful, stepped + TEST_RIFLE.raise), A1).action).toMatchObject({
      kind: 'step',
      stepType: 'cautious',
      started: stepped + TEST_RIFLE.raise,
      ends: stepped + TEST_RIFLE.raise + RULES.cautiousStep.stepTime,
    });
  });

  it('a Raise under way goes on for a Go to that names the Cautious step, and a Lower for one that names another', () => {
    // A Raise under way for a Face.
    const raising = after(ordered(state, A1, face('east')), TICK);
    const careful = ordered(raising, A1, goTo(at(1, 0), 'cautious'));
    expect(combatant(careful, A1).action).toEqual({ kind: 'raise', started: 0, ends: TEST_RIFLE.raise });
    // So its first Step starts when that of a Go to given at the start would.
    expect(combatant(after(careful, TEST_RIFLE.raise), A1).action).toMatchObject({
      kind: 'step',
      stepType: 'cautious',
      started: TEST_RIFLE.raise,
    });
    // A Lower under way for a Go to.
    const lowering = after(ordered(raised, A1, goTo(at(1, 0))), TICK);
    expect(combatant(ordered(lowering, A1, goTo(at(2, 0), 'sprint')), A1).action).toEqual({
      kind: 'lower',
      started: 0,
      ends: TEST_RIFLE.lower,
    });
    // The other Tactical action is broken off, since the Step type needs the weapon as it is.
    for (const stepType of ['standard', 'sprint'] as const) {
      expect(combatant(ordered(raising, A1, goTo(at(1, 0), stepType)), A1).action, stepType).toBeNull();
    }
    expect(combatant(ordered(lowering, A1, goTo(at(2, 0), 'cautious')), A1).action).toBeNull();
  });

  it('a state holds a Step type for every Step, and Step types whose times are in order', () => {
    const stepping = after(ordered(state, A1, goTo(at(3, 0), 'sprint')), TICK);
    const action = combatant(stepping, A1).action!;
    expect(action).toMatchObject({ kind: 'step', stepType: 'sprint' });
    expect(isRejection(advanceTacticalCombat(CONTENT, stepping, 1))).toBe(false);
    const refused = (value: unknown): string => reasonOf(advanceTacticalCombat(CONTENT, value, 1));
    expect(refused(withValues(stepping, A1, { action: { ...action, stepType: 'crawl' } as never }))).toBe(
      'malformed_input',
    );
    // Each time of the Standard step is at most that of the Cautious step and at least that of the Sprint step.
    const { cautiousStep, standardStep, sprintStep } = RULES;
    const withStandard = (times: typeof standardStep): unknown => ({
      ...stepping,
      rules: { ...RULES, standardStep: times },
    });
    for (const inOrder of [cautiousStep, sprintStep]) {
      expect(isRejection(advanceTacticalCombat(CONTENT, withStandard(inOrder), 1))).toBe(false);
    }
    const outOfOrder = [
      {
        ...standardStep,
        stepTime: cautiousStep.stepTime + 1,
        diagonalStepTime: cautiousStep.diagonalStepTime,
      },
      { ...standardStep, diagonalStepTime: cautiousStep.diagonalStepTime + 1 },
      { ...standardStep, stepTime: sprintStep.stepTime - 1 },
      { ...standardStep, stepTime: sprintStep.stepTime, diagonalStepTime: sprintStep.diagonalStepTime - 1 },
    ];
    for (const times of outOfOrder) {
      expect(refused(withStandard(times)), JSON.stringify(times)).toBe('malformed_input');
    }
  });
});

describe('TCOMBAT: Rotation', () => {
  const state = begunByHand(started(field(), 1, 1));
  const facingsOf = (facing: 'west' | 'north', rotations: number): string[] => {
    const turning = ordered(state, A1, face(facing));
    return Array.from(
      { length: rotations },
      (_, index) => combatant(after(turning, (index + 1) * RULES.rotationTime), A1).facing,
    );
  };

  it('turns 45° in rotation_time, the shorter way round, and clockwise at 180°', () => {
    // The Agent faces east.
    expect(facingsOf('west', 4)).toEqual(['southEast', 'south', 'southWest', 'west']);
    expect(facingsOf('north', 2)).toEqual(['northEast', 'north']);
  });

  it('Face: Rotations until it has the Facing, then a Raise when its weapon is lowered', () => {
    const turning = ordered(state, A1, face('north'));
    const turned = 2 * RULES.rotationTime;
    expect(combatant(after(turning, turned + TICK), A1).action).toEqual({
      kind: 'raise',
      started: turned,
      ends: turned + TEST_RIFLE.raise,
    });
    // The Face ends when it has the Facing and its weapon is raised.
    expect(combatant(after(turning, turned + TEST_RIFLE.raise), A1)).toMatchObject({
      facing: 'north',
      raised: true,
      order: null,
      action: null,
    });
  });
});

describe('TCOMBAT: Kneeling and Lean', () => {
  // The Agent stands at (0,0) and faces east, its weapon lowered; the Enemy stands at (10,0).
  const state = begunByHand(started(field(), 1, 1));
  const { kneelTime, standUpTime, leanTime, rotationTime } = RULES;
  const raised = withValues(state, A1, { raised: true });

  it('Kneel: lasts kneel_time and leaves the Combatant Kneeling, and a Stand up ends that in stand_up_time', () => {
    const kneeling = ordered(raised, A1, face('east', true));
    expect(combatant(after(kneeling, TICK), A1)).toMatchObject({
      kneeling: false,
      action: { kind: 'kneel', started: 0, ends: kneelTime },
    });
    expect(combatant(after(kneeling, kneelTime - TICK), A1).kneeling).toBe(false);
    const down = after(kneeling, kneelTime);
    expect(combatant(down, A1)).toMatchObject({ kneeling: true, action: null, order: null, raised: true });
    const standing = ordered(down, A1, face('east', false));
    expect(combatant(after(standing, TICK), A1)).toMatchObject({
      kneeling: true,
      action: { kind: 'standUp', started: kneelTime, ends: kneelTime + standUpTime },
    });
    expect(combatant(after(standing, standUpTime), A1)).toMatchObject({
      kneeling: false,
      action: null,
      order: null,
    });
  });

  it('Lean out: lasts lean_time and gives the Combatant a Lean, which a Lean back takes away in lean_time', () => {
    const leaning = ordered(raised, A1, face('east', false, 'south'));
    expect(combatant(after(leaning, TICK), A1)).toMatchObject({
      lean: null,
      action: { kind: 'leanOut', started: 0, ends: leanTime, to: 'south' },
    });
    const out = after(leaning, leanTime);
    expect(combatant(out, A1)).toMatchObject({ lean: 'south', action: null, order: null, tile: at(0, 0) });
    const back = ordered(out, A1, face('east', false));
    expect(combatant(after(back, TICK), A1)).toMatchObject({
      lean: 'south',
      action: { kind: 'leanBack', started: leanTime, ends: 2 * leanTime },
    });
    expect(combatant(after(back, leanTime), A1)).toMatchObject({ lean: null, action: null, order: null });
  });

  it('a Combatant has at most one Lean, and may be Kneeling with it', () => {
    const both = after(ordered(raised, A1, face('east', true, 'south')), kneelTime + leanTime);
    expect(combatant(both, A1)).toMatchObject({ kneeling: true, lean: 'south', order: null });
    // A Face that names another Lean has it make a Lean back first, and then the Lean out.
    const other = ordered(both, A1, face('east', true, 'east'));
    expect(combatant(after(other, TICK), A1).action).toMatchObject({ kind: 'leanBack' });
    expect(combatant(after(other, leanTime + TICK), A1)).toMatchObject({
      lean: null,
      action: { kind: 'leanOut', to: 'east' },
    });
    expect(combatant(after(other, 2 * leanTime), A1)).toMatchObject({
      kneeling: true,
      lean: 'east',
      order: null,
    });
  });

  it('Face: a Lean back, a Kneel or a Stand up, Rotations, a Raise, and then the Lean out, each only where it is needed', () => {
    // From its feet, facing east with its weapon lowered, to Kneeling, facing north, with a Lean toward east.
    const facing = ordered(state, A1, face('north', true, 'east'));
    const kinds: string[] = [];
    let now = facing;
    while (combatant(now, A1).order !== null) {
      now = after(now, TICK);
      const kind = combatant(now, A1).action?.kind;
      if (kind !== undefined && kinds.at(-1) !== kind) {
        kinds.push(kind);
      }
    }
    expect(kinds).toEqual(['kneel', 'rotation', 'raise', 'leanOut']);
    // The Face ends when the Combatant is as named and its weapon is raised.
    expect(now.time).toBe(kneelTime + 2 * rotationTime + TEST_RIFLE.raise + leanTime);
    expect(combatant(now, A1)).toMatchObject({
      kneeling: true,
      lean: 'east',
      facing: 'north',
      raised: true,
      action: null,
    });
    // Back: the Lean back, the Stand up, and the Rotations.
    const back = ordered(now, A1, face('east', false));
    expect(combatant(after(back, TICK), A1).action).toMatchObject({ kind: 'leanBack' });
    expect(combatant(after(back, leanTime + TICK), A1).action).toMatchObject({ kind: 'standUp' });
    expect(combatant(after(back, leanTime + standUpTime + TICK), A1).action).toMatchObject({
      kind: 'rotation',
    });
    expect(combatant(after(back, leanTime + standUpTime + 2 * rotationTime), A1)).toMatchObject({
      kneeling: false,
      lean: null,
      facing: 'east',
      raised: true,
      order: null,
    });
    // A Combatant that is as named, its weapon raised, has nothing to make.
    const same = after(ordered(now, A1, face('north', true, 'east')), TICK);
    expect(combatant(same, A1)).toMatchObject({ order: null, action: null });
  });

  it('Lean out: across an Edge with no Edge piece or one whose Height is None, toward a Tile without a Tile object', () => {
    // A Face fails when the rules do not allow its Lean out: toward the rim of the Combat map.
    const failed = after(ordered(raised, A1, face('east', false, 'north')), TICK);
    expect(combatant(failed, A1)).toMatchObject({ lean: null, order: null, action: null });
    let map = withPiece(field(), at(2, 2), 'north', 'halfWall');
    map = withPiece(map, at(2, 2), 'east', 'doorway');
    map = withTileObject(map, at(2, 3), 'sandbags');
    const there = begunByHand(standing(started(map, 1, 1), A1, at(2, 2), { raised: true }));
    const leans = (lean: 'north' | 'east' | 'south' | 'west') =>
      combatant(after(ordered(there, A1, face('east', false, lean)), leanTime), A1).lean;
    expect(leans('north')).toBeNull();
    expect(leans('south')).toBeNull();
    expect(leans('east')).toBe('east');
    expect(leans('west')).toBe('west');
    // What comes before the Lean out is made first, and the Face fails when the Lean out would start.
    const lowered = begunByHand(standing(started(map, 1, 1), A1, at(2, 2)));
    const kneeling = ordered(lowered, A1, face('east', true, 'north'));
    expect(combatant(after(kneeling, kneelTime + TEST_RIFLE.raise), A1)).toMatchObject({
      kneeling: true,
      raised: true,
      order: { kind: 'face' },
    });
    expect(combatant(after(kneeling, kneelTime + TEST_RIFLE.raise + TICK), A1)).toMatchObject({
      kneeling: true,
      lean: null,
      order: null,
      action: null,
    });
  });

  it('No Step: a Go to starts with a Lean back when the Combatant has a Lean and a Stand up when it is Kneeling', () => {
    const down = withValues(raised, A1, { kneeling: true, lean: 'south' });
    const going = ordered(down, A1, goTo(at(1, 0)));
    expect(combatant(after(going, TICK), A1).action).toMatchObject({ kind: 'leanBack' });
    expect(combatant(after(going, leanTime + TICK), A1).action).toMatchObject({ kind: 'standUp' });
    expect(combatant(after(going, leanTime + standUpTime + TICK), A1).action).toMatchObject({
      kind: 'lower',
    });
    const stepping = leanTime + standUpTime + TEST_RIFLE.lower;
    expect(combatant(after(going, stepping + TICK), A1)).toMatchObject({
      kneeling: false,
      lean: null,
      raised: false,
      tile: at(0, 0),
      action: { kind: 'step', to: at(1, 0), started: stepping },
    });
    expect(combatant(after(going, stepping + RULES.standardStep.stepTime), A1)).toMatchObject({
      tile: at(1, 0),
      order: null,
    });
    // With the Cautious step, the Raise follows the Stand up.
    const lowered = withValues(state, A1, { kneeling: true });
    const careful = ordered(lowered, A1, goTo(at(1, 0), 'cautious'));
    expect(combatant(after(careful, TICK), A1).action).toMatchObject({ kind: 'standUp' });
    expect(combatant(after(careful, standUpTime + TICK), A1).action).toMatchObject({ kind: 'raise' });
    expect(combatant(after(careful, standUpTime + TEST_RIFLE.raise + TICK), A1).action).toMatchObject({
      kind: 'step',
      stepType: 'cautious',
    });
  });

  it('a Kneel, a Stand up, a Lean out, and a Lean back are broken off in any Tick, and take no effect', () => {
    const kneeling = after(ordered(raised, A1, face('east', true)), kneelTime - TICK);
    expect(combatant(kneeling, A1).action).toMatchObject({ kind: 'kneel' });
    const shooting = ordered(kneeling, A1, shootAt(E1));
    expect(combatant(shooting, A1)).toMatchObject({ kneeling: false, action: null });
    expect(combatant(after(shooting, TICK), A1).action).toMatchObject({ kind: 'aim' });
    const leaning = after(ordered(raised, A1, face('east', false, 'south')), leanTime - TICK);
    expect(combatant(ordered(leaning, A1, face('east', false)), A1)).toMatchObject({
      lean: null,
      action: null,
    });
    const up = after(ordered(withValues(raised, A1, { kneeling: true }), A1, face('east', false)), TICK);
    expect(combatant(up, A1).action).toMatchObject({ kind: 'standUp' });
    expect(combatant(ordered(up, A1, shootAt(E1)), A1)).toMatchObject({ kneeling: true, action: null });
    const back = after(ordered(withValues(raised, A1, { lean: 'south' }), A1, face('east', false)), TICK);
    expect(combatant(back, A1).action).toMatchObject({ kind: 'leanBack' });
    expect(combatant(ordered(back, A1, shootAt(E1)), A1)).toMatchObject({ lean: 'south', action: null });
    // One that the new Tactical order would start as well goes on.
    const again = ordered(kneeling, A1, face('north', true));
    expect(combatant(again, A1).action).toMatchObject({ kind: 'kneel', started: 0 });
    expect(combatant(after(again, TICK), A1).kneeling).toBe(true);
  });

  it('a state of an older format is no state of a Tactical combat', () => {
    expect(state.format).toBe(7);
    expect(isRejection(advanceTacticalCombat(CONTENT, state, 1))).toBe(false);
    for (const format of [6, 5, 8]) {
      expect(reasonOf(advanceTacticalCombat(CONTENT, { ...state, format }, 1))).toBe('malformed_input');
    }
    // Each Combatant of a state says whether it is Kneeling and which Lean it has.
    const refused = (values: object): string =>
      reasonOf(advanceTacticalCombat(CONTENT, withValues(state, A1, values as never), 1));
    expect(refused({ kneeling: 'yes' })).toBe('malformed_input');
    expect(refused({ lean: 'northEast' })).toBe('malformed_input');
    expect(refused({ settled: { target: E1, spread: -1 } })).toBe('malformed_input');
  });
});

describe('TCOMBAT: Tactical orders', () => {
  const state = begunByHand(started(field(), 2, 1));
  const raise = { kind: 'raise', started: 0, ends: TEST_RIFLE.raise };

  it('a Tactical action under way goes on where the new Tactical order would start that same one', () => {
    // A Raise under way for a Face, when the Combatant is given a Shoot at a target in its Field of view. The second
    // Agent stands between the first and the Enemy, so it is the one with a Line of fire.
    const raising = after(ordered(state, A2, face('east')), TICK);
    expect(combatant(raising, A2).action).toEqual(raise);
    const shooting = ordered(raising, A2, shootAt(E1));
    expect(combatant(shooting, A2)).toMatchObject({
      action: raise,
      order: { kind: 'shoot', target: E1, by: 'input', given: TICK },
    });
    // So its first shot is made when one of a Shoot given at the start would be.
    const fired = after(shooting, FIRST_FIRE - TICK, fixedShots(false));
    expect(firesOf(fired).map((fire) => fire.time)).toEqual([FIRST_FIRE]);
  });

  it('otherwise it is broken off where that is allowed, and its time is lost', () => {
    const raising = after(ordered(state, A1, face('east')), TICK);
    const going = ordered(raising, A1, goTo(at(3, 3)));
    expect(combatant(going, A1).action).toBeNull();
    expect(combatant(after(going, TEST_RIFLE.raise), A1).raised).toBe(false);
  });

  it('a Step is never broken off: it takes effect first', () => {
    const stepping = after(ordered(state, A1, goTo(at(0, 3))), TICK);
    const facing = ordered(stepping, A1, face('west'));
    expect(combatant(facing, A1).action).toMatchObject({ kind: 'step', to: at(0, 1) });
    const done = after(facing, RULES.standardStep.stepTime - TICK);
    expect(combatant(done, A1)).toMatchObject({ tile: at(0, 1), facing: 'south', action: null });
    expect(combatant(after(done, TICK), A1).action).toMatchObject({ kind: 'rotation', to: 'southWest' });
  });

  it('Go to: a Lower when its weapon is raised, then the Steps', () => {
    const raised = begunByHand(withValues(started(field(), 1, 1), A1, { raised: true }));
    const going = ordered(raised, A1, goTo(at(1, 0)));
    expect(combatant(after(going, TICK), A1).action).toEqual({
      kind: 'lower',
      started: 0,
      ends: TEST_RIFLE.lower,
    });
    expect(combatant(after(going, TEST_RIFLE.lower + RULES.standardStep.stepTime), A1)).toMatchObject({
      tile: at(1, 0),
      raised: false,
    });
  });

  it('Go to fails when no Path leads to the Tile', () => {
    // The second Agent stands on the Tile.
    const failed = after(ordered(state, A1, goTo(at(1, 0))), TICK);
    expect(combatant(failed, A1)).toMatchObject({ tile: at(0, 0), order: null, action: null });
  });

  it('Go to waits for the Combatant that is leaving the Tile its next Step goes to', () => {
    const leaving = after(ordered(state, A2, goTo(at(2, 0))), TICK);
    const following = ordered(leaving, A1, goTo(at(1, 0)));
    expect(combatant(after(following, RULES.standardStep.stepTime - 2 * TICK), A1)).toMatchObject({
      action: null,
      order: { kind: 'goTo' },
    });
    // The Step of the second Agent takes effect at step_time, and the first Agent starts its own in the next Tick.
    expect(combatant(after(following, RULES.standardStep.stepTime), A1).action).toMatchObject({
      kind: 'step',
      started: RULES.standardStep.stepTime,
      to: at(1, 0),
    });
  });
});

describe('TCOMBAT: Tactical inputs', () => {
  const state = begunByHand(
    startedWith(
      field(),
      [...combatants(1), ...combatants(1, { weapon: TEST_CARBINE.weapon })],
      combatants(2),
    ),
  );

  it('Order: is refused where the rules do not allow the Tactical order', () => {
    const order = (id: string, value: unknown): string =>
      rejected(state, { kind: 'order', combatant: id, order: value });
    expect(order('agents-9', face('north'))).toBe('unknown_combatant');
    expect(order(A1, { kind: 'fly' })).toBe('malformed_input');
    expect(order(A1, { kind: 'goTo', tile: at(99, 0), stepType: 'standard' })).toBe('malformed_input');
    // A Go to names a Tile and a Step type.
    expect(order(A1, { kind: 'goTo', tile: at(4, 4) })).toBe('malformed_input');
    expect(order(A1, { kind: 'goTo', tile: at(4, 4), stepType: 'crawl' })).toBe('malformed_input');
    expect(order(A1, shootAt(A2))).toBe('not_of_the_other_side');
    expect(order(A1, shootAt('enemies-9'))).toBe('unknown_combatant');
    // The Weapon handling of the Test carbine offers no Aimed shot.
    expect(order(A2, shootAt(E1, 'aimedShot'))).toBe('shot_type_not_offered');
    // A Face names a Facing, whether to be Kneeling, and a Lean or none.
    expect(order(A1, { kind: 'face', facing: 'north' })).toBe('malformed_input');
    expect(order(A1, { kind: 'face', facing: 'north', kneeling: false })).toBe('malformed_input');
    expect(order(A1, { kind: 'face', facing: 'north', kneeling: false, lean: 'northEast' })).toBe(
      'malformed_input',
    );
    expect(order(A1, { kind: 'face', facing: 'up', kneeling: false, lean: null })).toBe('malformed_input');
    expect(order(A1, null)).toBe('no_tactical_order');
    const blocked = begunByHand(started(withTileObject(field(), at(5, 5), 'sandbags'), 1, 1));
    expect(rejected(blocked, { kind: 'order', combatant: A1, order: goTo(at(5, 5)) })).toBe('tile_not_open');
  });

  it('Order: a Combatant that is not Able to fight has no Tactical order and is the target of no shot', () => {
    const fallen = withValues(state, E2, { healthHundredths: 0 });
    expect(rejected(fallen, { kind: 'order', combatant: E2, order: face('north') })).toBe(
      'not_able_to_fight',
    );
    expect(rejected(fallen, { kind: 'order', combatant: A1, order: shootAt(E2) })).toBe(
      'target_not_able_to_fight',
    );
  });

  it('Order: takes from a Combatant the Tactical order it has', () => {
    const raising = after(ordered(state, A1, face('east')), TICK);
    expect(combatant(ordered(raising, A1, null), A1)).toMatchObject({ order: null, action: null });
  });

  it('are kept with their time, and one that is rejected changes nothing', () => {
    const later = after(state, 5 * TICK);
    const input = { kind: 'order', combatant: A1, order: goTo(at(4, 4)) } as const;
    const next = applied(later, input);
    expect(next.inputs.at(-1)).toEqual({ time: 5 * TICK, input });
    expect(next.log.at(-1)).toEqual({ time: 5 * TICK, kind: 'input', input });
    expect(next.time).toBe(later.time);
    expect(rejected(later, { kind: 'dance' })).toBe('malformed_input');
  });

  it('Start retreat and Cancel retreat: start and end the retreat of the Agents side', () => {
    expect(rejected(state, { kind: 'cancelRetreat' })).toBe('not_retreating');
    const retreating = applied(state, { kind: 'startRetreat' });
    expect(retreating.retreating).toBe(true);
    expect(rejected(retreating, { kind: 'startRetreat' })).toBe('already_retreating');
    expect(applied(retreating, { kind: 'cancelRetreat' }).retreating).toBe(false);
  });
});

describe('TCOMBAT: End of a Tactical combat', () => {
  it('Won: no Enemy is Able to fight', () => {
    const shooting = ordered(
      begunByHand(startedWith(field(), combatants(1), combatants(1, FRAIL))),
      A1,
      shootAt(E1),
    );
    expect(after(shooting, FIRST_FIRE - TICK, HITS).stage).toBe('fight');
    const ended = after(shooting, FIRST_FIRE, HITS);
    expect(ended).toMatchObject({ stage: 'ended', outcome: 'Won', time: FIRST_FIRE });
    expect(combatant(ended, E1).condition).toBe('dead');
    // Tactical log: every Tactical input from Begin on, every Fire, and the end, each with its time.
    expect(ended.log.map((entry) => [entry.time, entry.kind])).toEqual([
      [0, 'input'],
      [0, 'input'],
      [0, 'input'],
      [0, 'input'],
      [FIRST_FIRE, 'fire'],
      [FIRST_FIRE, 'end'],
    ]);
    expect(ended.log.at(-1)).toEqual({ time: FIRST_FIRE, kind: 'end', outcome: 'Won' });
    // After its end a Tactical combat takes no Tactical input, and no time passes in it.
    expect(after(ended, 100 * TICK)).toEqual(ended);
    expect(rejected(ended, { kind: 'startRetreat' })).toBe('tactical_combat_ended');
  });

  it('Wiped: no Agent is Able to fight', () => {
    const shooting = ordered(
      begunByHand(startedWith(field(), combatants(1, FRAIL), combatants(1))),
      E1,
      shootAt(A1),
    );
    expect(after(shooting, FIRST_FIRE, HITS)).toMatchObject({
      stage: 'ended',
      outcome: 'Wiped',
      time: FIRST_FIRE,
    });
  });

  it('Retreated: the Agents retreat, and each Able to fight stands on their Starting area and makes no Step', () => {
    // The first Agent stands two Tiles outside the Starting area of the Agents' side.
    let state = applied(begunByHand(standing(started(field(), 2, 1), A1, at(3, 0))), {
      kind: 'startRetreat',
    });
    expect(after(state, 20 * TICK).stage).toBe('fight');
    const time = (tacticalPath(CONTENT, state, A1, at(1, 1), 'standard') as TacticalPath).time;
    state = ordered(state, A1, goTo(at(1, 1)));
    expect(after(state, time - TICK).stage).toBe('fight');
    expect(after(state, time)).toMatchObject({ stage: 'ended', outcome: 'Retreated', time });
    // A Cancel retreat input ends the retreat, so the Agents stay.
    const staying = applied(after(state, time - TICK), { kind: 'cancelRetreat' });
    expect(after(staying, 20 * TICK).stage).toBe('fight');
  });

  it('Out of time: at time_limit the Tactical combat ends, and the Combat outcome is Retreated', () => {
    const timeLimit = 50 * TICK;
    const content = { ...CONTENT, rules: { ...RULES, timeLimit } };
    const state = begunByHand(startedWith(field(), combatants(1), combatants(1), SEED, content));
    expect(after(state, timeLimit - TICK).stage).toBe('fight');
    expect(after(state, timeLimit + 5 * TICK)).toMatchObject({
      stage: 'ended',
      outcome: 'Retreated',
      time: timeLimit,
    });
  });
});

describe('TCOMBAT: Tactical log', () => {
  /** A Tactical combat of two Combatants a side that the Tactical AI plays to its end. */
  const played = (seed: string) =>
    after(begun(startedWith(field(), combatants(2), combatants(2), seed)), 40_000);

  it('Seed: the same seed and the same Tactical inputs give the same Tactical combat', () => {
    const first = played(SEED);
    expect(first.stage).toBe('ended');
    expect(played(SEED)).toEqual(first);
    // Every random outcome derives from the seed, so with another seed the shots end at other points.
    const endsOf = (state: TacticalCombatState) =>
      firesOf(state).flatMap((fire) => fire.shots.map((shot) => shot.at));
    expect(endsOf(first).length).toBeGreaterThan(0);
    expect(endsOf(played('another seed'))).not.toEqual(endsOf(first));
    // The Ticks are the same whether they are asked for at once or a few at a time.
    let stepwise = begun(startedWith(field(), combatants(2), combatants(2), SEED));
    while (stepwise.stage === 'fight') {
      stepwise = after(stepwise, 25 * TICK);
    }
    expect(stepwise).toEqual(first);
  });

  it('Played again: each state the Tactical combat went through follows from its state', () => {
    const start = begun(started(field(), 2, 2));
    const sent = ordered(after(start, 30 * TICK), A1, goTo(at(4, 6)));
    const held = applied(after(sent, 50 * TICK), {
      kind: 'setStance',
      side: 'enemies',
      stance: 'holdPosition',
    });
    const last = after(held, 150 * TICK);
    // The state at a time is the state after every Tactical input made at that time.
    for (const earlier of [start, sent, held, last]) {
      expect(tacticalStateAt(CONTENT, last, earlier.time)).toEqual(earlier);
    }
    expect(tacticalStateAt(CONTENT, last, 55 * TICK)).toEqual(after(sent, 25 * TICK));
    expect(reasonOf(tacticalStateAt(CONTENT, last, last.time + TICK))).toBe('value_out_of_range');
    expect(reasonOf(tacticalStateAt(CONTENT, last, TICK / 2))).toBe('value_out_of_range');
    expect(reasonOf(tacticalStateAt(CONTENT, started(), 0))).toBe('placement_not_ended');
  });

  it('Played again: a fight with a Go to of each Step type follows from its state', () => {
    const start = begunByHand(started(field(), 2, 2));
    const cautious = ordered(after(start, 10 * TICK), A1, goTo(at(4, 6), 'cautious'));
    const sprint = ordered(after(cautious, 60 * TICK), A2, goTo(at(5, 1), 'sprint'));
    // Each of the two is given a Go to of another Step type while it makes a Step.
    const standard = ordered(after(sprint, 45 * TICK), A1, goTo(at(2, 5), 'standard'));
    const changed = ordered(after(standard, 30 * TICK), A2, goTo(at(7, 3), 'cautious'));
    const last = after(changed, 200 * TICK);
    for (const earlier of [start, cautious, sprint, standard, changed, last]) {
      expect(tacticalStateAt(CONTENT, last, earlier.time)).toEqual(earlier);
    }
    // The Tactical log holds the Step type of each Go to, and the states it gives hold Steps of each Step type.
    const named = last.log.flatMap((entry) =>
      entry.kind === 'input' && entry.input.kind === 'order' && entry.input.order?.kind === 'goTo'
        ? [entry.input.order.stepType]
        : [],
    );
    expect(named).toEqual(['cautious', 'sprint', 'standard', 'cautious']);
    const made = new Set<StepType>();
    for (let time = 0; time <= last.time; time += 5 * TICK) {
      const then = tacticalStateAt(CONTENT, last, time) as TacticalCombatState;
      for (const item of then.combatants) {
        if (item.action?.kind === 'step') {
          made.add(item.action.stepType);
        }
      }
    }
    expect([...made].sort()).toEqual([...STEP_TYPES].sort());
  });
});

describe('TCOMBAT: Tactical combat in the Session API', () => {
  it('starts, steers, and reads a Tactical combat with what the Game build holds', async () => {
    const { engine } = await startEngine();
    const simulator = engine.session.combatSimulator;
    const map = ok(simulator.getCombatMaps())[0]!;
    const weapon = ok(simulator.getWeaponHandlings())[0]!.weapon;
    const setup = { map, agents: combatants(2, { weapon }), enemies: combatants(2, { weapon }), seed: SEED };
    const placement = ok(simulator.startTacticalCombat(setup));
    // The state holds the values of the two parameter GDRs of the Game build.
    expect(placement.rules).toEqual(tacticalRulesOf(gdrs.tacticalCombatParameters));
    expect(placement.ai).toEqual(tacticalAiRulesOf(gdrs.tacticalAiParameters));
    const start = ok(simulator.applyTacticalInput(placement, { kind: 'begin' }));
    const state = ok(simulator.advanceTacticalCombat(start, 20));
    expect(state.time).toBe(20 * TICK);
    const tile = combatant(state, A1).tile;
    expect(ok(simulator.getTileScores(state, A1)).tiles[0]!.tile).toEqual(tile);
    expect(ok(simulator.getTacticalPath(state, A1, tile, 'standard'))).toEqual({ tiles: [], time: 0 });
    expect(ok(simulator.getTacticalShots(state, A1, tile))).toBeInstanceOf(Array);
    const outlook = ok(simulator.getTacticalOutlook(state, A1, tile));
    expect(outlook.sides.north).toEqual({ height: expect.anything(), leanOut: expect.any(Boolean) });
    expect(outlook.sighted).toBeInstanceOf(Array);
    expect(ok(simulator.getTacticalBodies(state)).map((body) => body.combatant)).toEqual(
      state.combatants.map((item) => item.id),
    );
    expect(ok(simulator.getTacticalStateAt(state, state.time))).toEqual(state);
    expect(ok(simulator.getWatchedTiles(state, { combatant: A1 }))).toContainEqual({ tile, watchers: 1 });
    expect(ok(simulator.getSightLines(state, A1))).toBeInstanceOf(Array);
    // What the rules do not allow comes back as an error that names its reason.
    const refused = simulator.applyTacticalInput(state, { kind: 'begin' });
    expect(refused.ok ? null : [refused.error.code, refused.error.reason]).toEqual([
      'rejected',
      'placement_ended',
    ]);
    const malformed = simulator.advanceTacticalCombat(state, -1);
    expect(malformed.ok ? null : malformed.error.code).toBe('invalid_input');
  });

  it('fights a Tactical combat on every Combat map of the Game build, from a Starting location of each side', async () => {
    const { engine } = await startEngine();
    const simulator = engine.session.combatSimulator;
    const weapon = ok(simulator.getWeaponHandlings())[0]!.weapon;
    for (const map of ok(simulator.getCombatMaps())) {
      // The Starting area of each side is 4 Tiles deep along the whole west or east side of the Combat map, less
      // the Tiles that hold a Tile object.
      const depth = (tile: { readonly x: number }, side: 'agents' | 'enemies'): number =>
        side === 'agents' ? tile.x : map.width - 1 - tile.x;
      for (const side of ['agents', 'enemies'] as const) {
        const area = startingAreaTiles(map, side);
        expect(area.length, `${map.name}, ${side}`).toBeGreaterThan(4 * map.height - 4);
        expect(area.length, `${map.name}, ${side}`).toBeLessThanOrEqual(4 * map.height);
        expect(area.every((tile) => depth(tile, side) < 4)).toBe(true);
      }
      const setup = {
        map,
        agents: combatants(4, { weapon }),
        enemies: combatants(4, { weapon }),
        seed: SEED,
      };
      const start = ok(
        simulator.applyTacticalInput(ok(simulator.startTacticalCombat(setup)), { kind: 'begin' }),
      );
      const state = ok(simulator.advanceTacticalCombat(start, 200));
      expect(state.stage === 'ended' || state.time === 200 * TICK, map.name).toBe(true);
    }
  });
});
