/**
 * Tests of TCOMBAT: Shots, Hit chance of a shot, Effects of a shot, Combatants out of the fight, End of a Tactical
 * combat, Tactical log, TacticalWeapon, and the operations of `session.combatSimulator` that serve them.
 *
 * What a shot costs and how likely it hits are Retunable values, so the tests of the rules set them as Fixture values,
 * those of the worked examples of the specification, and the tests of the Game build read them from its GDRs. The
 * random outcomes of a shot are fixed where a test is about what they do, and seeded where it is about the seed.
 */
import { describe, expect, it } from 'vite-plus/test';
import { damageBounds, resolveAttack } from '../../src/engine/mechanics/combat/combat.ts';
import {
  SHOT_TYPES,
  shotCost,
  shotHitChance,
  tacticalWeaponOf,
  tileDistance,
} from '../../src/engine/mechanics/combat-v2/shots.ts';
import {
  SHOOTING_ACCURACY_MAX,
  TACTICAL_HEALTH_MAX,
  applyTacticalAction,
  retreatAllowed,
  seededShotRandom,
  startTacticalCombat,
  tacticalCombatStateOf,
  tacticalCondition,
  tacticalOptions,
  tacticalOutlook,
  tacticalReplay,
  tacticalShots,
  type TacticalCombatState,
  type TacticalLogEntry,
  type TacticalOptions,
  type TacticalOutlook,
  type TacticalReplay,
  type TacticalShotOption,
} from '../../src/engine/mechanics/combat-v2/tactical-combat.ts';
import { injectedRandom } from '../../src/engine/random.ts';
import { isRejection } from '../../src/engine/result.ts';
import { EngineDefect, q, roundDown, roundUp } from '../../src/kernel/index.ts';
import { RAW_GDR_FILES, buildGdrCatalog } from '../../src/gdr/index.ts';
import { ok, startEngine } from '../helpers/engine.ts';
import { gdrs } from '../helpers/game.ts';
import {
  PARAMETERS,
  RULES,
  SEED,
  TEST_CANNON,
  TEST_CARBINE,
  TEST_RIFLE,
  WEAPONS,
  applied,
  at,
  begun,
  combatant,
  combatants,
  field,
  reasonOf,
  rejected,
  shot,
  started,
  startedWith,
  withPiece,
  withValues,
} from '../helpers/tactical-combat.ts';

const STANDARD = TEST_RIFLE.standardShot;
const AIMED = TEST_RIFLE.aimedShot!;

const optionsOf = (state: TacticalCombatState, id: string): TacticalOptions =>
  tacticalOptions(state, id) as TacticalOptions;

const shotsOf = (state: TacticalCombatState, id: string): readonly TacticalShotOption[] =>
  optionsOf(state, id).shots;

const lastEntry = (state: TacticalCombatState): TacticalLogEntry => state.log.at(-1)!;

/** One Agent on the north-west Tile that faces east, and one Enemy 10 Tiles to its east that faces it. */
const duel = (map = field()): TacticalCombatState => begun(started(map, 1, 1));

/** The Maximum Time Units of a Combatant with the Tactical speed of 60 the tests start with: 40 + 60 × 0.25. */
const MAX_TIME_UNITS = 5500;

describe('TCOMBAT: Shots, Cost', () => {
  it('is the share of the Maximum Time Units, rounded up to a tenth', () => {
    // The worked examples: a share of 25 of 60 is 15, and a share of 60 of 55.2 is Round up(331.2) / 10 = 33.2.
    expect(shotCost(6000, 25)).toBe(1500);
    expect(shotCost(5520, 60)).toBe(3320);
    // 55 × 25 / 100 = 13.75, so 13.8; a share of 100 is all of them, and a share of 1 of 0.1 is 0.1.
    expect(shotCost(5500, 25)).toBe(1380);
    expect(shotCost(5500, 100)).toBe(5500);
    expect(shotCost(10, 1)).toBe(10);
    expect(shotCost(0, 50)).toBe(0);
  });

  it('is taken from the Time Units of the shooter, whatever its hit outcome', () => {
    const state = duel();
    expect(combatant(state, 'agents-1').maxTimeUnits).toBe(MAX_TIME_UNITS);
    const standard = shot(state, 'agents-1', 'enemies-1', { hit: false });
    expect(combatant(standard, 'agents-1').timeUnits).toBe(MAX_TIME_UNITS - shotCost(MAX_TIME_UNITS, 25));
    expect(lastEntry(standard).cost).toBe(1380);
    const aimed = shot(state, 'agents-1', 'enemies-1', { hit: true, damage: 8, aimed: true });
    expect(combatant(aimed, 'agents-1').timeUnits).toBe(MAX_TIME_UNITS - shotCost(MAX_TIME_UNITS, 60));
    expect(lastEntry(aimed).cost).toBe(3300);
  });

  it('must be had: a shot for more Time Units than the Combatant has is rejected', () => {
    // An Aimed shot costs 33.0 of 55.0 Time Units, so a second one costs more than the 22.0 left.
    const state = shot(duel(), 'agents-1', 'enemies-1', { hit: false, aimed: true });
    const again = { kind: 'shoot', combatant: 'agents-1', target: 'enemies-1', shotType: 'aimed' };
    expect(rejected(state, again)).toBe('not_enough_time_units');
    expect(shotsOf(state, 'agents-1').map((item) => [item.shotType, item.affordable])).toEqual([
      ['standard', true],
      ['aimed', false],
    ]);
  });
});

