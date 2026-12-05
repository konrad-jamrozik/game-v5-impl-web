/**
 * Tests of TAI, Tactician of a side: the Fire teams, the Pathfinder, the Bounds, the Sheltered Tiles, and the
 * decisions of one Tick, which are made one after another.
 *
 * Every number the Tactician settles by is a Retunable value, so the tests set them as Fixture values and derive each
 * expected value from the rule. Nothing of who wins is expected.
 */
import { describe, expect, it } from 'vite-plus/test';
import { withTileObject, type TilePosition } from '../../src/engine/mechanics/combat-v2/map.ts';
import { TICK, tileDistance } from '../../src/engine/mechanics/combat-v2/shots.ts';
import type { TileScores } from '../../src/engine/mechanics/combat-v2/tactical-ai.ts';
import {
  tacticalOutlook,
  tileScores,
  type TacticalContent,
  type TacticalOutlook,
} from '../../src/engine/mechanics/combat-v2/tactical-combat.ts';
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
  started,
  startedWith,
  withPiece,
  withValues,
} from '../helpers/tactical-combat.ts';

const A1 = 'agents-1';
const A2 = 'agents-2';
const A3 = 'agents-3';
const A4 = 'agents-4';
const E1 = 'enemies-1';

const MISSES = fixedShots(false);

const ENEMIES_BY_HAND = { kind: 'setTacticalAi', side: 'enemies', on: false } as const;

/** Fixture values with which no side bounds, so that each Combatant decides by its Tile scores alone. */
const UNBOUND: TacticalContent = { ...CONTENT, ai: { ...AI, boundingDistance: 0 } };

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
  it('the Combatants of a side belong to its two Fire teams alternately, in the order of the side', () => {
    const state = started(field(), 4, 3);
    expect(state.combatants.map((item) => item.fireTeam)).toEqual([0, 1, 0, 1, 0, 1, 0]);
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
});

