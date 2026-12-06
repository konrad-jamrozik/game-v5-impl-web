/**
 * Tests of TAI: Stance, Caution, Damage rate, the Tile score and its terms, the Tactical order of a decision,
 * Decisions, the retreat of the Agents' side, and whole Tactical combats that the Tactical AI plays.
 *
 * Every number the Tactical AI decides with is a Retunable value, so the tests set them as Fixture values, those of
 * the worked examples of the specification, and derive each expected value from the rule. A whole Tactical combat is
 * played only to see that it ends and how its Combatants walk; nothing of who wins is expected.
 */
import { describe, expect, it } from 'vite-plus/test';
import { damageBounds, retreatedCheckHolds } from '../../src/engine/mechanics/combat/combat.ts';
import {
  allTiles,
  builtInCombatMaps,
  startingAreaAt,
  type TilePosition,
} from '../../src/engine/mechanics/combat-v2/map.ts';
import {
  TICK,
  TIME_UNIT,
  hitChanceOfShot,
  tileDistance,
  type ShotHandling,
} from '../../src/engine/mechanics/combat-v2/shots.ts';
import {
  damageRate,
  type CombatantExposure,
  type TileScore,
  type TileScores,
} from '../../src/engine/mechanics/combat-v2/tactical-ai.ts';
import {
  exposures,
  tacticalContentOf,
  tacticalPath,
  tileScores,
  type TacticalContent,
  type TacticalPath,
} from '../../src/engine/mechanics/combat-v2/tactical-combat.ts';
import { simOf } from '../../src/engine/mechanics/combat-v2/tactical-sim.ts';
import type {
  Stance,
  TacticalCombatState,
  Task,
} from '../../src/engine/mechanics/combat-v2/tactical-state.ts';
import { ratingOf } from '../../src/engine/mechanics/combat-v2/tactical-ticks.ts';
import { q, ratio } from '../../src/kernel/index.ts';
import { gdrs } from '../helpers/game.ts';
import {
  AI,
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
  field,
  firesOf,
  fixedShots,
  goTo,
  ordered,
  reasonOf,
  rejected,
  scene,
  shootAt,
  standing,
  started,
  startedWith,
  walled,
  withPiece,
  withValues,
} from '../helpers/tactical-combat.ts';

const A1 = 'agents-1';
const A2 = 'agents-2';
const E1 = 'enemies-1';
const E2 = 'enemies-2';

const STANDARD = TEST_RIFLE.standardShot;
const AIMED = TEST_RIFLE.aimedShot!;

const MISSES = fixedShots(false);

/** Every shot hits, with the least damage outcome of a hit by a Combatant as `combatants` makes them. */
const HITS = fixedShots(
  true,
  damageBounds(combatants(1)[0]!.effectiveWeaponDamage, gdrs.combatParameters).lo,
);

/** When the first Standard shot of a Shoot given at the time 0 to a Combatant with a lowered Test rifle is made. */
const FIRST_FIRE = TEST_RIFLE.raise + STANDARD.aim + TICK;

const ENEMIES_BY_HAND = { kind: 'setTacticalAi', side: 'enemies', on: false } as const;

/** Fixture values with which no side is in Bounding overwatch, so that each Combatant decides by its Tile scores alone. */
const UNBOUND: TacticalContent = { ...CONTENT, ai: { ...AI, boundingOverwatchDistance: 0 } };

const squaresOf = (a: number, d: number): { attacker: number; both: number } => ({
  attacker: a * a,
  both: a * a + d * d,
});

const scoresOf = (state: TacticalCombatState, id: string): TileScores =>
  tileScores(CONTENT, state, id) as TileScores;

const sameTile = (a: TilePosition, b: TilePosition): boolean => a.x === b.x && a.y === b.y;

/** The Tile score of a Candidate Tile, which must be one. */
const scoreAt = (scores: TileScores, tile: TilePosition): TileScore =>
  scores.tiles.find((item) => sameTile(item.tile, tile))!;

const isCandidate = (scores: TileScores, tile: TilePosition): boolean =>
  scores.tiles.some((item) => sameTile(item.tile, tile));

/** A fight in which a Set Stance input gave the first Agent a Stance. */
const withStance = (state: TacticalCombatState, stance: Stance, id = A1): TacticalCombatState =>
  applied(state, { kind: 'setStance', combatant: id, stance });

