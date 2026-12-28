/**
 * AVIEW, Equip grid, and MVIEW, Deploy grid: what the Equip grid shows and does, apart from drawing it. Each Agent is
 * an Equip badge, the Item racks list what can be put on, and a drop of an Item rack makes one `equipAgents` Player
 * action for as many Agents as the count lasts. Pure functions, so that they are tested without a browser.
 */
import type {
  AgentView,
  Attribute,
  CurrentLiveWorldStateView,
  EquipmentView,
  ExplosiveEffectsView,
  GameDataView,
} from '../engine/index.ts';
import {
  AWAY_GROUPS,
  GROUP_NAMES,
  IN_BASE_GROUPS,
  byInstanceId,
  clusterOf,
  groupCap,
  groupOf,
  orderBadges,
  targetKey,
  type GroupId,
  type HeldSort,
} from './agent-grid.ts';
import type { OrderAssignment } from './agent-selection.ts';
import {
  badgeValueLabel,
  badgeValueName,
  badgeValueOf,
  lowestIsBest,
  type BadgeValue,
  type Valued,
} from './badge-value.ts';
import { explosivesCarried } from './explosives.ts';
import { groupDigits } from './format.ts';

/**
 * AVIEW, Equip grid: what the sort control of a group orders its Equip badges by, each highest first; `value` is the
 * value that Shade by names.
 */
export type EquipOrder = 'value' | 'equipment' | 'weapon' | 'armor';
export const EQUIP_ORDERS: readonly EquipOrder[] = ['value', 'equipment', 'weapon', 'armor'];

export function equipOrderLabel(order: EquipOrder, shade: BadgeValue): string {
  switch (order) {
    case 'value':
      return badgeValueLabel(shade);
    case 'equipment':
      return 'Equip.';
    case 'weapon':
      return 'Weapon';
    case 'armor':
      return 'Armor';
  }
}

export function equipOrderTooltip(order: EquipOrder, shade: BadgeValue): string {
  const by = {
    value: badgeValueName(shade),
    equipment: 'Equipment Combat rating',
    weapon: 'the damage of the Weapon',
    armor: 'the points of the Armor',
  }[order];
  return `Order by ${by}, highest first; press again to reverse`;
}

type Orderable = Valued & Pick<AgentView, 'id' | 'equipmentCombatRating' | 'weaponDamage' | 'armorPoints'>;

/** AVIEW, Equip grid: an Agent's value of an order. */
export function equipOrderValue(agent: Orderable, order: EquipOrder, shade: BadgeValue): number {
  switch (order) {
    case 'value':
      return badgeValueOf(agent, shade);
    case 'equipment':
      return agent.equipmentCombatRating ?? 0;
    case 'weapon':
      return agent.weaponDamage;
    case 'armor':
      return agent.armorPoints;
  }
}

/**
 * MVIEW, Deploy grid: the share of its left edge an Equip badge's bar fills: the Agent's value of the order as a share
 * of the highest value among the Agents shown, from 0 to 1, and 0 when no value is above 0.
 */
export function orderShare(value: number, highest: number): number {
  return highest <= 0 ? 0 : Math.max(0, Math.min(1, value / highest));
}

/** AVIEW, Equip grid: the sort control of one group: its order, whether reversed, and the order it holds, if any. */
export type EquipSort = HeldSort<EquipOrder>;
export const DEFAULT_EQUIP_SORT: EquipSort = { key: 'value', reversed: false, held: null };

/** AVIEW, Equip grid: the Equip badges of a group by the order of its sort control. */
export function orderEquipBadges<T extends Orderable>(
  agents: readonly T[],
  sort: EquipSort,
  shade: BadgeValue,
): T[] {
  return orderBadges(agents, sort, (agent) => equipOrderValue(agent, sort.key, shade), false);
}

/** MVIEW, Deploy grid, Order by: the one order of both groups. */
export type DeploySort = HeldSort<BadgeValue>;
export const DEFAULT_DEPLOY_SORT: DeploySort = { key: 'combatRating', reversed: false, held: null };

/** MVIEW, Deploy grid, Order by: the Equip badges by the chosen value, the best first. */
export function orderDeployBadges<T extends Orderable>(agents: readonly T[], sort: DeploySort): T[] {
  return orderBadges(agents, sort, (agent) => badgeValueOf(agent, sort.key), lowestIsBest(sort.key));
}

