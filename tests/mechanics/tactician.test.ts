/**
 * Tests of TAI, Tactician of a side: the Fire teams, the Pathfinder, Bounding overwatch, the Sheltered Tiles, and the
 * decisions of a side, which are made one after another.
 *
 * Every number the Tactician settles by is a Retunable value, so the tests set them as Fixture values and derive each
 * expected value from the rule. Nothing of who wins is expected.
 */
import { describe, expect, it } from 'vite-plus/test';
import { directionStep } from '../../src/engine/mechanics/combat-v2/bodies.ts';
import {
  leansPastCorner,
  wouldHaveInSight,
  sheltersAgainst,
} from '../../src/engine/mechanics/combat-v2/geometry.ts';
import { tileIndex } from '../../src/engine/mechanics/combat-v2/ground.ts';
import { DIRECTIONS, type CombatMap, type TilePosition } from '../../src/engine/mechanics/combat-v2/map.ts';
import { TICK, tileDistance } from '../../src/engine/mechanics/combat-v2/shots.ts';
import type { TileScores } from '../../src/engine/mechanics/combat-v2/tactical-ai.ts';
import {
  tacticians,
  tileScores,
  type TacticalContent,
} from '../../src/engine/mechanics/combat-v2/tactical-combat.ts';
import { simOf } from '../../src/engine/mechanics/combat-v2/tactical-sim.ts';
import type { Stance, TacticalCombatState } from '../../src/engine/mechanics/combat-v2/tactical-state.ts';
import {
  AI,
  CONTENT,
  RULES,
  SEED,
  TEST_RIFLE,
  after,
  applied,
  at,
  begun,
  combatant,
  combatants,
  field,
  fixedShots,
  goTo,
  ordered,
  reasonOf,
  scene,
  standing,
  started,
  startedWith,
  withPiece,
  withValues,
  layout,
  open,
  withArea,
  withObject,
  type Placed,
} from '../helpers/tactical-combat.ts';

const A1 = 'agents-1';
const A2 = 'agents-2';
const A3 = 'agents-3';
const A4 = 'agents-4';
const E1 = 'enemies-1';

const MISSES = fixedShots(false);

const ENEMIES_BY_HAND = { kind: 'setTacticalAi', side: 'enemies', on: false } as const;

/** Fixture values with which no side is in Bounding overwatch, so that each Combatant decides by its Tile scores alone. */
const UNBOUND: TacticalContent = { ...CONTENT, ai: { ...AI, boundingOverwatchDistance: 0 } };

const scoresOf = (state: TacticalCombatState, id: string): TileScores =>
  tileScores(CONTENT, state, id) as TileScores;

const sameTile = (a: TilePosition, b: TilePosition): boolean => a.x === b.x && a.y === b.y;

const isCandidate = (scores: TileScores, tile: TilePosition): boolean =>
  scores.tiles.some((item) => sameTile(item.tile, tile));

const withStance = (state: TacticalCombatState, id: string, stance: Stance): TacticalCombatState =>
  applied(state, { kind: 'setStance', combatant: id, stance });

/** A state on which some Combatants are dead. */
const fallen = (state: TacticalCombatState, ids: readonly string[]): TacticalCombatState =>
  ids.reduce((next, id) => withValues(next, id, { healthHundredths: 0 }), state);

const agentsOf = (state: TacticalCombatState) => state.combatants.filter((item) => item.side === 'agents');

/** The state after each of a number of Ticks in which no shot hits, the first of them the state itself. */
function ticked(state: TacticalCombatState, ticks: number): TacticalCombatState[] {
  const states = [state];
  for (let passed = 0; passed < ticks; passed += 1) {
    states.push(after(states.at(-1)!, TICK, MISSES));
  }
  return states;
}

describe('TAI: Fire teams', () => {
  it('the worked example: a side of 8 has 2 Fire teams of 4 and one of 99 has 25, 24 of 4 and one of 3, and the odd ones make the first Bound', () => {
    // fire_team_size as the worked example has it. The Starting areas take 8 Agents and 99 Enemies, near enough for
    // both sides to start Bounding overwatch at Begin.
    const content: TacticalContent = { ...CONTENT, ai: { ...AI, fireTeamSize: 4 } };
    let map = open(24, 12);
    for (let y = 0; y < 10; y += 1) {
      for (let x = 0; x < 10; x += 1) {
        map = withArea(map, at(12 + x, y), 'enemies');
      }
    }
    for (let y = 0; y < 4; y += 1) {
      map = withArea(withArea(map, at(0, y), 'agents'), at(1, y), 'agents');
    }
    const state = begun(startedWith(map, combatants(8), combatants(99), SEED, content), content);
    for (const [side, count] of [
      ['agents', 8],
      ['enemies', 99],
    ] as const) {
      const own = state.combatants.filter((item) => item.side === side);
      expect(own).toHaveLength(count);
      // As many Fire teams as the Combatants divided by fire_team_size and rounded up, and at least 2, to which they
      // belong in turn, in the order of the side.
      const teams = Math.max(2, Math.ceil(count / content.ai.fireTeamSize));
      expect(own.map((item) => item.fireTeam)).toEqual(own.map((_, place) => place % teams));
      // The odd Fire teams, i.e. the first, the third, and so on, make the first Bound.
      expect(own.map((item) => item.task)).toEqual(
        own.map((item) => (item.fireTeam % 2 === 0 ? 'bounding' : 'overwatching')),
      );
    }
    const sizes = (side: 'agents' | 'enemies'): number[] => {
      const counted = new Map<number, number>();
      for (const item of state.combatants.filter((each) => each.side === side)) {
        counted.set(item.fireTeam, (counted.get(item.fireTeam) ?? 0) + 1);
      }
      return [...counted.values()].sort((a, b) => a - b);
    };
    expect(sizes('agents')).toEqual([4, 4]);
    expect(sizes('enemies')).toEqual([3, ...Array.from({ length: 24 }, () => 4)]);
  });

  it('are divided anew once no Combatant of one is Able to fight and at least two of the other are', () => {
    // The Tactician of the Agents' side acts after each Tick, and the Enemy does nothing.
    const state = applied(begun(started(field(), 4, 1)), ENEMIES_BY_HAND);
    const lost = after(fallen(state, [A1, A3]), TICK, MISSES);
    expect([A2, A4].map((id) => combatant(lost, id).fireTeam)).toEqual([0, 1]);
    // A Fire team that still has a Combatant Able to fight stays as it is.
    const hurt = after(fallen(state, [A1]), TICK, MISSES);
    expect([A2, A3, A4].map((id) => combatant(hurt, id).fireTeam)).toEqual([1, 0, 1]);
    // One Combatant alone stays in its Fire team.
    const alone = after(fallen(state, [A1, A3, A4]), TICK, MISSES);
    expect(combatant(alone, A2).fireTeam).toBe(1);
  });

  it('are divided anew, those that go forward first, once no Combatant of one half goes forward and at least two of the other do', () => {
    const state = applied(begun(started(field(), 4, 1)), ENEMIES_BY_HAND);
    expect([A1, A2, A3, A4].map((id) => combatant(state, id).fireTeam)).toEqual([0, 1, 0, 1]);
    // The first Fire team, of the first and the third, falls back, so A2 and A4 go forward and are split.
    const back = withStance(withStance(state, A1, 'fallBack'), A3, 'fallBack');
    expect([A2, A4, A1, A3].map((id) => combatant(back, id).fireTeam)).toEqual([0, 1, 0, 1]);
    // A half that still has one that goes forward stays as it is.
    const one = withStance(state, A1, 'fallBack');
    expect([A1, A2, A3, A4].map((id) => combatant(one, id).fireTeam)).toEqual([0, 1, 0, 1]);
  });
});

