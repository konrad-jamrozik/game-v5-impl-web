/** Tests of COMBAT: the rules that a Tactical combat and a Quick combat share, and its GDRs. */
import { describe, expect, it } from 'vite-plus/test';
import {
  damageBounds,
  damageEffects,
  retreatedCheckHolds,
} from '../../src/engine/mechanics/combat/combat.ts';
import { ratio } from '../../src/kernel/index.ts';
import { catalogWith, expectDefective, gdrs, useExampleCatalog } from '../helpers/game.ts';

// The values of the CombatParameters, e.g. `weapon_damage_range` 0.5, are Fixture values; see EXAMPLE_VALUES.
useExampleCatalog();

describe('COMBAT: Damage outcome', () => {
  it('ranges by weapon_damage_range around the weapon damage, the ends rounded inwards', () => {
    expect(damageBounds(10, gdrs.combatParameters)).toEqual({ lo: 5, hi: 15 });
    expect(damageBounds(14, gdrs.combatParameters)).toEqual({ lo: 7, hi: 21 });
    expect(damageBounds(11, gdrs.combatParameters)).toEqual({ lo: 6, hi: 16 });
    const whole = catalogWith((raw) => (raw.get('combat_parameters')['weapon_damage_range'] = 1));
    expect(damageBounds(10, whole.combatParameters)).toEqual({ lo: 0, hi: 20 });
  });
});

describe('COMBAT: What damage does', () => {
  it('takes the armor left first, and only what that does not absorb takes Health', () => {
    let armor = 25;
    let health = 3000;
    const taken = [7, 10, 15, 4].map((damage) => {
      const { armorRemoved, healthRemovedHundredths } = damageEffects(damage, armor, health);
      armor -= armorRemoved;
      health -= healthRemovedHundredths;
      return [armorRemoved, healthRemovedHundredths];
    });
    expect(taken).toEqual([
      [7, 0],
      [10, 0],
      [8, 700],
      [0, 400],
    ]);
    expect([armor, health]).toEqual([0, 1900]);
  });

  it('never takes more Health than is left, and nothing with a damage outcome of 0', () => {
    expect(damageEffects(10, 0, 560)).toMatchObject({ armorRemoved: 0, healthRemovedHundredths: 560 });
    expect(damageEffects(0, 5, 560)).toMatchObject({ armorRemoved: 0, healthRemovedHundredths: 0 });
  });
});

describe('COMBAT: Combat end', () => {
  it('the Agents retreat once they are far below where they started and the Enemies are nearly their match', () => {
    const parameters = {
      retreatBelowAgentRatingFraction: ratio(2, 5),
      retreatAtEnemyToAgentRating: ratio(9, 10),
    };
    const holds = (agents: number, enemies: number) => retreatedCheckHolds(agents, enemies, 1000, parameters);
    expect(holds(399, 360)).toBe(true);
    // Exactly at the fraction of the start is not below it.
    expect(holds(400, 10_000)).toBe(false);
    // Weak as they are, they fight on against Enemies who are weaker still.
    expect(holds(200, 179)).toBe(false);
    expect(holds(200, 180)).toBe(true);
  });
});

describe('COMBAT: GDRs', () => {
  it('a value out of its range, an unknown property, and a reference to nothing are found', () => {
    expectDefective((raw) => (raw.get('combat_pistol')['base_weapon_damage'] = 0));
    expectDefective((raw) => (raw.get('combat_pistol')['range'] = 3));
    expectDefective((raw) => (raw.get('basic_clothing')['base_armor'] = -1));
    expectDefective((raw) => (raw.get('basic_clothing')['base_armor'] = 0.5));
    expectDefective((raw) => (raw.get('standard_uniform')['weight'] = 1));
    expectDefective((raw) => (raw.get('initiate')['armor'] = 'plate'));
    expectDefective((raw) => delete raw.get('initiate')['armor']);
    expectDefective((raw) => (raw.get('cult_leader')['weapon'] = 'laser'));
    expectDefective((raw) => (raw.get('field_agent')['armor'] = 'plate'));
    expectDefective((raw) => (raw.get('combat_parameters')['weapon_damage_range'] = { $decimal: '1.5' }));
    expectDefective((raw) =>
      raw.add('combat/combat_parameters.yaml', { ...raw.get('combat_parameters'), id: 'second' }),
    );
  });
});