describe('TAI: Stance', () => {
  const state = begunByHand(started(field(), 2, 2));
  const stances = (of: TacticalCombatState, ids: readonly string[]): Stance[] =>
    ids.map((id) => combatant(of, id).stance);
  const tasks = (of: TacticalCombatState, ids: readonly string[]): Task[] =>
    ids.map((id) => combatant(of, id).task);

  it('is Advance when left to the Tactical AI, and the Task is Falling back at a current health of at most fall_back_health_fraction of the max', () => {
    const max = 20;
    const most = (AI.fallBackHealthFraction * max) / 100;
    expect(Number.isInteger(most)).toBe(true);
    const fight = begun(
      startedWith(
        field(),
        [
          ...combatants(1, { currentHealth: most, effectiveMaxHealth: max }),
          ...combatants(1, { currentHealth: most + 1, effectiveMaxHealth: max }),
        ],
        combatants(1),
      ),
    );
    expect(stances(fight, [A1, A2, E1])).toEqual(['advance', 'advance', 'advance']);
    // The two sides begin near each other, so each is in Bounding overwatch, and the second Agent, of the second Fire team,
    // is Overwatching, while the Enemy, of the first Fire team of its side, is Bounding.
    expect(tasks(fight, [A1, A2, E1])).toEqual(['fallingBack', 'overwatching', 'bounding']);
    // A Stance that was set keeps a wounded Combatant in the fight.
    expect(tasks(applied(fight, { kind: 'setStance', combatant: A1, stance: 'advance' }), [A1])).toEqual([
      'bounding',
    ]);
    expect(tasks(applied(fight, { kind: 'setStance', combatant: A1, stance: 'holdPosition' }), [A1])).toEqual(
      ['holding'],
    );
  });

  it('Set Stance: gives one Combatant or each Combatant of a side a Stance, or leaves it to the Tactical AI', () => {
    const one = withStance(state, 'holdPosition');
    expect(stances(one, [A1, A2])).toEqual(['holdPosition', 'advance']);
    const side = applied(one, { kind: 'setStance', side: 'enemies', stance: 'fallBack' });
    expect(stances(side, [E1, E2])).toEqual(['fallBack', 'fallBack']);
    expect(stances(applied(side, { kind: 'setStance', side: 'enemies', stance: null }), [E1, E2])).toEqual([
      'advance',
      'advance',
    ]);
    expect(rejected(state, { kind: 'setStance', combatant: A1, stance: 'charge' })).toBe('malformed_input');
    expect(rejected(state, { kind: 'setStance', combatant: 'agents-9', stance: 'fallBack' })).toBe(
      'unknown_combatant',
    );
  });

  it('a Combatant comes to have a Stance on the Tile it stands on, and decides after its reaction delay', () => {
    // The Tactical AI of both sides is on, and every Combatant made its first decision in the first Tick.
    const decided = after(begun(started(field(), 2, 2)), TICK);
    const held = withStance(decided, 'holdPosition');
    expect(combatant(held, A1)).toMatchObject({
      stance: 'holdPosition',
      taskTile: combatant(decided, A1).tile,
      ai: { decideAt: TICK + AI.reactionDelay },
    });
  });

  it('an Agent has Fall back while the Agents retreat, whatever a Set Stance input gave it', () => {
    const held = applied(state, { kind: 'setStance', side: 'agents', stance: 'holdPosition' });
    const retreating = applied(held, { kind: 'startRetreat' });
    expect(stances(retreating, [A1, A2, E1, E2])).toEqual(['fallBack', 'fallBack', 'advance', 'advance']);
    expect(tasks(retreating, [A1, A2])).toEqual(['fallingBack', 'fallingBack']);
    // A change of Task to or from Falling back that no Set Stance input made is entered in the Tactical log.
    expect(retreating.log.filter((entry) => entry.kind === 'task')).toEqual([
      { time: 0, kind: 'task', combatant: A1, task: 'fallingBack' },
      { time: 0, kind: 'task', combatant: A2, task: 'fallingBack' },
    ]);
    const fightingOn = applied(retreating, { kind: 'cancelRetreat' });
    expect(stances(fightingOn, [A1, A2])).toEqual(['holdPosition', 'holdPosition']);
    expect(tasks(fightingOn, [A1, A2])).toEqual(['holding', 'holding']);
  });

  it('a Combatant that a hit leaves at or below the fraction keeps its Stance and is Falling back', () => {
    // With a fraction of 0.99, any hit on a Combatant at its effective max health does.
    const content = { ...CONTENT, ai: { ...AI, fallBackHealthFraction: 99 } };
    const fight = begunByHand(startedWith(field(), combatants(1), combatants(1), SEED, content));
    expect(combatant(fight, A1)).toMatchObject({ stance: 'advance', task: 'bounding' });
    const hit = after(ordered(fight, E1, shootAt(A1)), FIRST_FIRE, HITS);
    expect(combatant(hit, A1)).toMatchObject({
      stance: 'advance',
      task: 'fallingBack',
      condition: 'ableToFight',
    });
    expect(hit.log.at(-1)).toEqual({ time: FIRST_FIRE, kind: 'task', combatant: A1, task: 'fallingBack' });
  });
});

describe('TAI: Caution', () => {
  /** Caution by its formula, in hundredths, evaluated exactly and rounded down once. */
  const expected = (health: number, max: number, stanceFactor: number): number =>
    Number(
      (BigInt(AI.caution) *
        BigInt(stanceFactor) *
        (10_000n * BigInt(max) + BigInt(AI.woundedCaution) * BigInt(100 * (max - health)))) /
        (1_000_000n * BigInt(max)),
    );
  const fight = (health: number): TacticalCombatState =>
    begunByHand(startedWith(field(), combatants(1, { currentHealth: health }), combatants(1)));

  it('the worked example: 0.91', () => {
    // A caution of 1, a wounded_caution of 1.5, the Task factor 0.7 of Advancing, and a current health of 24
    // of 30.
    expect(scoresOf(fight(24), A1).caution).toBe(91);
    expect(expected(24, 30, AI.advanceCaution)).toBe(91);
  });

  it('a damaged Combatant has a higher Caution, and each Stance has its factor', () => {
    for (const health of [30, 27, 24]) {
      for (const [stance, factor] of [
        ['advance', AI.advanceCaution],
        ['holdPosition', AI.holdPositionCaution],
        ['fallBack', AI.fallBackCaution],
      ] as const) {
        const scores = scoresOf(withStance(fight(health), stance), A1);
        expect([scores.stance, scores.caution]).toEqual([stance, expected(health, 30, factor)]);
      }
    }
    expect(scoresOf(fight(24), A1).caution).toBeGreaterThan(scoresOf(fight(27), A1).caution);
    expect(scoresOf(fight(27), A1).caution).toBeGreaterThan(scoresOf(fight(30), A1).caution);
  });
});

