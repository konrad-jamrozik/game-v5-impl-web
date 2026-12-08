/**
 * Tests of what the Shooting simulator reads from TCOMBAT: invincible Combatants, Placement with Kneeling and a Lean,
 * the Weapon handlings and the TacticalCombatParameters given in the setup, and `getShotPicture`, `getAimSpreads`,
 * `getVolleys`, and `getHitCounts`, each held to the rule a Tactical combat plays by; and the ground of the Shooting
 * simulator.
 */
import { describe, expect, it } from 'vite-plus/test';
import { combatMapProblems } from '../../src/engine/mechanics/combat-v2/map.ts';
import { TICK, aimTime } from '../../src/engine/mechanics/combat-v2/shots.ts';
import {
  SHOOTING_EDGES,
  SHOOTING_GROUND_SIZE,
  SHOOTING_TARGET_TILE,
  shootingGround,
} from '../../src/engine/mechanics/combat-v2/shooting-ground.ts';
import {
  aimSpreads,
  hitCounts,
  shotPicture,
  volleys,
  type AimShooter,
  type ShotPicture,
  type Volleys,
} from '../../src/engine/mechanics/combat-v2/shooting.ts';
import { startTacticalCombat } from '../../src/engine/mechanics/combat-v2/tactical-combat.ts';
import { isRejection, type Rejection } from '../../src/engine/result.ts';
import type { TacticalCombatState } from '../../src/engine/mechanics/combat-v2/tactical-state.ts';
import { ok, startEngine } from '../helpers/engine.ts';
import {
  CONTENT,
  GAME_MAP_CONTENT,
  GAME_PIECES,
  RULES,
  SEED,
  TEST_RIFLE,
  after,
  applied,
  at,
  begunByHand,
  combatant,
  combatants,
  field,
  firesOf,
  fixedShots,
  ordered,
  reasonOf,
  rejected,
  shootAt,
  started,
  startedWith,
} from '../helpers/tactical-combat.ts';

const A1 = 'agents-1';
const E1 = 'enemies-1';

/** When the first Snap shot of a Shoot given at the time 0 to a Combatant with a lowered Test rifle is made. */
const FIRST_FIRE = TEST_RIFLE.raise + aimTime(RULES, TEST_RIFLE, 'snapShot') + TICK;

/** A shooter of the reference skill, standing, that made no Step, at a target that makes none. */
const SHOOTER: AimShooter = { skill: 100, kneeling: false, lastStepType: null, targetSteps: null };

const fight = (): TacticalCombatState =>
  begunByHand(startedWith(field(), combatants(1), combatants(1, { invincible: true })));

const success = <T>(value: T | Rejection): Exclude<T, Rejection> => {
  if (isRejection(value)) {
    throw new Error(value.message);
  }
  return value as Exclude<T, Rejection>;
};

describe('TCOMBAT: an invincible Combatant', () => {
  it('is hit, and the hit removes neither its armor nor its health', () => {
    const state = begunByHand(
      startedWith(
        field(),
        combatants(1, { effectiveWeaponDamage: 13 }),
        combatants(1, { currentHealth: 12, effectiveMaxHealth: 12, effectiveArmor: 4, invincible: true }),
      ),
    );
    expect(combatant(state, E1).invincible).toBe(true);
    expect(combatant(state, A1).invincible).toBeUndefined();
    const hit = after(ordered(state, A1, shootAt(E1)), FIRST_FIRE, fixedShots(true, 13));
    const shot = firesOf(hit)[0]!.shots[0]!;
    expect(shot).toMatchObject({
      hit: 'target',
      combatant: E1,
      damage: 13,
      armorRemoved: 0,
      healthRemovedHundredths: 0,
    });
    expect(combatant(hit, E1)).toMatchObject({
      condition: 'ableToFight',
      currentArmor: 4,
      healthHundredths: 1200,
    });
  });
});

describe('TCOMBAT: Placement with Kneeling and a Lean', () => {
  it('places a Combatant Kneeling and with a Lean the ground allows, and Begin keeps both', () => {
    const placed = applied(started(), {
      kind: 'place',
      combatant: A1,
      tile: at(0, 0),
      facing: 'east',
      kneeling: true,
      lean: 'south',
    });
    expect(combatant(placed, A1)).toMatchObject({ kneeling: true, lean: 'south' });
    expect(combatant(begunByHand(placed), A1)).toMatchObject({
      kneeling: true,
      lean: 'south',
      tile: at(0, 0),
    });
  });

  it('rejects a Lean that the ground does not allow from the Tile', () => {
    expect(
      rejected(started(), { kind: 'place', combatant: A1, tile: at(0, 0), facing: 'east', lean: 'north' }),
    ).toBe('lean_out_not_allowed');
  });
});

