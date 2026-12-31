/**
 * EQUIP (Equipment): Items, the Storage of the Agency, which Items are Unlocked, equipping Agents, buying and selling,
 * Ammo short, the rounds that Agents take along to a Mission, and what a resolved Mission does to its team's equipment.
 * Every function reads the World state it is given; those that change it are the Player actions and the Mission
 * resolution step.
 */
import { must, q, ratio, Rational, roundDown, roundUp } from '../../../kernel/index.ts';
import type { ArmorGdr, ExplosiveGdr, GdrCatalog, WeaponGdr } from '../../../gdr/index.ts';
import type { Random } from '../../random.ts';
import {
  isServing,
  type Agent,
  type AgentState,
  type CarriedInFight,
  type CurrentWorldState,
  type MissionEquipmentRecord,
} from '../../state/types.ts';
import { leadCompletedHolds, type ConditionWorld } from '../conditions/conditions.ts';
import { averageLevelOf } from '../agents/agents.ts';
import { agencyCaps } from '../economy/economy.ts';

/** What an Agent wears, one of each kind, or carries, several of them. */
type EquipmentGdr = WeaponGdr | ArmorGdr | ExplosiveGdr;

/** EQUIP, Item: a Weapon, an Armor, or an Explosive that has a price. */
export function isItem(gdr: EquipmentGdr): boolean {
  return gdr.price !== null;
}

/** The Weapon, Armor, or Explosive GDR an identifier names, or undefined. */
export function equipmentGdr(gdrs: GdrCatalog, id: string): EquipmentGdr | undefined {
  return (
    gdrs.weapons.get(id) ?? gdrs.armors.get(id) ?? gdrs.explosives.find((explosive) => explosive.id === id)
  );
}

/** EQUIP, Storage: the count of one Item or AmmoType in Storage; absent is 0. */
export function storageCount(world: Pick<CurrentWorldState, 'agency'>, id: string): number {
  return world.agency.state.storage[id] ?? 0;
}

function addToStorage(world: CurrentWorldState, id: string, count: number): void {
  if (count !== 0) {
    world.agency.state.storage[id] = storageCount(world, id) + count;
  }
}

/** What an Agent has on them. */
type Outfit = Pick<AgentState, 'weapon' | 'armor' | 'explosives'>;

/** The Items that an Agent has on them, each with how many. */
const itemsOn = ({ weapon, armor, explosives }: Outfit, gdrs: GdrCatalog): readonly [string, number][] => {
  const all: [string, number][] = [[weapon, 1], [armor, 1], ...Object.entries(explosives)];
  return all.filter(([id]) => {
    const gdr = equipmentGdr(gdrs, id);
    return gdr !== undefined && isItem(gdr);
  });
};

/** How many of one Weapon, Armor, or Explosive an Agent has on them. */
const countOn = ({ weapon, armor, explosives }: Outfit, id: string): number =>
  Number(weapon === id) + Number(armor === id) + (explosives[id] ?? 0);

/** How many Explosives an Agent carries, of all kinds together. */
export const explosivesCarried = ({ explosives }: Pick<AgentState, 'explosives'>): number =>
  Object.values(explosives).reduce((sum, count) => sum + count, 0);

/** EQUIP, Equipped count: for each Item, how many of it Serving Agents have on them. */
export function equippedCounts(
  agents: readonly (Outfit & Pick<AgentState, 'status'>)[],
  gdrs: GdrCatalog,
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const agent of agents.filter(isServing)) {
    for (const [id, count] of itemsOn(agent, gdrs)) {
      counts.set(id, (counts.get(id) ?? 0) + count);
    }
  }
  return counts;
}

/**
 * EQUIP, Unlocked Items: an Item with no `unlocked_by` is Unlocked, else once any Lead it lists is completed, so never
 * where it lists none.
 */
export function itemUnlocked(item: EquipmentGdr, world: ConditionWorld): boolean {
  return item.unlockedBy === null || item.unlockedBy.some((lead) => leadCompletedHolds(lead, world));
}