describe('TAI: Damage rate', () => {
  const squares = squaresOf(100, 100);
  /** The Damage rate one Shot type of the Test rifle gives, in hundredths, by its formula. */
  const rate = (shot: ShotHandling, distance: number, cover: number): number =>
    Math.floor(
      (hitChanceOfShot(RULES, squares, shot, distance, cover, false, false, false) * 10) /
        (shot.aimAgain + TEST_RIFLE.recover + TICK),
    );

  it('the worked example: 1.53 health per Time Unit', () => {
    // A Hit chance of 450, an effective weapon damage of 14, an aim_again of 20, and a recover of 20.
    const handling = {
      ...TEST_CARBINE,
      recover: 20,
      standardShot: { aim: 40, aimAgain: 20, accuracy: 90, range: 20 },
    };
    expect(hitChanceOfShot(RULES, squares, handling.standardShot, 5, 100, false, false, false)).toBe(450);
    expect(damageRate(RULES, handling, 14, squares, 5, 100)).toBe(153);
  });

  it('is the greatest that a Shot type of the Weapon handling gives', () => {
    for (const distance of [5, 20, 24, 28, 35]) {
      for (const cover of [100, RULES.halfCover, RULES.fullCover]) {
        expect(damageRate(RULES, TEST_RIFLE, 10, squares, distance, cover)).toBe(
          Math.max(rate(STANDARD, distance, cover), rate(AIMED, distance, cover)),
        );
      }
    }
    // Near, the Standard shot of the Test rifle gives more, and beyond its range the Aimed shot does.
    expect(rate(STANDARD, 5, 100)).toBeGreaterThan(rate(AIMED, 5, 100));
    expect(rate(AIMED, 28, 100)).toBeGreaterThan(rate(STANDARD, 28, 100));
  });
});

/**
 * The Agent stands in the open at (2,3), with an Enemy in view 8 Tiles east of it whose Weapon does twice the damage,
 * and for which the Tactical AI does not decide. A Half-wall stands on the east side of the Tile 2 Tiles north of
 * the Agent.
 */
const HALF_WALL = at(2, 1);
const inTheOpen = (): TacticalCombatState =>
  applied(
    begun(
      scene(
        withPiece(field(), HALF_WALL, 'east', 'halfWall'),
        [{ tile: at(2, 3) }],
        [{ tile: at(10, 3), setup: { effectiveWeaponDamage: 20 } }],
      ),
    ),
    ENEMIES_BY_HAND,
  );