describe('TCOMBAT: Weapon handlings and TacticalCombatParameters given in the setup', () => {
  const setup = (values: Record<string, unknown>): unknown =>
    startTacticalCombat(CONTENT, {
      map: field(),
      agents: combatants(1),
      enemies: combatants(1),
      seed: SEED,
      ...values,
    });

  it('the Tactical combat plays by them in place of those of the Game build', () => {
    const state = success(
      setup({
        weaponHandlings: [{ ...TEST_RIFLE, startSpread: 2000 }],
        parameters: { ...RULES, burstInterval: 5 },
      }) as TacticalCombatState,
    );
    expect(combatant(state, A1).handling.startSpread).toBe(2000);
    expect(state.rules.burstInterval).toBe(5);
  });

  it('rejects a value that its GDR would not permit', () => {
    expect(reasonOf(setup({ weaponHandlings: [{ ...TEST_RIFLE, raise: -1 }] }))).toBe('value_not_permitted');
    expect(reasonOf(setup({ parameters: { ...RULES, burstInterval: -1 } }))).toBe('value_not_permitted');
  });
});

describe('TCOMBAT: getShotPicture', () => {
  it('gives the Hit chance that a Fire with the same Spread has', () => {
    const state = fight();
    const shooting = after(ordered(state, A1, shootAt(E1)), FIRST_FIRE - TICK);
    const fire = firesOf(after(shooting, TICK, fixedShots(false)))[0]!;
    const picture = success<ShotPicture>(shotPicture(CONTENT, shooting, A1, E1, [fire.spread, 0, 90], null));
    expect(picture.seesTarget).toBe(true);
    expect(picture.aimPoint).not.toBeNull();
    expect(picture.ends[0]!.hitChance).toBe(fire.hitChance);
    expect(picture.ends[1]!.hitChance).toBe(1000);
    for (const end of picture.ends) {
      const sum = end.hitChance + end.combatant + end.piece + end.groundOrRim;
      expect(sum).toBeLessThanOrEqual(1000);
      expect(sum).toBeGreaterThanOrEqual(1000 - 3);
    }
  });

  it('rejects a target of the same side', () => {
    const state = begunByHand(started(field(), 2, 1));
    expect(reasonOf(shotPicture(CONTENT, state, A1, 'agents-2', [1], null))).toBe('not_of_the_other_side');
  });
});

describe('TCOMBAT: getAimSpreads and getVolleys', () => {
  it('getAimSpreads narrows the Spread Tick by Tick after the Raise', () => {
    const aim = success(aimSpreads(CONTENT, TEST_RIFLE, RULES, SHOOTER, 40));
    expect(aim.raise).toBe(TEST_RIFLE.raise);
    expect(aim.spreads).toHaveLength(41);
    for (let tick = 1; tick < aim.spreads.length; tick += 1) {
      expect(aim.spreads[tick]!).toBeLessThan(aim.spreads[tick - 1]!);
    }
    const cautious = success(
      aimSpreads(CONTENT, TEST_RIFLE, RULES, { ...SHOOTER, lastStepType: 'cautious' }, 0),
    );
    expect(cautious.raise).toBe(0);
  });

  it('getVolleys makes the Fires of a Burst at the times and with the Spreads a Shoot makes them', () => {
    const span = 200;
    const made = success<Volleys>(volleys(CONTENT, TEST_RIFLE, RULES, SHOOTER, 'burst', span, false));
    expect(made.raise).toBe(TEST_RIFLE.raise);
    expect(made.spreads).toHaveLength(span + 1);
    const first = made.fires.filter((fire) => fire.volley === 0);
    expect(first.map((fire) => fire.fire)).toEqual([0, 1, 2]);
    const real = firesOf(after(ordered(fight(), A1, shootAt(E1, 'burst')), span, fixedShots(false)));
    expect(real.length).toBeGreaterThanOrEqual(3);
    expect(made.fires.length).toBeGreaterThanOrEqual(real.length);
    real.forEach((fire, index) => {
      expect(made.fires[index]!.time).toBe(fire.time);
      expect(made.fires[index]!.spread).toBeCloseTo(fire.spread!, 9);
    });
    expect(reasonOf(volleys(CONTENT, TEST_RIFLE, RULES, SHOOTER, 'fullAuto', span, false))).toBe(
      'shot_type_not_offered',
    );
  });
});