describe('TAI: Pathfinder', () => {
  const pathfinderOf = (state: TacticalCombatState): string | null => state.tacticians.agents.pathfinder;
  const seeds = Array.from({ length: 16 }, (_, index) => `pathfinder-${index}`);

  it('is drawn at Begin, from the seed, among the Combatants of its side with the Stance Advance', () => {
    expect(pathfinderOf(started(field(), 3, 3))).toBeNull();
    const drawn = seeds.map((seed) =>
      pathfinderOf(begun(startedWith(field(), combatants(3), combatants(3), seed))),
    );
    expect(new Set(drawn)).toEqual(new Set([A1, A2, A3]));
    // One seed gives one Pathfinder.
    expect(pathfinderOf(begun(startedWith(field(), combatants(3), combatants(3), seeds[0])))).toBe(drawn[0]);
    // A Combatant that has the Stance Fall back at Begin is never drawn.
    const wounded = [...combatants(1, { currentHealth: 1 }), ...combatants(1)];
    for (const seed of seeds) {
      expect(pathfinderOf(begun(startedWith(field(), wounded, combatants(1), seed)))).toBe(A2);
    }
  });

  it('is drawn again once it no longer has Advance or is not Able to fight, and no side need have one', () => {
    const state = begun(started(field(), 2, 2));
    const first = pathfinderOf(state)!;
    const other = first === A1 ? A2 : A1;
    // The Tactician acts after a Tactical input made in the fight.
    const held = withStance(state, first, 'holdPosition');
    expect(pathfinderOf(held)).toBe(other);
    expect(pathfinderOf(withStance(held, other, 'fallBack'))).toBeNull();
    // And after a Tick.
    expect(pathfinderOf(after(fallen(state, [first]), TICK, MISSES))).toBe(other);
    // It acts only while the Tactical AI of its side is on.
    const off = applied(state, { kind: 'setTacticalAi', side: 'agents', on: false });
    expect(pathfinderOf(withStance(off, first, 'holdPosition'))).toBe(first);
  });

  it('Pull: Advance draws every Combatant of a side the way its Pathfinder would go', () => {
    // A line of Walls with a Doorway in row 1 and one in row 6 hides the Enemy from every Agent. The first Agent stands
    // near the northern Doorway, the second near the southern one, and the third between them. No side is in Bounding overwatch.
    let map = field();
    for (let y = 0; y < map.height; y += 1) {
      map = withPiece(map, at(5, y), 'east', y === 1 || y === 6 ? 'doorway' : 'wall');
    }
    const placed = scene(
      map,
      [{ tile: at(2, 1) }, { tile: at(2, 6) }, { tile: at(2, 3) }],
      [{ tile: at(10, 3) }],
    );
    const state = applied(begun({ ...placed, ai: UNBOUND.ai }), ENEMIES_BY_HAND);
    const led = (pathfinder: string): TacticalCombatState => ({
      ...state,
      tacticians: { ...state.tacticians, agents: { ...state.tacticians.agents, pathfinder } },
    });
    const pullOf = (of: TacticalCombatState, tile: TilePosition): number =>
      scoresOf(of, A3).tiles.find((item) => sameTile(item.tile, tile))!.pull;
    // With the first Agent as the Pathfinder the third is drawn north, and with the second south.
    expect(pullOf(led(A1), at(2, 2))).toBeGreaterThan(0);
    expect(pullOf(led(A1), at(2, 4))).toBeLessThan(0);
    expect(pullOf(led(A2), at(2, 2))).toBeLessThan(0);
    expect(pullOf(led(A2), at(2, 4))).toBeGreaterThan(0);
    // The way is that of the Pathfinder alone: for the Pathfinder itself it leads to the Doorway nearest to it.
    expect(scoresOf(led(A2), A2).tiles.find((item) => sameTile(item.tile, at(2, 5)))!.pull).toBeLessThan(0);
    expect(scoresOf(led(A1), A1).tiles.find((item) => sameTile(item.tile, at(2, 2)))!.pull).toBeLessThan(0);
  });
});

/** The least distance between an Agent and an Enemy, in Tiles. */
const nearest = (state: TacticalCombatState): number =>
  Math.min(
    ...agentsOf(state).flatMap((agent) =>
      state.combatants
        .filter((item) => item.side === 'enemies')
        .map((enemy) => tileDistance(agent.tile, enemy.tile)),
    ),
  );