describe('TAI: Tile score', () => {
  it('is Offence − Caution × Exposure − Travel + Pull − Spacing + Shelter, rounded down once, for each Candidate Tile', () => {
    for (const state of [inTheOpen(), after(begun(started(field(), 3, 3)), 40 * TICK)]) {
      for (const { id } of state.combatants) {
        const scores = scoresOf(state, id);
        // A Combatant that keeps its Tile weighs only the Tile it stands on.
        expect(scores.tiles.length).toBeGreaterThan(scores.bound === 'keepsTile' ? 0 : 1);
        // Tactical AI in the Session API: every other Tile in reach is returned apart from the Candidate Tiles, scored
        // the same way, so one that keeps its Tile still shows what it would find around it.
        const weighed = new Set(scores.tiles.map((tile) => `${tile.tile.x},${tile.tile.y}`));
        expect(scores.others.some((tile) => weighed.has(`${tile.tile.x},${tile.tile.y}`))).toBe(false);
        if (scores.bound === 'keepsTile') {
          expect(scores.others.length).toBeGreaterThan(0);
        }
        // Where the whole Combat map is asked for, the Candidate Tiles are the same, and no Tile is left out.
        const whole = tileScores(CONTENT, state, id, true) as TileScores;
        expect(whole.tiles).toEqual(scores.tiles);
        expect(whole.chosen).toEqual(scores.chosen);
        expect(whole.others.length).toBeGreaterThanOrEqual(scores.others.length);
        for (const tile of [...scores.tiles, ...scores.others]) {
          const hundredths = 100 * (tile.offence - tile.travel + tile.pull - tile.spacing + tile.shelter);
          if (tile.score !== Math.floor((hundredths - scores.caution * tile.exposure) / 100)) {
            throw new Error(
              `The Tile score of ${id} at ${tile.tile.x},${tile.tile.y} is not that of its terms.`,
            );
          }
        }
      }
    }
  });

  it('Offence and Exposure: the Damage rate of the Combatant, and that of each opponent in view against it', () => {
    const state = inTheOpen();
    const scores = scoresOf(state, A1);
    const [agent, enemy] = [combatant(state, A1), combatant(state, E1)];
    const dealt = damageRate(
      RULES,
      TEST_RIFLE,
      10,
      squaresOf(agent.effectiveSkill, enemy.effectiveSkill),
      8,
      100,
    );
    const taken = (cover: number): number =>
      damageRate(RULES, TEST_RIFLE, 20, squaresOf(enemy.effectiveSkill, agent.effectiveSkill), 8, cover);
    // The Tile it stands on comes first, and it costs no Travel.
    expect(scores.tiles[0]).toMatchObject({
      tile: at(2, 3),
      offence: dealt,
      exposure: taken(100),
      travel: 0,
      pull: 0,
      spacing: 0,
    });
    // Behind the Half-wall it has Half cover against the Enemy, and the Enemy has none against it.
    const behind = scoreAt(scores, HALF_WALL);
    expect(behind).toMatchObject({ offence: dealt, exposure: taken(55) });
    expect(behind.exposure).toBeLessThan(taken(100));
    // Travel: travel_weight × the time of the Path and of the Raise, and route_exposure_weight × Caution × the
    // Exposure of each Step for its time. The Path is 2 straight Steps, of which the second ends behind the
    // Half-wall.
    const time = 2 * RULES.standardStep.stepTime + TEST_RIFLE.raise;
    const underFire =
      taken(100) * RULES.standardStep.stepTime + behind.exposure * RULES.standardStep.stepTime;
    expect(behind.travel).toBe(
      Math.floor(
        (AI.travelWeight * time * 10_000 + AI.routeExposureWeight * scores.caution * underFire) /
          (10_000 * TIME_UNIT),
      ),
    );
  });

  it('Exposure: an opponent that has several of the side in view counts for each by its share', () => {
    // Two Agents stand in view of one Enemy, and the Tactical AI decides for none of them.
    const state = begunByHand(started(field(), 2, 1));
    const alone = begunByHand(started(field(), 1, 1));
    expect(scoresOf(state, A1).tiles[0]!.exposure).toBe(
      Math.floor(scoresOf(alone, A1).tiles[0]!.exposure / 2),
    );
  });

  it('Candidate Tiles: the Tile it stands on, and each other Tile to which a Path of at most reach_time leads', () => {
    const content = { ...CONTENT, ai: { ...AI, reachTime: RULES.standardStep.stepTime } };
    const state = begun(startedWith(field(), combatants(1), combatants(1), SEED, content));
    const tiles = scoresOf(state, A1).tiles.map((item) => item.tile);
    // A diagonal Step lasts longer than step_time.
    expect(tiles[0]).toEqual(at(0, 0));
    expect(tiles).toHaveLength(3);
    expect(tiles).toEqual(expect.arrayContaining([at(1, 0), at(0, 1)]));
  });

  it('Spacing: with a spacing_distance of 1, spacing_penalty for each of the others of its side that stands around the Tile or goes there', () => {
    // The second Agent stands at (1,0), beside the first.
    const state = begun(started(field(), 2, 1));
    const scores = scoresOf(state, A1);
    expect(scoreAt(scores, at(0, 0)).spacing).toBe(AI.spacingPenalty);
    expect(scoreAt(scores, at(2, 1)).spacing).toBe(AI.spacingPenalty);
    expect(scoreAt(scores, at(3, 0)).spacing).toBe(0);
    // No Tile on which another Combatant stands is a Candidate Tile.
    expect(isCandidate(scores, at(1, 0))).toBe(false);
    // The Tiles around the Tile that its Go to names count as well, and that Tile is no Candidate Tile.
    const going = scoresOf(ordered(state, A2, goTo(at(5, 5))), A1);
    expect(scoreAt(going, at(4, 4)).spacing).toBe(AI.spacingPenalty);
    expect(scoreAt(going, at(0, 0)).spacing).toBe(AI.spacingPenalty);
    expect(isCandidate(going, at(5, 5))).toBe(false);
  });

  it('Spacing: each of the others of its side takes the more the nearer it is, out to spacing_distance', () => {
    // The second Agent stands at (1,0), beside the first.
    const begin = begun(started(field(), 2, 1));
    // A state holds the values of the fight.
    const state = { ...begin, ai: { ...begin.ai, spacingPenalty: 30, spacingDistance: 4 } };
    const scores = scoresOf(state, A1);
    expect(scoreAt(scores, at(0, 0)).spacing).toBe(30);
    // At a distance of 2 it takes 0.3 × (1 − 1 / 4), rounded down, and at one of 4 it takes 0.3 × (1 − 3 / 4).
    expect(scoreAt(scores, at(3, 0)).spacing).toBe(22);
    expect(scoreAt(scores, at(5, 0)).spacing).toBe(7);
    expect(scoreAt(scores, at(6, 0)).spacing).toBe(0);
    // The distance to the Tile that its Go to names counts when that is less.
    const going = scoresOf(ordered(state, A2, goTo(at(5, 5))), A1);
    expect(scoreAt(going, at(4, 4)).spacing).toBe(30);
    expect(scoreAt(going, at(3, 0)).spacing).toBe(22);
  });

  it('Shelter: shelter_bonus × the share of the opponents that count against which the Tile has cover', () => {
    const state = inTheOpen();
    const scores = scoresOf({ ...state, ai: { ...state.ai, shelterBonus: 50 } }, A1);
    // Behind the Half-wall it has Half cover against its only opponent, and on the Tile it stands on it has none.
    expect(scoreAt(scores, HALF_WALL).shelter).toBe(50);
    expect(scores.tiles[0]!.shelter).toBe(0);
    const without = scoresOf(state, A1);
    expect(scoreAt(scores, HALF_WALL).score - scoreAt(without, HALF_WALL).score).toBe(50);
  });

  it('Pull: Advance draws toward the Tiles from which an opponent is in reach of its Standard shot', () => {
    // The Enemy stands at (10,0), and the range of the Standard shot of the Test carbine is 3 Tiles, so the nearest
    // such Tile of the row is (7,0). No side is in Bounding overwatch, so the Agent weighs every Tile it reaches.
    const state = begun(
      startedWith(field(), combatants(1, { weapon: TEST_CARBINE.weapon }), combatants(1), SEED, UNBOUND),
    );
    const scores = scoresOf(state, A1);
    expect(scores.bound).toBeNull();
    const wayLeft = (x: number): number =>
      Math.max(0, 10 - TEST_CARBINE.standardShot.range - x) * RULES.standardStep.stepTime;
    for (const x of [0, 1, 4, 7, 9]) {
      expect(scoreAt(scores, at(x, 0)).pull).toBe(
        Math.floor((AI.pullWeight * (wayLeft(0) - wayLeft(x))) / TIME_UNIT),
      );
    }
  });

  it('Pull: Fall back draws toward the Starting area of its side, and weighs only Tiles that take it there', () => {
    const map = field();
    const out = withStance(begun(scene(map, [{ tile: at(5, 0) }], [{ tile: at(10, 0) }])), 'fallBack');
    const scores = scoresOf(out, A1);
    const pullOf = (steps: number): number =>
      Math.floor((AI.pullWeight * steps * RULES.standardStep.stepTime) / TIME_UNIT);
    expect(scoreAt(scores, at(4, 0)).pull).toBe(pullOf(1));
    expect(scoreAt(scores, at(1, 0)).pull).toBe(pullOf(4));
    // Neither the Tile it stands on nor a Tile further from the Starting area is weighed.
    expect(scores.tiles.every((item) => item.pull > 0)).toBe(true);
    expect([isCandidate(scores, at(5, 0)), isCandidate(scores, at(6, 0))]).toEqual([false, false]);
    // Once it stands on its Starting area, it weighs only Tiles of it.
    const home = withStance(begun(scene(map, [{ tile: at(1, 1) }], [{ tile: at(10, 0) }])), 'fallBack');
    const tiles = scoresOf(home, A1).tiles.map((item) => item.tile);
    expect(tiles[0]).toEqual(at(1, 1));
    expect(tiles.every((tile) => startingAreaAt(map, tile) === 'agents')).toBe(true);
    expect(tiles).toHaveLength(8);
  });

  it('Hold position: weighs only Tiles within hold_radius of the Tile on which it came to have the Stance', () => {
    const map = field();
    const state = withStance(begun(scene(map, [{ tile: at(5, 4) }], [{ tile: at(10, 0) }])), 'holdPosition');
    const scores = scoresOf(state, A1);
    expect(scores.tiles).toHaveLength(
      allTiles(map).filter((tile) => tileDistance(tile, at(5, 4)) <= AI.holdRadius).length,
    );
    expect(scores.tiles.every((item) => tileDistance(item.tile, at(5, 4)) <= AI.holdRadius)).toBe(true);
    // Hold position has no Pull.
    expect(scores.tiles.every((item) => item.pull === 0)).toBe(true);
  });

  it('is had by a Combatant Able to fight in the fight', () => {
    const state = begun(started(field(), 1, 2));
    expect(reasonOf(tileScores(CONTENT, started(field(), 1, 1), A1))).toBe('not_in_the_fight');
    expect(reasonOf(tileScores(CONTENT, state, 'agents-9'))).toBe('unknown_combatant');
    expect(reasonOf(tileScores(CONTENT, withValues(state, E2, { healthHundredths: 0 }), E2))).toBe(
      'not_able_to_fight',
    );
  });
});

