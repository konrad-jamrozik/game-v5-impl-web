/**
 * BASICAI, Equipping: which Weapon, which Armor, and which Explosives each Serving Agent is to have on them. The best
 * gear goes to the strongest Agents. An Agent gets a Weapon only while Storage has `ammo_short_magazines_per_agent`
 * Magazines of its rounds for it on top of those of the Agents before it, because the odds of a team that is only
 * planned read the Weapon, never the Ammo; and nobody gets an Armor that brings their Load above their Carrying capacity,
 * because the odds do not read that at all.
 */
import type { AgentView, EquipmentItemView, EquipmentView, GameDataView } from '../../engine/player-api.ts';

/** How rounds limit the plan: as in Storage, with unlimited rounds of every Unlocked AmmoType, or unlimited. */
type AmmoMode = 'storage' | 'buying' | 'unlimited';

interface Kit {
  readonly weapon: string;
  readonly armor: string;
}

export interface EquipmentPlan {
  /** By Agent ID. */
  readonly kit: ReadonlyMap<string, Kit>;
  /** The Agents the plan gives each Item, by Item ID. */
  readonly wearers: ReadonlyMap<string, number>;
  /** BASICAI, Glossary, Ammo need: the rounds of each AmmoType that the Weapons it gives call for, by AmmoType ID. */
  readonly rounds: ReadonlyMap<string, number>;
}

/** EQUIP, Ammo short: the rounds that one Agent with a Weapon needs. */
export const roundsFor = (weapon: EquipmentItemView, equipment: EquipmentView): number =>
  equipment.ammoShortMagazinesPerAgent * weapon.magazine;

/** The number of an Instance ID, e.g. 12 for `agent-12`. */
const instanceNumber = (id: string): number => Number(id.slice(id.lastIndexOf('-') + 1));

/** BASICAI, Glossary, Agent order: the highest Average level first, ties by the lower Instance ID. */
export const byAgentOrder = (a: AgentView, b: AgentView): number =>
  b.averageLevel - a.averageLevel || instanceNumber(a.id) - instanceNumber(b.id);

/** BASICAI, Equipping: the Deployed Agents first, then the others, each in Agent order. */
export const byDeployedFirst = (a: AgentView, b: AgentView): number =>
  Number(b.assignment?.kind === 'Deployed') - Number(a.assignment?.kind === 'Deployed') || byAgentOrder(a, b);

/** How many of which Explosives each Agent is to carry, by Agent ID. */
export type ExplosivesPlan = ReadonlyMap<string, Readonly<Record<string, number>>>;

/** ODDS, OddsModel: how much stronger each Weapon makes an Agent, by its identifier. */
type WeaponWorth = Pick<GameDataView['oddsModel'], 'weapons'>;

/** BASICAI, Equipping: the best Weapon first, i.e. the one that raises the odds most, then the highest `base_weapon_damage`. */
export const byBestWeapon =
  ({ weapons }: WeaponWorth) =>
  (a: EquipmentItemView, b: EquipmentItemView): number =>
    (weapons[b.id] ?? 0) - (weapons[a.id] ?? 0) || (b.stat ?? 0) - (a.stat ?? 0);

/** What an Item weighs, or the Fallback Weapon or Fallback Armor, in hundredths of a kilogram. */
function weightOf(equipment: EquipmentView, id: string): number {
  if (id === equipment.fallbackWeapon) {
    return equipment.fallbackWeaponWeightHundredths;
  }
  if (id === equipment.fallbackArmor) {
    return equipment.fallbackArmorWeightHundredths;
  }
  return equipment.items.find((item) => item.id === id)?.weightHundredths ?? 0;
}

/** TSTRAIN, Load: the heaviest Armor, in hundredths of a kilogram, that an Agent carries with ease beside the rest. */
export const roomForArmor = (
  agent: AgentView,
  weapon: string,
  explosives: Readonly<Record<string, number>>,
  equipment: EquipmentView,
): number =>
  Object.entries(explosives).reduce(
    (room, [id, count]) => room - count * weightOf(equipment, id),
    agent.carryingCapacityHundredths - weightOf(equipment, weapon),
  );

/**
 * The Equipping plan of `agents`, who carry the Explosives of `carried` beside it: they are given out in Agent order, or
 * in the order `compare` gives.
 */