describe('TAI: Bounding overwatch', () => {
  /** 4 Agents and 2 Enemies that stand still, 29 Tiles apart on an open field, as each Tick of 200 Time Units left it. */
  const states = ticked(applied(begun(started(field(32), 4, 2)), ENEMIES_BY_HAND), 2000);
  const first = states.findIndex((state) => state.tacticians.agents.bounding !== null);
  /**
   * Whether an Agent on that field has something to overwatch: with a shelter_field_of_fire of 0, whether an Enemy lies
   * within bounding_overwatch_distance of it.
   */
  const near = (state: TacticalCombatState, item: (typeof state.combatants)[number]): boolean =>
    state.combatants.some(
      (enemy) =>
        enemy.side === 'enemies' && tileDistance(item.tile, enemy.tile) <= AI.boundingOverwatchDistance,
    );
  /** The Task of an Agent of a side in Bounding overwatch on that field, by the Fire team that makes the Bound. */
  const taskIn = (
    state: TacticalCombatState,
    item: (typeof state.combatants)[number],
    team: number,
  ): string => (item.fireTeam === team || !near(state, item) ? 'bounding' : 'overwatching');

  it('a side goes forward by the decisions of each Combatant until one of them is near an opponent', () => {
    expect(first).toBeGreaterThan(0);
    const before = states[first - 1]!;
    const going = states[first]!;
    expect(nearest(before)).toBeGreaterThan(AI.boundingOverwatchDistance);
    expect(nearest(going)).toBeLessThanOrEqual(AI.boundingOverwatchDistance);
    // Until then every Combatant is Advancing, and none has a move of a Bound to make or keeps its Tile.
    for (const state of states.slice(0, first)) {
      expect(agentsOf(state).every((item) => item.task === 'advancing')).toBe(true);
      expect(agentsOf(state).every((item) => item.boundFrom === null)).toBe(true);
    }
    expect(scoresOf(before, A1).bound).toBeNull();
    // The first Fire team makes the first Bound: its Combatants are Bounding, and so is each of the second that has
    // nothing to overwatch, while the others of the second are Overwatching, and a decision falls due at once for every
    // Combatant.
    expect(going.tacticians.agents).toMatchObject({ bounding: 0, boundSince: going.time });
    for (const item of agentsOf(going)) {
      const task = taskIn(going, item, 0);
      expect(item.task).toBe(task);
      expect(item.boundFrom).toEqual(task === 'bounding' ? item.tile : null);
      expect(item.ai.decideAt).not.toBeNull();
      expect(item.ai.decideAt).toBeLessThanOrEqual(going.time);
    }
    // It is in Bounding overwatch from then until the Tactical combat ends.
    expect(states.slice(first).every((state) => state.tacticians.agents.bounding !== null)).toBe(true);
    // The Tactician of a side acts only while the Tactical AI of its side is on.
    expect(states.every((state) => state.tacticians.enemies.bounding === null)).toBe(true);
  });

  it('the Fire teams make Bounds in turn, and only a Bounding Combatant that has not made its move of the Bound sets off', () => {
    const going = states.slice(first);
    const starts = going.filter(
      (state, place) =>
        place === 0 || state.tacticians.agents.boundSince !== going[place - 1]!.tacticians.agents.boundSince,
    );
    expect(starts.length).toBeGreaterThan(4);
    starts.forEach((state, place) => {
      const team = place % 2;
      expect(state.tacticians.agents).toMatchObject({ bounding: team, boundSince: state.time });
      for (const item of agentsOf(state)) {
        // Each Combatant of the Fire team that starts its Bound, and each with nothing to overwatch, is Bounding, and has
        // not made its move of the Bound, which starts from the Tile it stands on; each of the other is Overwatching.
        const task = taskIn(state, item, team);
        expect(item.task).toBe(task);
        expect(item.boundFrom).toEqual(task === 'bounding' ? item.tile : null);
        // End of a Bound: each Combatant of the Fire team that made the last Bound has its weapon raised.
        if (place > 0 && task === 'overwatching') {
          expect(item.raised).toBe(true);
        }
      }
      if (place > 0) {
        expect(state.time - starts[place - 1]!.time).toBeGreaterThanOrEqual(AI.boundPause);
      }
    });
    // Of the Combatants that have something to overwatch from the start of Bounding overwatch on, every Step that starts
    // since is that of a Bounding one that has not made its move of the Bound.
    const throughout = agentsOf(going[0]!)
      .map((item) => item.id)
      .filter((id) => going.every((state) => near(state, combatant(state, id))));
    expect(throughout.length).toBeGreaterThan(0);
    let steps = 0;
    for (const state of going) {
      for (const item of agentsOf(state)) {
        if (
          item.action?.kind === 'step' &&
          item.action.started > going[0]!.time &&
          throughout.includes(item.id)
        ) {
          steps += 1;
          expect(item.fireTeam).toBe(state.tacticians.agents.bounding);
          expect(item.boundFrom).not.toBeNull();
        }
      }
    }
    expect(steps).toBeGreaterThan(0);
  });

  it('a Combatant overwatches only while an opponent is within bounding_overwatch_distance of it and the Field of fire of its Tile is at least shelter_field_of_fire; otherwise it is Bounding', () => {
    // A long Wall on the east side of column 12, with a Doorway at its north end. The Agents of the odd Fire team stand
    // east of it, 15 Tiles from the Enemy. Of the even Fire team, the first stands at its foot on the west side, 17
    // Tiles from the Enemy, where it sees none of the ground east of the Wall, and the second 27 Tiles from the Enemy.
    let walled = field(32);
    for (let y = 0; y < walled.height; y += 1) {
      walled = withPiece(walled, at(12, y), 'east', y === 0 ? 'doorway' : 'wall');
    }
    const FOOT = at(12, 3);
    const FAR = at(2, 6);
    const placed = (content: TacticalContent): TacticalCombatState =>
      applied(
        begun(
          scene(
            walled,
            [{ tile: at(14, 3) }, { tile: FOOT }, { tile: at(14, 5) }, { tile: FAR }],
            [{ tile: at(29, 3) }],
            SEED,
            content,
          ),
          content,
        ),
        ENEMIES_BY_HAND,
      );
    const tasksOf = (state: TacticalCombatState): string[] =>
      [A1, A2, A3, A4].map((id) => combatant(state, id).task);
    const ready: TacticalContent = { ...CONTENT, ai: { ...AI, shelterFieldOfFire: 10 } };
    const state = placed(ready);
    expect(state.tacticians.agents.bounding).toBe(0);
    expect(agentsOf(state).map((item) => item.fireTeam)).toEqual([0, 1, 0, 1]);
    const foot = tileScores(ready, state, A2) as TileScores;
    expect([...foot.tiles, ...foot.others].find((item) => sameTile(item.tile, FOOT))!.fieldOfFire).toBe(0);
    // Both of the even Fire team have nothing to overwatch, so they are Bounding with a move of the Bound to make,
    // from where they stand.
    expect(tasksOf(state)).toEqual(['bounding', 'bounding', 'bounding', 'bounding']);
    for (const [id, tile] of [
      [A2, FOOT],
      [A4, FAR],
    ] as const) {
      expect(combatant(state, id).boundFrom).toEqual(tile);
      expect((tileScores(ready, state, id) as TileScores).bound).toBe('moveToMake');
    }
    // With a shelter_field_of_fire of 0, the one at the foot of the Wall is Overwatching; the other is still too far,
    // until bounding_overwatch_distance reaches it.
    expect(tasksOf(placed(CONTENT))).toEqual(['bounding', 'overwatching', 'bounding', 'bounding']);
    const farther: TacticalContent = { ...CONTENT, ai: { ...AI, boundingOverwatchDistance: 30 } };
    expect(tasksOf(placed(farther))).toEqual(['bounding', 'overwatching', 'bounding', 'overwatching']);
  });

  it('a Bounding Combatant with nothing to overwatch makes one move of the Bound after another, and no Bound waits for it', () => {
    // On a long open field three Agents stand 14 to 16 Tiles from an Enemy that stands still, and the fourth, of the
    // even Fire team, 71 Tiles from it, so that it has nothing to overwatch.
    const placed = scene(
      field(80),
      [{ tile: at(60, 3) }, { tile: at(60, 5) }, { tile: at(62, 3) }, { tile: at(5, 4) }],
      [{ tile: at(76, 3) }],
    );
    const states = ticked(applied(begun(placed), ENEMIES_BY_HAND), 1500);
    expect(agentsOf(states[0]!).map((item) => item.task)).toEqual([
      'bounding',
      'overwatching',
      'bounding',
      'bounding',
    ]);
    const boundStarted = (place: number): boolean =>
      states[place]!.tacticians.agents.boundSince !== states[place - 1]!.tacticians.agents.boundSince;
    // When the Go to of a move ends, it starts its next move from that Tile at once, with no Bound started between.
    const restarts = states.filter((state, place) => {
      if (place === 0 || boundStarted(place)) {
        return false;
      }
      const was = combatant(states[place - 1]!, A4).boundFrom;
      const now = combatant(state, A4).boundFrom;
      return was !== null && now !== null && !sameTile(was, now);
    });
    expect(restarts.length).toBeGreaterThan(1);
    for (const state of restarts) {
      const item = combatant(state, A4);
      expect(item.boundFrom).toEqual(item.tile);
      expect(item.ai.decideAt).toBeLessThanOrEqual(state.time);
    }
    // A Bound ends while it has not made its move.
    const ends = states.flatMap((_, place) => (place > 0 && boundStarted(place) ? [place] : []));
    expect(ends.some((place) => combatant(states[place - 1]!, A4).boundFrom !== null)).toBe(true);
  });

  /**
   * Two Agents, of which the first has not made its move of the Bound, 24 Tiles from an Enemy that stands still: within
   * bounding_overwatch_distance, and beyond the range of 20 of the Test rifle.
   */
  const FROM = at(5, 3);
  const COVERING = at(5, 6);
  const going = (): TacticalCombatState =>
    applied(
      begun(scene(field(32), [{ tile: FROM }, { tile: COVERING }], [{ tile: at(29, 3) }])),
      ENEMIES_BY_HAND,
    );

  it('Candidate Tiles of a Combatant that has not made its move of the Bound: within bound_reach of where it started, and nearer to where it is drawn', () => {
    const state = going();
    expect(state.tacticians.agents).toMatchObject({ bounding: 0, boundSince: 0 });
    expect(combatant(state, A1).boundFrom).toEqual(FROM);
    const scores = scoresOf(state, A1);
    expect(scores.bound).toBe('moveToMake');
    // On an open field the way between two Tiles is that of the diagonal Steps and then the straight ones.
    const way = (tile: TilePosition): number => {
      const [dx, dy] = [Math.abs(tile.x - FROM.x), Math.abs(tile.y - FROM.y)];
      return (
        Math.min(dx, dy) * RULES.standardStep.diagonalStepTime +
        Math.abs(dx - dy) * RULES.standardStep.stepTime
      );
    };
    expect(scores.tiles.every((item) => way(item.tile) <= AI.boundReach)).toBe(true);
    const steps = AI.boundReach / RULES.standardStep.stepTime;
    expect(isCandidate(scores, at(FROM.x + steps, FROM.y))).toBe(true);
    // A Path of at most reach_time leads one Step further, and bound_reach does not.
    expect((steps + 1) * RULES.standardStep.stepTime).toBeLessThanOrEqual(AI.reachTime);
    expect(isCandidate(scores, at(FROM.x + steps + 1, FROM.y))).toBe(false);
    // With Advance and a way left of more than 0, it weighs only Tiles from which the way left is less, so
    // neither a Tile behind it nor the Tile it stands on.
    expect(scores.tiles.every((item) => item.pull >= 0)).toBe(true);
    expect(
      scores.tiles.find((item) => sameTile(item.tile, at(FROM.x + steps, FROM.y)))!.pull,
    ).toBeGreaterThan(0);
    expect(isCandidate(scores, at(FROM.x - 1, FROM.y))).toBe(false);
    expect(isCandidate(scores, FROM)).toBe(false);
    expect(sameTile(scores.chosen, FROM)).toBe(false);
  });

  it('Candidate Tiles of a move of the Bound: a Sheltered Tile from which the way left is at most bound_detour more than from where it stands', () => {
    // Sandbags south-west of the Bounding Agent: the Tile west of them shelters it against the Enemy, and lies
    // further than its own Tile from where the Agent is drawn. With a pull_weight of 0.10 the Pull of a Tile is the
    // way left from the Tile the Agent stands on − the way left from the Tile, so it shows how much further that is.
    const SHELTER = at(FROM.x - 1, FROM.y + 3);
    const map = withObject(field(32), at(FROM.x, FROM.y + 3));
    const state = applied(
      begun(scene(map, [{ tile: FROM }, { tile: COVERING }], [{ tile: at(29, 3) }])),
      ENEMIES_BY_HAND,
    );
    const detouring = (boundDetour: number): TileScores =>
      scoresOf({ ...state, ai: { ...state.ai, pullWeight: 10, boundDetour } }, A1);
    const wide = detouring(1000);
    expect(wide.bound).toBe('moveToMake');
    const further = -wide.tiles.find((item) => sameTile(item.tile, SHELTER))!.pull;
    expect(further).toBeGreaterThan(0);
    // It goes from cover to cover, so it weighs only that Sheltered Tile, which a Bound may now end on.
    expect(wide.tiles.map((item) => item.tile)).toEqual([SHELTER]);
    expect(detouring(further).tiles.map((item) => item.tile)).toEqual([SHELTER]);
    // Beyond bound_detour, as with none, it is no Candidate Tile, and the Agent weighs the Tiles nearer to where it is
    // drawn.
    for (const boundDetour of [further - 1, 0]) {
      const scores = detouring(boundDetour);
      expect(isCandidate(scores, SHELTER)).toBe(false);
      expect(scores.tiles.length).toBeGreaterThan(1);
      expect(scores.tiles.every((item) => item.pull > 0)).toBe(true);
    }
  });

  it('Keeping its Tile: an Overwatching Combatant weighs only the Tile it stands on', () => {
    const state = going();
    const scores = scoresOf(state, A2);
    expect(scores.bound).toBe('keepsTile');
    expect(scores.tiles.map((item) => item.tile)).toEqual([COVERING]);
    expect(scores.chosen).toEqual(COVERING);
    // It kneels there with its weapon raised while the other Fire team makes its Bound.
    const later = after(state, RULES.kneelTime + TEST_RIFLE.raise + 2 * TICK, MISSES);
    expect(combatant(later, A2)).toMatchObject({ tile: COVERING, kneeling: true, raised: true });
    expect(combatant(later, A1).action).toMatchObject({ kind: 'step' });
  });

  it('Keeping its Tile: in the open, it also weighs the Tiles with a greater Shelter within shelter_reach', () => {
    // Sandbags two Tiles east of the Overwatching Agent: the Tile between them shelters it against the Enemy.
    const BEHIND = at(COVERING.x + 1, COVERING.y);
    const map = withObject(field(32), at(COVERING.x + 2, COVERING.y));
    const fight = (tile: TilePosition): TacticalCombatState =>
      applied(begun(scene(map, [{ tile: FROM }, { tile }], [{ tile: at(29, 3) }])), ENEMIES_BY_HAND);
    // A state holds the values of the fight.
    const withReach = (state: TacticalCombatState): TacticalCombatState => ({
      ...state,
      ai: { ...state.ai, shelterBonus: 50, shelterReach: 3 * RULES.standardStep.stepTime },
    });
    const state = fight(COVERING);
    const scores = scoresOf(withReach(state), A2);
    expect(scores.bound).toBe('keepsTile');
    expect(scores.tiles[0]!.tile).toEqual(COVERING);
    expect(isCandidate(scores, BEHIND)).toBe(true);
    // No Tile in the open is one of them.
    expect(isCandidate(scores, at(COVERING.x + 1, COVERING.y - 1))).toBe(false);
    expect(isCandidate(scores, at(COVERING.x - 1, COVERING.y))).toBe(false);
    expect(scores.chosen).toEqual(BEHIND);
    // With the least shelter_reach no Step fits, so it weighs only the Tile it stands on.
    expect(scoresOf(state, A2).tiles.map((item) => item.tile)).toEqual([COVERING]);
    // On a Sheltered Tile it weighs no other Tile.
    const sheltered = scoresOf(withReach(fight(BEHIND)), A2);
    expect(sheltered.bound).toBe('keepsTile');
    expect(sheltered.tiles.map((item) => item.tile)).toEqual([BEHIND]);
  });

  it('a Bounding Combatant has made its move of the Bound once its Go to ends, or once an Order input gives it a Tactical order', () => {
    const state = going();
    const walking = after(state, TICK, MISSES);
    const order = combatant(walking, A1).order!;
    expect(order).toMatchObject({ kind: 'goTo', by: 'ai' });
    expect(combatant(walking, A1).boundFrom).toEqual(FROM);
    // Until it stands on the Tile that its Go to names, it has not made its move of the Bound, from the Tile it started on.
    const walk = ticked(walking, AI.boundReach / TICK + 100);
    const there = walk.findIndex((item) => combatant(item, A1).boundFrom === null);
    expect(there).toBeGreaterThan(0);
    expect(order.kind === 'goTo' && sameTile(combatant(walk[there]!, A1).tile, order.tile)).toBe(true);
    for (const item of walk.slice(0, there)) {
      expect(combatant(item, A1).boundFrom).toEqual(FROM);
    }
    // An Order input ends it at once.
    expect(combatant(ordered(state, A1, goTo(at(6, 3))), A1).boundFrom).toBeNull();
  });

  /** Fixture values with a commitment_margin that no Tile of an open field reaches, so that a Combatant keeps its Tile. */
  const STAYING: TacticalContent = { ...CONTENT, ai: { ...AI, commitmentMargin: 10_000 } };

  /** One Agent and one Enemy in the open, in range of each other, with the values of `content`; the Enemy does nothing. */
  const alone = (content: TacticalContent): TacticalCombatState =>
    applied(
      begun(startedWith(field(), combatants(1), combatants(1), SEED, content), content),
      ENEMIES_BY_HAND,
      content,
    );

  it('a Bounding Combatant has made its move of the Bound once a decision has it keep the Tile it stands on', () => {
    // No Tile is better by commitment_margin, so the Agent stays: it kneels, and then it shoots.
    const state = alone(STAYING);
    expect(combatant(state, A1).boundFrom).toEqual(at(0, 0));
    expect(scoresOf(state, A1).chosen).toEqual(at(0, 0));
    expect(combatant(after(state, TICK, MISSES, STAYING), A1)).toMatchObject({
      boundFrom: null,
      order: { kind: 'face', kneeling: true, lean: null },
    });
    // Once it kneels with its weapon raised, its Face ends, and reaction_delay later a Reaction has it shoot.
    const ready = RULES.kneelTime + TEST_RIFLE.raise;
    expect(combatant(after(state, ready + AI.reactionDelay + TICK, MISSES, STAYING), A1)).toMatchObject({
      kneeling: true,
      order: { kind: 'shoot', target: E1 },
    });
  });

  it('End of a Bound: the next Fire team starts its Bound once bound_pause has passed and each Bounding Combatant has raised its weapon', () => {
    // One Agent makes up the only Fire team of its side that has a Combatant, so that Fire team starts its Bound every time.
    const state = alone(STAYING);
    // It keeps its Tile in the first Tick, where it kneels, and has its weapon raised long before bound_pause has
    // passed.
    const ready = RULES.kneelTime + TEST_RIFLE.raise;
    expect(ready).toBeLessThan(AI.boundPause);
    expect(after(state, AI.boundPause - TICK, MISSES, STAYING).tacticians.agents).toMatchObject({
      bounding: 0,
      boundSince: 0,
    });
    const next = after(state, AI.boundPause, MISSES, STAYING);
    expect(next.tacticians.agents).toMatchObject({ bounding: 0, boundSince: AI.boundPause });
    expect(combatant(next, A1).boundFrom).toEqual(at(0, 0));
    // With an bound_pause of one Tick, the change-over waits for the Raise.
    const content = { ...STAYING, ai: { ...STAYING.ai, boundPause: TICK } };
    const quick = alone(content);
    const raising = after(quick, ready - TICK, MISSES, content);
    expect(combatant(raising, A1)).toMatchObject({ raised: false, boundFrom: null });
    expect(raising.tacticians.agents.boundSince).toBe(0);
    const raised = after(quick, ready, MISSES, content);
    expect(combatant(raised, A1).raised).toBe(true);
    expect(raised.tacticians.agents.boundSince).toBe(ready);
  });

  it('a Falling back Combatant takes no part when its side is in Bounding overwatch', () => {
    const state = going();
    // The Bounding Agent no longer has a move of the Bound to make, and the Overwatching Agent does not keep its Tile.
    const back = withStance(state, A1, 'fallBack');
    expect(combatant(back, A1).boundFrom).toBeNull();
    expect(scoresOf(back, A1).bound).toBeNull();
    const covering = scoresOf(withStance(state, A2, 'fallBack'), A2);
    expect(covering.bound).toBeNull();
    expect(covering.tiles.length).toBeGreaterThan(1);
    // No Fire team waits for it: the other Fire team starts its Bound once bound_pause has passed.
    expect(after(back, AI.boundPause - TICK, MISSES).tacticians.agents).toMatchObject({
      bounding: 0,
      boundSince: 0,
    });
    const next = after(back, AI.boundPause, MISSES);
    expect(next.tacticians.agents).toMatchObject({ bounding: 1, boundSince: AI.boundPause });
    expect(combatant(next, A2).boundFrom).toEqual(COVERING);
    expect(combatant(next, A1).boundFrom).toBeNull();
  });

  it('a Holding Combatant takes no part either, and the other Fire team is Bounding once its Bound starts', () => {
    const state = going();
    expect([combatant(state, A1).task, combatant(state, A2).task]).toEqual(['bounding', 'overwatching']);
    // The Bounding Agent no longer has a move of the Bound to make, and the Overwatching Agent does not keep its Tile.
    const held = withStance(state, A1, 'holdPosition');
    expect(combatant(held, A1)).toMatchObject({ task: 'holding', boundFrom: null });
    expect(scoresOf(held, A1).bound).toBeNull();
    const covering = scoresOf(withStance(state, A2, 'holdPosition'), A2);
    expect(covering.bound).toBeNull();
    expect(covering.tiles.length).toBeGreaterThan(1);
    // No Fire team waits for it: the other Fire team starts its Bound once bound_pause has passed.
    const next = after(held, AI.boundPause, MISSES);
    expect(next.tacticians.agents).toMatchObject({ bounding: 1, boundSince: AI.boundPause });
    expect([combatant(next, A1).task, combatant(next, A2).task]).toEqual(['holding', 'bounding']);
    expect(combatant(next, A2).boundFrom).toEqual(COVERING);
  });
});