describe('TAI: Tactical order of a decision', () => {
  it('a Combatant in the open with an opponent in view goes to the Half-wall two Tiles away', () => {
    const state = inTheOpen();
    const scores = scoresOf(state, A1);
    // Behind the Half-wall the Tile score is greater by at least commitment_margin, so it takes that Tile.
    expect(scoreAt(scores, HALF_WALL).score - scores.tiles[0]!.score).toBeGreaterThanOrEqual(
      AI.commitmentMargin,
    );
    expect(scores.chosen).toEqual(HALF_WALL);
    // Each Go to the Tactical AI gives names the Standard step.
    expect(combatant(after(state, TICK), A1).order).toEqual({
      kind: 'goTo',
      tile: HALF_WALL,
      stepType: 'standard',
      by: 'ai',
      given: 0,
      fired: false,
    });
    // There it keeps its Tile, and shoots at the Enemy from behind the Half-wall.
    const there = after(state, 2 * RULES.standardStep.stepTime + 2 * TICK, MISSES);
    expect(combatant(there, A1)).toMatchObject({
      tile: HALF_WALL,
      order: { kind: 'shoot', target: E1, by: 'ai' },
    });
    expect(scoresOf(there, A1).chosen).toEqual(HALF_WALL);
    expect(combatant(after(there, 20 * RULES.standardStep.stepTime, MISSES), A1).tile).toEqual(HALF_WALL);
  });

  it('getExposures gives each Combatant Able to fight its Exposure on the Tile it stands on', () => {
    const map = builtInCombatMaps(gdrs)[0]!;
    const placed = startedWith(map, combatants(3), combatants(3));
    // Outside the fight no Combatant has one.
    expect(exposures(CONTENT, placed)).toEqual([]);
    const state = after(begun(placed), 6 * TIME_UNIT, MISSES);
    const given = exposures(CONTENT, state) as readonly CombatantExposure[];
    const able = state.combatants.filter((item) => item.condition === 'ableToFight');
    expect(given.map((item) => item.combatant)).toEqual(able.map((item) => item.id));
    for (const { combatant: id, exposure } of given) {
      // The Tile a Combatant stands on is its first Candidate Tile, so its Exposure there is that of its Tile scores.
      expect(exposure).toBe(scoresOf(state, id).tiles[0]!.exposure);
    }
  });

  it('what getTileScores shows is what the Tactical AI decides with', () => {
    const state = begun(startedWith(builtInCombatMaps(gdrs)[0]!, combatants(3), combatants(3)));
    for (const { id, tile } of state.combatants) {
      // Only this Combatant makes a decision in the first Tick, so it decides on the state as Begin left it, and
      // counts no Tactical order that a decision made before its own gave.
      const alone = {
        ...state,
        combatants: state.combatants.map((item) =>
          item.id === id ? item : { ...item, ai: { decided: 0, decideAt: null } },
        ),
      };
      const { chosen } = scoresOf(alone, id);
      const order = combatant(after(alone, TICK), id).order;
      if (sameTile(chosen, tile)) {
        // It keeps its Tile, and shoots or turns from where it stands.
        expect(order?.kind).not.toBe('goTo');
      } else {
        expect(order).toMatchObject({ kind: 'goTo', tile: chosen, by: 'ai' });
      }
    }
  });

  it('keeps its Tile unless another has a Tile score greater by at least commitment_margin', () => {
    // In the open no Tile is better than the one it stands on, so it stays and shoots.
    const state = applied(begun(started(field(), 1, 1)), ENEMIES_BY_HAND);
    const scores = scoresOf(state, A1);
    const best = Math.max(...scores.tiles.map((item) => item.score));
    expect(best - scores.tiles[0]!.score).toBeLessThan(AI.commitmentMargin);
    expect(scores.chosen).toEqual(at(0, 0));
    // With no commitment_margin it takes a Tile with the greatest Tile score, the first of them in their order.
    const content = { ...CONTENT, ai: { ...AI, commitmentMargin: 0, spacingPenalty: 9000 } };
    const crowded = begun(startedWith(field(), combatants(2), combatants(1), SEED, content));
    const moved = tileScores(content, crowded, A1) as TileScores;
    const top = Math.max(...moved.tiles.map((item) => item.score));
    expect(moved.chosen).toEqual(moved.tiles.find((item) => item.score === top)!.tile);
    expect(moved.chosen).not.toEqual(at(0, 0));
  });

  it('a Combatant that keeps its Tile shoots at the opponent in view: the Aimed shot when none watches it', () => {
    const watched = applied(begun(started(field(), 1, 1)), ENEMIES_BY_HAND);
    expect(combatant(after(watched, TICK), A1).order).toEqual({
      kind: 'shoot',
      target: E1,
      shotType: 'standard',
      by: 'ai',
      given: 0,
      fired: false,
    });
    // The Enemy looks away, so the Agent takes the time of the Aimed shot.
    const unwatched = withValues(watched, E1, { facing: 'east' });
    expect(combatant(after(unwatched, TICK), A1).order).toMatchObject({ kind: 'shoot', shotType: 'aimed' });
    // The Weapon handling of the Test carbine offers none.
    const carbine = applied(
      begun(startedWith(field(4), combatants(1, { weapon: TEST_CARBINE.weapon }), combatants(1))),
      ENEMIES_BY_HAND,
    );
    expect(combatant(after(withValues(carbine, E1, { facing: 'east' }), TICK), A1).order).toMatchObject({
      kind: 'shoot',
      shotType: 'standard',
    });
  });

  it('counts focus_bonus percent more against a target that a Shoot of another of its side names', () => {
    // Two Agents and two Enemies in the open: each Agent has the same Damage rate against either Enemy.
    const state = applied(begun(started(field(), 2, 2)), ENEMIES_BY_HAND);
    expect(combatant(after(state, TICK), A2).order).toMatchObject({ kind: 'shoot', target: E1 });
    const focused = ordered(state, A1, shootAt(E2));
    expect(combatant(after(focused, TICK), A2).order).toMatchObject({ kind: 'shoot', target: E2 });
  });

  it('with no opponent in view it turns to the nearest, and then is given no Tactical order', () => {
    // A line of Walls with a closed Door stands between the Agent and the Enemy, and the Agent holds its position.
    let map = field();
    for (let y = 0; y < map.height; y += 1) {
      map = withPiece(map, at(5, y), 'east', y === 0 ? 'door' : 'wall');
    }
    const placed = scene(map, [{ tile: at(1, 4), values: { facing: 'north' } }], [{ tile: at(10, 4) }]);
    const state = withStance(applied(begun(placed), ENEMIES_BY_HAND), 'holdPosition');
    expect(combatant(after(state, TICK), A1).order).toMatchObject({ kind: 'face', facing: 'east', by: 'ai' });
    const turned = after(state, 2 * RULES.rotationTime + TEST_RIFLE.raise + 10 * TICK);
    expect(combatant(turned, A1)).toMatchObject({ facing: 'east', raised: true, order: null, action: null });
  });
});