/** One group of Equip badges: an Assignment group of the Agent grid, or, MVIEW, Deploy grid, Team or Deployable. */
export interface EquipGroup<T> {
  readonly key: string;
  readonly name: string;
  /** Its count, against its cap where it has one, e.g. "3 / 8". */
  readonly count: string;
  /**
   * The Equip badges, by cluster where the group has clusters, i.e. one per Investigation or Mission; the Equip grid
   * orders each by the group's sort control.
   */
  readonly clusters: readonly (readonly T[])[];
  /** The drop target of each cluster, e.g. "investigation:investigation-2", or null where none is. */
  readonly clusterDrops: readonly (string | null)[];
  readonly clustered: boolean;
  /** MVIEW, Deploy grid: the Free slots after the Equip badges of Team. */
  readonly slots: number;
  /**
   * The drop target of the group, or null where none is: AVIEW, Equip grid, an Assignment's key as the Agent grid's,
   * e.g. "assign:Training"; MVIEW, Deploy grid, the group's own key.
   */
  readonly drop: string | null;
}

export interface EquipColumn<T> {
  readonly name: string | null;
  readonly groups: readonly EquipGroup<T>[];
}

type Grouped = Orderable & Pick<AgentView, 'assignment'>;

/** AVIEW, Equip grid: the Assignment of each Assignment group onto which dragged Equip badges move their Agents. */
const GROUP_ASSIGNMENTS: Readonly<Partial<Record<GroupId, OrderAssignment>>> = {
  standby: 'Standby',
  training: 'Training',
  contracting: 'Contracting',
};

/**
 * AVIEW, Equip grid: the Equip badges of the Agents shown in the Assignment groups of the Agent grid, In base and Away,
 * Investigating and Deployed by cluster in Instance ID order, with the drop targets of the Agent grid but no Free slots
 * or New target, because the Agent grid starts Investigations and deploys teams. Contracting is shown only while the
 * Contracting cap is at least 1.
 */
export function assignmentColumns<T extends Grouped>(
  agents: readonly T[],
  state: Pick<CurrentLiveWorldStateView, 'agency' | 'investigations' | 'missions' | 'agents'>,
): EquipColumn<T>[] {
  const group = (id: GroupId): EquipGroup<T> => {
    const members = agents.filter((agent) => groupOf(agent) === id);
    const cap = groupCap(id, state.agency);
    const all = state.agents.filter((agent) => groupOf(agent) === id).length;
    const clustered = id === 'investigating' || id === 'deployed';
    const clusterIds = (
      id === 'investigating'
        ? state.investigations.map((investigation) => investigation.id)
        : state.missions.map((mission) => mission.id)
    )
      .sort(byInstanceId)
      .filter((cluster) => members.some((agent) => clusterOf(agent) === cluster));
    const assignment = GROUP_ASSIGNMENTS[id];
    return {
      key: id,
      name: GROUP_NAMES[id],
      count: cap === null ? groupDigits(all) : `${groupDigits(cap.taken)} / ${groupDigits(cap.cap)}`,
      clusters: clustered
        ? clusterIds.map((cluster) => members.filter((agent) => clusterOf(agent) === cluster))
        : [members],
      clusterDrops: clustered
        ? clusterIds.map((investigation) =>
            id === 'investigating' ? targetKey({ kind: 'investigation', investigation }) : null,
          )
        : [null],
      clustered,
      slots: 0,
      drop: assignment === undefined ? null : targetKey({ kind: 'assign', assignment }),
    };
  };
  const shown = (column: readonly GroupId[]) =>
    column.filter((id) => id !== 'contracting' || state.agency.contractingCap >= 1).map(group);
  return [
    { name: 'In base', groups: shown(IN_BASE_GROUPS) },
    { name: 'Away', groups: shown(AWAY_GROUPS) },
  ];
}

/** MVIEW, Deploy grid: the keys of its two groups. */
export const TEAM = 'team';
export const DEPLOYABLE = 'deployable';

/**
 * MVIEW, Deploy grid: Team, the checked Agents, then one Free slot per place left under the Transport cap; and
 * Deployable, every other Deployable Agent shown; each a drop target that checks or unchecks the Agents dropped on it.
 */