describe('TAI: Firing positions', () => {
  const FROM = at(5, 3);
  const ENEMY = at(18, 3);
  /** Kneeling, so that it has the body of a Tile in the open, with its weapon raised. */
  const READY = { kneeling: true, raised: true } as const;
  const fight = (map: CombatMap, agents: readonly Placed[], content = CONTENT): TacticalCombatState =>
    applied(begun(scene(map, agents, [{ tile: ENEMY }], SEED, content), content), ENEMIES_BY_HAND);
  // A state holds the values of the fight.
  const withLeast = (state: TacticalCombatState, firingPositionOffence: number): TacticalCombatState => ({
    ...state,
    ai: { ...state.ai, firingPositionOffence },
  });

  it('a Combatant that goes forward keeps a Tile on which it has an Offence of at least firing_position_offence', () => {
    // In Bounding overwatch, in place of its move of the Bound, and while its side is not in it yet.
    for (const [content, otherwise] of [
      [CONTENT, 'moveToMake'],
      [UNBOUND, null],
    ] as const) {
      const state = fight(field(24), [{ tile: FROM }], content);
      const { offence } = scoresOf(state, A1).tiles.find((item) => sameTile(item.tile, FROM))!;
      const scores = scoresOf(withLeast(state, offence), A1);
      expect(scores.bound).toBe('firingPosition');
      expect(scores.tiles.map((item) => item.tile)).toEqual([FROM]);
      expect(scoresOf(withLeast(state, offence + 1), A1).bound).toBe(otherwise);
    }
    // One that holds its position goes nowhere, so it has no Firing position to stop in.
    const holding = withStance(fight(field(24), [{ tile: FROM }]), A1, 'holdPosition');
    expect(scoresOf(withLeast(holding, 0), A1).bound).toBeNull();
  });

  /** A Tile that Sandbags shelter against the Enemy, two Tiles south-east of that of the Agent. */
  const COVER = at(FROM.x + 1, FROM.y + 2);
  /**
   * The fight with those Sandbags, where the Enemy looks toward the Agent from further off than flank_halt_distance.
   * With such a travel_weight no Tile is worth going to.
   */
  const beside = (map: CombatMap): TacticalCombatState => {
    const state = fight(withObject(map, at(COVER.x + 1, COVER.y)), [{ tile: FROM }]);
    const reach = { shelterBonus: 50, shelterReach: 4 * RULES.standardStep.stepTime, travelWeight: 100 };
    const ai = { ...state.ai, ...reach, flankHaltDistance: 12 };
    return withValues({ ...state, ai }, E1, { facing: 'west' });
  };

  it('in the open, it goes to cover from which it can shoot, and weighs whether to go to cover from which it cannot', () => {
    const scores = scoresOf(withLeast(beside(field(24)), 1), A1);
    expect(scores.bound).toBe('firingPosition');
    expect(scores.tiles.map((item) => item.tile)).toEqual([COVER]);
    expect(scores.chosen).toEqual(COVER);
    // A Wall beyond the Sandbags hides the Enemy from that Tile.
    const hidden = scoresOf(
      withLeast(beside(withPiece(field(24), at(COVER.x + 1, COVER.y), 'east', 'wall')), 1),
      A1,
    );
    expect(hidden.tiles.map((item) => item.tile)).toEqual([FROM, COVER]);
    expect(hidden.chosen).toEqual(FROM);
  });

  it('with an Open shot, at an opponent that looks away or is near, it stays in the open and shoots as it stands', () => {
    const facing = withLeast(beside(field(24)), 1);
    const near = { ...facing, ai: { ...facing.ai, flankHaltDistance: tileDistance(FROM, ENEMY) } };
    /** The first Tactical order that the Agent is given, with its weapon raised. */
    const orderOf = (state: TacticalCombatState) =>
      ticked(withValues(state, A1, { raised: true }), 100)
        .map((next) => combatant(next, A1).order)
        .find((order) => order !== null);
    for (const state of [withValues(facing, E1, { facing: 'east' }), near]) {
      expect(scoresOf(state, A1).tiles.map((item) => item.tile)).toEqual([FROM]);
      expect(orderOf(state)).toMatchObject({ kind: 'shoot' });
    }
    expect(orderOf(facing)).toMatchObject({ kind: 'goTo' });
  });

  it('one that has the body of its Tile and no shot is in none, and goes to another Tile from which it would see an opponent', () => {
    // A Half-wall two Tiles ahead stops every shot of a Kneeling Agent at the Kneeling Enemy, and no Offence counts a
    // Piece so far off. A Wall on the east side of a Tile south of it hides the Enemy from that Tile.
    const HIDDEN = at(5, 5);
    const map = withPiece(withPiece(field(24), HIDDEN, 'east', 'wall'), at(7, 3), 'east', 'half_wall');
    const barred = (values: NonNullable<Placed['values']>): TileScores =>
      scoresOf(withLeast(withValues(fight(map, [{ tile: FROM, values }]), E1, { kneeling: true }), 1), A1);
    // It takes the body of the Tile before it finds out.
    expect(barred({}).bound).toBe('firingPosition');
    const scores = barred(READY);
    expect(scores.bound).toBe('moveToMake');
    expect(isCandidate(scores, FROM)).toBe(false);
    // Right behind the Half-wall it shoots over it.
    expect(isCandidate(scores, at(7, 3))).toBe(true);
    expect(isCandidate(scores, HIDDEN)).toBe(false);
  });
});

