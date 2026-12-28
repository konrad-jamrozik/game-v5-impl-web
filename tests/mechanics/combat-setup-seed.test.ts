/**
 * COMBAT, Combat setup seed: it holds all that a Detached Combat starts from, so that the Detached Combat made of it
 * fights the same Combat again: the same Combatants in the same order and the same attacks with the same random
 * outcomes. It survives its text form.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  decodeCombatSetupSeed,
  encodeCombatSetupSeed,
  setupOfCombatSetup,
  type CombatSetup,
} from '../../src/engine/mechanics/combat/combat-setup-seed.ts';
import { detachedCombat } from '../../src/engine/mechanics/combat/detached-combat.ts';
import { isRejection } from '../../src/engine/result.ts';
import { gdrs } from '../helpers/game.ts';

/** An Agent with a Decimal quantity for each value that takes one, whose Weapon spends Ammo. */
const rifleman = {
  baseSkill: 123.45,
  currentHealth: 29.5,
  effectiveMaxHealth: 30,
  exhaustion: 12.4,
  effectiveWeaponDamage: 14,
  effectiveArmor: 20,
  weapon: 'rifle',
};
const initiate = {
  baseSkill: 40,
  currentHealth: 20,
  effectiveMaxHealth: 20,
  exhaustion: 0,
  effectiveWeaponDamage: 8,
  effectiveArmor: 0,
};

describe('COMBAT: Combat setup seed', () => {
  it('fights the same Combat again, attack for attack', () => {
    const agents = [rifleman, { ...rifleman, baseSkill: 80, weapon: 'combat_pistol' }];
    const enemies = [initiate, initiate, { ...initiate, baseSkill: 120, effectiveArmor: 6 }];
    // The rounds run out during the Combat, so that the Combat fought again must know how many there were.
    const ammo = { rifle_ammo: 2 };
    const seed = 'fought twice';
    const fought = detachedCombat(gdrs, {
      agents: agents.map((values) => ({ kind: 'explicit', ...values })),
      enemies: enemies.map((values) => ({ kind: 'explicit', ...values })),
      ammo,
      seed,
    });
    if (isRejection(fought)) {
      throw new Error(fought.message);
    }
    expect(fought.combatReport.ammo).toEqual([{ ammoType: 'rifle_ammo', start: 2, end: 0 }]);
    const held = decodeCombatSetupSeed(
      encodeCombatSetupSeed({
        gameBuild: 'build',
        seed,
        ammo,
        agents: agents.map((values) => ({ ...values, kind: 'ballistic_vest' })),
        enemies: enemies.map((values) => ({ ...values, weapon: 'basic_pistol', kind: 'initiate' })),
      }),
    );
    expect(detachedCombat(gdrs, setupOfCombatSetup(held!))).toEqual(fought);
  });

  it('keeps every value through its text form, writing equal neighbours once', () => {
    const setup: CombatSetup = {
      gameBuild: 'build',
      seed: 'm0123456789abcdef',
      ammo: { pistol_ammo: 17 },
      agents: [{ ...rifleman, kind: 'ballistic_vest' }],
      enemies: Array.from({ length: 40 }, () => ({ ...initiate, weapon: 'basic_pistol', kind: 'initiate' })),
    };
    const text = encodeCombatSetupSeed(setup);
    expect(text).toMatch(/^cs1-[A-Za-z0-9_-]+$/);
    expect(text.length).toBeLessThan(300);
    expect(decodeCombatSetupSeed(text)).toEqual(setup);
    expect(decodeCombatSetupSeed('combat-simulator')).toBeNull();
    expect(decodeCombatSetupSeed('cs1-not json')).toBeNull();
  });
});