describe('TCOMBAT: getHitCounts', () => {
  it('gives the Probability of each number of hits, Round down to thousandths', () => {
    expect(hitCounts([500, 500])).toEqual({ exactly: [250, 500, 250], atLeast: [1000, 750, 250] });
    expect(hitCounts([])).toEqual({ exactly: [1000], atLeast: [1000] });
    // 0.667 * 0.667 = 0.444889, 2 * 0.333 * 0.667 = 0.444222, and 0.333 * 0.333 = 0.110889, each Round down.
    expect(success(hitCounts([333, 333])).exactly).toEqual([444, 444, 110]);
  });

  it('is in the Session API, beside getTacticalCombatParameters', async () => {
    const { engine } = await startEngine();
    const simulator = engine.session.combatSimulator;
    expect(ok(simulator.getHitCounts([1000, 0]))).toEqual({
      exactly: [0, 1000, 0],
      atLeast: [1000, 1000, 0],
    });
    expect(ok(simulator.getTacticalCombatParameters()).shotTypes.burst.fires).toBeGreaterThan(1);
  });
});

describe('SSIM: the ground of the Shooting simulator', () => {
  /** The Tiles of the Starting area of the Enemies' side, as `x,y`. */
  const enemiesArea = (map: { startingAreas: readonly string[] }): string[] =>
    map.startingAreas.flatMap((row, y) =>
      Array.from(row).flatMap((letter, x) => (letter === 'E' ? [`${x},${y}`] : [])),
    );
  const LAST = SHOOTING_GROUND_SIZE - 1;

  it('has the Enemies their 9 Tiles round the target, moved inward where the rim cuts them', () => {
    const none = { sandbags: false, edge: 'none', wallToLeanFrom: false } as const;
    expect(enemiesArea(shootingGround(GAME_PIECES, { x: 10, y: 20 }, none))).toEqual([
      ...['9,19', '10,19', '11,19'],
      ...['9,20', '10,20', '11,20'],
      ...['9,21', '10,21', '11,21'],
    ]);
    expect(enemiesArea(shootingGround(GAME_PIECES, { x: LAST, y: 0 }, none))).toEqual([
      ...[`${LAST - 2},0`, `${LAST - 1},0`, `${LAST},0`],
      ...[`${LAST - 2},1`, `${LAST - 1},1`, `${LAST},1`],
      ...[`${LAST - 2},2`, `${LAST - 1},2`, `${LAST},2`],
    ]);
  });

  it('is a valid Combat map for every Edge, with and without Sandbags and a Wall to lean from, a Piece past the rim left out', () => {
    for (const target of [SHOOTING_TARGET_TILE, { x: 0, y: 0 }, { x: LAST, y: LAST }]) {
      for (const edge of SHOOTING_EDGES) {
        for (const sandbags of [false, true]) {
          for (const wallToLeanFrom of [false, true]) {
            const map = shootingGround(GAME_PIECES, target, { sandbags, edge, wallToLeanFrom });
            expect(combatMapProblems(map, GAME_PIECES)).toEqual([]);
          }
        }
      }
    }
    // On the south rim, the Sandbags south of the target would stand past it.
    const rim = shootingGround(
      GAME_PIECES,
      { x: 10, y: LAST },
      {
        sandbags: true,
        edge: 'none',
        wallToLeanFrom: false,
      },
    );
    expect(rim.objects).toEqual([]);
    const map = shootingGround(GAME_PIECES, SHOOTING_TARGET_TILE, {
      sandbags: true,
      edge: 'halfWall1',
      wallToLeanFrom: false,
    });
    const state = startTacticalCombat(GAME_MAP_CONTENT, {
      map,
      agents: combatants(1),
      enemies: combatants(1, { invincible: true }),
      seed: SEED,
    });
    expect(isRejection(state)).toBe(false);
    const placed = applied(
      state as TacticalCombatState,
      {
        kind: 'place',
        combatant: E1,
        tile: SHOOTING_TARGET_TILE,
        facing: 'south',
        kneeling: true,
        lean: null,
      },
      GAME_MAP_CONTENT,
    );
    expect(combatant(placed, E1)).toMatchObject({ tile: SHOOTING_TARGET_TILE, kneeling: true });
  });
});
