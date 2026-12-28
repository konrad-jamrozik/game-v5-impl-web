/** AVIEW, Buy missing Ammo: the Missing Ammo, its cost, the text beside the button, and why it is disabled. */
import { describe, expect, it } from 'vite-plus/test';
import type { EquipmentItemView, EquipmentView } from '../../src/engine/index.ts';
import { missingAmmo, missingAmmoDisabledReason, missingAmmoSummary } from '../../src/web/missing-ammo.ts';

function ammo(id: string, fields: Partial<EquipmentItemView>): EquipmentItemView {
  return {
    id,
    kind: 'ammo',
    name: id,
    price: 20,
    stat: null,
    ratingFactorHundredths: null,
    effects: null,
    ammoType: null,
    magazine: 0,
    weightHundredths: 0,
    owned: 0,
    equipped: 0,
    available: 0,
    unlocked: true,
    ammoAgents: 0,
    ammoNeeded: 0,
    ammoShort: false,
    ...fields,
  };
}

function equipment(items: EquipmentItemView[]): EquipmentView {
  return { items, ammoPackRounds: 10 } as unknown as EquipmentView;
}

describe('AVIEW: Buy missing Ammo', () => {
  const view = equipment([
    ammo('9mm', { available: 30, ammoNeeded: 70, ammoAgents: 7, ammoShort: true }),
    ammo('5.56mm', { available: 80, ammoNeeded: 40, ammoAgents: 4 }),
    ammo('plasma', {
      price: 100,
      available: 0,
      ammoNeeded: 10,
      ammoAgents: 1,
      ammoShort: true,
      unlocked: false,
    }),
    ammo('12ga', { price: 15, available: 5, ammoNeeded: 16, ammoAgents: 1, ammoShort: true }),
  ]);

  it('buys, of each Ammo short and Unlocked AmmoType, the packs that end its Ammo short', () => {
    const missing = missingAmmo(view);
    expect(missing.entries).toEqual([
      { id: '9mm', count: 40 },
      { id: '12ga', count: 20 },
    ]);
    expect(missing.cost).toBe(4 * 20 + 2 * 15);
    expect(missing.lines).toEqual(['9mm: 40 rounds', '12ga: 20 rounds', 'plasma: Ammo short, not Unlocked']);
  });

  it('names the rounds, the cost, and the money left beside the button', () => {
    expect(missingAmmoSummary(missingAmmo(view), 4000)).toEqual([
      'Count: 60',
      'Price: 110',
      'Money left: 3,890',
    ]);
    expect(missingAmmoSummary(missingAmmo(equipment([])), 4000)).toBeNull();
  });

  it('is disabled when no Ammo is missing or the money is short', () => {
    const missing = missingAmmo(view);
    expect(missingAmmoDisabledReason(missing, 4000, null)).toBeNull();
    expect(missingAmmoDisabledReason(missing, 80, 'Not enough money.')).toBe('Costs 110; the Agency has 80.');
    expect(missingAmmoDisabledReason(missingAmmo(equipment([])), 4000, null)).toBe('No Ammo is missing.');
  });
});
