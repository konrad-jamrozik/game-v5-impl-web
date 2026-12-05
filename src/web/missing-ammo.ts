/**
 * AVIEW, Buy missing Ammo: the Missing Ammo of each AmmoType that is Ammo short and Unlocked, i.e. the rounds that
 * bring its count in Storage up to what its Serving Agents need, the cost of buying them all, and the lines of the
 * button's tooltip.
 */
import type { EquipmentView } from '../engine/index.ts';
import { groupDigits } from './format.ts';

export interface MissingAmmo {
  /** The `buyItems` entries: each AmmoType with its Missing Ammo, in Game build order. */
  readonly entries: readonly { readonly id: string; readonly count: number }[];
  /** EQUIP, Buying Items: the sum of `price × count`. */
  readonly cost: number;
  /** One line per AmmoType with Missing Ammo, then one per Ammo short AmmoType that is not Unlocked. */
  readonly lines: readonly string[];
}

export function missingAmmo(equipment: EquipmentView): MissingAmmo {
  const entries: { id: string; count: number }[] = [];
  const lines: string[] = [];
  const locked: string[] = [];
  let cost = 0;
  for (const item of equipment.items) {
    if (item.kind !== 'ammo' || !item.ammoShort) {
      continue;
    }
    if (!item.unlocked) {
      locked.push(`${item.name}: Ammo short, not Unlocked`);
      continue;
    }
    const count = item.ammoNeeded - item.available;
    entries.push({ id: item.id, count });
    cost += item.price * count;
    lines.push(`${item.name}: ${groupDigits(count)} rounds`);
  }
  return { entries, cost, lines: [...lines, ...locked] };
}

/** AVIEW, Buy missing Ammo: the button's label, with the cost and the money left while there is Missing Ammo. */
export function missingAmmoLabel(missing: MissingAmmo, money: number): string {
  return missing.entries.length === 0
    ? 'Buy missing Ammo'
    : `Buy missing Ammo · ${groupDigits(missing.cost)} · ${groupDigits(money - missing.cost)} left`;
}

/**
 * AVIEW, Buy missing Ammo: why the button is disabled, or null when it is enabled; `previewReason` is what Action
 * preview reports for the purchase, null when it would be accepted.
 */
export function missingAmmoDisabledReason(
  missing: MissingAmmo,
  money: number,
  previewReason: string | null,
): string | null {
  if (missing.entries.length === 0) {
    return ['No Ammo is missing.', ...missing.lines].join('\n');
  }
  if (previewReason === null) {
    return null;
  }
  return money < missing.cost
    ? `Costs ${groupDigits(missing.cost)}; the Agency has ${groupDigits(money)}.`
    : previewReason;
}