describe('TCOMBAT: Hit chance of a shot', () => {
  const chance = (
    accuracy: number,
    distance: number,
    cover: 'none' | 'half' | 'full' = 'none',
    unseen = false,
    values = STANDARD,
  ): number => shotHitChance(RULES, accuracy, values, distance, cover, unseen);

  it('Distance: the distance between the centres of two Tiles, rounded down', () => {
    // The worked examples: 3 columns and 4 rows apart is 5, and 1 column and 1 row apart is 1.
    expect(tileDistance(at(0, 0), at(3, 4))).toBe(5);
    expect(tileDistance(at(4, 4), at(5, 5))).toBe(1);
    expect(tileDistance(at(0, 0), at(10, 0))).toBe(10);
    // 2 and 2: the root of 8 is 2.8; 10 and 2: the root of 104 is 10.2.
    expect(tileDistance(at(2, 2), at(0, 0))).toBe(2);
    expect(tileDistance(at(0, 0), at(10, 2))).toBe(10);
    expect(tileDistance(at(7, 3), at(7, 3))).toBe(0);
  });

  it('the worked example: accuracy, distance, Half cover, and an Unseen attacker together', () => {
    // base 60 × 75 / 100 = 45, ranged 45 − 2 × 4 = 37, Round down(10 × 37 × 0.6 × 1.2) = Round down(266.4).
    expect(chance(60, 24, 'half', true)).toBe(266);
  });

  it('base: the Shooting accuracy times the accuracy of the Shot type', () => {
    expect(chance(60, 10)).toBe(450);
    expect(chance(60, 10, 'none', false, AIMED)).toBe(750);
    // 61 × 75 / 100 = 45.75, so 457.5 thousandths, rounded down once.
    expect(chance(61, 10)).toBe(457);
  });

  it('distance: each Tile beyond the range takes distance_penalty percentage points', () => {
    expect(chance(60, 20)).toBe(450);
    expect(chance(60, 21)).toBe(430);
    expect(chance(60, 24)).toBe(370);
    // No shot is refused for its distance: far beyond its range it has the least Hit chance.
    expect(chance(60, 43)).toBe(1);
    expect(chance(60, 90)).toBe(1);
  });

  it('cover factor: Half cover and Full cover of the target each keep their share', () => {
    expect(chance(60, 10, 'half')).toBe(270);
    expect(chance(60, 10, 'full')).toBe(135);
    // 45.75 × 0.6 = 27.45, so 274.5 thousandths, rounded down once and not twice.
    expect(chance(61, 10, 'half')).toBe(274);
  });

  it('unseen factor: the shot of an Unseen attacker gains', () => {
    expect(chance(60, 10, 'none', true)).toBe(540);
    expect(chance(60, 10, 'full', true)).toBe(162);
  });

  it('is at least 1 and at most 999 thousandths', () => {
    expect(chance(0, 1)).toBe(1);
    expect(chance(SHOOTING_ACCURACY_MAX, 1, 'none', false, { costShare: 25, accuracy: 500, range: 20 })).toBe(
      999,
    );
    expect(chance(134, 1)).toBe(999);
    expect(chance(133, 1)).toBe(997);
  });
});

describe('TCOMBAT: Shots', () => {
  it('lists each shot at each Combatant of the other side in Line of sight, with what it would do', () => {
    const state = duel();
    expect(shotsOf(state, 'agents-1')).toEqual([
      {
        target: 'enemies-1',
        shotType: 'standard',
        cost: 1380,
        affordable: true,
        hitChance: 450,
        distance: 10,
        cover: 'none',
        unseenAttacker: false,
        leastDamage: TEST_RIFLE.leastDamage,
        greatestDamage: TEST_RIFLE.greatestDamage,
      },
      {
        target: 'enemies-1',
        shotType: 'aimed',
        cost: 3300,
        affordable: true,
        hitChance: 750,
        distance: 10,
        cover: 'none',
        unseenAttacker: false,
        leastDamage: TEST_RIFLE.leastDamage,
        greatestDamage: TEST_RIFLE.greatestDamage,
      },
    ]);
    // In the order of the other side, the Standard shot before the Aimed shot.
    const two = begun(started(field(), 1, 2));
    expect(shotsOf(two, 'agents-1').map((item) => `${item.target} ${item.shotType}`)).toEqual([
      'enemies-1 standard',
      'enemies-1 aimed',
      'enemies-2 standard',
      'enemies-2 aimed',
    ]);
  });

  it('Shot type: a Tactical weapon without an Aimed shot makes none', () => {
    const state = begun(startedWith(field(), combatants(1, 60, { weapon: TEST_CARBINE.id }), combatants(1)));
    expect(shotsOf(state, 'agents-1').map((item) => item.shotType)).toEqual(['standard']);
    const aimed = { kind: 'shoot', combatant: 'agents-1', target: 'enemies-1', shotType: 'aimed' };
    expect(rejected(state, aimed)).toBe('shot_type_not_offered');
    // The Test carbine has a range of 3, so at 10 Tiles its Standard shot loses 2 × 7 points: 60 × 65 / 100 − 14.
    expect(shotsOf(state, 'agents-1')[0]!.hitChance).toBe(250);
  });

  it('cover: the cover the Tile of the target has against the Tile of the shooter', () => {
    // A Half-wall on the west Edge of the Enemy: the Agent lies beyond that side, the Enemy not beyond any of its own.
    const state = duel(withPiece(field(), at(10, 0), 'west', 'halfWall'));
    expect(shotsOf(state, 'agents-1').map((item) => [item.cover, item.hitChance])).toEqual([
      ['half', 270],
      ['half', 450],
    ]);
    // The Agent has no cover against the Enemy, so the shot back keeps all of its Hit chance.
    const back = applied(state, { kind: 'endPhase' });
    expect(shotsOf(back, 'enemies-1').map((item) => [item.cover, item.hitChance])).toEqual([
      ['none', 450],
      ['none', 750],
    ]);
  });

  it('cover: a Wall beside the line gives Full cover against a Tile beyond its side', () => {
    // The Enemy stands 2 rows further south under a Wall on its north Edge; the line reaches it across its west Edge.
    const map = withPiece(field(), at(10, 2), 'north', 'wall');
    let state = started(map, 1, 1);
    state = applied(state, { kind: 'place', combatant: 'enemies-1', tile: at(10, 2), facing: 'west' });
    const [standard] = shotsOf(begun(state), 'agents-1');
    expect(standard).toMatchObject({ cover: 'full', distance: 10, unseenAttacker: false, hitChance: 135 });
  });

  it('Unseen attacker: a shooter outside the Cone of its target, as the target faces when the shot is made', () => {
    let state = started(field(), 1, 1);
    state = applied(state, { kind: 'place', combatant: 'enemies-1', tile: at(10, 0), facing: 'east' });
    state = begun(state);
    expect(shotsOf(state, 'agents-1').map((item) => [item.unseenAttacker, item.hitChance])).toEqual([
      [true, 540],
      [true, 900],
    ]);
    // Once the Enemy has turned to face the Agent, the Agent is no Unseen attacker.
    state = applied(state, { kind: 'endPhase' });
    state = applied(state, { kind: 'rotate', combatant: 'enemies-1', facing: 'west' });
    state = applied(state, { kind: 'endPhase' });
    expect(shotsOf(state, 'agents-1').map((item) => item.unseenAttacker)).toEqual([false, false]);
  });

  it('Target: its Tile has Line of sight to the Tile of the shooter', () => {
    // A Wall across the row between them.
    const state = duel(withPiece(field(), at(5, 0), 'east', 'wall'));
    expect(shotsOf(state, 'agents-1')).toEqual([]);
    const action = { kind: 'shoot', combatant: 'agents-1', target: 'enemies-1', shotType: 'standard' };
    expect(rejected(state, action)).toBe('no_line_of_sight');
    // From two rows further south the line crosses that column in row 1, past the end of the Wall.
    const moved = applied(state, { kind: 'move', combatant: 'agents-1', path: [at(0, 1), at(0, 2)] });
    expect(shotsOf(moved, 'agents-1').map((item) => item.target)).toEqual(['enemies-1', 'enemies-1']);
  });

  it('is made by a Combatant in the Tactical phase of its side, at a Combatant of the other side', () => {
    const placing = started(field(), 2, 1);
    const action = { kind: 'shoot', combatant: 'agents-1', target: 'enemies-1', shotType: 'standard' };
    expect(rejected(placing, action)).toBe('placement_not_ended');
    const state = begun(placing);
    expect(rejected(state, { ...action, combatant: 'enemies-1', target: 'agents-1' })).toBe(
      'not_its_tactical_phase',
    );
    expect(rejected(state, { ...action, target: 'agents-2' })).toBe('not_of_the_other_side');
    expect(rejected(state, { ...action, target: 'nobody' })).toBe('unknown_combatant');
    expect(rejected(state, { ...action, combatant: 'nobody' })).toBe('unknown_combatant');
    expect(rejected(state, { ...action, shotType: 'burst' })).toBe('malformed_input');
    // A rejected shot changes nothing and is not added to the Tactical log.
    expect(applyTacticalAction(state, { ...action, shotType: 'burst' })).not.toHaveProperty('log');
    expect(state.log).toHaveLength(1);
  });

  it('Facing: gives the shooter the Facing nearest to the direction of the target, at no cost', () => {
    let state = started(field(), 1, 1);
    state = applied(state, { kind: 'place', combatant: 'agents-1', tile: at(0, 0), facing: 'north' });
    state = applied(state, { kind: 'place', combatant: 'enemies-1', tile: at(10, 3), facing: 'west' });
    state = begun(state);
    const after = shot(state, 'agents-1', 'enemies-1', { hit: false });
    // 10 columns east and 3 rows south lies 16.7° from east, so nearer to east than to south-east.
    expect(combatant(after, 'agents-1').facing).toBe('east');
    expect(combatant(after, 'agents-1').timeUnits).toBe(MAX_TIME_UNITS - 1380);
    // The target keeps its Facing.
    expect(combatant(after, 'enemies-1').facing).toBe('west');
  });
});