export function deployColumns<T extends Orderable>(
  team: readonly T[],
  others: readonly T[],
  placesLeft: number,
): EquipColumn<T>[] {
  return [
    {
      name: null,
      groups: [
        {
          key: TEAM,
          name: 'Team',
          count: groupDigits(team.length),
          clusters: [team],
          clusterDrops: [null],
          clustered: false,
          slots: Math.max(0, placesLeft),
          drop: TEAM,
        },
        {
          key: DEPLOYABLE,
          name: 'Deployable',
          count: groupDigits(others.length),
          clusters: [others],
          clusterDrops: [null],
          clustered: false,
          slots: 0,
          drop: DEPLOYABLE,
        },
      ],
    },
  ];
}

/**
 * MVIEW, Deploy grid: the checked Agents after Equip badges were dropped on a group: on Team they are checked after
 * those already checked, and on Deployable unchecked.
 */
export function moveToGroup(picked: readonly string[], ids: readonly string[], group: string): string[] {
  return group === TEAM
    ? [...picked, ...ids.filter((id) => !picked.includes(id))]
    : picked.filter((id) => !ids.includes(id));
}

/** What every Agent wears one of. */
type WornKind = 'weapon' | 'armor';
/** AVIEW, Equip grid: what an Item rack gives: a Weapon or an Armor in place of the one worn, or one more Explosive. */
export type ItemKind = WornKind | 'explosive';

/** AVIEW, Equip grid: the Item rack that takes all Explosives off an Agent, by an identifier that no Item can have. */
export const NO_EXPLOSIVES = 'no-explosives';

/**
 * AVIEW, Equip grid, Tint: the Attribute that an Item calls for, which colours the Equip badges while it is dragged:
 * Shooting accuracy for a Weapon that shoots, Melee skill for a knife, Strength for an Armor, and Throwing accuracy for
 * an Explosive.
 */
export function calledFor(kind: ItemKind, glyph: WeaponGlyph): Attribute {
  switch (kind) {
    case 'weapon':
      return glyph.shape === 'knife' ? 'meleeSkill' : 'shootingAccuracy';
    case 'armor':
      return 'strength';
    case 'explosive':
      return 'throwingAccuracy';
  }
}

/** AVIEW, Equip grid, Load bar: how far the weight an Agent carries fills it, in percent of their Carrying capacity. */
export function loadPercent(agent: Pick<AgentView, 'loadHundredths' | 'carryingCapacityHundredths'>): number {
  return agent.carryingCapacityHundredths <= 0
    ? 100
    : Math.min(100, (100 * agent.loadHundredths) / agent.carryingCapacityHundredths);
}

/** AVIEW, Equip grid, Armor shield: the `base_armor` that fills the shield. */
export const FULL_SHIELD_ARMOR = 50;

/** AVIEW, Equip grid, Armor shield: the share of the shield its Armor's `base_armor` fills, from the bottom. */
export function shieldFill(baseArmor: number): number {
  return Math.max(0, Math.min(1, baseArmor / FULL_SHIELD_ARMOR));
}

/** AVIEW, Equip grid, Weapon glyph: the silhouettes of the Weapons' kinds. */
export type WeaponShape = 'knife' | 'pistol' | 'rifle' | 'machineGun' | 'submachineGun' | 'shotgun';
export interface WeaponGlyph {
  readonly shape: WeaponShape;
  readonly laser: boolean;
  readonly augmented: boolean;
}

/**
 * AVIEW, Equip grid, Weapon glyph: a Weapon's kind as its `shot` draws it in the Quick combat replay: a blade is a
 * knife, the pistol shots a pistol, the rifle shots a rifle, and the machine gun, the submachine gun, and the shotgun
 * each have a silhouette of their own; the energy shots are lasers, and the sighted and focused shots augmented.
 */
export function weaponGlyph(shot: GameDataView['weapons'][number]['shot']): WeaponGlyph {
  switch (shot) {
    case 'blade':
      return { shape: 'knife', laser: false, augmented: false };
    case 'light_pistol':
    case 'heavy_pistol':
      return { shape: 'pistol', laser: false, augmented: false };
    case 'rifle':
      return { shape: 'rifle', laser: false, augmented: false };
    case 'shotgun':
      return { shape: 'shotgun', laser: false, augmented: false };
    case 'sighted_rifle':
      return { shape: 'rifle', laser: false, augmented: true };
    case 'machine_gun':
      return { shape: 'machineGun', laser: false, augmented: false };
    case 'submachine_gun':
      return { shape: 'submachineGun', laser: false, augmented: false };
    case 'laser_pistol':
      return { shape: 'pistol', laser: true, augmented: false };
    case 'laser_rifle':
      return { shape: 'rifle', laser: true, augmented: false };
    case 'focused_laser_rifle':
      return { shape: 'rifle', laser: true, augmented: true };
  }
}