describe('TAI: Harm of a way', () => {
  /**
   * An Agent on a Tile with a Wall on its east side, which hides it from the Enemy that stands east of it in the open.
   * With these values its Travel is the harm of the way where nothing sees it, in hundredths of health.
   */
  const FROM = at(8, 3);
  // The worked example: a current health of 30, a bound_harm_share of 0.05, and a bound_patience of 100.
  const SHARE = 5;
  const BORNE_AT_ONCE = 150;
  const BORNE_AFTER_170 = 405;
  const fight = (map: CombatMap, enemy: TilePosition): TacticalCombatState => {
    const state = applied(begun(scene(map, [{ tile: FROM }], [{ tile: enemy }])), ENEMIES_BY_HAND);
    return {
      ...state,
      ai: { ...state.ai, travelWeight: 0, routeExposureWeight: 100, caution: 100, advanceCaution: 100 },
    };
  };
  const tilesWith = (state: TacticalCombatState, boundHarmShare: number) => {
    const scores = scoresOf({ ...state, ai: { ...state.ai, boundHarmShare } }, A1);
    expect(scores.bound).toBe('moveToMake');
    return scores.tiles;
  };

  it('a move of the Bound bears a harm of 1.5 as the Combatant comes to stand, and one of 4 once it has stood for 170 Ticks', () => {
    const state = fight(withPiece(field(32), FROM, 'east', 'wall'), at(24, 3));
    expect(combatant(state, A1).healthHundredths).toBe(3000);
    expect(AI.boundPatience).toBe(100);
    const any = tilesWith(state, 10_000);
    const within = (harm: number): TilePosition[] =>
      any.filter((item) => item.travel <= harm).map((item) => item.tile);
    const atOnce = tilesWith(state, SHARE).map((item) => item.tile);
    expect(atOnce).toEqual(within(BORNE_AT_ONCE));
    const inTime = tilesWith({ ...state, time: state.time + 170 }, SHARE).map((item) => item.tile);
    expect(inTime).toEqual(within(BORNE_AFTER_170));
    // Each of the two ends somewhere: some way is borne at once, some only in time, and some at neither.
    expect(atOnce.length).toBeGreaterThan(0);
    expect(inTime.length).toBeGreaterThan(atOnce.length);
    expect(any.length).toBeGreaterThan(inTime.length);
  });

  it('what it would take in that time on the Tile it stands on is no harm of the way', () => {
    // In the open, beyond the range of the Test rifle, it stands in view of the Enemy as every Tile around it does.
    const state = fight(field(40), at(FROM.x + TEST_RIFLE.range + 4, 3));
    expect(tilesWith(state, SHARE).some((item) => item.travel > BORNE_AT_ONCE)).toBe(true);
  });
});