/** EQUIP, Unlocked Items: every Unlocked Item and AmmoType, by identifier; an AmmoType with an Unlocked Weapon. */
export function unlockedEquipment(world: ConditionWorld, gdrs: GdrCatalog): Set<string> {
  const unlocked = new Set<string>();
  for (const item of [...gdrs.weapons.values(), ...gdrs.armors.values(), ...gdrs.explosives]) {
    if (isItem(item) && itemUnlocked(item, world)) {
      unlocked.add(item.id);
      if (item.type === 'Weapon' && item.ammoType !== null) {
        unlocked.add(item.ammoType);
      }
    }
  }
  return unlocked;
}

/** TCOMBAT, Magazine: how many rounds a full Magazine of a Weapon holds; 0 for one with which nobody shoots. */
export const magazineOf = (weapon: string, gdrs: Pick<GdrCatalog, 'weaponHandlings'>): number =>
  gdrs.weaponHandlings.find((handling) => handling.weapon === weapon)?.magazine ?? 0;

/** EQUIP, Rounds for a Mission: how many rounds of a Weapon an Agent takes along at most. */
export const mostRoundsOf = (
  weapon: string,
  gdrs: Pick<GdrCatalog, 'equipment' | 'weaponHandlings'>,
): number => gdrs.equipment.magazinesCarried * magazineOf(weapon, gdrs);

/**
 * EQUIP, Ammo short: for each AmmoType, its rounds, the Agents it counts, i.e. the Serving Agents whose Weapons use it
 * but at most the Transport cap, those with the largest Magazines first, the rounds that they need, and whether it is
 * short.
 */
interface AmmoNeed {
  readonly ammoType: string;
  readonly rounds: number;
  readonly agents: number;
  readonly needed: number;
  readonly short: boolean;
}

export function ammoNeeds(world: CurrentWorldState, gdrs: GdrCatalog): AmmoNeed[] {
  const transportCap = agencyCaps(gdrs.economy, gdrs.upgrades, world.agency.state.acquisitions).transportCap;
  const weapons = Object.values(world.agents)
    .filter((agent) => isServing(agent.state))
    .map((agent) => agent.state.weapon);
  return [...gdrs.ammoTypes.values()].map((ammoType) => {
    const magazines = weapons
      .filter((weapon) => gdrs.weapons.get(weapon)?.ammoType === ammoType.id)
      .map((weapon) => magazineOf(weapon, gdrs))
      .sort((a, b) => b - a)
      .slice(0, transportCap);
    const rounds = storageCount(world, ammoType.id);
    const needed =
      gdrs.equipment.ammoShortMagazinesPerAgent * magazines.reduce((sum, magazine) => sum + magazine, 0);
    return { ammoType: ammoType.id, rounds, agents: magazines.length, needed, short: rounds < needed };
  });
}

/**
 * EQUIP, Rounds for a Mission: how many rounds each Deployed Agent sets out with, by Instance ID: an even share,
 * rounded down, of those that Storage holds of their Weapon's AmmoType among all Deployed Agents whose Weapons use it,
 * and at most `magazines_carried` Magazines. An Agent whose Weapon uses no AmmoType is left out.
 */
export function roundsTakenAlong(
  deployed: readonly Agent[],
  world: Pick<CurrentWorldState, 'agency'>,
  gdrs: GdrCatalog,
): ReadonlyMap<string, number> {
  const ammoTypeOf = (agent: Agent): string | null => gdrs.weapons.get(agent.state.weapon)?.ammoType ?? null;
  return new Map(
    deployed.flatMap((agent): [string, number][] => {
      const ammoType = ammoTypeOf(agent);
      if (ammoType === null) {
        return [];
      }
      const users = deployed.filter((other) => ammoTypeOf(other) === ammoType).length;
      const most = mostRoundsOf(agent.state.weapon, gdrs);
      return [[agent.id, Math.min(most, Math.floor(storageCount(world, ammoType) / users))]];
    }),
  );
}