describe('TCOMBAT: Effects of a shot', () => {
  it('a miss changes neither the current armor nor the current health of the target', () => {
    const state = withValues(duel(), 'enemies-1', { armor: 5, currentArmor: 5 });
    const after = shot(state, 'agents-1', 'enemies-1', { hit: false });
    expect(combatant(after, 'enemies-1')).toEqual(combatant(state, 'enemies-1'));
    expect(lastEntry(after).shot).toMatchObject({
      hitChance: 450,
      hit: false,
      damage: null,
      armorRemoved: 0,
      healthRemoved: 0,
      left: 'ableToFight',
    });
  });

  it('a hit takes its damage outcome from the current armor first, and the rest from the current health', () => {
    const state = withValues(duel(), 'enemies-1', { armor: 5, currentArmor: 5 });
    const after = shot(state, 'agents-1', 'enemies-1', { hit: true, damage: 12 });
    expect(combatant(after, 'enemies-1')).toMatchObject({ armor: 5, currentArmor: 0, health: 30 - 7 });
    expect(lastEntry(after).shot).toMatchObject({ hit: true, damage: 12, armorRemoved: 5, healthRemoved: 7 });
    // Armor that takes all of it leaves the current health as it was.
    const armored = withValues(duel(), 'enemies-1', { armor: 20, currentArmor: 20 });
    const absorbed = shot(armored, 'agents-1', 'enemies-1', { hit: true, damage: 8 });
    expect(combatant(absorbed, 'enemies-1')).toMatchObject({ currentArmor: 12, health: 30 });
    expect(lastEntry(absorbed).shot).toMatchObject({
      armorRemoved: 8,
      healthRemoved: 0,
      left: 'ableToFight',
    });
  });

  it('the damage outcome lies between the least and the greatest of the Tactical weapon', () => {
    const state = duel();
    const { leastDamage, greatestDamage } = TEST_RIFLE;
    // A damage outcome outside them is none the Tactical weapon has.
    expect(() => shot(state, 'agents-1', 'enemies-1', { hit: true, damage: greatestDamage + 1 })).toThrow(
      EngineDefect,
    );
    expect(() => shot(state, 'agents-1', 'enemies-1', { hit: true, damage: leastDamage - 1 })).toThrow(
      EngineDefect,
    );
    const least = shot(state, 'agents-1', 'enemies-1', { hit: true, damage: leastDamage });
    expect(combatant(least, 'enemies-1').health).toBe(30 - leastDamage);
  });

  it('Evaluation, the worked example: a hit that leaves a tenth of the effective max health incapacitates', () => {
    // Effective max health 30, current health 12, current armor 4, damage outcome 13: armor 0, health 3, and 3 ≤ 3.
    const start = begun(
      startedWith(field(), combatants(1, 60, { weapon: TEST_CANNON.id }), combatants(1, 60, { armor: 4 })),
    );
    const state = withValues(start, 'enemies-1', { health: 12 });
    const after = shot(state, 'agents-1', 'enemies-1', { hit: true, damage: 13 });
    expect(combatant(after, 'enemies-1')).toMatchObject({ currentArmor: 0, health: 3, incapacitated: true });
    expect(tacticalCondition(combatant(after, 'enemies-1'))).toBe('incapacitated');
    expect(lastEntry(after).shot).toMatchObject({ armorRemoved: 4, healthRemoved: 9, left: 'incapacitated' });
    // One health point more is more than a tenth of 30, so the Combatant stays Able to fight.
    const above = shot(withValues(start, 'enemies-1', { health: 13 }), 'agents-1', 'enemies-1', {
      hit: true,
      damage: 13,
    });
    expect(combatant(above, 'enemies-1')).toMatchObject({ health: 4, incapacitated: false });
    expect(lastEntry(above).shot!.left).toBe('ableToFight');
  });

  it('Evaluation: the fraction is compared exactly, and a fraction of 0 incapacitates no Combatant', () => {
    // A fraction of 0.15 of an effective max health of 30 is 4.5: a current health of 4 is at most it, 5 is not.
    const rules = { ...RULES, incapacitationHealthFraction: 15 };
    const state = { ...withValues(duel(), 'enemies-1', { health: 14 }), rules };
    const four = shot(state, 'agents-1', 'enemies-1', { hit: true, damage: 10 });
    expect(combatant(four, 'enemies-1')).toMatchObject({ health: 4, incapacitated: true });
    const five = shot(state, 'agents-1', 'enemies-1', { hit: true, damage: 9 });
    expect(combatant(five, 'enemies-1')).toMatchObject({ health: 5, incapacitated: false });
    const never = { ...state, rules: { ...RULES, incapacitationHealthFraction: 0 } };
    const one = shot(withValues(never, 'enemies-1', { health: 9 }), 'agents-1', 'enemies-1', {
      hit: true,
      damage: 8,
    });
    expect(combatant(one, 'enemies-1')).toMatchObject({ health: 1, incapacitated: false });
  });

  it('Evaluation: the target is dead when its current health is 0, and a dead Combatant is not Incapacitated', () => {
    const state = withValues(begun(started(field(), 1, 2)), 'enemies-1', { health: 5 });
    const after = shot(state, 'agents-1', 'enemies-1', { hit: true, damage: 10 });
    // The Health removed is no more than the current health was.
    expect(lastEntry(after).shot).toMatchObject({ damage: 10, healthRemoved: 5, left: 'dead' });
    expect(combatant(after, 'enemies-1')).toMatchObject({ health: 0, incapacitated: false });
    expect(tacticalCondition(combatant(after, 'enemies-1'))).toBe('dead');
  });

  it('changes nothing else: no other Combatant, no Door, and neither the Tactical round nor the Tactical phase', () => {
    const state = begun(started(field(), 2, 2));
    const after = shot(state, 'agents-1', 'enemies-1', { hit: true, damage: 10 });
    expect(combatant(after, 'agents-2')).toEqual(combatant(state, 'agents-2'));
    expect(combatant(after, 'enemies-2')).toEqual(combatant(state, 'enemies-2'));
    expect(combatant(after, 'enemies-1')).toEqual({ ...combatant(state, 'enemies-1'), health: 20 });
    expect(after).toMatchObject({ openDoors: [], stage: 'rounds', round: 1, phase: 'agents', outcome: null });
  });

  it('is resolved as an attack of a Combat is, by the one resolution of an attack', () => {
    // Agreement: the shot made after `n` others has the outcomes that the resolution of an attack gives for its
    // values from the source the seed and `n` derive.
    let state = duel();
    for (let made = 0; made < 3; made += 1) {
      const target = combatant(state, 'enemies-1');
      const expected = resolveAttack(
        {
          attacker: 'agents-1',
          hitChance: 450,
          damageBounds: () => ({ lo: TEST_RIFLE.leastDamage, hi: TEST_RIFLE.greatestDamage }),
          currentArmor: target.currentArmor,
          currentHealthHundredths: target.health * 100,
          recordRoll: true,
        },
        seededShotRandom(SEED, made),
      );
      state = applied(state, {
        kind: 'shoot',
        combatant: 'agents-1',
        target: 'enemies-1',
        shotType: 'standard',
      });
      expect(lastEntry(state).shot).toMatchObject({
        hit: expected.hit,
        hitRoll: expected.hitRoll,
        damage: expected.damage,
        armorRemoved: expected.armorRemoved,
        healthRemoved: expected.healthRemovedHundredths / 100,
      });
      // Hit outcome: the Hit roll lies below the Hit chance for a hit, and not below it for a miss.
      expect(expected.hitRoll < 450).toBe(expected.hit);
    }
  });
});