/** One change of what an Agent has on them, an entry of an `equipAgents` Player action. */
export interface EquipChange {
  readonly agent: string;
  readonly equipment: string;
  /** Of an Explosive, how many of it the Agent carries afterwards; a Weapon or an Armor has none. */
  readonly count?: number;
}

/** What an Agent has on them. */
type Outfit = Pick<AgentView, 'weapon' | 'armor' | 'explosives'>;

/** What one Agent has on them, and where they are, as the Equip grid reads it. */
export type Wearer = Outfit & Pick<AgentView, 'id' | 'inBase'>;

/** What a plan of changes starts from: Storage, every Serving Agent, and what is never short. */
export interface Armory {
  /** The count in Storage of each Item. */
  readonly store: ReadonlyMap<string, number>;
  /** The kind of each Item, of the fallbacks, and of `NO_EXPLOSIVES`. */
  readonly kinds: ReadonlyMap<string, ItemKind>;
  /**
   * How good each Weapon and each Armor is, the fallbacks among them: the `rating_factor` of a Weapon, in hundredths,
   * and the `base_armor` of an Armor.
   */
  readonly worth: ReadonlyMap<string, number>;
  /** The weight of each Item and of the fallbacks, in hundredths of a kilogram. */
  readonly weights: ReadonlyMap<string, number>;
  /** The `price` of each Item. */
  readonly prices: ReadonlyMap<string, number>;
  readonly fallbackWeapon: string;
  readonly fallbackArmor: string;
  /** EQUIP, EquipmentParameters: how many Explosives an Agent carries at most. */
  readonly explosivesPerAgent: number;
  readonly agents: readonly Wearer[];
}

/** The Armory of the Agency's Storage and Serving Agents. */
export function armoryOf(equipment: EquipmentView, agents: readonly Wearer[]): Armory {
  const store = new Map<string, number>();
  const prices = new Map<string, number>();
  const kinds = new Map<string, ItemKind>([
    [equipment.fallbackWeapon, 'weapon'],
    [equipment.fallbackArmor, 'armor'],
    [NO_EXPLOSIVES, 'explosive'],
  ]);
  const worth = new Map<string, number>([
    [equipment.fallbackWeapon, equipment.fallbackWeaponRatingFactorHundredths],
    [equipment.fallbackArmor, equipment.fallbackArmorValue],
  ]);
  const weights = new Map<string, number>([
    [equipment.fallbackWeapon, equipment.fallbackWeaponWeightHundredths],
    [equipment.fallbackArmor, equipment.fallbackArmorWeightHundredths],
  ]);
  for (const item of equipment.items) {
    if (item.kind !== 'ammo') {
      store.set(item.id, item.available);
      kinds.set(item.id, item.kind);
      worth.set(item.id, (item.kind === 'armor' ? item.stat : item.ratingFactorHundredths) ?? 0);
      weights.set(item.id, item.weightHundredths);
      prices.set(item.id, item.price);
    }
  }
  return {
    store,
    kinds,
    worth,
    weights,
    prices,
    fallbackWeapon: equipment.fallbackWeapon,
    fallbackArmor: equipment.fallbackArmor,
    explosivesPerAgent: equipment.explosivesPerAgent,
    agents,
  };
}

/** What a plan does: its changes in order, and what becomes of the Agents that it was made for. */
export interface EquipPlan {
  readonly changes: readonly EquipChange[];
  /** The Agents that get the Item. */
  readonly equipped: readonly string[];
  /** The Agents for whom none is left. */
  readonly without: readonly string[];
  /** The Agents that already carry as many Explosives as an Agent carries at most. */
  readonly full: readonly string[];
}

/** What becomes of an Agent that is to get an Item: they get it, had it already, can carry no more, or none is left. */
type Outcome = 'got' | 'had' | 'full' | 'short';

/**
 * Changes of what Agents have on them, followed as `equipAgents` takes its entries, each on what the entries before it
 * left, so that every change it plans is accepted.
 */
class Fitting {
  private readonly store: Map<string, number>;
  private readonly worn: Map<string, { weapon: string; armor: string }>;
  private readonly explosives: Map<string, Record<string, number>>;
  private readonly armory: Armory;
  private readonly wornChanges: EquipChange[] = [];

