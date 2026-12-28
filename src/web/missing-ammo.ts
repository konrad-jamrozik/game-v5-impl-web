/**
 * AVIEW, Buy missing Ammo: the Missing Ammo of each AmmoType that is Ammo short and Unlocked, i.e. the whole packs of
 * rounds that bring its count in Storage up to what its Serving Agents need, the cost of buying them all, and the lines
 * of the button's tooltip.
 */
import type { EquipmentView } from '../engine/index.ts';
import { groupDigits } from './format.ts';
import { purchaseCost } from './trade-values.ts';

export interface MissingAmmo {
  /** The `buyItems` entries: each AmmoType with its Missing Ammo, in Game build order. */
  readonly entries: readonly { readonly id: string; readonly count: number }[];
  /** EQUIP, Buying Items: what the entries cost. */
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
    const pack = equipment.ammoPackRounds;
    const count = Math.ceil((item.ammoNeeded - item.available) / pack) * pack;
    entries.push({ id: item.id, count });
    cost += purchaseCost([{ price: item.price, count, rounds: true }], equipment);
    lines.push(`${item.name}: ${groupDigits(count)} rounds`);
  }
  return { entries, cost, lines: [...lines, ...locked] };
}

/**
 * AVIEW, Buy missing Ammo: the lines of the text to the right of the button, one above the other, naming the rounds of
 * Missing Ammo, the cost, and the money left after the purchase; null while there is no Missing Ammo.
 */
export function missingAmmoSummary(missing: MissingAmmo, money: number): readonly string[] | null {
  if (missing.entries.length === 0) {
    return null;
  }
  const rounds = missing.entries.reduce((sum, entry) => sum + entry.count, 0);
  return [
    `Count: ${groupDigits(rounds)}`,
    `Price: ${groupDigits(missing.cost)}`,
    `Money left: ${groupDigits(money - missing.cost)}`,
  ];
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