describe('COMBAT: the resolution of one attack', () => {
  const attack = {
    attacker: 'a',
    hitChance: 500,
    damageBounds: () => ({ lo: 5, hi: 15 }),
    currentArmor: 0,
    currentHealthHundredths: 560,
    recordRoll: false,
  };

  it('a miss draws no damage outcome and removes nothing', () => {
    const random = injectedRandom({ 'combat.hit.a': [false] });
    expect(resolveAttack(attack, random)).toEqual({
      hit: false,
      hitRoll: 0,
      damage: null,
      armorRemoved: 0,
      healthRemovedHundredths: 0,
    });
    expect(random.used).toEqual(['combat.hit.a']);
  });

  it('a hit removes armor first and no more health than the defender has', () => {
    // The worked example of COMBAT: a damage outcome of 10 against a current health of 5.60 removes 5.60.
    const hit = (values: Partial<typeof attack>, damage: number) =>
      resolveAttack(
        { ...attack, ...values },
        injectedRandom({ 'combat.hit.a': [true], 'combat.damage.a': [damage] }),
      );
    expect(hit({}, 10)).toMatchObject({ damage: 10, armorRemoved: 0, healthRemovedHundredths: 560 });
    expect(hit({ currentArmor: 4, currentHealthHundredths: 3000 }, 10)).toMatchObject({
      armorRemoved: 4,
      healthRemovedHundredths: 600,
    });
    expect(hit({ currentArmor: 12 }, 10)).toMatchObject({ armorRemoved: 10, healthRemovedHundredths: 0 });
    // Without recording, no Hit roll is read; with it, a source that gives none leaves the bound of a hit.
    expect(hit({ recordRoll: true }, 10).hitRoll).toBe(0);
  });
});