  constructor(armory: Armory) {
    this.armory = armory;
    this.store = new Map(armory.store);
    this.worn = new Map(
      armory.agents.map((agent) => [agent.id, { weapon: agent.weapon, armor: agent.armor }]),
    );
    this.explosives = new Map(armory.agents.map((agent) => [agent.id, { ...agent.explosives }]));
  }

  /**
   * The entries of one `equipAgents`: the Weapons and Armors in the order they were put on, then one for each Agent and
   * Explosive of which they carry another number than before, those that put some back first, so that Storage holds
   * what the others take.
   */
  get changes(): readonly EquipChange[] {
    const carried = this.armory.agents.flatMap((agent) => {
      const kinds = new Set([
        ...Object.keys(agent.explosives),
        ...Object.keys(this.explosives.get(agent.id) ?? {}),
      ]);
      return [...kinds].map((equipment) => {
        const count = this.carries(agent.id, equipment);
        return {
          more: count - (agent.explosives[equipment] ?? 0),
          change: { agent: agent.id, equipment, count },
        };
      });
    });
    return [
      ...this.wornChanges,
      ...carried.filter(({ more }) => more < 0).map(({ change }) => change),
      ...carried.filter(({ more }) => more > 0).map(({ change }) => change),
    ];
  }

  wears(agent: string, kind: WornKind): string | null {
    return this.worn.get(agent)?.[kind] ?? null;
  }

  carries(agent: string, explosive: string): number {
    return this.explosives.get(agent)?.[explosive] ?? 0;
  }

  private fallback(kind: WornKind): string {
    return kind === 'weapon' ? this.armory.fallbackWeapon : this.armory.fallbackArmor;
  }

  private inStore(item: string): number {
    return this.store.get(item) ?? 0;
  }

  /** One entry: the Agent puts the Item on, what they took off going into Storage unless it is a fallback. */
  private wear(agent: string, item: string, kind: WornKind) {
    const old = this.wears(agent, kind);
    const fallback = this.fallback(kind);
    if (old !== null && old !== fallback) {
      this.store.set(old, this.inStore(old) + 1);
    }
    if (item !== fallback) {
      this.store.set(item, this.inStore(item) - 1);
    }
    const worn = this.worn.get(agent);
    if (worn !== undefined) {
      worn[kind] = item;
    }
    this.wornChanges.push({ agent, equipment: item });
  }

  /** The Agent carries so many of an Explosive, the rest going into Storage or coming out of it. */
  private carry(agent: string, explosive: string, count: number) {
    this.store.set(explosive, this.inStore(explosive) + this.carries(agent, explosive) - count);
    const carried = this.explosives.get(agent);
    if (carried !== undefined) {
      carried[explosive] = count;
    }
  }

  /**
   * Gives the Agent the Item from Storage, or else, MVIEW, Deploy grid, off the first donor that has it on them. A
   * Weapon or an Armor takes the place of the one worn, and an Explosive joins those carried.
   */
  put(agent: string, item: string, donors: readonly string[]): Outcome {
    const kind = this.armory.kinds.get(item);
    if (kind === undefined || !this.worn.has(agent)) {
      return 'had';
    }
    return kind === 'explosive'
      ? this.putExplosive(agent, item, donors)
      : this.putWorn(agent, item, kind, donors);
  }

  /** A donor wears what the Agent took off, or the fallback when that was one. */
  private putWorn(agent: string, item: string, kind: WornKind, donors: readonly string[]): Outcome {
    const old = this.wears(agent, kind);
    if (old === item) {
      return 'had';
    }
    const fallback = this.fallback(kind);
    if (item === fallback || this.inStore(item) > 0) {
      this.wear(agent, item, kind);
      return 'got';
    }
    const donor = donors.find((id) => id !== agent && this.wears(id, kind) === item);
    if (donor === undefined) {
      return 'short';
    }
    this.wear(donor, fallback, kind);
    this.wear(agent, item, kind);
    if (old !== null && old !== fallback) {
      this.wear(donor, old, kind);
    }
    return 'got';
  }