describe('TAI: Decisions', () => {
  it('are made for a Combatant only while the Tactical AI of its side is on', () => {
    const decided = after(begun(started(field(), 2, 2)), TICK);
    for (const item of decided.combatants) {
      expect(item.order?.by).toBe('ai');
      expect(item.ai.decided).toBe(0);
    }
    // Turning it off takes from each Combatant of the side the Tactical order that the Tactical AI gave it.
    const off = applied(decided, { kind: 'setTacticalAi', side: 'agents', on: false });
    expect(off.aiOn).toEqual({ agents: false, enemies: true });
    expect([A1, A2, E1, E2].map((id) => combatant(off, id).order?.by ?? null)).toEqual([
      null,
      null,
      'ai',
      'ai',
    ]);
    expect(rejected(off, { kind: 'setTacticalAi', side: 'agents', on: false })).toBe('already_set');
    // A Tactical order that an Order input gave stays.
    const sent = applied(ordered(decided, A1, goTo(at(3, 3))), {
      kind: 'setTacticalAi',
      side: 'agents',
      on: false,
    });
    expect(combatant(sent, A1).order).toMatchObject({ kind: 'goTo', by: 'input' });
    // While it is off, no Agent is given a Tactical order; once it is on again, each decides at once.
    const idle = after(off, 30 * TICK, MISSES);
    expect([A1, A2].map((id) => combatant(idle, id).order)).toEqual([null, null]);
    const on = after(applied(idle, { kind: 'setTacticalAi', side: 'agents', on: true }), TICK, MISSES);
    expect([A1, A2].map((id) => combatant(on, id).order?.by)).toEqual(['ai', 'ai']);
  });

  it('a Tactical order that an Order input gave is carried out to its end before the Tactical AI decides', () => {
    // The Tactical AI has the Agent shoot from where it stands, and an Order input sends it across the field.
    const state = after(applied(begun(started(field(), 1, 1)), ENEMIES_BY_HAND), TICK);
    expect(combatant(state, A1).order).toMatchObject({ kind: 'shoot', by: 'ai' });
    const target = at(4, 6);
    const going = ordered(state, A1, goTo(target));
    const time = (tacticalPath(CONTENT, going, A1, target, 'standard') as TacticalPath).time;
    for (let passed = TICK; passed < time; passed += 25 * TICK) {
      expect(combatant(after(going, passed), A1).order).toMatchObject({
        kind: 'goTo',
        tile: target,
        by: 'input',
      });
    }
    const there = after(going, time);
    expect(combatant(there, A1)).toMatchObject({ tile: target, order: null });
    // Then a decision falls due at once.
    const next = combatant(after(there, TICK), A1);
    expect(next.ai.decided).toBe(there.time);
    expect(next.order?.by).toBe('ai');
  });

  it('a decision that gives the Tactical order the Combatant already has changes nothing', () => {
    // With a rethink_time of 1 Time Unit the Agent decides again 10 times before its first shot, each time for the
    // Shoot it has, which goes on as it was given at the start.
    const content = { ...CONTENT, ai: { ...AI, rethinkTime: 10 * TICK } };
    const state = applied(
      begun(startedWith(field(), combatants(1), combatants(1), SEED, content)),
      ENEMIES_BY_HAND,
    );
    const aiming = combatant(after(state, TEST_RIFLE.raise + 20 * TICK), A1);
    expect(aiming).toMatchObject({
      order: { kind: 'shoot', target: E1, given: 0 },
      action: { kind: 'aim', started: TEST_RIFLE.raise },
    });
    expect(aiming.ai.decided).toBeGreaterThan(0);
    expect(firesOf(after(state, FIRST_FIRE, MISSES)).map((fire) => fire.time)).toEqual([FIRST_FIRE]);
  });

  /**
   * The Agent holds its position west of a line of Walls, its weapon raised, and the Enemy stands behind the Wall
   * beside the Doorway, out of view. The Agent makes its first decision, and from then on the Tactical AI decides for
   * neither, so that what falls due is seen. Then the Enemy steps into the Doorway.
   */
  const atTheDoorway = (facing: 'east' | 'west'): TacticalCombatState => {
    const placed = scene(
      walled(6),
      [{ tile: at(2, 1), values: { raised: true, facing } }],
      [{ tile: at(7, 0) }],
    );
    const decided = after(withStance(applied(begun(placed), ENEMIES_BY_HAND), 'holdPosition'), TICK);
    const byHand = applied(decided, { kind: 'setTacticalAi', side: 'agents', on: false });
    return after(ordered(byHand, E1, goTo(at(7, 1))), RULES.standardStep.stepTime);
  };

  it('fall due reaction_delay after an opponent comes into view, and unseen_reaction_delay outside its Cone', () => {
    const seen = atTheDoorway('east');
    expect(combatant(seen, E1).tile).toEqual(at(7, 1));
    expect(combatant(seen, A1).ai.decideAt).toBe(seen.time + AI.reactionDelay);
    // An Agent that looks away takes longer to react.
    const unseen = atTheDoorway('west');
    expect(combatant(unseen, A1).facing).not.toBe('east');
    expect(combatant(unseen, A1).ai.decideAt).toBe(unseen.time + AI.unseenReactionDelay);
  });

  it('fall due for the target of a Fire, and for the others of the side of a Combatant that falls', () => {
    // The Tactical AI decides for no one, so no decision that falls due is made.
    const state = begunByHand(
      startedWith(field(), combatants(2, { currentHealth: 1, effectiveMaxHealth: 1 }), combatants(1)),
    );
    const decided = {
      ...state,
      combatants: state.combatants.map((item) => ({ ...item, ai: { decided: 0, decideAt: null } })),
    };
    const hit = after(ordered(decided, E1, shootAt(A1)), FIRST_FIRE, HITS);
    expect(combatant(hit, A1).condition).toBe('dead');
    expect(combatant(hit, A1).ai.decideAt).toBeNull();
    expect(combatant(hit, A2).ai.decideAt).toBe(FIRST_FIRE + AI.reactionDelay);
    // A miss: the target decides after its reaction delay, the longer one when the shooter is outside its Cone.
    const missed = after(ordered(decided, E1, shootAt(A1)), FIRST_FIRE, MISSES);
    expect(combatant(missed, A1).ai.decideAt).toBe(FIRST_FIRE + AI.reactionDelay);
    const behind = withValues(decided, A1, { facing: 'west' });
    expect(combatant(after(ordered(behind, E1, shootAt(A1)), FIRST_FIRE, MISSES), A1).ai.decideAt).toBe(
      FIRST_FIRE + AI.unseenReactionDelay,
    );
  });

  it('a Combatant that watches a Doorway with its weapon raised fires before the one that steps into it', () => {
    // The Tactical AI decides for the Agent; the Enemy steps into the Doorway and is at once told to shoot.
    const placed = scene(walled(6), [{ tile: at(2, 1), values: { raised: true } }], [{ tile: at(7, 0) }]);
    const state = withStance(applied(begun(placed), ENEMIES_BY_HAND), 'holdPosition');
    const stepped = after(ordered(state, E1, goTo(at(7, 1))), RULES.standardStep.stepTime);
    // Until then the Agent stood as it was, facing the Doorway.
    expect(combatant(stepped, A1)).toMatchObject({
      tile: at(2, 1),
      facing: 'east',
      raised: true,
      order: null,
    });
    const fires = firesOf(after(ordered(stepped, E1, shootAt(A1)), 30 * RULES.standardStep.stepTime, MISSES));
    expect(fires.slice(0, 2).map((fire) => [fire.shooter, fire.time])).toEqual([
      // The Agent reacts, and needs only the Aim.
      [A1, RULES.standardStep.stepTime + AI.reactionDelay + STANDARD.aim + TICK],
      // The Enemy needs a Rotation until the Agent lies in its Cone, the Raise, and the Aim.
      [E1, RULES.standardStep.stepTime + RULES.rotationTime + TEST_RIFLE.raise + STANDARD.aim + TICK],
    ]);
  });
});