describe('TCOMBAT: Combatants out of the fight', () => {
  /** One Agent and two Enemies, the second of which is not Able to fight and lies on the Tile east of the Agent. */
  const withFallen = (values: { health: number; incapacitated: boolean }): TacticalCombatState =>
    withValues(begun(started(field(), 1, 2)), 'enemies-2', { ...values, tile: at(1, 0) });

  for (const [what, values] of [
    ['dead', { health: 0, incapacitated: false }],
    ['Incapacitated', { health: 2, incapacitated: true }],
  ] as const) {
    it(`a Combatant that is ${what} makes no Tactical action and is the target of no shot`, () => {
      const state = withFallen(values);
      expect(shotsOf(state, 'agents-1').map((item) => item.target)).toEqual(['enemies-1', 'enemies-1']);
      const action = { kind: 'shoot', combatant: 'agents-1', target: 'enemies-2', shotType: 'standard' };
      expect(rejected(state, action)).toBe('target_not_able_to_fight');
      // Its own side's Tactical phase offers it nothing.
      const theirs = applied(state, { kind: 'endPhase' });
      expect(optionsOf(theirs, 'enemies-2')).toEqual({ moves: [], rotations: [], shots: [], retreat: false });
      expect(rejected(theirs, { kind: 'rotate', combatant: 'enemies-2', facing: 'north' })).toBe(
        'not_able_to_fight',
      );
      expect(rejected(theirs, { kind: 'move', combatant: 'enemies-2', path: [at(2, 0)] })).toBe(
        'not_able_to_fight',
      );
      expect(rejected(theirs, { ...action, combatant: 'enemies-2', target: 'agents-1' })).toBe(
        'not_able_to_fight',
      );
      expect(tacticalShots(theirs, 'enemies-2', at(1, 0))).toEqual([]);
      // No outlook names it.
      const outlook = tacticalOutlook(state, 'agents', at(0, 0)) as TacticalOutlook;
      expect(outlook.sighted.map((sighting) => sighting.combatant)).toEqual(['enemies-1']);
    });

    it(`a Combatant that is ${what} holds its Tile no longer`, () => {
      const state = withFallen(values);
      // A Move ends on its Tile, and passes it.
      expect(optionsOf(state, 'agents-1').moves.some((move) => move.tile.x === 1 && move.tile.y === 0)).toBe(
        true,
      );
      const onto = applied(state, { kind: 'move', combatant: 'agents-1', path: [at(1, 0)] });
      expect(combatant(onto, 'agents-1').tile).toEqual(at(1, 0));
      expect(combatant(onto, 'enemies-2').tile).toEqual(at(1, 0));
      expect(tacticalCombatStateOf(onto)).toEqual(onto);
      const past = applied(state, { kind: 'move', combatant: 'agents-1', path: [at(1, 0), at(2, 0)] });
      expect(combatant(past, 'agents-1').tile).toEqual(at(2, 0));
    });
  }

  it('a Combatant Able to fight holds its Tile against a Move of the other side', () => {
    const state = withValues(begun(started(field(), 1, 2)), 'enemies-2', { tile: at(1, 0) });
    expect(rejected(state, { kind: 'move', combatant: 'agents-1', path: [at(1, 0)] })).toBe('tile_taken');
  });
});

describe('TCOMBAT: End of a Tactical combat', () => {
  const ENDED = 'tactical_combat_ended';

  it('Won: after a shot, no Enemy is Able to fight', () => {
    const state = withValues(duel(), 'enemies-1', { health: 5 });
    const after = shot(state, 'agents-1', 'enemies-1', { hit: true, damage: 10 });
    // The Tactical round and the Tactical phase in which it ended stay as they were.
    expect(after).toMatchObject({ stage: 'ended', outcome: 'Won', round: 1, phase: 'agents' });
    expect(tacticalCombatStateOf(after)).toEqual(after);
    // After its end it takes no Tactical action.
    for (const action of [
      { kind: 'endPhase' },
      { kind: 'retreat' },
      { kind: 'begin' },
      { kind: 'rotate', combatant: 'agents-1', facing: 'south' },
      { kind: 'move', combatant: 'agents-1', path: [at(1, 0)] },
      { kind: 'shoot', combatant: 'agents-1', target: 'enemies-1', shotType: 'standard' },
    ]) {
      expect(rejected(after, action)).toBe(ENDED);
    }
    expect(optionsOf(after, 'agents-1')).toEqual({ moves: [], rotations: [], shots: [], retreat: false });
  });

  it('Won: an Enemy that is Incapacitated is not Able to fight, and one Able to fight keeps it going', () => {
    // 3 of 30 health points left is a tenth, so the hit incapacitates.
    const last = shot(withValues(duel(), 'enemies-1', { health: 11 }), 'agents-1', 'enemies-1', {
      hit: true,
      damage: 8,
    });
    expect(combatant(last, 'enemies-1').incapacitated).toBe(true);
    expect(last).toMatchObject({ stage: 'ended', outcome: 'Won' });
    const two = withValues(begun(started(field(), 1, 2)), 'enemies-1', { health: 5 });
    const one = shot(two, 'agents-1', 'enemies-1', { hit: true, damage: 10 });
    expect(one).toMatchObject({ stage: 'rounds', outcome: null });
    // A miss ends nothing either.
    expect(shot(duel(), 'agents-1', 'enemies-1', { hit: false })).toMatchObject({ stage: 'rounds' });
  });

  it('Wiped: after a shot, no Agent is Able to fight', () => {
    let state = applied(duel(), { kind: 'endPhase' });
    state = withValues(state, 'agents-1', { health: 5 });
    const after = shot(state, 'enemies-1', 'agents-1', { hit: true, damage: 9 });
    expect(after).toMatchObject({ stage: 'ended', outcome: 'Wiped', round: 1, phase: 'enemies' });
  });

  it('Retreated: the Retreat action ends it, at no cost, in the Tactical phase of the Agents', () => {
    const placing = started(field(), 2, 1);
    expect(rejected(placing, { kind: 'retreat' })).toBe('placement_not_ended');
    const state = begun(placing);
    // Every Agent stands on a Tile of the Starting area of the Agents' side at the start.
    expect(retreatAllowed(state)).toBe(true);
    expect(optionsOf(state, 'agents-1').retreat).toBe(true);
    const after = applied(state, { kind: 'retreat' });
    expect(after).toMatchObject({ stage: 'ended', outcome: 'Retreated', round: 1, phase: 'agents' });
    expect(after.combatants).toEqual(state.combatants);
    expect(lastEntry(after)).toEqual({
      action: { kind: 'retreat' },
      round: 1,
      phase: 'agents',
      cost: 0,
      shot: null,
    });
    // In the Tactical phase of the Enemies' side it is not allowed.
    const theirs = applied(state, { kind: 'endPhase' });
    expect(rejected(theirs, { kind: 'retreat' })).toBe('not_its_tactical_phase');
    expect(optionsOf(theirs, 'enemies-1').retreat).toBe(false);
  });

  it('Retreated: allowed only while every Agent Able to fight stands on its Starting area', () => {
    // The Starting area of the Agents' side is the first two columns; one Step east of it lies outside.
    const out = applied(begun(started(field(), 2, 1)), {
      kind: 'move',
      combatant: 'agents-2',
      path: [at(2, 0)],
    });
    expect(retreatAllowed(out)).toBe(false);
    expect(optionsOf(out, 'agents-1').retreat).toBe(false);
    expect(rejected(out, { kind: 'retreat' })).toBe('outside_starting_area');
    // Back on it, the Agents retreat.
    const back = applied(out, { kind: 'move', combatant: 'agents-2', path: [at(1, 0)] });
    expect(retreatAllowed(back)).toBe(true);
    // An Agent that is not Able to fight is left where it fell.
    for (const fallen of [
      { health: 0, incapacitated: false },
      { health: 2, incapacitated: true },
    ]) {
      const left = withValues(out, 'agents-2', fallen);
      expect(retreatAllowed(left)).toBe(true);
      expect(applied(left, { kind: 'retreat' }).outcome).toBe('Retreated');
    }
  });
});