  private putExplosive(agent: string, item: string, donors: readonly string[]): Outcome {
    const carried = Object.entries(this.explosives.get(agent) ?? {}).filter(([, count]) => count > 0);
    if (item === NO_EXPLOSIVES) {
      for (const [explosive] of carried) {
        this.carry(agent, explosive, 0);
      }
      return carried.length === 0 ? 'had' : 'got';
    }
    if (carried.reduce((sum, [, count]) => sum + count, 0) >= this.armory.explosivesPerAgent) {
      return 'full';
    }
    if (this.inStore(item) < 1) {
      const donor = donors.find((id) => id !== agent && this.carries(id, item) > 0);
      if (donor === undefined) {
        return 'short';
      }
      this.carry(donor, item, this.carries(donor, item) - 1);
    }
    this.carry(agent, item, this.carries(agent, item) + 1);
    return 'got';
  }
}

/**
 * AVIEW, Equip grid: the `equipAgents` changes that give the Item to each of the Agents, in their order, as far as the
 * count lasts, skipping those that already wear it or can carry no more Explosives. MVIEW, Deploy grid: `donorsFor`
 * names, for a team member, the Agents whose Items it may take, in the order they give them up; for any other Agent,
 * none, so only Storage counts.
 */
export function planEquip(
  armory: Armory,
  agents: readonly string[],
  item: string,
  donorsFor: (agent: string) => readonly string[] = () => [],
): EquipPlan {
  const fitting = new Fitting(armory);
  const outcomes = agents.map((agent) => ({
    agent,
    // An Agent being equipped gives nothing up to another in the same drop.
    outcome: fitting.put(
      agent,
      item,
      donorsFor(agent).filter((id) => !agents.includes(id)),
    ),
  }));
  const those = (which: Outcome) =>
    outcomes.filter(({ outcome }) => outcome === which).map(({ agent }) => agent);
  return { changes: fitting.changes, equipped: those('got'), without: those('short'), full: those('full') };
}

/**
 * AVIEW, Explosives picker: the changes after which the Agent carries so many of each Explosive in place of all that
 * they carry, as far as the count lasts, and whether some of them were not to be had. MVIEW, Deploy table: what Storage
 * lacks comes off the `donors`, in their order.
 */
export function planExplosives(
  armory: Armory,
  agent: string,
  wanted: Readonly<Record<string, number>>,
  donors: readonly string[],
): { readonly changes: readonly EquipChange[]; readonly short: boolean } {
  const fitting = new Fitting(armory);
  fitting.put(agent, NO_EXPLOSIVES, []);
  const outcomes = Object.entries(wanted).flatMap(([explosive, count]) =>
    Array.from({ length: count }, () => fitting.put(agent, explosive, donors)),
  );
  return { changes: fitting.changes, short: outcomes.some((outcome) => outcome !== 'got') };
}

/**
 * MVIEW, Deploy grid: the Agents whose Items a team member may take, i.e. every Serving Agent outside the team, those
 * the Deploy grid does not show before the Deployable ones, each In base before Away and then by Instance ID.
 */
export function donorOrder(
  agents: readonly Wearer[],
  team: readonly string[],
  shown: readonly string[],
): string[] {
  return agents
    .filter((agent) => !team.includes(agent.id))
    .sort(
      (a, b) =>
        Number(shown.includes(a.id)) - Number(shown.includes(b.id)) ||
        Number(b.inBase) - Number(a.inBase) ||
        byInstanceId(a.id, b.id),
    )
    .map((agent) => agent.id);
}

/** MVIEW, Deploy grid: the team members first, in their order, then the other Agents, because the team comes first. */
export function teamFirst(agents: readonly string[], team: readonly string[]): string[] {
  return [...agents.filter((id) => team.includes(id)), ...agents.filter((id) => !team.includes(id))];
}

/** What Best kit reads of each Agent it equips. */
export type Fitted = Pick<AgentView, 'id' | 'averageLevel' | 'loadHundredths' | 'carryingCapacityHundredths'>;

/**
 * AVIEW, Equip table, Best kit: each of the Agents, from the highest Average level down and then by Instance ID, puts
 * on the Weapon of the highest `rating_factor`, i.e. the one that raises a Combat rating most, and then the Armor of
 * the highest `base_armor` that Storage holds or one of the `donors` wears, each only when it beats what they wear.
 * Then they take one more Explosive each in turn, until none is left or they carry as many as they may: one of the
 * kinds they have fewest of, the dearest of those first. Nothing brings a Load above the Carrying capacity. One plan
 * for one `equipAgents`.
 */