/** Puts a Weapon or an Armor on an Agent; Storage is the caller's business. */
function wear(agent: AgentState, gdr: WeaponGdr | ArmorGdr): void {
  if (gdr.type === 'Weapon') {
    agent.weapon = gdr.id;
  } else {
    agent.armor = gdr.id;
  }
}

/** Lets an Agent carry so many of an Explosive; Storage is the caller's business. */
function carry(agent: AgentState, id: string, count: number, gdrs: GdrCatalog): void {
  const counts = { ...agent.explosives, [id]: count };
  agent.explosives = Object.fromEntries(
    gdrs.explosives.flatMap((explosive) => {
      const carried = counts[explosive.id] ?? 0;
      return carried > 0 ? [[explosive.id, carried]] : [];
    }),
  );
}

/** The Agent as they would be with `gdr` in place of what they wear of that kind, without a change of them or Storage. */
export function wearing(agent: AgentState, gdr: WeaponGdr | ArmorGdr): AgentState {
  const copy = { ...agent };
  wear(copy, gdr);
  return copy;
}

/**
 * EQUIP, Equipping Agents: has the Agent wear a Weapon or an Armor in place of what they wear of that kind, or carry
 * `count` of an Explosive in place of what they carry of it, and moves the Items between them and Storage.
 */
export function equip(
  world: CurrentWorldState,
  agent: AgentState,
  gdr: EquipmentGdr,
  count: number,
  gdrs: GdrCatalog,
): void {
  if (gdr.type === 'Explosive') {
    addToStorage(world, gdr.id, countOn(agent, gdr.id) - count);
    carry(agent, gdr.id, count, gdrs);
    return;
  }
  const worn = equipmentGdr(gdrs, gdr.type === 'Weapon' ? agent.weapon : agent.armor);
  if (worn !== undefined && isItem(worn)) {
    addToStorage(world, worn.id, 1);
  }
  if (isItem(gdr)) {
    addToStorage(world, gdr.id, -1);
  }
  wear(agent, gdr);
}

/** The Fallback Weapon and the Fallback Armor. */
export function fallbacks(gdrs: GdrCatalog): { weapon: WeaponGdr; armor: ArmorGdr } {
  const weapon = gdrs.weapons.get(gdrs.combatParameters.fallbackWeapon);
  const armor = gdrs.armors.get(gdrs.equipment.fallbackArmor);
  if (weapon === undefined || armor === undefined) {
    throw new Error('The Fallback Weapon and Fallback Armor are validated GDRs');
  }
  return { weapon, armor };
}

/**
 * EQUIP, Equipment of new and departing Agents: a Dismissed Agent's Items go into Storage; it keeps their references.
 */
export function returnItemsOf(world: CurrentWorldState, agent: AgentState, gdrs: GdrCatalog): void {
  for (const [id, count] of itemsOn(agent, gdrs)) {
    addToStorage(world, id, count);
  }
}

/** One entry of `buyItems` or `sellItems`: an Item or an AmmoType and a count, for an AmmoType its rounds. */
export interface ItemEntry {
  readonly id: string;
  readonly count: number;
}

/** Whether an identifier names an Item or an AmmoType, i.e. something with a `price`. */
export const isTraded = (gdrs: GdrCatalog, id: string): boolean =>
  gdrs.ammoTypes.has(id) || (equipmentGdr(gdrs, id)?.price ?? null) !== null;

/** What an entry costs before any rounding: the `price` of an AmmoType is that of `ammo_pack_rounds` rounds. */
export function worthOf({ id, count }: ItemEntry, gdrs: GdrCatalog): Rational {
  const ammoType = gdrs.ammoTypes.get(id);
  return ammoType === undefined
    ? q((equipmentGdr(gdrs, id)?.price ?? 0) * count)
    : ratio(ammoType.price * count, gdrs.equipment.ammoPackRounds);
}

