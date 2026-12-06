/**
 * Tests of TCOMBAT: Shots, the Hit chance of a shot, the Effects of a shot, and what a Combatant watches.
 *
 * Every time and factor of a Tactical combat is a Retunable value, so the tests set them as Fixture values, those of
 * the worked examples of the specification, and derive each expected value from the rule. The scenes turn the Tactical
 * AI of both sides off, so that each Combatant does only what an Order input has it do.
 */
import { describe, expect, it } from 'vite-plus/test';
import { damageBounds } from '../../src/engine/mechanics/combat/combat.ts';
import { inCone, lineOfSight } from '../../src/engine/mechanics/combat-v2/geometry.ts';
import { allTiles, type TilePosition } from '../../src/engine/mechanics/combat-v2/map.ts';
import {
  TICK,
  hitChanceOfShot,
  shotHitChance,
  type ShotHandling,
} from '../../src/engine/mechanics/combat-v2/shots.ts';
import {
  sightLines,
  tacticalShots,
  watchedTiles,
  type SightLine,
  type TacticalShotOption,
} from '../../src/engine/mechanics/combat-v2/tactical-combat.ts';
import type { TacticalCombatState } from '../../src/engine/mechanics/combat-v2/tactical-state.ts';
import { gdrs } from '../helpers/game.ts';
import {
  CONTENT,
  RULES,
  TEST_CARBINE,
  TEST_RIFLE,
  after,
  at,
  begunByHand,
  combatant,
  combatants,
  field,
  firesOf,
  fixedShots,
  goTo,
  ordered,
  reasonOf,
  scene,
  shootAt,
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

/** The least and the greatest damage outcome of a hit by a Combatant as `combatants` makes them. */
const BOUNDS = damageBounds(combatants(1)[0]!.effectiveWeaponDamage, gdrs.combatParameters);

/** A Combatant that the least damage outcome of such a hit leaves dead. */
const FRAIL = { currentHealth: BOUNDS.lo, effectiveMaxHealth: BOUNDS.lo };

const HITS = fixedShots(true, BOUNDS.lo);
const MISSES = fixedShots(false);

/** When the first Standard shot of a Shoot given at the time 0 to a Combatant with a lowered Test rifle is made. */
const FIRST_FIRE = TEST_RIFLE.raise + STANDARD.aim + TICK;

/**
 * The Hit chance of a shot by its formula, evaluated exactly in whole numbers of any size and rounded once. `a` and
 * `d` are the effective skill of the shooter and of the target, and each of `factors` is a factor in hundredths.
 */
function expectedHitChance(
  a: number,
  d: number,
  shot: ShotHandling,
  distance: number,
  factors: readonly number[] = [],
): number {
  const attacker = BigInt(a) * BigInt(a);
  const both = attacker + BigInt(d) * BigInt(d);
  // ranged = A² × accuracy / (A² + D²) − distance_penalty × the Tiles beyond the range, here over 100 × (A² + D²).
  const beyond = BigInt(Math.max(0, distance - shot.range));
  let over = 10n * (100n * attacker * BigInt(shot.accuracy) - BigInt(RULES.distancePenalty) * beyond * both);
  let under = 100n * both;
  for (const factor of factors) {
    over *= BigInt(factor);
    under *= 100n;
  }
  const chance = over <= 0n ? 0n : over / under;
  return Number(chance < 1n ? 1n : chance > 999n ? 999n : chance);
}

const squaresOf = (a: number, d: number): { attacker: number; both: number } => ({
  attacker: a * a,
  both: a * a + d * d,
});

/** The shots the first Agent would have from a Tile, or from the Tile it stands on. */
const shotsOf = (state: TacticalCombatState, tile?: TilePosition): readonly TacticalShotOption[] =>
  tacticalShots(CONTENT, state, A1, tile ?? combatant(state, A1).tile) as readonly TacticalShotOption[];

describe('TCOMBAT: Hit chance of a shot', () => {
  it('the worked example: 25.8%', () => {
    // A shooter with an effective skill of 120 at a target with 80, 24 Tiles away, that has a cover of 0.3 against it,
    // does not look its way, and is Moving.
    const squares = squaresOf(120, 80);
    expect(hitChanceOfShot(RULES, squares, STANDARD, 24, 70, true, false, true)).toBe(258);
    expect(
      shotHitChance(RULES, squares, STANDARD, {
        distance: 24,
        cover: 30,
        unseenAttacker: true,
        shooterMoving: false,
        targetMoving: true,
      }),
    ).toBe(258);
    expect(
      expectedHitChance(120, 80, STANDARD, 24, [70, RULES.unseenAttackerFactor, RULES.movingTargetFactor]),
    ).toBe(258);
  });

  it('is formed exactly and rounded down once, whatever the skills, the distance, and the factors', () => {
    const flags = [false, true];
    for (const [a, d] of [
      [100, 100],
      [120, 80],
      [37, 211],
      [300, 55],
      // Skills whose squares leave the whole numbers a machine multiplies exactly.
      [9_000_000, 7_000_000],
    ] as const) {
      for (const shot of [STANDARD, AIMED, TEST_CARBINE.standardShot]) {
        for (const distance of [1, shot.range, shot.range + 1, shot.range + 9, 90]) {
          for (const cover of [100, RULES.halfCover, RULES.fullCover]) {
            for (const unseen of flags) {
              for (const moving of flags) {
                const factors = [
                  cover,
                  unseen ? RULES.unseenAttackerFactor : 100,
                  moving ? RULES.movingShooterFactor : 100,
                  moving ? RULES.movingTargetFactor : 100,
                ];
                const chance = hitChanceOfShot(
                  RULES,
                  squaresOf(a, d),
                  shot,
                  distance,
                  cover,
                  unseen,
                  moving,
                  moving,
                );
                if (chance !== expectedHitChance(a, d, shot, distance, factors)) {
                  throw new Error(
                    `The Hit chance differs for ${a} against ${d} at ${distance} Tiles: ${chance}`,
                  );
                }
              }
            }
          }
        }
      }
    }
  });

  it('is at least 0.1% and at most 99.9%, and no shot is refused for its distance', () => {
    // Far beyond its range a shot is left the least Hit chance.
    expect(hitChanceOfShot(RULES, squaresOf(100, 100), STANDARD, 90, 100, false, false, false)).toBe(1);
    // A far better shooter by an accuracy above 100.
    expect(hitChanceOfShot(RULES, squaresOf(1000, 10), AIMED, 5, 100, false, false, false)).toBe(999);
  });

  describe('of the shots a Combatant would have', () => {
    // The Agent stands at (0,0) and faces east, and the Enemy stands 10 Tiles east of it and faces west.
    const state = begunByHand(started(field(), 1, 1));
    const skill = combatant(state, A1).effectiveSkill;
    const chance = (shot: ShotHandling, distance: number, factors: readonly number[] = []): number =>
      expectedHitChance(skill, combatant(state, E1).effectiveSkill, shot, distance, factors);

    it('the Standard shot and then the Aimed shot at each opponent in Line of sight, with what forms each', () => {
      expect(shotsOf(state)).toEqual(
        [
          { shotType: 'standard', aimTime: STANDARD.aim, hitChance: chance(STANDARD, 10) },
          { shotType: 'aimed', aimTime: AIMED.aim, hitChance: chance(AIMED, 10) },
        ].map((shot) => ({
          ...shot,
          target: E1,
          distance: 10,
          cover: 0,
          unseenAttacker: false,
          shooterMoving: false,
          targetMoving: false,
          leastDamage: BOUNDS.lo,
          greatestDamage: BOUNDS.hi,
        })),
      );
      expect(reasonOf(tacticalShots(CONTENT, state, 'agents-9', at(0, 0)))).toBe('unknown_combatant');
      expect(reasonOf(tacticalShots(CONTENT, state, A1, at(99, 0)))).toBe('malformed_input');
    });

    it('Distance: rounded down, and each Tile beyond the range takes distance_penalty', () => {
      // A Field 40 Tiles wide puts the Enemy 38 Tiles east of the Agent, beyond the range of both Shot types.
      const far = begunByHand(started(field(40), 1, 1));
      expect(shotsOf(far).map((shot) => [shot.distance, shot.hitChance])).toEqual([
        [38, chance(STANDARD, 38)],
        [38, chance(AIMED, 38)],
      ]);
      // Tiles 3 columns and 4 rows apart are at a distance of 5.
      expect(shotsOf(state, at(7, 4))[0]!.distance).toBe(5);
    });

    it('Cover factor: by the cover the Tile of the target has against the Tile of the shooter', () => {
      // A Half-wall on the west side of the Tile of the Enemy is beside it on the line of a shot along its row.
      const half = begunByHand(started(withPiece(field(), at(10, 0), 'west', 'halfWall'), 1, 1));
      expect(shotsOf(half).map((shot) => [shot.cover, shot.hitChance])).toEqual([
        [45, chance(STANDARD, 10, [55])],
        [45, chance(AIMED, 10, [55])],
      ]);
      // The cover is counted along the line: a line that does not cross the Half-wall finds none.
      expect(shotsOf(half, at(11, 4))[0]!.cover).toBe(0);
      // A Wall there hides it from its own row, and a line that sees past the Wall does not cross it, so it gives
      // nothing against a Tile further west.
      const full = begunByHand(started(withPiece(field(), at(10, 0), 'west', 'wall'), 1, 1));
      expect(shotsOf(full)).toEqual([]);
      const past = shotsOf(full, at(7, 5))[0]!;
      expect(past).toMatchObject({ cover: 0, distance: 5 });
      expect(past.hitChance).toBe(
        chance(STANDARD, 5, [past.unseenAttacker ? RULES.unseenAttackerFactor : 100]),
      );
    });

    it('Unseen factor: where the shooter stands on a Tile outside the Cone of the target', () => {
      const away = withValues(state, E1, { facing: 'east' });
      expect(shotsOf(away).map((shot) => [shot.unseenAttacker, shot.hitChance])).toEqual([
        [true, chance(STANDARD, 10, [RULES.unseenAttackerFactor])],
        [true, chance(AIMED, 10, [RULES.unseenAttackerFactor])],
      ]);
    });

    it('Shooter factor and target factor: where the shooter or the target is Moving', () => {
      // The Agent makes a Step, and is Moving until settle_time after the Step took effect.
      const stepped = after(ordered(state, A1, goTo(at(1, 0))), RULES.standardStep.stepTime);
      expect(shotsOf(stepped)[0]).toMatchObject({
        shooterMoving: true,
        hitChance: chance(STANDARD, 9, [RULES.movingShooterFactor]),
      });
      // A shot from another Tile is one it would make once it stands there, after a new Aim.
      expect(shotsOf(stepped, at(2, 0))[0]!.shooterMoving).toBe(false);
      expect(shotsOf(after(stepped, RULES.settleTime - TICK))[0]!.shooterMoving).toBe(true);
      expect(shotsOf(after(stepped, RULES.settleTime))[0]!.shooterMoving).toBe(false);
      const targetStepped = after(ordered(state, E1, goTo(at(9, 0))), RULES.standardStep.stepTime);
      expect(shotsOf(targetStepped)[0]).toMatchObject({
        targetMoving: true,
        hitChance: chance(STANDARD, 9, [RULES.movingTargetFactor]),
      });
    });

    it('none at an opponent whose Tile has no Line of sight, and none for a Combatant not Able to fight', () => {
      const hidden = begunByHand(scene(walled(), [{ tile: at(1, 1) }], [{ tile: at(4, 0) }]));
      expect(shotsOf(hidden)).toEqual([]);
      // Through the Doorway it has them.
      expect(shotsOf(hidden, at(3, 2))).toHaveLength(2);
      expect(shotsOf(withValues(state, A1, { healthHundredths: 0 }))).toEqual([]);
      expect(shotsOf(withValues(state, E1, { healthHundredths: 0 }))).toEqual([]);
    });
  });
});

describe('TCOMBAT: Shots', () => {
  // The Agent stands at (0,0) and faces east; the two Enemies stand at (10,0) and (11,0) and face west.
  const state = begunByHand(started(field(), 1, 2));
  const raised = TEST_RIFLE.raise;
  const aimed = raised + STANDARD.aim;
  /** The time from one Fire to the next at the same target: the Recover, the Aim again, and the Tick of the Fire. */
  const cycle = TEST_RIFLE.recover + STANDARD.aimAgain + TICK;
  /** The Tactical action the first Agent starts in the next Tick, by its kind and how long it lasts. */
  const starts = (next: TacticalCombatState): [string, number] => {
    const action = combatant(after(next, TICK), A1).action!;
    return [action.kind, action.ends - action.started];
  };

  it('the worked example: the first Standard shot is made in the Tick that ends at the time 71', () => {
    const shooting = ordered(state, A1, shootAt(E1));
    expect(combatant(after(shooting, TICK), A1).action).toEqual({ kind: 'raise', started: 0, ends: raised });
    expect(combatant(after(shooting, raised), A1)).toMatchObject({ raised: true, action: null });
    expect(combatant(after(shooting, raised + TICK), A1).action).toEqual({
      kind: 'aim',
      started: raised,
      ends: aimed,
      target: E1,
      shotType: 'standard',
    });
    // The Fire follows a completed Aim at once, and lasts one Tick.
    expect(combatant(after(shooting, aimed), A1)).toMatchObject({
      aimedAt: E1,
      action: { kind: 'fire', started: aimed, ends: aimed + TICK, target: E1, shotType: 'standard' },
    });
    const fired = after(shooting, aimed + TICK, MISSES);
    expect(FIRST_FIRE).toBe(71);
    expect(firesOf(fired).map((fire) => [fire.shooter, fire.target, fire.time])).toEqual([
      [A1, E1, FIRST_FIRE],
    ]);
    // The Recover follows every Fire, and the Shoot ends after it.
    expect(combatant(fired, A1).action).toEqual({
      kind: 'recover',
      started: FIRST_FIRE,
      ends: FIRST_FIRE + TEST_RIFLE.recover,
    });
    expect(combatant(after(fired, TEST_RIFLE.recover - TICK), A1).order).not.toBeNull();
    expect(combatant(after(fired, TEST_RIFLE.recover), A1)).toMatchObject({
      order: null,
      action: null,
      raised: true,
    });
  });

  it('the worked example: each further shot at the same target is made 41 Ticks after the last', () => {
    expect(cycle).toBe(41);
    let shooting = after(ordered(state, A1, shootAt(E1)), FIRST_FIRE, MISSES);
    for (let shot = 2; shot <= 3; shot += 1) {
      shooting = after(ordered(shooting, A1, shootAt(E1)), cycle, MISSES);
      expect(firesOf(shooting).map((fire) => fire.time)).toHaveLength(shot);
      expect(firesOf(shooting).at(-1)!.time).toBe(FIRST_FIRE + (shot - 1) * cycle);
    }
  });

  it('Aim: lasts aim_again only at the target of its last completed Aim, its weapon raised ever since', () => {
    const done = after(ordered(state, A1, shootAt(E1)), FIRST_FIRE + TEST_RIFLE.recover, MISSES);
    expect(starts(ordered(done, A1, shootAt(E1)))).toEqual(['aim', STANDARD.aimAgain]);
    expect(starts(ordered(done, A1, shootAt(E1, 'aimed')))).toEqual(['aim', AIMED.aimAgain]);
    expect(starts(ordered(done, A1, shootAt(E2)))).toEqual(['aim', STANDARD.aim]);
    // A Go to has it make a Lower, after which its next Aim at the same target is a new one.
    const lowered = after(ordered(done, A1, goTo(at(1, 0))), TEST_RIFLE.lower + RULES.standardStep.stepTime);
    expect(combatant(lowered, A1)).toMatchObject({ tile: at(1, 0), raised: false, aimedAt: null });
    const up = after(ordered(lowered, A1, shootAt(E1)), TEST_RIFLE.raise);
    expect(starts(up)).toEqual(['aim', STANDARD.aim]);
    // Its `aimTime` says the same of the shots it would have.
    expect(shotsOf(done).map((shot) => [shot.target, shot.shotType, shot.aimTime])).toEqual([
      [E1, 'standard', STANDARD.aimAgain],
      [E1, 'aimed', AIMED.aimAgain],
      [E2, 'standard', STANDARD.aim],
      [E2, 'aimed', AIMED.aim],
    ]);
    expect(shotsOf(done, at(1, 0))[0]!.aimTime).toBe(STANDARD.aim);
  });

  it('Shoot: Rotations the shorter way round until the Tile of the target lies in its Cone, then the Raise', () => {
    // The Agent faces west, away from its target, so it turns clockwise, and after 3 Rotations it faces north-east.
    const away = ordered(withValues(state, A1, { facing: 'west' }), A1, shootAt(E1));
    const turned = 3 * RULES.rotationTime;
    expect(combatant(after(away, turned), A1)).toMatchObject({ facing: 'northEast', action: null });
    expect(combatant(after(away, turned + TICK), A1).action).toMatchObject({
      kind: 'raise',
      started: turned,
    });
    // In every Tick of the Aim it has the Facing nearest to the direction of its target.
    expect(combatant(after(away, turned + raised + TICK), A1)).toMatchObject({
      facing: 'east',
      action: { kind: 'aim' },
    });
  });

  it('Shoot fails when the Aim cannot start, for want of Line of sight', () => {
    const hidden = begunByHand(scene(walled(), [{ tile: at(1, 1) }], [{ tile: at(4, 0) }]));
    const failed = after(ordered(hidden, A1, shootAt(E1)), raised + TICK);
    expect(combatant(failed, A1)).toMatchObject({ raised: true, order: null, action: null });
  });

  describe('at a Doorway', () => {
    // The Agent stands with its weapon raised and has the Doorway in its Cone; the Enemy stands behind the Wall
    // beside the Doorway with its weapon lowered, and makes a Step into the Doorway.
    const doorway = begunByHand(
      scene(walled(), [{ tile: at(1, 1), values: { raised: true } }], [{ tile: at(4, 0) }]),
    );
    const stepped = after(ordered(doorway, E1, goTo(at(4, 1))), RULES.standardStep.stepTime);

    it('a Combatant with its weapon raised needs only the Aim, and one that made a Step a Raise and an Aim', () => {
      expect(combatant(stepped, E1)).toMatchObject({ tile: at(4, 1), facing: 'south', raised: false });
      const both = ordered(ordered(stepped, A1, shootAt(E1)), E1, shootAt(A1));
      expect(
        firesOf(after(both, 20 * RULES.standardStep.stepTime, MISSES)).map((fire) => [
          fire.shooter,
          fire.time,
        ]),
      ).toEqual([
        [A1, RULES.standardStep.stepTime + STANDARD.aim + TICK],
        // The Enemy faces south after its Step, so it also needs a Rotation until the Agent lies in its Cone.
        [E1, RULES.standardStep.stepTime + RULES.rotationTime + raised + STANDARD.aim + TICK],
      ]);
    });

    it('Aim: is broken off in the Tick in which Line of sight is lost, and the Shoot fails', () => {
      // The Enemy steps back behind the Wall while the Aim lasts.
      const leaving = after(ordered(stepped, E1, goTo(at(4, 0))), TICK);
      const aiming = after(ordered(leaving, A1, shootAt(E1)), TICK);
      expect(combatant(aiming, A1).action).toMatchObject({ kind: 'aim', target: E1 });
      const gone = after(aiming, RULES.standardStep.stepTime - 2 * TICK, MISSES);
      expect(combatant(gone, E1).tile).toEqual(at(4, 0));
      expect(combatant(gone, A1)).toMatchObject({ action: null, order: null, raised: true, aimedAt: null });
      expect(firesOf(after(gone, 20 * RULES.standardStep.stepTime, MISSES))).toEqual([]);
    });

    it('Time, One state for all: a Fire is made at the target as the Tick finds it, though it then leaves', () => {
      // The Step of the Enemy takes effect in the Tick of the Fire, which finds it in the Doorway still.
      const aiming = ordered(stepped, A1, shootAt(E1));
      const leaving = ordered(after(aiming, TICK), E1, goTo(at(4, 0)));
      const fired = after(leaving, STANDARD.aim, MISSES);
      expect(combatant(fired, E1).tile).toEqual(at(4, 0));
      expect(firesOf(fired).map((fire) => [fire.shooter, fire.to, fire.time])).toEqual([
        [A1, at(4, 1), RULES.standardStep.stepTime + STANDARD.aim + TICK],
      ]);
    });
  });
});

describe('TCOMBAT: Effects of a shot', () => {
  it('the worked example: a hit takes the Armor removed and then the Health removed', () => {
    // A target with current health 12 and current armor 4 that is hit with the damage outcome 13.
    const state = begunByHand(
      startedWith(
        field(),
        combatants(1, { effectiveWeaponDamage: 13 }),
        combatants(1, { currentHealth: 12, effectiveMaxHealth: 12, effectiveArmor: 4 }),
      ),
    );
    const shooting = after(ordered(state, A1, shootAt(E1)), FIRST_FIRE - TICK);
    const option = shotsOf(shooting)[0]!;
    const hit = after(shooting, TICK, fixedShots(true, 13));
    const target = combatant(hit, E1);
    expect(target).toMatchObject({ currentArmor: 0, healthHundredths: 300, armor: 4 });
    expect(firesOf(hit)).toEqual([
      {
        time: FIRST_FIRE,
        kind: 'fire',
        shooter: A1,
        target: E1,
        shotType: 'standard',
        from: at(0, 0),
        to: at(10, 0),
        // The Hit chance is formed from how both stand in the Tick of the Fire.
        hitChance: option.hitChance,
        hitRoll: 0,
        hit: true,
        damage: 13,
        armorRemoved: 4,
        healthRemovedHundredths: 900,
        left: target.condition,
        fell: target.condition !== 'ableToFight',
      },
    ]);
    // A shot adds no exhaustion, and the number of shots made is kept, from which the next random outcomes derive.
    expect(target.exhaustionHundredths).toBe(combatant(state, E1).exhaustionHundredths);
    expect(hit.shots).toBe(1);
  });

  it('a miss changes neither the current armor nor the current health', () => {
    const state = begunByHand(startedWith(field(), combatants(1), combatants(1, { effectiveArmor: 4 })));
    const missed = after(ordered(state, A1, shootAt(E1)), FIRST_FIRE, MISSES);
    expect(combatant(missed, E1)).toMatchObject({ currentArmor: 4, healthHundredths: 3000 });
    expect(firesOf(missed)[0]).toMatchObject({
      hit: false,
      damage: null,
      armorRemoved: 0,
      healthRemovedHundredths: 0,
      left: 'ableToFight',
      fell: false,
    });
  });

  it('a target at current health 0 is dead, has no Tactical order, and holds its Tile no longer', () => {
    const state = begunByHand(startedWith(field(), combatants(1), combatants(2, FRAIL)));
    const stepping = ordered(ordered(state, A1, shootAt(E1)), E1, goTo(at(5, 5)));
    const hit = after(stepping, FIRST_FIRE, HITS);
    // The Step it was making ended without taking effect.
    expect(combatant(hit, E1)).toMatchObject({
      condition: 'dead',
      healthHundredths: 0,
      order: null,
      action: null,
      tile: combatant(after(stepping, FIRST_FIRE - TICK), E1).tile,
    });
    expect(firesOf(hit)[0]).toMatchObject({ hit: true, left: 'dead', fell: true });
    expect(hit.stage).toBe('fight');
    // Another Combatant goes to the Tile it lies on.
    const fallenOn = combatant(hit, E1).tile;
    const over = after(ordered(hit, E2, goTo(fallenOn)), 20 * RULES.standardStep.stepTime, MISSES);
    expect(combatant(over, E2).tile).toEqual(fallenOn);
  });

  it('Time, Effects together: two Fires in one Tick are both made, though each leaves the other shooter dead', () => {
    const state = begunByHand(startedWith(field(), combatants(1, FRAIL), combatants(1, FRAIL)));
    const both = ordered(ordered(state, A1, shootAt(E1)), E1, shootAt(A1));
    const ended = after(both, FIRST_FIRE, HITS);
    expect(firesOf(ended).map((fire) => [fire.shooter, fire.time, fire.hit, fire.left])).toEqual([
      [A1, FIRST_FIRE, true, 'dead'],
      [E1, FIRST_FIRE, true, 'dead'],
    ]);
    expect(ended.shots).toBe(2);
    // The checks of the end are made in their order, and Won comes first.
    expect(ended).toMatchObject({ stage: 'ended', outcome: 'Won', time: FIRST_FIRE });
  });
});

describe('TCOMBAT: what a Combatant watches', () => {
  // Two Agents stand west of the line of Walls and face east; the first has the Doorway straight ahead. One Enemy
  // stands in the Doorway and faces south, and the other stands behind the Wall beside it and faces west.
  const state = scene(
    walled(),
    [{ tile: at(1, 1) }, { tile: at(1, 3) }],
    [
      { tile: at(4, 1), values: { facing: 'south' } },
      { tile: at(4, 0), values: { facing: 'west' } },
    ],
  );
  /** By the rule: a Combatant watches a Tile that lies in its Cone and has Line of sight to the Tile it stands on. */
  const watches = (id: string, tile: TilePosition): boolean => {
    const watcher = combatant(state, id);
    return inCone(watcher.tile, watcher.facing, tile) && lineOfSight(state.map, watcher.tile, tile);
  };
  const tilesOf = (
    who: unknown,
    of: TacticalCombatState = state,
  ): { tile: TilePosition; watchers: number }[] =>
    watchedTiles(CONTENT, of, who) as { tile: TilePosition; watchers: number }[];
  const has = (tiles: readonly { tile: TilePosition }[], x: number, y: number): boolean =>
    tiles.some((item) => item.tile.x === x && item.tile.y === y);

  it('watched Tiles of a Combatant: every Tile in its Cone that has Line of sight to its Tile', () => {
    const watched = tilesOf({ combatant: A1 });
    // The Tile it stands on, a Tile ahead, and the Tile beyond the Doorway.
    expect([has(watched, 1, 1), has(watched, 3, 1), has(watched, 4, 1)]).toEqual([true, true, true]);
    // A Tile behind the Wall lies in its Cone and is not watched, and neither is a Tile in sight behind its back.
    expect(inCone(at(1, 1), 'east', at(4, 0))).toBe(true);
    expect([has(watched, 4, 0), has(watched, 0, 1)]).toEqual([false, false]);
    expect(watched).toEqual(
      allTiles(state.map)
        .filter((tile) => watches(A1, tile))
        .map((tile) => ({ tile, watchers: 1 })),
    );
  });

  it('watched Tiles of a side: each Tile one of its Combatants Able to fight watches, with how many do', () => {
    const watched = tilesOf({ side: 'agents' });
    const expected = allTiles(state.map)
      .map((tile) => ({ tile, watchers: [A1, A2].filter((id) => watches(id, tile)).length }))
      .filter((item) => item.watchers > 0);
    expect(watched).toEqual(expected);
    // Both watch the Tile between them and the Wall, and only the first a Tile of its own row beyond the Doorway.
    expect(watched).toContainEqual({ tile: at(3, 2), watchers: 2 });
    expect(watched).toContainEqual({ tile: at(8, 1), watchers: 1 });
    // A Combatant that is not Able to fight watches nothing.
    const fallen = withValues(state, A2, { healthHundredths: 0 });
    expect(tilesOf({ side: 'agents' }, fallen)).toEqual(tilesOf({ combatant: A1 }));
    expect(tilesOf({ combatant: A2 }, fallen)).toEqual([]);
  });

  it('watched Tiles are asked for one Combatant or for one side', () => {
    expect(reasonOf(watchedTiles(CONTENT, state, { combatant: 'agents-9' }))).toBe('unknown_combatant');
    for (const who of [null, {}, { side: 'north' }, { side: 'agents', combatant: A1 }]) {
      expect(reasonOf(watchedTiles(CONTENT, state, who))).toBe('malformed_input');
    }
  });

  it('sight lines: each opponent Able to fight that a Combatant watches or that watches it, with which holds', () => {
    // The first Agent watches the Enemy in the Doorway, which looks south and so watches only the second Agent.
    expect(sightLines(CONTENT, state, A1)).toEqual([{ combatant: E1, watches: true, watchedBy: false }]);
    expect(sightLines(CONTENT, state, E1)).toEqual([
      { combatant: A1, watches: false, watchedBy: true },
      { combatant: A2, watches: watches(E1, at(1, 3)), watchedBy: watches(A2, at(4, 1)) },
    ]);
    // Once that Enemy faces west, each watches the other.
    const facing = withValues(state, E1, { facing: 'west' });
    expect(sightLines(CONTENT, facing, A1)).toEqual([{ combatant: E1, watches: true, watchedBy: true }]);
    // The Wall hides the other Enemy and the first Agent from each other.
    const ofOther = sightLines(CONTENT, state, E2) as readonly SightLine[];
    expect(ofOther.map((line) => line.combatant)).not.toContain(A1);
    // A Combatant that is not Able to fight has none, and is in none.
    expect(sightLines(CONTENT, withValues(state, E1, { healthHundredths: 0 }), A1)).toEqual([]);
    expect(sightLines(CONTENT, withValues(state, A1, { healthHundredths: 0 }), A1)).toEqual([]);
    expect(reasonOf(sightLines(CONTENT, state, 'agents-9'))).toBe('unknown_combatant');
  });
});