export function planBestKit(armory: Armory, agents: readonly Fitted[], donors: readonly string[]): EquipPlan {
  const fitting = new Fitting(armory);
  const equipped = new Set<string>();
  const members = [...agents].sort((a, b) => b.averageLevel - a.averageLevel || byInstanceId(a.id, b.id));
  const outside = donors.filter((id) => !members.some((member) => member.id === id));
  const worth = (item: string | null) => (item === null ? 0 : (armory.worth.get(item) ?? 0));
  const weight = (item: string | null) => (item === null ? 0 : (armory.weights.get(item) ?? 0));
  const itemsOf = (wanted: ItemKind) =>
    [...armory.kinds]
      .filter(([item, kind]) => kind === wanted && item !== NO_EXPLOSIVES)
      .map(([item]) => item);
  const loads = new Map(members.map((member) => [member.id, member.loadHundredths]));
  const loadOf = (member: Fitted) => loads.get(member.id) ?? 0;
  for (const member of members) {
    for (const kind of ['weapon', 'armor'] as const) {
      const worn = fitting.wears(member.id, kind);
      const without = loadOf(member) - weight(worn);
      const best = itemsOf(kind)
        .filter(
          (item) =>
            worth(item) > worth(worn) &&
            (without + weight(item) <= member.carryingCapacityHundredths || weight(item) <= weight(worn)),
        )
        .sort((a, b) => worth(b) - worth(a))
        .find((item) => fitting.put(member.id, item, outside) === 'got');
      if (best !== undefined) {
        loads.set(member.id, without + weight(best));
        equipped.add(member.id);
      }
    }
  }
  const price = (item: string) => armory.prices.get(item) ?? 0;
  /** One more Explosive for an Agent, or false when there is none for them. */
  const oneMore = (member: Fitted): boolean => {
    const explosive = itemsOf('explosive')
      .filter((item) => loadOf(member) + weight(item) <= member.carryingCapacityHundredths)
      .sort((a, b) => fitting.carries(member.id, a) - fitting.carries(member.id, b) || price(b) - price(a))
      .find((item) => fitting.put(member.id, item, outside) === 'got');
    if (explosive === undefined) {
      return false;
    }
    loads.set(member.id, loadOf(member) + weight(explosive));
    equipped.add(member.id);
    return true;
  };
  let taking = members;
  while (taking.length > 0) {
    taking = taking.filter(oneMore);
  }
  return { changes: fitting.changes, equipped: [...equipped], without: [], full: [] };
}

/** AVIEW, Equip grid: one Item rack. */
export interface ItemRack {
  readonly id: string;
  readonly kind: ItemKind;
  readonly name: string;
  readonly stat: number;
  readonly weightHundredths: number;
  /** What an Explosive does beside its damage; null for any other Item. */
  readonly effects: ExplosiveEffectsView | null;
  /** A Weapon's AmmoType; null for any other Item or a Weapon without one. */
  readonly ammoType: string | null;
  /** The count in Storage; null for what is never short, i.e. a fallback or `NO_EXPLOSIVES`. */
  readonly store: number | null;
  /** MVIEW, Deploy grid: how many of it the Agents outside the team have on them; null in the Equip grid. */
  readonly others: number | null;
  readonly fallback: boolean;
}

/** AVIEW, Equip grid: how many of what an Item rack gives an Agent has; whoever carries no Explosives has `NO_EXPLOSIVES`. */
export function countOn(agent: Outfit, { id, kind }: Pick<ItemRack, 'id' | 'kind'>): number {
  if (kind !== 'explosive') {
    return Number(agent[kind] === id);
  }
  return id === NO_EXPLOSIVES ? Number(explosivesCarried(agent) === 0) : (agent.explosives[id] ?? 0);
}

/** AVIEW, Load: what an Agent would carry, in hundredths of a kilogram, with what an Item rack gives. */
export function loadWith(
  agent: Outfit & Pick<AgentView, 'loadHundredths'>,
  rack: Pick<ItemRack, 'id' | 'kind' | 'weightHundredths'>,
  weights: ReadonlyMap<string, number>,
): number {
  const weight = (item: string) => weights.get(item) ?? 0;
  const off =
    rack.kind !== 'explosive'
      ? weight(agent[rack.kind])
      : rack.id === NO_EXPLOSIVES
        ? Object.entries(agent.explosives).reduce((sum, [id, count]) => sum + count * weight(id), 0)
        : 0;
  return agent.loadHundredths - off + rack.weightHundredths;
}