/** EQUIP, Buying Items: the cost, the sum of what each entry costs, each rounded up. */
export function buyCost(entries: readonly ItemEntry[], gdrs: GdrCatalog): number {
  return entries.reduce((sum, entry) => sum + roundUp(worthOf(entry, gdrs)), 0);
}

/** EQUIP, Selling Items: the Sale value, `sale_price_fraction` of what all entries cost together, rounded down once. */
export function saleValue(entries: readonly ItemEntry[], gdrs: GdrCatalog): number {
  const worth = entries.reduce((sum, entry) => sum.add(worthOf(entry, gdrs)), Rational.ZERO);
  return roundDown(gdrs.equipment.salePriceFraction.mul(worth));
}

/** EQUIP, Buying Items: the entries go into Storage; the caller has checked and charged the cost. */
export function storeBought(world: CurrentWorldState, entries: readonly ItemEntry[]): void {
  for (const entry of entries) {
    addToStorage(world, entry.id, entry.count);
  }
}

/**
 * EQUIP, Selling Items, step 2: the Serving Agents from whom an Item beyond Storage is taken, with how many of it each
 * gives, in the order the rule takes them, from the lowest Average level and, among equal, the higher Instance ID
 * number: each gives all they have before the next gives any.
 */
function agentsToStrip(
  world: CurrentWorldState,
  item: string,
  count: number,
  gdrs: GdrCatalog,
): readonly { readonly agent: Agent; readonly count: number }[] {
  const number = (id: string): number => Number(id.slice(id.lastIndexOf('-') + 1));
  const level = (agent: Agent): number => averageLevelOf(agent.state, gdrs);
  let left = count;
  return Object.values(world.agents)
    .filter((agent) => isServing(agent.state) && countOn(agent.state, item) > 0)
    .sort((x, y) => level(x) - level(y) || number(y.id) - number(x.id))
    .flatMap((agent) => {
      const gives = Math.min(left, countOn(agent.state, item));
      left -= gives;
      return gives > 0 ? [{ agent, count: gives }] : [];
    });
}

/** EQUIP, Selling Items, steps 1 and 2: takes the entries out of Storage and then off Agents, who get the fallbacks. */
export function takeSold(world: CurrentWorldState, entries: readonly ItemEntry[], gdrs: GdrCatalog): void {
  const { weapon, armor } = fallbacks(gdrs);
  for (const { id, count } of entries) {
    const fromStorage = Math.min(count, storageCount(world, id));
    addToStorage(world, id, -fromStorage);
    if (count > fromStorage) {
      for (const { agent, count: gives } of agentsToStrip(world, id, count - fromStorage, gdrs)) {
        if (agent.state.weapon === id) {
          wear(agent.state, weapon);
        } else if (agent.state.armor === id) {
          wear(agent.state, armor);
        } else {
          carry(agent.state, id, countOn(agent.state, id) - gives, gdrs);
        }
      }
    }
  }
}

/** One Agent of the Team sent of a resolved Mission, with what they had and what the Tactical combat left them. */
interface SentAgent {
  readonly agent: AgentState;
  readonly killed: boolean;
  readonly start: CarriedInFight;
  readonly final: CarriedInFight;
}

/** One Enemy of a resolved Mission, with what they leave behind. */
interface LeftByEnemy {
  readonly enemy: string;
  readonly weapon: string;
  readonly explosives: Readonly<Record<string, number>>;
}

/**
 * EQUIP, Spoils of war: what an Enemy of a Won Mission brings, each with how many: their Weapon with some rounds, and the
 * Explosives that they have left, as far as the Agency can use them.
 */
export function spoilsOf(
  { weapon: id, explosives }: Pick<LeftByEnemy, 'weapon' | 'explosives'>,
  roundsOfWeapon: () => number,
  gdrs: GdrCatalog,
): readonly (readonly [id: string, count: number])[] {
  const weapon = gdrs.weapons.get(id);
  const spoils: [string, number][] = [];
  if (weapon !== undefined && isItem(weapon)) {
    spoils.push([weapon.id, 1]);
    const rounds = roundsOfWeapon();
    if (weapon.ammoType !== null) {
      spoils.push([weapon.ammoType, rounds]);
    }
  }
  for (const [explosiveId, count] of Object.entries(explosives)) {
    const explosive = equipmentGdr(gdrs, explosiveId);
    if (explosive !== undefined && isItem(explosive)) {
      spoils.push([explosiveId, count]);
    }
  }
  return spoils;
}