describe('TAI: Pathfinder', () => {
  const pathfinderOf = (state: TacticalCombatState): string | null => state.tacticians.agents.pathfinder;
  const seeds = Array.from({ length: 16 }, (_, index) => `pathfinder-${index}`);

  it('is drawn at Begin, from the seed, among the Combatants of its side with the Stance Push forward', () => {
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

  it('is drawn again once it no longer has Push forward or is not Able to fight, and no side need have one', () => {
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

  it('Pull: Push forward draws every Combatant of a side the way its Pathfinder would go', () => {
    // A line of Walls with a Doorway in row 1 and one in row 6 hides the Enemy from every Agent. The first Agent stands
    // near the northern Doorway, the second near the southern one, and the third between them. No side bounds.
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

describe('TAI: Bounds', () => {
  /** 4 Agents and 2 Enemies that stand still, 29 Tiles apart on an open field, as each Tick of 200 Time Units left it. */
  const states = ticked(applied(begun(started(field(32), 4, 2)), ENEMIES_BY_HAND), 2000);
  const first = states.findIndex((state) => state.tacticians.agents.bounding !== null);

  it('a side goes forward by the decisions of each Combatant until one of them is near an opponent', () => {
    expect(first).toBeGreaterThan(0);
    const before = states[first - 1]!;
    const bounding = states[first]!;
    expect(nearest(before)).toBeGreaterThan(AI.boundingDistance);
    expect(nearest(bounding)).toBeLessThanOrEqual(AI.boundingDistance);
    // Until then no Combatant has a Bound to make or keeps its Tile.
    for (const state of states.slice(0, first)) {
      expect(agentsOf(state).every((item) => item.boundFrom === null)).toBe(true);
    }
    expect(scoresOf(before, A1).bound).toBeNull();
    // The first Bound is that of the first Fire team, and a decision falls due at once for every Combatant.
    expect(bounding.tacticians.agents).toMatchObject({ bounding: 0, boundSince: bounding.time });
    for (const item of agentsOf(bounding)) {
      expect(item.boundFrom).toEqual(item.fireTeam === 0 ? item.tile : null);
      expect(item.ai.decideAt).not.toBeNull();
      expect(item.ai.decideAt).toBeLessThanOrEqual(bounding.time);
    }
    // It bounds from then until the Tactical combat ends.
    expect(states.slice(first).every((state) => state.tacticians.agents.bounding !== null)).toBe(true);
    // The Tactician of a side acts only while the Tactical AI of its side is on.
    expect(states.every((state) => state.tacticians.enemies.bounding === null)).toBe(true);
  });

  it('the Fire teams make their Bounds in turn, and only a Combatant with its Bound to make sets off', () => {
    const bounding = states.slice(first);
    const starts = bounding.filter(
      (state, place) =>
        place === 0 ||
        state.tacticians.agents.boundSince !== bounding[place - 1]!.tacticians.agents.boundSince,
    );
    expect(starts.length).toBeGreaterThan(4);
    starts.forEach((state, place) => {
      const team = place % 2;
      expect(state.tacticians.agents).toMatchObject({ bounding: team, boundSince: state.time });
      for (const item of agentsOf(state)) {
        // Each Combatant of the Fire team that starts the Bound has it to make from the Tile it stands on.
        expect(item.boundFrom).toEqual(item.fireTeam === team ? item.tile : null);
        // End of a Bound: each Combatant of the Fire team that was Bounding has its weapon raised.
        if (place > 0 && item.fireTeam !== team) {
          expect(item.raised).toBe(true);
        }
      }
      if (place > 0) {
        expect(state.time - starts[place - 1]!.time).toBeGreaterThanOrEqual(AI.boundPause);
      }
    });
    // Every Step that starts once the side bounds is that of a Bounding Combatant with its Bound to make.
    let steps = 0;
    for (const state of bounding) {
      for (const item of agentsOf(state)) {
        if (item.action?.kind === 'step' && item.action.started > bounding[0]!.time) {
          steps += 1;
          expect(item.fireTeam).toBe(state.tacticians.agents.bounding);
          expect(item.boundFrom).not.toBeNull();
        }
      }
    }
    expect(steps).toBeGreaterThan(0);
  });

  /**
   * Two Agents, of which the first has its Bound to make, 24 Tiles from an Enemy that stands still: within
   * bounding_distance, and beyond the range of 20 of the Standard shot of the Test rifle.
   */
  const FROM = at(5, 3);
  const COVERING = at(5, 6);
  const bounding = (): TacticalCombatState =>
    applied(
      begun(scene(field(32), [{ tile: FROM }, { tile: COVERING }], [{ tile: at(29, 3) }])),
      ENEMIES_BY_HAND,
    );

  it('Candidate Tiles of a Bound: within bound_time of where it started, and nearer to where it is drawn', () => {
    const state = bounding();
    expect(state.tacticians.agents).toMatchObject({ bounding: 0, boundSince: 0 });
    expect(combatant(state, A1).boundFrom).toEqual(FROM);
    const scores = scoresOf(state, A1);
    expect(scores.bound).toBe('toMake');
    // On an open field the way between two Tiles is that of the diagonal Steps and then the straight ones.
    const way = (tile: TilePosition): number => {
      const [dx, dy] = [Math.abs(tile.x - FROM.x), Math.abs(tile.y - FROM.y)];
      return Math.min(dx, dy) * RULES.diagonalStepTime + Math.abs(dx - dy) * RULES.stepTime;
    };
    expect(scores.tiles.every((item) => way(item.tile) <= AI.boundTime)).toBe(true);
    const steps = AI.boundTime / RULES.stepTime;
    expect(isCandidate(scores, at(FROM.x + steps, FROM.y))).toBe(true);
    // A Path of at most reach_time leads one Step further, and the Bound does not.
    expect((steps + 1) * RULES.stepTime).toBeLessThanOrEqual(AI.reachTime);
    expect(isCandidate(scores, at(FROM.x + steps + 1, FROM.y))).toBe(false);
    // With Push forward and a way left of more than 0, it weighs only Tiles from which the way left is less, so
    // neither a Tile behind it nor the Tile it stands on.
    expect(scores.tiles.every((item) => item.pull >= 0)).toBe(true);
    expect(
      scores.tiles.find((item) => sameTile(item.tile, at(FROM.x + steps, FROM.y)))!.pull,
    ).toBeGreaterThan(0);
    expect(isCandidate(scores, at(FROM.x - 1, FROM.y))).toBe(false);
    expect(isCandidate(scores, FROM)).toBe(false);
    expect(sameTile(scores.chosen, FROM)).toBe(false);
  });

  it('Keeping its Tile: a Combatant with no Bound to make weighs only the Tile it stands on', () => {
    const state = bounding();
    const scores = scoresOf(state, A2);
    expect(scores.bound).toBe('keepsTile');
    expect(scores.tiles.map((item) => item.tile)).toEqual([COVERING]);
    expect(scores.chosen).toEqual(COVERING);
    // It stands there with its weapon raised while the other Fire team goes.
    const later = after(state, TEST_RIFLE.raise + 2 * TICK, MISSES);
    expect(combatant(later, A2)).toMatchObject({ tile: COVERING, raised: true });
    expect(combatant(later, A1).action).toMatchObject({ kind: 'step' });
  });

  it('a Bound to make lasts until the Go to of the Combatant ends, or an Order input gives it a Tactical order', () => {
    const state = bounding();
    const going = after(state, TICK, MISSES);
    const order = combatant(going, A1).order!;
    expect(order).toMatchObject({ kind: 'goTo', by: 'ai' });
    expect(combatant(going, A1).boundFrom).toEqual(FROM);
    // Until it stands on the Tile that its Go to names, it has its Bound to make, from the Tile it started on.
    const walk = ticked(going, AI.boundTime / TICK + 100);
    const there = walk.findIndex((item) => combatant(item, A1).boundFrom === null);
    expect(there).toBeGreaterThan(0);
    expect(order.kind === 'goTo' && sameTile(combatant(walk[there]!, A1).tile, order.tile)).toBe(true);
    for (const item of walk.slice(0, there)) {
      expect(combatant(item, A1).boundFrom).toEqual(FROM);
    }
    // An Order input ends it at once.
    expect(combatant(ordered(state, A1, goTo(at(6, 3))), A1).boundFrom).toBeNull();
  });

  it('a Bound to make ends when a decision has the Combatant keep the Tile it stands on', () => {
    // In the open, in range of the Enemy, no Tile is better by commitment_margin, so the Agent stays and shoots.
    const state = applied(begun(started(field(), 1, 1)), ENEMIES_BY_HAND);
    expect(combatant(state, A1).boundFrom).toEqual(at(0, 0));
    expect(scoresOf(state, A1).chosen).toEqual(at(0, 0));
    expect(combatant(after(state, TICK, MISSES), A1)).toMatchObject({
      boundFrom: null,
      order: { kind: 'shoot', target: E1 },
    });
  });

  it('End of a Bound: the next starts once bound_pause has passed and each Bounding Combatant has raised its weapon', () => {
    // One Agent makes up the only Fire team of its side that has a Combatant, so that Fire team starts every Bound.
    const state = applied(begun(started(field(), 1, 1)), ENEMIES_BY_HAND);
    // It keeps its Tile in the first Tick, and has its weapon raised long before bound_pause has passed.
    expect(TEST_RIFLE.raise).toBeLessThan(AI.boundPause);
    expect(after(state, AI.boundPause - TICK, MISSES).tacticians.agents).toMatchObject({
      bounding: 0,
      boundSince: 0,
    });
    const next = after(state, AI.boundPause, MISSES);
    expect(next.tacticians.agents).toMatchObject({ bounding: 0, boundSince: AI.boundPause });
    expect(combatant(next, A1).boundFrom).toEqual(at(0, 0));
    // With a bound_pause of one Tick, the next Bound waits for the Raise.
    const content = { ...CONTENT, ai: { ...AI, boundPause: TICK } };
    const quick = applied(
      begun(startedWith(field(), combatants(1), combatants(1), SEED, content), content),
      ENEMIES_BY_HAND,
      content,
    );
    const raising = after(quick, TEST_RIFLE.raise - TICK, MISSES, content);
    expect(combatant(raising, A1)).toMatchObject({ raised: false, boundFrom: null });
    expect(raising.tacticians.agents.boundSince).toBe(0);
    const raised = after(quick, TEST_RIFLE.raise, MISSES, content);
    expect(combatant(raised, A1).raised).toBe(true);
    expect(raised.tacticians.agents.boundSince).toBe(TEST_RIFLE.raise);
  });

  it('a Combatant with the Stance Fall back takes no part in the Bounds', () => {
    const state = bounding();
    // The Bounding Agent loses the Bound it had to make, and the Covering Agent does not keep its Tile.
    const back = withStance(state, A1, 'fallBack');
    expect(combatant(back, A1).boundFrom).toBeNull();
    expect(scoresOf(back, A1).bound).toBeNull();
    const covering = scoresOf(withStance(state, A2, 'fallBack'), A2);
    expect(covering.bound).toBeNull();
    expect(covering.tiles.length).toBeGreaterThan(1);
    // No Bound waits for it: the other Fire team starts its Bound once bound_pause has passed.
    expect(after(back, AI.boundPause - TICK, MISSES).tacticians.agents).toMatchObject({
      bounding: 0,
      boundSince: 0,
    });
    const next = after(back, AI.boundPause, MISSES);
    expect(next.tacticians.agents).toMatchObject({ bounding: 1, boundSince: AI.boundPause });
    expect(combatant(next, A2).boundFrom).toEqual(COVERING);
    expect(combatant(next, A1).boundFrom).toBeNull();
  });
});

describe('TAI: Sheltered Tiles', () => {
  const FROM = at(5, 3);
  const BEHIND = at(8, 3);
  /** One Agent with its Bound to make, in range of every Enemy, none of which does anything. */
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
  /** The cover a Tile has against each Enemy whose Tile has Line of sight to it. */
  const coverOn = (state: TacticalCombatState, tile: TilePosition): string[] =>
    (tacticalOutlook(CONTENT, state, 'agents', tile) as TacticalOutlook).sighted.map((seen) => seen.cover);

  it('the worked example: a Tile west of Sandbags, and a second opponent south of it', () => {
    const map = withTileObject(field(24), at(9, 3), 'sandbags');
    // Its only opponent stands 10 columns east of the Tile.
    const one = fight(map, [at(18, 3)]);
    const scores = scoresOf(one, A1);
    expect(scores.bound).toBe('toMake');
    expect(scores.tiles[0]!.tile).toEqual(FROM);
    expect(coverOn(one, BEHIND)).toEqual(['half']);
    expect(isCandidate(scores, BEHIND)).toBe(true);
    // It goes from cover to cover: it weighs no other Tile on which it has no cover against the Enemy.
    for (const { tile } of scores.tiles.slice(1)) {
      expect(coverOn(one, tile)).toEqual(['half']);
    }
    expect(coverOn(one, at(7, 3))).toEqual(['none']);
    expect(isCandidate(scores, at(7, 3))).toBe(false);
    // A second opponent has Line of sight to the Tile from 3 Tiles straight south of it, against which it has no cover.
    const two = fight(map, [at(18, 3), at(8, 6)]);
    expect(coverOn(two, BEHIND)).toEqual(['half', 'none']);
    const fewer = scoresOf(two, A1);
    expect(isCandidate(fewer, BEHIND)).toBe(false);
    expect(fewer.tiles.length).toBeGreaterThan(1);
    for (const { tile } of fewer.tiles.slice(1)) {
      expect(coverOn(two, tile)).not.toContain('none');
    }
  });

  it('where no Tile it could go to is a Sheltered Tile, it weighs them all', () => {
    const open = fight(field(24), [at(18, 3)]);
    const scores = scoresOf(open, A1);
    expect(scores.bound).toBe('toMake');
    expect(isCandidate(scores, BEHIND)).toBe(true);
    expect(isCandidate(scores, at(7, 3))).toBe(true);
  });

  it('counts cover against the nearest opponent whether or not that opponent sees the Tile', () => {
    // A Wall on the east side of a Tile hides it, and the Tile west of it, from the Enemy. The Agent holds its
    // position, so that it weighs every Tile within hold_radius.
    const map = withPiece(field(24), BEHIND, 'east', 'wall');
    const state = withStance(fight(map, [at(18, 3)]), A1, 'holdPosition');
    const scores = scoresOf(state, A1);
    expect(scores.bound).toBe('toMake');
    expect([coverOn(state, BEHIND), coverOn(state, at(7, 3))]).toEqual([[], []]);
    // Behind the Wall it has Full cover against the Enemy, and one Tile further west it has none.
    expect(isCandidate(scores, BEHIND)).toBe(true);
    expect(isCandidate(scores, at(7, 3))).toBe(false);
  });
});

describe('TAI: Decisions of one Tick', () => {
  it('are made one after another, each counting the Tactical orders that those before it gave', () => {
    // Two Agents stand north and south of a Tile with a Half-wall on its east side, in view of an Enemy whose Weapon
    // does so much damage that the cover is worth the Step. No side bounds, and with no spacing_penalty each of them
    // alone would take that Tile.
    const content = { ...CONTENT, ai: { ...UNBOUND.ai, spacingPenalty: 0 } };
    const cover = at(2, 3);
    const placed = scene(
      withPiece(field(), cover, 'east', 'halfWall'),
      [{ tile: at(2, 2) }, { tile: at(2, 4) }],
      [{ tile: at(10, 3), setup: { effectiveWeaponDamage: 40 } }],
    );
    const state = applied(begun({ ...placed, ai: content.ai }), ENEMIES_BY_HAND);
    expect([scoresOf(state, A1).chosen, scoresOf(state, A2).chosen]).toEqual([cover, cover]);
    // The first is given the Go to, and the second decides as if the first already had it.
    const decided = after(state, TICK, MISSES);
    expect(combatant(decided, A1).order).toMatchObject({ kind: 'goTo', tile: cover, by: 'ai' });
    const second = combatant(decided, A2).order;
    expect(second?.kind === 'goTo' && sameTile(second.tile, cover)).toBe(false);
    const counted = scoresOf(ordered(state, A1, goTo(cover)), A2);
    expect(isCandidate(counted, cover)).toBe(false);
    if (sameTile(counted.chosen, at(2, 4))) {
      expect(second?.kind).not.toBe('goTo');
    } else {
      expect(second).toMatchObject({ kind: 'goTo', tile: counted.chosen });
    }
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
      withValues(state, A1, { fireTeam: 2 as 0 }),
      withValues(state, A1, { boundFrom: at(99, 99) }),
    ]) {
      expect(reasonOf(tileScores(CONTENT, broken, A1))).toBe('malformed_input');
    }
  });
});

// The names of the Combatants that the scenes above do not use by name.
void A3;