/** AVIEW, Equip grid: whether an Item rack has none to give, so that it is faded. */
export function rackEmpty(rack: ItemRack): boolean {
  return !rack.fallback && (rack.store ?? 0) + (rack.others ?? 0) === 0;
}

/** AVIEW, Equip grid: the Item racks by the kind of what they give. */
export interface ItemRacks {
  readonly weapons: readonly ItemRack[];
  readonly armors: readonly ItemRack[];
  readonly explosives: readonly ItemRack[];
}

/** AVIEW, Equip grid: the last Item rack of a kind, which is never short. */
function fallbackRack(kind: ItemKind, equipment: EquipmentView): ItemRack {
  const rack = { kind, effects: null, ammoType: null, store: null, others: null, fallback: true };
  switch (kind) {
    case 'weapon':
      return {
        ...rack,
        id: equipment.fallbackWeapon,
        name: equipment.fallbackWeaponName,
        stat: equipment.fallbackWeaponDamage,
        weightHundredths: equipment.fallbackWeaponWeightHundredths,
      };
    case 'armor':
      return {
        ...rack,
        id: equipment.fallbackArmor,
        name: equipment.fallbackArmorName,
        stat: equipment.fallbackArmorValue,
        weightHundredths: equipment.fallbackArmorWeightHundredths,
      };
    case 'explosive':
      return { ...rack, id: NO_EXPLOSIVES, name: 'No Explosives', stat: 0, weightHundredths: 0 };
  }
}

/**
 * AVIEW, Equip grid: the Item racks of each kind: every Weapon whose count in Storage is at least 1 or that an Agent
 * wears, from the highest `base_weapon_damage` down, then the Fallback Weapon; the Armors likewise; and the Explosives
 * in the order of the Game build, then the one that takes them off, none while there is no Explosive. MVIEW, Deploy
 * grid: with `team`, each counts what the Agents outside the team have on them too.
 */
export function itemRacks(
  equipment: EquipmentView,
  agents: readonly Wearer[],
  team: readonly string[] | null,
): ItemRacks {
  const outside = team === null ? null : agents.filter((agent) => !team.includes(agent.id));
  const racks = (kind: ItemKind): ItemRack[] => {
    const items = equipment.items
      .filter((item) => item.kind === kind)
      .map((item): ItemRack => ({
        id: item.id,
        kind,
        name: item.name,
        stat: item.stat ?? 0,
        weightHundredths: item.weightHundredths,
        effects: item.effects,
        ammoType: item.ammoType,
        store: item.available,
        others:
          outside === null
            ? null
            : outside.reduce((sum, agent) => sum + countOn(agent, { id: item.id, kind }), 0),
        fallback: false,
      }))
      .filter((rack) => rack.store !== 0 || agents.some((agent) => countOn(agent, rack) > 0));
    const ordered = kind === 'explosive' ? items : items.sort((a, b) => b.stat - a.stat);
    return kind === 'explosive' && items.length === 0 ? [] : [...ordered, fallbackRack(kind, equipment)];
  };
  return { weapons: racks('weapon'), armors: racks('armor'), explosives: racks('explosive') };
}

/** AVIEW, Equip grid: how many Agents can carry no more Explosives, e.g. "2 carry 4 already". */
export const fullText = (count: number, explosivesPerAgent: number): string =>
  `${groupDigits(count)} ${count === 1 ? 'carries' : 'carry'} ${groupDigits(explosivesPerAgent)} already`;

/** AVIEW, Equip grid: the line after a drop, e.g. "Rifle → 3 Agents · 2 without one". */
export function equipOutcomeText(
  name: string,
  { equipped, without, full }: EquipPlan,
  explosivesPerAgent: number,
): string {
  return [
    `${name} → ${groupDigits(equipped.length)} ${equipped.length === 1 ? 'Agent' : 'Agents'}`,
    ...(without.length === 0 ? [] : [`${groupDigits(without.length)} without one`]),
    ...(full.length === 0 ? [] : [fullText(full.length, explosivesPerAgent)]),
  ].join(' · ');
}

/** AVIEW, Equip grid: a change of CR with its sign, e.g. "+42", "−18", or "0". */
export function signedText(value: number): string {
  return value > 0 ? `+${groupDigits(value)}` : value < 0 ? `−${groupDigits(-value)}` : '0';
}