describe('TAI: Stance Fall back', () => {
  it('takes a Combatant to the Starting area of its side, where it stays', () => {
    // The Agent stands in the open, 6 Tiles from the Starting area of its side, with an Enemy in view.
    const map = field();
    const placed = scene(map, [{ tile: at(7, 5) }], [{ tile: at(10, 0) }]);
    const state = withStance(applied(begun(placed), ENEMIES_BY_HAND), 'fallBack');
    const wayHome = (tile: TilePosition): number =>
      Math.min(
        ...allTiles(map)
          .filter((home) => startingAreaAt(map, home) === 'agents')
          .map((home) => Math.max(Math.abs(home.x - tile.x), Math.abs(home.y - tile.y))),
      );
    // It never steps away from its Starting area.
    let last = wayHome(at(7, 5));
    let fight = state;
    for (let passed = 0; passed < 40 * RULES.standardStep.stepTime; passed += RULES.standardStep.stepTime) {
      fight = after(fight, RULES.standardStep.stepTime, MISSES);
      const now = wayHome(combatant(fight, A1).tile);
      expect(now).toBeLessThanOrEqual(last);
      last = now;
    }
    expect(last).toBe(0);
    expect(fight.stage).toBe('fight');
  });
});

describe('TAI: Retreat of the Agents side', () => {
  // The Retreated check as Fixture values: the Agents retreat below half the Combat rating they started with, when
  // the Combat rating of the Enemies is at least theirs.
  const content: TacticalContent = {
    ...CONTENT,
    combatParameters: {
      ...gdrs.combatParameters,
      retreatBelowAgentRatingFraction: ratio(1, 2),
      retreatAtEnemyToAgentRating: q(1),
    },
  };
  const holds = (state: TacticalCombatState): boolean => {
    const sim = simOf(state, content);
    return retreatedCheckHolds(
      ratingOf(sim, 'agents'),
      ratingOf(sim, 'enemies'),
      state.startRating,
      content.combatParameters,
    );
  };
  /**
   * A fight of 4 Agents and 4 Enemies, the Enemies by hand, in which only `alive` Agents are still alive, and the
   * first Agent stands outside the Starting area of its side.
   */
  const outnumbered = (alive: number): TacticalCombatState => {
    let state = applied(begun(started(field(), 4, 4), content), ENEMIES_BY_HAND, content);
    state = standing(state, A1, at(4, 5));
    for (let place = alive + 1; place <= 4; place += 1) {
      state = withValues(state, `agents-${place}`, { healthHundredths: 0 });
    }
    return state;
  };
  const next = (state: TacticalCombatState, time = TICK): TacticalCombatState =>
    after(state, time, MISSES, content);

  it('the Tactical AI starts it after the first Tick after which the Retreated check of a Combat holds', () => {
    const even = outnumbered(4);
    expect(holds(even)).toBe(false);
    expect(next(even).retreating).toBe(false);
    const lost = outnumbered(1);
    expect(holds(lost)).toBe(true);
    const retreating = next(lost);
    expect(retreating.retreating).toBe(true);
    expect(retreating.log.slice(-2)).toEqual([
      { time: TICK, kind: 'retreat' },
      { time: TICK, kind: 'task', combatant: A1, task: 'fallingBack' },
    ]);
    // The Agent that is left goes back to the Starting area of its side, and the Combat outcome is Retreated.
    const ended = next(retreating, 100 * RULES.standardStep.stepTime);
    expect(ended).toMatchObject({ stage: 'ended', outcome: 'Retreated' });
    expect(startingAreaAt(ended.map, combatant(ended, A1).tile)).toBe('agents');
  });

  it('only while the Tactical AI of the Agents side is on, and not again after a Cancel retreat input', () => {
    const off = applied(outnumbered(1), { kind: 'setTacticalAi', side: 'agents', on: false }, content);
    expect(next(off, 20 * TICK).retreating).toBe(false);
    const on = applied(next(off, 20 * TICK), { kind: 'setTacticalAi', side: 'agents', on: true }, content);
    expect(next(on).retreating).toBe(true);
    const cancelled = applied(next(on), { kind: 'cancelRetreat' }, content);
    expect(cancelled).toMatchObject({ retreating: false, aiMayRetreat: false });
    expect(next(cancelled, 50 * TICK).retreating).toBe(false);
  });
});

