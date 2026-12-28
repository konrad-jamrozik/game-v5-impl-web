/** GUI: Items and AmmoTypes by their `name`. */
import type { EquipmentView } from '../engine/index.ts';
import { groupDigits } from './format.ts';

interface Named {
  readonly id: string;
  readonly name: string;
}

/** What names every Item and AmmoType of a Game build. */
export type ItemCatalog = Readonly<
  Record<'weapons' | 'armors' | 'explosives' | 'ammoTypes', readonly Named[]>
>;

/** The `name` of a Weapon, an Armor, an Explosive, or an AmmoType by its identifier; the identifier when none has it. */
export function itemNamesOf(catalog: ItemCatalog | null | undefined): (id: string) => string {
  const all =
    catalog == null
      ? []
      : [...catalog.weapons, ...catalog.armors, ...catalog.explosives, ...catalog.ammoTypes];
  const names = new Map(all.map(({ id, name }) => [id, name]));
  return (id) => names.get(id) ?? id;
}

/** The `name` of an Item or AmmoType that the Agency can own, by its identifier. */
export const itemNamesIn =
  (equipment: Pick<EquipmentView, 'items'>) =>
  (id: string): string =>
    equipment.items.find((item) => item.id === id)?.name ?? id;

/** So many of an Item, e.g. "1 Frag grenade" or "2 Frag grenades". */
export const countedItem = (count: number, name: string): string =>
  `${groupDigits(count)} ${count === 1 || name.endsWith('s') ? name : `${name}s`}`;