describe('TAI: Sheltered Tiles', () => {
  const FROM = at(5, 3);
  const BEHIND = at(8, 3);
  /** One Agent that has not made its move of the Bound, in range of every Enemy, none of which does anything. */
  const fight = (map: ReturnType<typeof field>, enemies: readonly TilePosition[]): TacticalCombatState =>
    applied(
      begun(
        scene(
          map,
          [{ tile: FROM }],
          enemies.map((tile) => ({ tile })),
        ),
      ),
      ENEMIES_BY_HAND,
    );
  /** Whether a Tile shelters a Combatant against the Enemy on each of some Tiles. */
  const shelteredOn = (
    state: TacticalCombatState,
    tile: TilePosition,
    enemies: readonly TilePosition[],
  ): boolean[] => enemies.map((from) => sheltersAgainst(layout(state.map), tile, from));

  it('the worked example: a Tile west of Sandbags, and a second opponent south of it', () => {
    const map = withObject(field(24), at(9, 3));
    // Its only opponent stands 10 columns east of the Tile.
    const one = fight(map, [at(18, 3)]);
    const scores = scoresOf(one, A1);
    expect(scores.bound).toBe('moveToMake');
    expect(scores.tiles[0]!.tile).toEqual(FROM);
    expect(shelteredOn(one, BEHIND, [at(18, 3)])).toEqual([true]);
    expect(isCandidate(scores, BEHIND)).toBe(true);
    // It goes from cover to cover: it weighs no other Tile that no Piece beside it shelters against the Enemy.
    for (const { tile } of scores.tiles.slice(1)) {
      expect(shelteredOn(one, tile, [at(18, 3)])).toEqual([true]);
    }
    // One Tile further west the Sandbags are still on the line, and beside it no longer: they shelter nobody there.
    expect(shelteredOn(one, at(7, 3), [at(18, 3)])).toEqual([false]);
    expect(isCandidate(scores, at(7, 3))).toBe(false);
    // A second opponent has Line of sight to the Tile from 3 Tiles straight south of it, where no Piece stands
    // between them.
    const two = fight(map, [at(18, 3), at(8, 6)]);
    expect(wouldHaveInSight(layout(map), at(8, 6), BEHIND)).toBe(true);
    expect(shelteredOn(two, BEHIND, [at(18, 3), at(8, 6)])).toEqual([true, false]);
    // It is no Sheltered Tile any more. No Tile in reach is
    // sheltered against both, so the Combatant weighs them all.
    const fewer = scoresOf(two, A1);
    expect(isCandidate(fewer, BEHIND)).toBe(true);
    expect(isCandidate(fewer, at(7, 3))).toBe(true);
  });

  it('where no Tile it could go to is a Sheltered Tile, it weighs them all', () => {
    const open = fight(field(24), [at(18, 3)]);
    const scores = scoresOf(open, A1);
    expect(scores.bound).toBe('moveToMake');
    expect(isCandidate(scores, BEHIND)).toBe(true);
    expect(isCandidate(scores, at(7, 3))).toBe(true);
  });

  /** The Tile score of a Tile, whether or not it is a Candidate Tile. */
  const entryAt = (scores: TileScores, tile: TilePosition) =>
    [...scores.tiles, ...scores.others].find((item) => sameTile(item.tile, tile))!;

  it('counts the nearest opponent whether or not that opponent sees the Tile, only at a distance of at most bounding_overwatch_distance', () => {
    // A Wall on the east side of a Tile one row south of the Agent hides that Tile, and the Tile west of it, from the
    // Enemy, which the Agent sees from where it stands.
    const hidden = at(8, 4);
    const map = withPiece(field(24), hidden, 'east', 'wall');
    const state = fight(map, [at(18, 3)]);
    const scores = scoresOf(state, A1);
    expect(scores.bound).toBe('moveToMake');
    expect([
      wouldHaveInSight(layout(map), at(18, 3), hidden),
      wouldHaveInSight(layout(map), at(18, 3), at(7, 4)),
    ]).toEqual([false, false]);
    // The Wall beside the Tile shelters it against the Enemy, and one Tile further west no Piece stands beside it.
    expect(shelteredOn(state, hidden, [at(18, 3)])).toEqual([true]);
    expect(shelteredOn(state, at(7, 4), [at(18, 3)])).toEqual([false]);
    expect(isCandidate(scores, hidden)).toBe(true);
    expect(isCandidate(scores, at(7, 4))).toBe(false);
    expect(entryAt(scores, hidden).sheltered).toBe(true);
    // The Enemy stands 10 Tiles from the Tile. With a bounding_overwatch_distance of 9 it counts no more, and no
    // opponent that counts is left, so the Tile is no Sheltered Tile and has no Shelter.
    const far = scoresOf(
      { ...state, ai: { ...state.ai, boundingOverwatchDistance: 9, shelterBonus: 50 } },
      A1,
    );
    expect(tileDistance(hidden, at(18, 3))).toBe(10);
    expect(entryAt(far, hidden).sheltered).toBe(false);
    expect(entryAt(far, hidden).shelter).toBe(0);
    const near = scoresOf(
      { ...state, ai: { ...state.ai, boundingOverwatchDistance: 10, shelterBonus: 50 } },
      A1,
    );
    expect([entryAt(near, hidden).sheltered, entryAt(near, hidden).shelter]).toEqual([true, 50]);
  });

  it('Field of fire: the share of the Approach Tiles that the Tile or a Lean past a corner of it sees; a Sheltered Tile, and a Tile with a Shelter above 0, has at least shelter_field_of_fire', () => {
    const ENEMY = at(18, 3);
    /**
     * The Field of fire by its formula, in hundredths: the Approach Tiles are the Tiles a Combatant can stand on, at a
     * distance of at most approach_distance from the Tile, nearer than it to the Enemy, whose column and row are even.
     */
    const byRule = (state: TacticalCombatState, tile: TilePosition): number => {
      const map = layout(state.map);
      const { ground } = simOf(state, CONTENT);
      const looks = [
        tile,
        ...DIRECTIONS.filter((direction) => leansPastCorner(map, tile, direction)).map((direction) => ({
          x: tile.x + directionStep(direction).x,
          y: tile.y + directionStep(direction).y,
        })),
      ];
      let count = 0;
      let seen = 0;
      for (let y = 0; y < state.map.height; y += 2) {
        for (let x = 0; x < state.map.width; x += 2) {
          const approach = at(x, y);
          if (
            ground.open[tileIndex(ground, approach)] === 1 &&
            tileDistance(approach, tile) <= AI.approachDistance &&
            tileDistance(approach, ENEMY) < tileDistance(tile, ENEMY)
          ) {
            count += 1;
            seen += looks.some((look) => wouldHaveInSight(map, approach, look)) ? 1 : 0;
          }
        }
      }
      return count === 0 ? 0 : Math.floor((100 * seen) / count);
    };
    const asking = (state: TacticalCombatState, shelterFieldOfFire: number): TacticalCombatState => ({
      ...state,
      ai: { ...state.ai, shelterFieldOfFire },
    });
    // The worked example: the Tile west of Sandbags sees east over them, so it stays a Sheltered Tile with a
    // shelter_field_of_fire of 0.25, and the Agent still goes from cover to cover.
    const sandbags = asking(fight(withObject(field(24), at(9, 3)), [ENEMY]), 25);
    const covered = scoresOf(sandbags, A1);
    for (const item of covered.tiles) {
      expect(item.fieldOfFire).toBe(byRule(sandbags, item.tile));
    }
    expect(covered.tiles.find((item) => sameTile(item.tile, BEHIND))!.fieldOfFire).toBeGreaterThanOrEqual(25);
    expect(isCandidate(covered, BEHIND)).toBe(true);
    expect(isCandidate(covered, at(7, 3))).toBe(false);
    // The Tile west of a long Wall shelters the Agent just as well, but sees none of the ground east of the Wall: its
    // Field of fire is 0. With a shelter_field_of_fire of 0 it is a Sheltered Tile, and the Agent weighs only such
    // Tiles. With one of 0.25 it is none: of the Tiles along the Wall only the one beside the Doorway at its north end
    // sees through it, enough to be a Sheltered Tile, and the Agent weighs only that one.
    let long = field(24);
    for (let y = 0; y < long.height; y += 1) {
      long = withPiece(long, at(BEHIND.x, y), 'east', y === 0 ? 'doorway' : 'wall');
    }
    const walled = fight(long, [ENEMY]);
    expect(shelteredOn(walled, BEHIND, [ENEMY])).toEqual([true]);
    expect(byRule(walled, BEHIND)).toBe(0);
    const none = scoresOf(asking(walled, 0), A1);
    expect(none.tiles.find((item) => sameTile(item.tile, BEHIND))!.fieldOfFire).toBe(0);
    expect(isCandidate(none, at(7, 3))).toBe(false);
    const some = scoresOf(asking(walled, 25), A1);
    const doorway = at(BEHIND.x, 1);
    expect(some.tiles.map((item) => item.tile)).toEqual([doorway]);
    expect(some.tiles[0]!.fieldOfFire).toBe(byRule(walled, doorway));
    expect(some.tiles[0]!.fieldOfFire).toBeGreaterThanOrEqual(25);
    // The Tile west of the Wall has a Shelter of shelter_bonus only while it sees enough.
    const shelterOn = (shelterFieldOfFire: number): number => {
      const asked = asking(walled, shelterFieldOfFire);
      return entryAt(scoresOf({ ...asked, ai: { ...asked.ai, shelterBonus: 50 } }, A1), BEHIND).shelter;
    };
    expect([shelterOn(0), shelterOn(25)]).toEqual([50, 0]);
  });
});

describe('TAI: Decisions of a side', () => {
  it('are made one after another, each by a state that holds the Tactical orders that those before it gave', () => {
    // Two Agents stand north and south of a Tile with a Half-wall on its east side, in view of an Enemy whose Weapon
    // does so much damage that the cover is worth the Step. No side is in Bounding overwatch, and with no spacing_penalty each of them
    // alone would take that Tile.
    const content = { ...CONTENT, ai: { ...UNBOUND.ai, spacingPenalty: 0 } };
    const cover = at(2, 3);
    const placed = scene(
      withPiece(field(), cover, 'east', 'half_wall'),
      [{ tile: at(2, 2) }, { tile: at(2, 4) }],
      [{ tile: at(10, 3), setup: { effectiveWeaponDamage: 40 } }],
    );
    const state = applied(begun({ ...placed, ai: content.ai }), ENEMIES_BY_HAND);
    expect([scoresOf(state, A1).chosen, scoresOf(state, A2).chosen]).toEqual([cover, cover]);
    // The first decides in the first Tick and is given the Go to; the second decides in the next Tick, by a state in
    // which the first has it, so that the Tile is no Candidate Tile of the second.
    const first = after(state, TICK, MISSES);
    expect(combatant(first, A1).order).toMatchObject({ kind: 'goTo', tile: cover, by: 'ai' });
    expect(combatant(first, A2).order).toBeNull();
    const counted = scoresOf(first, A2);
    expect(isCandidate(counted, cover)).toBe(false);
    const decided = after(state, 2 * TICK, MISSES);
    const second = combatant(decided, A2).order;
    expect(second?.kind === 'goTo' && sameTile(second.tile, cover)).toBe(false);
    if (sameTile(counted.chosen, at(2, 4))) {
      expect(second?.kind).not.toBe('goTo');
    } else {
      expect(second).toMatchObject({ kind: 'goTo', tile: counted.chosen });
    }
  });
});