describe('TCOMBAT: Tactical log', () => {
  /** A Tactical combat of two on each side played through each kind of Tactical action, with every state it had. */
  function played(seed = SEED): TacticalCombatState[] {
    const states = [startedWith(field(), combatants(2), combatants(2), seed)];
    const make = (action: Parameters<typeof applied>[1]): void => {
      states.push(applied(states.at(-1)!, action));
    };
    make({ kind: 'place', combatant: 'agents-2', tile: at(1, 1), facing: 'south' });
    make({ kind: 'begin' });
    make({ kind: 'move', combatant: 'agents-1', path: [at(1, 0), at(2, 0)] });
    make({ kind: 'shoot', combatant: 'agents-1', target: 'enemies-1', shotType: 'standard' });
    make({ kind: 'shoot', combatant: 'agents-2', target: 'enemies-2', shotType: 'aimed' });
    make({ kind: 'endPhase' });
    make({ kind: 'rotate', combatant: 'enemies-1', facing: 'south' });
    make({ kind: 'shoot', combatant: 'enemies-2', target: 'agents-1', shotType: 'standard' });
    make({ kind: 'endPhase' });
    return states;
  }

  it('holds one entry for each Tactical action made, with its round, its phase, and its cost', () => {
    const state = played().at(-1)!;
    expect(state.log.map((entry) => [entry.action.kind, entry.round, entry.phase, entry.cost])).toEqual([
      ['place', 0, null, 0],
      ['begin', 0, null, 0],
      // Two straight Steps at a step_cost of 4.
      ['move', 1, 'agents', 800],
      ['shoot', 1, 'agents', shotCost(MAX_TIME_UNITS, STANDARD.costShare)],
      ['shoot', 1, 'agents', shotCost(MAX_TIME_UNITS, AIMED.costShare)],
      ['endPhase', 1, 'agents', 0],
      // From west to south is 90°, at a rotation_cost of 1 for each 45°.
      ['rotate', 1, 'enemies', 200],
      ['shoot', 1, 'enemies', shotCost(MAX_TIME_UNITS, STANDARD.costShare)],
      ['endPhase', 1, 'enemies', 0],
    ]);
    // Only the entry of a shot holds what the shot came to.
    expect(state.log.map((entry) => entry.shot !== null)).toEqual(
      state.log.map((entry) => entry.action.kind === 'shoot'),
    );
    expect(state.log[2]!.action).toEqual({ kind: 'move', combatant: 'agents-1', path: [at(1, 0), at(2, 0)] });
    // The Agent moved 2 Tiles nearer, and the Enemy it shot at faces it: 60 × 75 / 100 within the range.
    expect(state.log[3]!.shot!.hitChance).toBe(450);
  });

  it('the entry of a shot agrees with what the shot did to its target', () => {
    for (const [index, state] of played().entries()) {
      const entry = state.log.at(-1);
      if (entry === undefined || entry.action.kind !== 'shoot' || entry.shot === null) {
        continue;
      }
      const { target } = entry.action;
      const before = combatant(played()[index - 1]!, target);
      const after = combatant(state, target);
      const made = entry.shot;
      expect(made.hit).toBe(made.hitRoll < made.hitChance);
      expect(before.currentArmor - after.currentArmor).toBe(made.armorRemoved);
      expect(before.health - after.health).toBe(made.healthRemoved);
      expect(made.left).toBe(tacticalCondition(after));
      if (made.hit) {
        expect(made.damage).toBeGreaterThanOrEqual(TEST_RIFLE.leastDamage);
        expect(made.damage).toBeLessThanOrEqual(TEST_RIFLE.greatestDamage);
        expect(made.armorRemoved + made.healthRemoved).toBe(Math.min(made.damage!, before.health));
      } else {
        expect(made).toMatchObject({ damage: null, armorRemoved: 0, healthRemoved: 0 });
      }
    }
  });

  it('Seed: the same state and Tactical action give the same state', () => {
    const state = played()[3]!;
    const action = { kind: 'shoot', combatant: 'agents-1', target: 'enemies-1', shotType: 'standard' };
    expect(applyTacticalAction(state, action)).toEqual(applyTacticalAction(state, action));
    expect(played()).toEqual(played());
  });

  it('Seed: a random outcome derives from the seed and the number of shots made before it, and nothing else', () => {
    // The first shot of two Tactical combats with one seed, made after different Tactical actions that are no shots.
    const first = begun(started(field(), 2, 1));
    const action = {
      kind: 'shoot',
      combatant: 'agents-1',
      target: 'enemies-1',
      shotType: 'standard',
    } as const;
    const direct = applied(first, action);
    const later = applied(applied(first, { kind: 'rotate', combatant: 'agents-2', facing: 'south' }), action);
    expect(lastEntry(later).shot).toEqual(lastEntry(direct).shot);
    // The seed must be a permitted Campaign seed.
    const start = (seed: unknown) =>
      startTacticalCombat(PARAMETERS, WEAPONS, {
        map: field(),
        agents: combatants(1),
        enemies: combatants(1),
        seed,
      });
    expect(reasonOf(start(''))).toBe('seed_not_permitted');
    expect(reasonOf(start(7))).toBe('seed_not_permitted');
    expect(reasonOf(start('line\nbreak'))).toBe('seed_not_permitted');
    expect(isRejection(start('Red Dawn 7'))).toBe(false);
  });

  it('Replay: the start and the state each Tactical action left follow from the last state alone', () => {
    const states = played();
    const replay = tacticalReplay(states.at(-1)) as TacticalReplay;
    expect(replay.states).toHaveLength(states.length);
    expect(replay.states).toEqual(states);
    // The replay of an earlier state is the start of the replay of a later one.
    expect((tacticalReplay(states[4]) as TacticalReplay).states).toEqual(states.slice(0, 5));
    expect((tacticalReplay(states[0]) as TacticalReplay).states).toEqual([states[0]]);
  });

  it('Replay: an ended Tactical combat is replayed to its end', () => {
    let state = withValues(duel(), 'enemies-1', { maxHealth: 1, health: 1 });
    // A shot is made until one hits: each has a Hit chance of 45.0%, and the seed decides which does.
    for (let made = 0; state.stage === 'rounds' && made < 40; made += 1) {
      state = applied(state, { kind: 'endPhase' });
      state = applied(state, { kind: 'endPhase' });
      state = applied(state, {
        kind: 'shoot',
        combatant: 'agents-1',
        target: 'enemies-1',
        shotType: 'standard',
      });
    }
    expect(state).toMatchObject({ stage: 'ended', outcome: 'Won' });
    // The Enemy is supplied with the effective max health it has, so the start has it at that.
    const replay = tacticalReplay(state) as TacticalReplay;
    expect(replay.states.at(-1)).toEqual(state);
    expect(replay.states[0]).toMatchObject({ stage: 'placement', log: [] });
    expect(combatant(replay.states[0]!, 'enemies-1')).toMatchObject({ health: 1, timeUnits: MAX_TIME_UNITS });
  });

  it('Replay: a Tactical log that the rules do not allow is rejected, and so is what is no state', () => {
    const state = played().at(-1)!;
    const forged = {
      ...state,
      log: state.log.map((entry, index) =>
        index === 2 ? { ...entry, action: { kind: 'move', combatant: 'agents-1', path: [at(9, 7)] } } : entry,
      ),
    };
    expect(reasonOf(tacticalReplay(forged))).toBe('tactical_log_not_replayed');
    expect(reasonOf(tacticalReplay({ ...state, log: 'none' }))).toBe('malformed_input');
    expect(reasonOf(tacticalReplay({ ...state, seed: '' }))).toBe('malformed_input');
  });
});