/** A Tile a Combatant stood on, with the time it was first seen there and the Stance it then had. */
interface Stood {
  readonly tile: TilePosition;
  readonly time: number;
  readonly stance: Stance;
}

/**
 * Plays a Tactical combat to its end, and returns it with the Tiles each Combatant stood on, in order, each with the
 * time it was first seen there and the Stance it then had. A Step lasts longer than the time between two looks, so no
 * Tile is missed.
 */
function played(
  start: TacticalCombatState,
  content: TacticalContent = CONTENT,
): { end: TacticalCombatState; walks: Map<string, Stood[]> } {
  const walks = new Map<string, Stood[]>();
  for (const item of start.combatants) {
    walks.set(item.id, [{ tile: item.tile, time: 0, stance: item.stance }]);
  }
  let state = start;
  while (state.stage === 'fight') {
    state = after(state, 10 * TICK, undefined, content);
    for (const item of state.combatants) {
      const walk = walks.get(item.id)!;
      if (!sameTile(walk.at(-1)!.tile, item.tile)) {
        walk.push({ tile: item.tile, time: state.time, stance: item.stance });
      }
    }
  }
  return { end: state, walks };
}

describe('TAI: a Tactical combat that the Tactical AI plays', () => {
  const fights: [string, () => TacticalCombatState][] = [
    ['2 against 2 on an open field', () => begun(started(field(), 2, 2))],
    ['3 against 3 around a line of Walls with a Doorway', () => begun(started(walled(5), 3, 3))],
    [
      '3 against 3 on a Combat map of the Game build',
      () => begun(startedWith(builtInCombatMaps(gdrs)[0]!, combatants(3), combatants(3))),
    ],
  ];

  for (const [name, start] of fights) {
    it(`${name}: ends long before the time limit, and no Combatant walks back and forth`, () => {
      const { end, walks } = played(start());
      expect(end.stage).toBe('ended');
      expect(end.time).toBeLessThan(RULES.timeLimit / 4);
      for (const walk of walks.values()) {
        for (let place = 2; place < walk.length; place += 1) {
          const [from, to, back] = [walk[place - 2]!, walk[place - 1]!, walk[place]!];
          if (!sameTile(from.tile, back.tile)) {
            continue;
          }
          // It is back on the Tile it last left: only rethink_time after it left it, or with another Stance.
          expect(back.stance !== to.stance || back.time - to.time >= AI.rethinkTime).toBe(true);
          // And it does not go on to the other Tile again.
          const again = walk[place + 1];
          expect(again !== undefined && sameTile(again.tile, to.tile)).toBe(false);
        }
      }
    });
  }

  it('with what the Game build holds: a Tactical combat ends', () => {
    const content = tacticalContentOf(gdrs);
    const weapon = content.handlings[0]!.weapon;
    const map = builtInCombatMaps(gdrs)[0]!;
    const start = begun(
      startedWith(map, combatants(2, { weapon }), combatants(2, { weapon }), SEED, content),
      content,
    );
    const end = after(start, content.rules.timeLimit, undefined, content);
    expect(end.stage).toBe('ended');
    expect(['Won', 'Wiped', 'Retreated']).toContain(end.outcome);
  });
});