describe('TAI: Flanking', () => {
  /**
   * Fixture values with which Flanking Fire teams take any way round, a Flank Tile stands until it is reached, and no
   * other opponent stops a Fire team on its way.
   */
  const FLANKS: TacticalContent = {
    ...CONTENT,
    ai: { ...AI, flankReach: 100_000, flankTime: 100_000, flankHaltDistance: 0 },
  };
  const E2 = 'enemies-2';
  const ENEMY = at(24, 10);
  /** Where an Agent would see an Enemy on the Tile `ENEMY` in range of the Test rifle, and where it would not. */
  const NEAR = [at(8, 9), at(8, 11)] as const;
  const FAR = [at(2, 8), at(2, 12)] as const;

  /**
   * An open ground 30 Tiles wide and 21 high, with the Starting area of the Agents' side at its west and that of the
   * Enemies' side at its east, and a Half-wall on the west side of each Tile of `sheltered`.
   */
  function ground(...sheltered: readonly TilePosition[]): CombatMap {
    let map = open(30, 21);
    for (let y = 8; y < 12; y += 1) {
      for (const x of [0, 1]) {
        map = withArea(map, at(x, y), 'agents');
        map = withArea(map, at(28 + x, y), 'enemies');
      }
    }
    return sheltered.reduce((next, tile) => withPiece(next, tile, 'west', 'half_wall'), map);
  }

  /**
   * The fight at Begin, when the Tactician has looked for a way round for the first Fire team, of 4 Agents in 2 Fire
   * teams of 2, the first on the Tiles `odd` and the second on `even`, against Enemies that kneel and do nothing, by
   * default one that the Half-wall on the west side of its Tile shelters.
   */
  function fight(
    odd: readonly [TilePosition, TilePosition],
    even: readonly [TilePosition, TilePosition],
    {
      content = FLANKS,
      map = ground(ENEMY),
      enemies = [ENEMY],
      values = {},
    }: {
      readonly content?: TacticalContent;
      readonly map?: CombatMap;
      readonly enemies?: readonly TilePosition[];
      /** What the second Fire team has besides. */
      readonly values?: Parameters<typeof withValues>[2];
    } = {},
  ): TacticalCombatState {
    return applied(
      begun(
        scene(
          map,
          [{ tile: odd[0] }, { tile: even[0], values }, { tile: odd[1] }, { tile: even[1], values }],
          enemies.map((tile) => ({ tile, values: { kneeling: true } })),
          SEED,
          content,
        ),
        content,
      ),
      ENEMIES_BY_HAND,
      content,
    );
  }

  /** The angle at `at` between the directions to `a` and to `b`, in degrees. */
  const angleAt = (from: TilePosition, a: TilePosition, b: TilePosition): number => {
    const [ax, ay, bx, by] = [a.x - from.x, a.y - from.y, b.x - from.x, b.y - from.y];
    return (
      (Math.acos((ax * bx + ay * by) / Math.sqrt((ax * ax + ay * ay) * (bx * bx + by * by))) * 180) / Math.PI
    );
  };

  /**
   * Whether a Tile is a Flank Tile against an opponent for a Combatant with the Test rifle: it would have the Tile of
   * that opponent in sight, lies at a distance of at most the range from it, is not the Tile the Half-wall shelters
   * against, and lies at least flank_angle round from `rest` as seen from that opponent.
   */
  const isFlankTile = (map: CombatMap, tile: TilePosition, foe: TilePosition, rest: TilePosition): boolean =>
    wouldHaveInSight(layout(map), tile, foe) &&
    tileDistance(tile, foe) <= TEST_RIFLE.range &&
    !sheltersAgainst(layout(map), foe, tile) &&
    angleAt(foe, tile, rest) >= AI.flankAngle - 1e-9;

  /** The Task of each Agent, in the order of the side: those of the odd Fire team are the first and the third. */
  const tasksOf = (state: TacticalCombatState) => agentsOf(state).map((item) => item.task);

  const flanksOf = (state: TacticalCombatState) => state.tacticians.agents.flanks;
  /** The fight one Tick after Begin, when the Tactician has looked for a way round for both Fire teams. */
  const looked = (...of: Parameters<typeof fight>): TacticalCombatState =>
    after(fight(...of), TICK, MISSES, of[2]?.content ?? FLANKS);

  it('Flanking Fire teams: while one has an opponent Under fire, another goes round it toward a Flank Tile, and the first goes on with its Bounds', () => {
    const flanking = looked(NEAR, FAR);
    expect(flanksOf(flanking)).toMatchObject([{ fireTeam: 1, flanked: E1, since: TICK }]);
    expect(tacticians(FLANKS, flanking)).toMatchObject([
      { side: 'agents', fireTeams: [{ underFire: [E1] }, { underFire: [] }] },
      {},
    ]);
    expect(tasksOf(flanking)).toEqual(['bounding', 'flanking', 'bounding', 'flanking']);
    const { tile } = flanksOf(flanking)[0]!;
    expect(isFlankTile(flanking.map, tile, ENEMY, NEAR[0])).toBe(true);
    // No Bound waits for those that go round, and while they do, the Fire team that stays makes every Bound.
    const later = after(flanking, 3 * AI.boundPause, MISSES, FLANKS);
    expect(flanksOf(later)).toEqual(flanksOf(flanking));
    expect(later.tacticians.agents.bounding).toBe(0);
    expect(later.tacticians.agents.boundSince).toBeGreaterThan(0);
    // Only a change of Task to or from Falling back is entered in the Tactical log.
    expect(flanking.log.some((entry) => entry.kind === 'task')).toBe(false);
  });

  it('Flanking Fire teams: the Tactician looks for a way round for each once in each flank_look_time', () => {
    // No Agent would see the Enemy in range at Begin, and the Bound of the first Fire team brings it where it would.
    let state = looked(FAR, [at(1, 7), at(1, 13)]);
    expect(flanksOf(state)).toEqual([]);
    while (flanksOf(state).length === 0 && state.time < 100 * AI.flankLookTime) {
      state = after(state, TICK, MISSES, FLANKS);
    }
    expect(agentsOf(state)[0]!.tile.x).toBeGreaterThan(FAR[0].x);
    expect(flanksOf(state)).toMatchObject([{ fireTeam: 1, since: state.time }]);
    // The turn of the second Fire team comes one Tick after that of the first.
    expect(state.time % AI.flankLookTime).toBe(TICK);
  });

  it('Flanking Fire teams: none goes round by a way longer than flank_reach, while nobody in it can set off, or while it has an opponent Under fire itself', () => {
    const scenes: readonly TacticalCombatState[] = [
      looked(NEAR, FAR, { content: { ...FLANKS, ai: { ...FLANKS.ai, flankReach: 40 } } }),
      looked(NEAR, FAR, { values: { ducking: true, suppressionHundredths: 10_000 } }),
      looked(NEAR, FAR, { values: { unnerved: { kind: 'fleeing', until: 100_000 } } }),
      looked(NEAR, [at(8, 7), at(8, 13)]),
    ];
    for (const state of scenes) {
      expect(flanksOf(state)).toEqual([]);
    }
  });

  it('Flanking Fire teams: at least as many that have an opponent Under fire stay as go round, and each goes round an opponent of its own', () => {
    const pairs: TacticalContent = { ...FLANKS, ai: { ...FLANKS.ai, fireTeamSize: 2 } };
    const second = at(24, 14);
    const enemies = [ENEMY, second].map((tile) => ({ tile, values: { kneeling: true } }));
    /** The fight, once the Tactician has looked for each, of 4 Fire teams of 2, the first `near` of them on near Tiles. */
    const four = (near: number): TacticalCombatState => {
      const agents = Array.from({ length: 8 }, (_, place) => {
        const team = place % 4;
        return { tile: at(team < near ? 8 : 1 + (place > 3 ? 1 : 0), 7 + 2 * team + (place > 3 ? 1 : 0)) };
      });
      const state = begun(scene(ground(ENEMY, second), agents, enemies, SEED, pairs), pairs);
      return after(applied(state, ENEMIES_BY_HAND, pairs), 4 * TICK, MISSES, pairs);
    };
    expect(flanksOf(four(1))).toMatchObject([{ fireTeam: 1 }]);
    const two = flanksOf(four(2));
    expect(two).toMatchObject([{ fireTeam: 2 }, { fireTeam: 3 }]);
    expect(new Set(two.map((flank) => flank.flanked)).size).toBe(2);
  });

  it('Stalled: a Fire team that deals little to the opponents it has Under fire goes round once it has stood there for stalled_time, by a way of at most flank_reach', () => {
    // Both Fire teams have the Enemy Under fire from the start, and its Half-wall shelters it against each Agent. With
    // such a travel_weight nobody but a Flanking Combatant goes anywhere, and with such a seen_step_weight no Concealed
    // way past the Enemy is within flank_reach.
    const values = {
      boundingOverwatchDistance: 0,
      travelWeight: 1000,
      seenStepWeight: 100,
      flankReach: 40 * RULES.standardStep.stepTime,
      stalledTime: 2 * AI.flankLookTime,
    };
    const flanksAt = (
      time: number,
      ai: Partial<TacticalContent['ai']>,
      even = [at(8, 7), at(8, 13)] as const,
    ) => {
      const content: TacticalContent = { ...FLANKS, ai: { ...FLANKS.ai, ...values, ...ai } };
      return flanksOf(after(fight(NEAR, even, { content }), time, MISSES, content));
    };
    const LITTLE = { stalledOffence: 10_000 };
    expect(flanksAt(values.stalledTime - TICK, LITTLE)).toEqual([]);
    // The other Fire team stays, although it is Stalled as well.
    expect(flanksAt(values.stalledTime + AI.flankLookTime, LITTLE)).toMatchObject([
      { fireTeam: 0, flanked: E1, since: values.stalledTime },
    ]);
    // One that deals more than stalled_offence is not Stalled, and the way of one that is not is its Concealed way.
    expect(flanksAt(values.stalledTime, { stalledOffence: 0 })).toEqual([]);
    expect(flanksAt(TICK, LITTLE, FAR)).toEqual([]);
  });

  it('Round the cover: a Flanking Combatant stops and shoots once an opponent is Open to it, and its Fire team goes round until one is to each', () => {
    // The Enemy looks away from the side by which they go round it.
    const looking = withValues(looked(NEAR, FAR), E1, { facing: 'south' });
    const flanking = { ...looking, ai: { ...looking.ai, firingPositionOffence: 1 } };
    const isOpen = (tile: TilePosition): boolean => !sheltersAgainst(layout(flanking.map), ENEMY, tile);
    const boundOf = (state: TacticalCombatState, id: string) => scoresOf(state, id).bound;
    // The Half-wall still shelters the Enemy against it, so it goes on, however good a shot it has.
    expect(boundOf(flanking, A2)).toBeNull();
    const { tile } = flanksOf(flanking)[0]!;
    const one = after(standing(flanking, A2, tile, { action: null, order: null }), TICK, MISSES, FLANKS);
    expect([boundOf(one, A2), boundOf(one, A4)]).toEqual(['firingPosition', null]);
    expect(flanksOf(one)).toHaveLength(1);
    const beside = at(tile.x + 1, tile.y);
    const both = after(standing(one, A4, beside, { action: null, order: null }), TICK, MISSES, FLANKS);
    expect(flanksOf(both)).toEqual([]);
    // Going round by itself, it decides at once when it comes to such a Tile, and shoots.
    const isShooting = (state: TacticalCombatState) =>
      [A2, A4].map((id) => combatant(state, id)).find((item) => item.order?.kind === 'shoot');
    const shooting = ticked(flanking, 3000 / TICK).find((state) => isShooting(state) !== undefined)!;
    const shooter = isShooting(shooting)!;
    expect(shooter.task).toBe('flanking');
    expect(isOpen(shooter.tile)).toBe(true);
    expect(shooter.lastStep!.at).toBeGreaterThanOrEqual(shooting.time - TICK);
  });

  it('End: a Fire team goes round no longer once one of its Flanking Combatants stands on the Flank Tile and no opponent is Open to it, or once flank_time has passed', () => {
    const flanking = looked(NEAR, FAR);
    const onIt = standing(flanking, A2, flanksOf(flanking)[0]!.tile, { action: null, order: null });
    const reached = after(onIt, TICK, MISSES, FLANKS);
    expect(flanksOf(reached)).toEqual([]);
    expect(tasksOf(reached)).not.toContain('flanking');

    const content: TacticalContent = { ...FLANKS, ai: { ...FLANKS.ai, flankTime: 2 * TICK } };
    const before = after(fight(NEAR, FAR, { content }), 2 * TICK, MISSES, content);
    expect(flanksOf(before)).toHaveLength(1);
    expect(flanksOf(after(before, TICK, MISSES, content))).toEqual([]);
  });

  it('Flanked opponent gone: the Fire team goes on toward its Flank Tile, until its turn comes and the Tactician finds it another one', () => {
    const second = at(24, 14);
    const flanking = looked(NEAR, FAR, { map: ground(ENEMY, second), enemies: [ENEMY, second] });
    const { flanked, tile } = flanksOf(flanking)[0]!;
    const [other, where] = flanked === E1 ? [E2, second] : [E1, ENEMY];
    const gone = after(fallen(flanking, [flanked]), TICK, MISSES, FLANKS);
    expect(flanksOf(gone)).toMatchObject([{ fireTeam: 1, flanked, tile }]);
    const next = after(gone, AI.flankLookTime - TICK, MISSES, FLANKS);
    expect(flanksOf(next)).toMatchObject([{ fireTeam: 1, flanked: other, since: next.time }]);
    expect(wouldHaveInSight(layout(next.map), flanksOf(next)[0]!.tile, where)).toBe(true);
    expect(sheltersAgainst(layout(next.map), where, flanksOf(next)[0]!.tile)).toBe(false);
    for (const id of [A2, A4]) {
      expect(combatant(next, id).ai.decideAt).toBeLessThanOrEqual(next.time + AI.reactionDelay);
    }
  });

  it('Fire teams are not divided anew while a side has a Flanking Fire team', () => {
    const alone = after(fallen(looked(NEAR, FAR), [A1, A3]), TICK, MISSES, FLANKS);
    expect(flanksOf(alone)).toMatchObject([{ fireTeam: 1 }]);
    expect([A2, A4].map((id) => combatant(alone, id).fireTeam)).toEqual([1, 1]);
  });

  it('Stance Flank: a Combatant given it by a Set Stance input is Flanking toward a Flank Tile that the Tactician picks', () => {
    const state = applied(
      begun(
        scene(
          ground(at(12, 10)),
          [{ tile: at(6, 10) }, { tile: at(6, 12) }],
          [{ tile: at(12, 10), values: { kneeling: true } }],
        ),
      ),
      ENEMIES_BY_HAND,
    );
    expect(flanksOf(state)).toEqual([]);
    const flank = withStance(state, A1, 'flank');
    expect(flanksOf(flank)).toMatchObject([{ fireTeam: null, flanked: E1, since: flank.time }]);
    const { tile } = flanksOf(flank)[0]!;
    expect(combatant(flank, A1)).toMatchObject({ stance: 'flank', stanceChoice: 'flank', task: 'flanking' });
    expect(combatant(flank, A2).task).not.toBe('flanking');
    // The Flank Tile is one against the other Agent, which has no Stance Flank.
    expect(isFlankTile(flank.map, tile, at(12, 10), combatant(flank, A2).tile)).toBe(true);
    // A Flanking Combatant is drawn toward the Flank Tile: of its Candidate Tiles, the Flank Tile has the greatest
    // Pull.
    const pulls = scoresOf(flank, A1).tiles;
    const onIt = pulls.find((item) => sameTile(item.tile, tile))!;
    expect(Math.max(...pulls.map((item) => item.pull))).toBe(onIt.pull);
    expect(onIt.pull).toBeGreaterThan(0);
    // Left to the Tactical AI again, it is no longer Flanking, and the Flank Tile is no more once none is.
    const back = after(applied(flank, { kind: 'setStance', combatant: A1, stance: null }), TICK, MISSES);
    expect(combatant(back, A1).task).not.toBe('flanking');
    expect(flanksOf(back)).toEqual([]);
  });

  it('End: once a Flanking Combatant would see another opponent, at most flank_halt_distance away and nearer to it than the flanked one, the Flank Tile is no more', () => {
    const state = applied(
      begun(
        scene(
          ground(at(12, 10)),
          [{ tile: at(6, 10) }, { tile: at(6, 12) }],
          [{ tile: at(12, 10), values: { kneeling: true } }, { tile: at(26, 18) }],
        ),
      ),
      ENEMIES_BY_HAND,
    );
    const flank = withStance(state, A1, 'flank');
    expect(flanksOf(flank)).toMatchObject([{ flanked: E1, since: flank.time }]);
    // An opponent farther from it than the flanked one ends nothing.
    expect(flanksOf(after(flank, TICK, MISSES))).toMatchObject([{ flanked: E1, since: flank.time }]);
    // Once one stands nearer, in sight, the Flank Tile is no more, and with the Stance Flank the Tactician at once
    // picks another, against that nearer opponent.
    const nearer = standing(flank, E2, at(8, 13));
    const met = after(nearer, TICK, MISSES);
    expect(flanksOf(met)).toMatchObject([{ flanked: E2, since: met.time }]);
    // One farther off than flank_halt_distance ends nothing, however near the flanked one is.
    const halted = { ...CONTENT, ai: { ...AI, flankHaltDistance: 2 } };
    const passed = after({ ...nearer, ai: halted.ai }, TICK, MISSES, halted);
    expect(flanksOf(passed)).toMatchObject([{ flanked: E1, since: flank.time }]);
  });

  it('Candidate Tiles of a Flanking Combatant: only those nearer to the Flank Tile, and it goes on at a Sprint step while it has another', () => {
    const flank = withStance(
      applied(
        begun(
          scene(
            ground(at(12, 10)),
            [{ tile: at(6, 10) }, { tile: at(6, 12) }],
            [{ tile: at(12, 10), values: { kneeling: true } }],
          ),
        ),
        ENEMIES_BY_HAND,
      ),
      A1,
      'flank',
    );
    const flankTile = flanksOf(flank)[0]!.tile;
    const here = combatant(flank, A1).tile;
    // Every Candidate Tile takes it nearer to the Flank Tile, i.e. has a Pull above 0, and the Tile it stands on is
    // none of them while it has another.
    const scores = scoresOf(flank, A1);
    expect(scores.task).toBe('flanking');
    expect(scores.tiles.length).toBeGreaterThan(0);
    expect(scores.tiles.every((item) => item.pull > 0)).toBe(true);
    expect(isCandidate(scores, here)).toBe(false);
    // Its decision sends it to one of them, at a Sprint step.
    const going = ticked(flank, 400 / TICK).find((state) => {
      const order = combatant(state, A1).order;
      return order !== null && order.by === 'ai' && order.kind === 'goTo';
    });
    expect(combatant(going!, A1).order).toMatchObject({ kind: 'goTo', stepType: 'sprint' });
    // On the way, on a Tile short of the Flank Tile, it again weighs only Tiles nearer to it, and not the one it stands on.
    const onTheWay = scores.tiles.find((item) => !sameTile(item.tile, flankTile))!.tile;
    const further = scoresOf(standing(flank, A1, onTheWay, { action: null, order: null }), A1);
    expect(further.tiles.length).toBeGreaterThan(0);
    expect(further.tiles.every((item) => item.pull > 0)).toBe(true);
    expect(isCandidate(further, onTheWay)).toBe(false);
  });
});

describe('TAI: the state of a Tactical combat', () => {
  it('holds what the Tactician of each side has settled, and is no state where that is malformed', () => {
    const state = begun(started(field(), 2, 2));
    expect(state.tacticians.agents).toMatchObject({ bounding: 0, boundSince: 0 });
    for (const broken of [
      { ...state, tacticians: { agents: state.tacticians.agents } },
      { ...state, tacticians: { ...state.tacticians, agents: { ...state.tacticians.agents, bounding: 2 } } },
      {
        ...state,
        tacticians: { ...state.tacticians, agents: { ...state.tacticians.agents, pathfinder: 7 } },
      },
      withValues(state, A1, { fireTeam: -1 }),
      withValues(state, A1, { boundFrom: at(99, 99) }),
    ]) {
      expect(reasonOf(tileScores(CONTENT, broken, A1))).toBe('malformed_input');
    }
  });
});

// The names of the Combatants that the scenes above do not use by name.
void A3;