describe('TCOMBAT: Combatants', () => {
  it('each value of a Combatant has its permitted values', () => {
    const start = (values: Record<string, unknown>) =>
      startTacticalCombat(PARAMETERS, WEAPONS, {
        map: field(),
        agents: [{ ...combatants(1)[0], ...values }],
        enemies: combatants(1),
        seed: SEED,
      });
    for (const values of [
      { maxHealth: 0 },
      { maxHealth: TACTICAL_HEALTH_MAX + 1 },
      { maxHealth: 2.5 },
      { armor: -1 },
      { armor: TACTICAL_HEALTH_MAX + 1 },
      { accuracy: -1 },
      { accuracy: SHOOTING_ACCURACY_MAX + 1 },
      { accuracy: '60' },
    ]) {
      expect(reasonOf(start(values))).toBe('value_out_of_range');
    }
    expect(reasonOf(start({ weapon: 'no_such_weapon' }))).toBe('unknown_tactical_weapon');
    expect(reasonOf(start({ weapon: undefined }))).toBe('unknown_tactical_weapon');
    const state = start({
      maxHealth: TACTICAL_HEALTH_MAX,
      armor: TACTICAL_HEALTH_MAX,
      accuracy: SHOOTING_ACCURACY_MAX,
      weapon: TEST_CARBINE.id,
    }) as TacticalCombatState;
    // The current health and the current armor start at the effective values.
    expect(combatant(state, 'agents-1')).toMatchObject({
      maxHealth: TACTICAL_HEALTH_MAX,
      health: TACTICAL_HEALTH_MAX,
      armor: TACTICAL_HEALTH_MAX,
      currentArmor: TACTICAL_HEALTH_MAX,
      accuracy: SHOOTING_ACCURACY_MAX,
      weapon: TEST_CARBINE,
      incapacitated: false,
    });
    expect(state).toMatchObject({ seed: SEED, outcome: null, log: [] });
  });

  it('a state holds what the rules rely on, or is no state', () => {
    const state = duel();
    expect(tacticalCombatStateOf(state)).toEqual(state);
    const not = (values: Parameters<typeof withValues>[2]) =>
      tacticalCombatStateOf(withValues(state, 'enemies-1', values));
    expect(not({ health: 31 })).toBeNull();
    expect(not({ health: -1 })).toBeNull();
    expect(not({ currentArmor: 1 })).toBeNull();
    // A dead Combatant is not Incapacitated.
    expect(not({ health: 0, incapacitated: true })).toBeNull();
    expect(not({ weapon: { ...TEST_RIFLE, leastDamage: 13 } })).toBeNull();
    expect(not({ weapon: { ...TEST_RIFLE, standardShot: { ...STANDARD, costShare: 0 } } })).toBeNull();
    // Two Combatants Able to fight on one Tile; with one of them fallen it is a state.
    expect(not({ tile: at(0, 0) })).toBeNull();
    expect(not({ tile: at(0, 0), health: 0 })).not.toBeNull();
    expect(tacticalCombatStateOf({ ...state, seed: '' })).toBeNull();
    expect(tacticalCombatStateOf({ ...state, outcome: 'Won' })).toBeNull();
    expect(tacticalCombatStateOf({ ...state, stage: 'ended' })).toBeNull();
    expect(tacticalCombatStateOf({ ...state, rules: { ...RULES, unseenAttackerFactor: 90 } })).toBeNull();
    expect(tacticalCombatStateOf({ ...state, log: [{ action: {}, round: 1, phase: 'agents' }] })).toBeNull();
  });
});