/** Counts by identifier that a record is made of. */
const add = (into: Record<string, number>, id: string, count: number): void => {
  if (count > 0) {
    into[id] = (into[id] ?? 0) + count;
  }
};

/**
 * EQUIP, Mission equipment: settles the equipment of a resolved Mission's Team sent, in the order of that section: what
 * its Tactical combat used up, the Items that its Combat outcome loses or returns, the Spoils of war of a win, and what
 * the survivors take again from Storage.
 */
export function settleMissionEquipment(input: {
  readonly world: CurrentWorldState;
  readonly gdrs: GdrCatalog;
  readonly outcome: 'Won' | 'Retreated' | 'Wiped';
  /** In the order of the numbers of their Instance IDs. */
  readonly team: readonly SentAgent[];
  readonly enemies: readonly LeftByEnemy[];
  readonly random: Random;
}): MissionEquipmentRecord {
  const { world, gdrs, outcome, random } = input;
  const used: Record<string, number> = {};
  const lost: Record<string, number> = {};
  const returned: Record<string, number> = {};
  const spoils: Record<string, number> = {};

  // EQUIP, Rounds and Explosives used up: Storage loses the rounds that were shot, whatever the Combat outcome, and
  // each Agent the Explosives that they used.
  const usedBy = input.team.map(({ agent, start, final }): [string, number][] => {
    const { ammoType } = must(gdrs.weapons.get(agent.weapon), `Weapon ${agent.weapon}`);
    if (ammoType !== null && start.rounds !== null && final.rounds !== null) {
      addToStorage(world, ammoType, final.rounds - start.rounds);
      add(used, ammoType, start.rounds - final.rounds);
    }
    return Object.entries(agent.explosives).flatMap(([id, had]) => {
      const left = final.explosives[id] ?? 0;
      add(used, id, had - left);
      carry(agent, id, left, gdrs);
      return had > left ? [[id, had - left]] : [];
    });
  });

  // EQUIP, Mission equipment losses.
  for (const { agent, killed } of input.team) {
    if (killed) {
      for (const [id, count] of itemsOn(agent, gdrs)) {
        if (outcome === 'Won') {
          addToStorage(world, id, count);
          add(returned, id, count);
        } else {
          add(lost, id, count);
        }
      }
    } else if (outcome === 'Wiped') {
      const { weapon, armor } = fallbacks(gdrs);
      for (const [id, count] of itemsOn(agent, gdrs)) {
        add(lost, id, count);
      }
      wear(agent, weapon);
      wear(agent, armor);
      agent.explosives = {};
    }
  }

  // EQUIP, Spoils of war.
  if (outcome === 'Won') {
    for (const left of input.enemies) {
      // The spoils ammo outcome: uniform from 0 to spoils_ammo_max.
      const rounds = (): number =>
        random.uniform(`equipment.spoilsAmmo.${left.enemy}`, 0, gdrs.equipment.spoilsAmmoMax);
      for (const [id, count] of spoilsOf(left, rounds, gdrs)) {
        addToStorage(world, id, count);
        add(spoils, id, count);
      }
    }
  }

  // EQUIP, Restocking: every survivor of a team that is not Wiped takes again from Storage what they used.
  if (outcome !== 'Wiped') {
    input.team.forEach(({ agent, killed }, place) => {
      for (const [id, count] of killed ? [] : must(usedBy[place], 'What an Agent used')) {
        const again = Math.min(count, storageCount(world, id));
        addToStorage(world, id, -again);
        carry(agent, id, countOn(agent, id) + again, gdrs);
      }
    });
  }
  return { used, lost, returned, spoils };
}