export function planEquipment(
  agents: readonly AgentView[],
  equipment: EquipmentView,
  mode: AmmoMode,
  carried: ExplosivesPlan,
  worth: WeaponWorth,
  compare: (a: AgentView, b: AgentView) => number = byAgentOrder,
): EquipmentPlan {
  const ordered = [...agents].sort(compare);
  const left = new Map<string, number>();
  for (const item of equipment.items) {
    if (item.kind === 'ammo') {
      const unlimited = mode === 'unlimited' || (mode === 'buying' && item.unlocked);
      left.set(item.id, unlimited ? Infinity : item.available);
    }
  }
  const pool = (kind: 'weapon' | 'armor', best: (a: EquipmentItemView, b: EquipmentItemView) => number) =>
    equipment.items
      .filter((item) => item.kind === kind && item.owned > 0)
      .map((item, index) => ({ item, index, left: item.owned }))
      .sort((a, b) => best(a.item, b.item) || a.index - b.index);
  const weapons = pool('weapon', byBestWeapon(worth));
  const armors = pool('armor', (a, b) => (b.stat ?? 0) - (a.stat ?? 0));
  const kit = new Map<string, Kit>();
  const wearers = new Map<string, number>();
  const rounds = new Map<string, number>();
  const bump = (map: Map<string, number>, key: string, by = 1) => map.set(key, (map.get(key) ?? 0) + by);
  for (const agent of ordered) {
    let weapon = equipment.fallbackWeapon;
    for (const entry of weapons) {
      const ammoType = entry.item.ammoType;
      const needed = roundsFor(entry.item, equipment);
      if (entry.left === 0 || (ammoType !== null && (left.get(ammoType) ?? 0) < needed)) {
        continue;
      }
      entry.left -= 1;
      weapon = entry.item.id;
      bump(wearers, weapon);
      if (ammoType !== null) {
        bump(left, ammoType, -needed);
        bump(rounds, ammoType, needed);
      }
      break;
    }
    let armor = equipment.fallbackArmor;
    const room = roomForArmor(agent, weapon, carried.get(agent.id) ?? {}, equipment);
    const best = armors.find((entry) => entry.left > 0 && entry.item.weightHundredths <= room);
    if (best !== undefined) {
      best.left -= 1;
      armor = best.item.id;
      bump(wearers, armor);
    }
    kit.set(agent.id, { weapon, armor });
  }
  return { kit, wearers, rounds };
}

type ExplosiveData = GameDataView['explosives'][number];

/** The Explosive of which `worth` is the most, the first of them among equals; none where it is 0 for all. */
const mostOf = (
  explosives: readonly ExplosiveData[],
  worth: (explosive: ExplosiveData) => number,
): ExplosiveData | undefined =>
  explosives.filter((explosive) => worth(explosive) > 0).sort((a, b) => worth(b) - worth(a))[0];

/**
 * BASICAI, Equipping: how many of each Explosive each Agent is to carry, by Agent ID. In the order `compare` gives,
 * everybody takes in turn the one that stuns most and the one that harms most of those that the Agency has left, until
 * they carry `each`.
 */
export function planExplosives(
  agents: readonly AgentView[],
  equipment: EquipmentView,
  explosives: readonly ExplosiveData[],
  each: number,
  compare: (a: AgentView, b: AgentView) => number = byDeployedFirst,
): ExplosivesPlan {
  const left = new Map(
    equipment.items.filter((item) => item.kind === 'explosive').map((item) => [item.id, item.owned]),
  );
  const pick = (stuns: boolean): ExplosiveData | undefined => {
    const some = explosives.filter(({ id }) => (left.get(id) ?? 0) > 0);
    const stunner = mostOf(some, ({ stun }) => stun);
    const harmer = mostOf(some, ({ damage }) => damage);
    return stuns ? (stunner ?? harmer) : (harmer ?? stunner);
  };
  const places = Math.min(each, equipment.explosivesPerAgent);
  return new Map(
    [...agents].sort(compare).map((agent) => {
      const carried: Record<string, number> = {};
      for (let place = 0; place < places; place += 1) {
        const explosive = pick(place % 2 === 0);
        if (explosive !== undefined) {
          left.set(explosive.id, (left.get(explosive.id) ?? 0) - 1);
          carried[explosive.id] = (carried[explosive.id] ?? 0) + 1;
        }
      }
      return [agent.id, carried];
    }),
  );
}

/**
 * BASICAI, Purchases: the Explosives that `agents` Agents lack of `each` for everybody: of the Unlocked ones, in equal
 * parts the one that stuns most for its price and the one that harms most for its price.
 */
export function explosivesToBuy(
  agents: number,
  equipment: EquipmentView,
  explosives: readonly ExplosiveData[],
  each: number,
): readonly { readonly id: string; readonly price: number; readonly count: number }[] {
  const items = new Map(equipment.items.map((item) => [item.id, item]));
  const offered = explosives.filter(({ id }) => items.get(id)?.unlocked === true);
  const places = Math.min(each, equipment.explosivesPerAgent);
  const wanted = new Map<string, number>();
  for (const [explosive, count] of [
    [mostOf(offered, ({ stun, price }) => stun / (price ?? Infinity)), Math.ceil(places / 2)],
    [mostOf(offered, ({ damage, price }) => damage / (price ?? Infinity)), Math.floor(places / 2)],
  ] as const) {
    if (explosive !== undefined) {
      wanted.set(explosive.id, (wanted.get(explosive.id) ?? 0) + agents * count);
    }
  }
  return [...wanted].flatMap(([id, count]) => {
    const { owned, price } = items.get(id) ?? { owned: 0, price: 0 };
    return count > owned ? [{ id, price, count: count - owned }] : [];
  });
}

/** The `base_armor` of an Armor, also of the Fallback Armor. */
export const armorOf = (equipment: EquipmentView, id: string): number =>
  id === equipment.fallbackArmor
    ? equipment.fallbackArmorValue
    : (equipment.items.find((item) => item.id === id)?.stat ?? 0);