describe('TCOMBAT: TacticalWeapon', () => {
  it('the Game build has its Tactical weapons in their authored order, each with a Standard shot', () => {
    expect(gdrs.tacticalWeapons.map((weapon) => weapon.name)).toEqual([
      'Pistol',
      'Rifle',
      'Assault rifle',
      'Hunting rifle',
      'Sniper rifle',
      'Shotgun',
      'Submachine gun',
    ]);
    for (const weapon of gdrs.tacticalWeapons) {
      expect(weapon.damage).toBeGreaterThanOrEqual(1);
      for (const values of [weapon.standardShot, ...(weapon.aimedShot === null ? [] : [weapon.aimedShot])]) {
        expect(values.costShare).toBeGreaterThanOrEqual(1);
        expect(values.costShare).toBeLessThanOrEqual(100);
        expect(values.accuracy).toBeGreaterThanOrEqual(1);
        expect(values.accuracy).toBeLessThanOrEqual(500);
        expect(values.range).toBeGreaterThanOrEqual(1);
      }
    }
    // A Tactical weapon without `aimed_shot` makes no Aimed shot.
    expect(
      gdrs.tacticalWeapons.filter((weapon) => weapon.aimedShot === null).map((weapon) => weapon.name),
    ).toEqual(['Submachine gun']);
  });

  it('a Tactical combat holds each with the least and the greatest damage outcome of a hit', () => {
    const range = gdrs.combatParameters.weaponDamageRange;
    for (const weapon of gdrs.tacticalWeapons) {
      const held = tacticalWeaponOf(weapon, gdrs.combatParameters);
      // COMBAT, Damage outcome: from w × (1 − range), rounded up, to w × (1 + range), rounded down.
      expect(held.leastDamage).toBe(roundUp(q(weapon.damage).mul(q(1).sub(range))));
      expect(held.greatestDamage).toBe(roundDown(q(weapon.damage).mul(q(1).add(range))));
      expect({ lo: held.leastDamage, hi: held.greatestDamage }).toEqual(
        damageBounds(weapon.damage, gdrs.combatParameters),
      );
      expect(held).toMatchObject({
        id: weapon.id,
        name: weapon.name,
        damage: weapon.damage,
        standardShot: weapon.standardShot,
        aimedShot: weapon.aimedShot,
      });
    }
  });

  it('a value outside what the tables permit is a defect of the Game build', () => {
    const defective = (type: string, change: (gdr: Record<string, unknown>) => void): void => {
      const files = structuredClone(RAW_GDR_FILES) as { path: string; gdrs: Record<string, unknown>[] }[];
      change(files.flatMap((file) => file.gdrs).find((gdr) => gdr['type'] === type)!);
      expect(() => buildGdrCatalog(files)).toThrow(EngineDefect);
    };
    const shotOf = (costShare: number, accuracy: number, range: number) => ({
      $entries: [
        ['cost_share', costShare],
        ['accuracy', accuracy],
        ['range', range],
      ],
    });
    const weapon = (property: string, value: unknown): void => {
      defective('TacticalWeapon', (gdr) => {
        gdr[property] = value;
      });
    };
    weapon('damage', 0);
    weapon('name', '');
    weapon('standard_shot', shotOf(0, 80, 15));
    weapon('standard_shot', shotOf(101, 80, 15));
    weapon('standard_shot', shotOf(18, 0, 15));
    weapon('standard_shot', shotOf(18, 501, 15));
    weapon('standard_shot', shotOf(18, 80, 0));
    weapon('aimed_shot', shotOf(30, 88, 0));
    defective('TacticalWeapon', (gdr) => {
      delete gdr['standard_shot'];
    });
    const parameter = (property: string, value: unknown): void => {
      defective('TacticalCombatParameters', (gdr) => {
        gdr[property] = value;
      });
    };
    parameter('distance_penalty', -1);
    parameter('half_cover_factor', { $decimal: '1.1' });
    // Full cover keeps at most what Half cover keeps.
    parameter('full_cover_factor', { $decimal: '0.9' });
    parameter('unseen_attacker_factor', { $decimal: '0.9' });
    parameter('incapacitation_health_fraction', 1);
    parameter('incapacitation_health_fraction', { $decimal: '0.125' });
  });

  it('the values of the Game build are within what the Hit chance of a shot reads', () => {
    const parameters = gdrs.tacticalCombatParameters;
    expect(parameters.distancePenalty).toBeGreaterThanOrEqual(0);
    expect(parameters.halfCoverFactor).toBeLessThanOrEqual(100);
    expect(parameters.fullCoverFactor).toBeLessThanOrEqual(parameters.halfCoverFactor);
    expect(parameters.unseenAttackerFactor).toBeGreaterThanOrEqual(100);
    expect(parameters.incapacitationHealthFraction).toBeLessThan(100);
  });
});

describe('TCOMBAT: shots in the Session API', () => {
  it('serves the Tactical weapons, shots, and the replay of the Game build through session.combatSimulator', async () => {
    const { engine } = await startEngine();
    const tools = engine.session.combatSimulator;
    const weapons = ok(tools.getTacticalWeapons());
    expect(weapons).toEqual(
      gdrs.tacticalWeapons.map((weapon) => tacticalWeaponOf(weapon, gdrs.combatParameters)),
    );
    const [first, second] = weapons;
    // A Combat map that is not content: the Agent and the Enemy see each other from where they start.
    const setup = {
      map: field(),
      agents: combatants(1, 60, { weapon: first!.id }),
      enemies: combatants(1, 60, { weapon: second!.id }),
      seed: '1',
    };
    const state = ok(tools.applyTacticalAction(ok(tools.startTacticalCombat(setup)), { kind: 'begin' }));
    expect(combatant(state, 'agents-1').weapon).toEqual(first);
    expect(combatant(state, 'enemies-1').weapon).toEqual(second);
    // Each shot by the rules, on the values of the Game build.
    const rules = state.rules;
    const shots = ok(tools.getTacticalOptions(state, 'agents-1')).shots;
    expect(shots.map((item) => item.shotType)).toEqual(
      SHOT_TYPES.filter((shotType) => shotType === 'standard' || first!.aimedShot !== null),
    );
    const standard = shots[0]!;
    expect(standard).toEqual({
      target: 'enemies-1',
      shotType: 'standard',
      cost: shotCost(combatant(state, 'agents-1').maxTimeUnits, first!.standardShot.costShare),
      affordable: true,
      hitChance: shotHitChance(rules, 60, first!.standardShot, 10, 'none', false),
      distance: 10,
      cover: 'none',
      unseenAttacker: false,
      leastDamage: first!.leastDamage,
      greatestDamage: first!.greatestDamage,
    });
    // From another Tile, whoever's Tactical phase it is.
    expect(ok(tools.getTacticalShots(state, 'enemies-1', at(5, 0)))).toEqual(
      tacticalShots(state, 'enemies-1', at(5, 0)),
    );
    expect(ok(tools.getTacticalShots(state, 'enemies-1', at(5, 0))).map((item) => item.distance)).toEqual(
      ok(tools.getTacticalShots(state, 'enemies-1', at(5, 0))).map(() => 5),
    );
    const unknown = tools.getTacticalShots(state, 'nobody', at(5, 0));
    expect(!unknown.ok && unknown.error.reason).toBe('unknown_combatant');
    const off = tools.getTacticalShots(state, 'agents-1', at(99, 0));
    expect(!off.ok && off.error.reason).toBe('malformed_input');
    // A shot through the operation is the shot of the rules: only it draws a random outcome, from the seed.
    const action = {
      kind: 'shoot',
      combatant: 'agents-1',
      target: 'enemies-1',
      shotType: 'standard',
    } as const;
    const after = ok(tools.applyTacticalAction(state, action));
    expect(after).toEqual(applyTacticalAction(state, action));
    expect(ok(tools.getTacticalOptions(state, 'agents-1')).shots).toEqual(shots);
    expect(ok(tools.getTacticalReplay(after))).toEqual(tacticalReplay(after));
    expect(ok(tools.getTacticalReplay(after)).states.at(-1)).toEqual(after);
    // The setup is rejected for a Tactical weapon the Game build does not have, and for a seed that is not permitted.
    const noWeapon = tools.startTacticalCombat({ ...setup, agents: combatants(1) });
    expect(!noWeapon.ok && noWeapon.error.reason).toBe('unknown_tactical_weapon');
    const noSeed = tools.startTacticalCombat({ ...setup, seed: '' });
    expect(!noSeed.ok && noSeed.error.reason).toBe('seed_not_permitted');
    // It needs no Current campaign.
    expect(ok(engine.session.getStatus()).hasCurrentCampaign).toBe(false);
  });
});
