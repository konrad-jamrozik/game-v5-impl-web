/**
 * AVIEW, Equip grid, and MVIEW, Deploy grid: what the Equip grid shows and does, apart from drawing it. Each Agent is an
 * Equip badge, the Item racks list what can be put on, and a drop of an Item rack makes one `equipAgents` Player action
 * for as many Agents as the count lasts. Pure functions, so that they are tested without a browser.
 */
import type {
  AgentView,
  Attribute,
  CurrentLiveWorldStateView,
  EquipmentView,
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

/**
 * AVIEW, Equip grid, Tint: the Attribute that an Item calls for, which colours the Equip badges while it is dragged:
 * Shooting accuracy for a Weapon that shoots, Melee skill for a knife, and Strength for an Armor.
 */
export function calledFor(kind: 'weapon' | 'armor', glyph: WeaponGlyph): Attribute {
  return kind === 'armor' ? 'strength' : glyph.shape === 'knife' ? 'meleeSkill' : 'shootingAccuracy';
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
 * AVIEW, Equip grid, Weapon glyph: a Weapon's kind as its `shot` draws it in the Combat replay: a blade is a knife, the
 * pistol shots a pistol, the rifle shots a rifle, and the machine gun shot a machine gun; the energy shots are lasers,
 * and the sighted and focused shots augmented. A `submachine_gun` and a `shotgun` each have a silhouette of their
 * own; no Item of a Campaign has either.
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

/** One Weapon or Armor change of an `equipAgents` Player action. */
export interface EquipChange {
  readonly agent: string;
  readonly equipment: string;
}

/** What one Agent wears, and where they are, as the Equip grid reads it. */
export type Wearer = Pick<AgentView, 'id' | 'weapon' | 'armor' | 'inBase'>;

/** What a plan of Weapon and Armor changes starts from: Storage, every Serving Agent, and the fallbacks. */
export interface Armory {
  /** The count in Storage of each Item. */
  readonly store: ReadonlyMap<string, number>;
  /** The kind of each Item and of the fallbacks. */
  readonly kinds: ReadonlyMap<string, 'weapon' | 'armor'>;
  /** The `base_weapon_damage` or `base_armor` of each Item and of the fallbacks. */
  readonly stats: ReadonlyMap<string, number>;
  /** The weight of each Item and of the fallbacks, in hundredths of a kilogram. */
  readonly weights: ReadonlyMap<string, number>;
  readonly fallbackWeapon: string;
  readonly fallbackArmor: string;
  readonly agents: readonly Wearer[];
}

/** The Armory of the Agency's Storage and Serving Agents. */
export function armoryOf(equipment: EquipmentView, agents: readonly Wearer[]): Armory {
  const store = new Map<string, number>();
  const kinds = new Map<string, 'weapon' | 'armor'>([
    [equipment.fallbackWeapon, 'weapon'],
    [equipment.fallbackArmor, 'armor'],
  ]);
  const stats = new Map<string, number>([
    [equipment.fallbackWeapon, equipment.fallbackWeaponDamage],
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
      stats.set(item.id, item.stat ?? 0);
      weights.set(item.id, item.weightHundredths);
    }
  }
  return {
    store,
    kinds,
    stats,
    weights,
    fallbackWeapon: equipment.fallbackWeapon,
    fallbackArmor: equipment.fallbackArmor,
    agents,
  };
}

/** What a plan does: its changes in order, the Agents that get the Item, and those that go without. */
export interface EquipPlan {
  readonly changes: readonly EquipChange[];
  readonly equipped: readonly string[];
  readonly without: readonly string[];
}

/**
 * Weapon and Armor changes followed as `equipAgents` takes its entries, each on what the entries before it left, so
 * that every change it plans is accepted.
 */
class Fitting {
  private readonly store: Map<string, number>;
  private readonly worn: Map<string, { weapon: string; armor: string }>;
  private readonly armory: Armory;
  readonly changes: EquipChange[] = [];

  constructor(armory: Armory) {
    this.armory = armory;
    this.store = new Map(armory.store);
    this.worn = new Map(
      armory.agents.map((agent) => [agent.id, { weapon: agent.weapon, armor: agent.armor }]),
    );
  }

  slotOf(item: string): 'weapon' | 'armor' | null {
    return this.armory.kinds.get(item) ?? null;
  }

  wears(agent: string, slot: 'weapon' | 'armor'): string | null {
    return this.worn.get(agent)?.[slot] ?? null;
  }

  private fallback(slot: 'weapon' | 'armor'): string {
    return slot === 'weapon' ? this.armory.fallbackWeapon : this.armory.fallbackArmor;
  }

  inStore(item: string): number {
    return this.store.get(item) ?? 0;
  }

  /** One entry: the Agent puts the Item on, what it took off going into Storage unless it is a fallback. */
  private change(agent: string, item: string, slot: 'weapon' | 'armor') {
    const old = this.wears(agent, slot);
    const fallback = this.fallback(slot);
    if (old !== null && old !== fallback) {
      this.store.set(old, this.inStore(old) + 1);
    }
    if (item !== fallback) {
      this.store.set(item, this.inStore(item) - 1);
    }
    const worn = this.worn.get(agent);
    if (worn !== undefined) {
      worn[slot] = item;
    }
    this.changes.push({ agent, equipment: item });
  }

  /**
   * Puts the Item on the Agent from Storage, or else, MVIEW, Deploy grid, off the first donor that wears it, which then
   * wears what the Agent took off, or the fallback when that was one. Null when the Agent already wears it; false when
   * none is left.
   */
  put(agent: string, item: string, donors: readonly string[]): boolean | null {
    const slot = this.slotOf(item);
    const old = slot === null ? null : this.wears(agent, slot);
    if (slot === null || old === null || old === item) {
      return null;
    }
    const fallback = this.fallback(slot);
    if (item === fallback || this.inStore(item) > 0) {
      this.change(agent, item, slot);
      return true;
    }
    const donor = donors.find((id) => id !== agent && this.wears(id, slot) === item);
    if (donor === undefined) {
      return false;
    }
    this.change(donor, fallback, slot);
    this.change(agent, item, slot);
    if (old !== fallback) {
      this.change(donor, old, slot);
    }
    return true;
  }
}

/**
 * AVIEW, Equip grid: the `equipAgents` changes that put the Item on each of the Agents, in their order, as far as the
 * count lasts, skipping those that already wear it. MVIEW, Deploy grid: `donorsFor` names, for a team member, the
 * Agents whose Items it may take, in the order they give them up; for any other Agent, none, so only Storage counts.
 */
export function planEquip(
  armory: Armory,
  agents: readonly string[],
  item: string,
  donorsFor: (agent: string) => readonly string[] = () => [],
): EquipPlan {
  const fitting = new Fitting(armory);
  const equipped: string[] = [];
  const without: string[] = [];
  for (const agent of agents) {
    // An Agent being equipped gives nothing up to another in the same drop.
    const outcome = fitting.put(
      agent,
      item,
      donorsFor(agent).filter((id) => !agents.includes(id)),
    );
    if (outcome === true) {
      equipped.push(agent);
    } else if (outcome === false) {
      without.push(agent);
    }
  }
  return { changes: fitting.changes, equipped, without };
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
 * AVIEW, Equip table, Best kit: each of the Agents, from the highest Average level down and then by Instance ID, puts on
 * the Weapon of the highest `base_weapon_damage` and then the Armor of the highest `base_armor` that Storage holds or
 * one of the `donors` wears, each only when it beats what they wear and does not bring their Load above their Carrying
 * capacity; one plan for one `equipAgents`.
 */
export function planBestKit(armory: Armory, agents: readonly Fitted[], donors: readonly string[]): EquipPlan {
  const fitting = new Fitting(armory);
  const equipped: string[] = [];
  const members = [...agents].sort((a, b) => b.averageLevel - a.averageLevel || byInstanceId(a.id, b.id));
  const ids = members.map((member) => member.id);
  const outside = donors.filter((id) => !ids.includes(id));
  const stat = (item: string | null) => (item === null ? 0 : (armory.stats.get(item) ?? 0));
  const weight = (item: string | null) => (item === null ? 0 : (armory.weights.get(item) ?? 0));
  for (const member of members) {
    let load = member.loadHundredths;
    for (const slot of ['weapon', 'armor'] as const) {
      const worn = fitting.wears(member.id, slot);
      const without = load - weight(worn);
      const better = [...armory.kinds.entries()]
        .filter(
          ([item, kind]) =>
            kind === slot &&
            stat(item) > stat(worn) &&
            (without + weight(item) <= member.carryingCapacityHundredths || weight(item) <= weight(worn)),
        )
        .map(([item]) => item)
        .sort((a, b) => stat(b) - stat(a));
      for (const item of better) {
        if (fitting.put(member.id, item, outside) === true) {
          load = without + weight(item);
          if (!equipped.includes(member.id)) {
            equipped.push(member.id);
          }
          break;
        }
      }
    }
  }
  return { changes: fitting.changes, equipped, without: [] };
}

/** AVIEW, Equip grid: one Item rack. */
export interface ItemRack {
  readonly id: string;
  readonly kind: 'weapon' | 'armor';
  readonly name: string;
  readonly stat: number;
  readonly weightHundredths: number;
  /** A Weapon's AmmoType; null for an Armor or a Weapon without one. */
  readonly ammoType: string | null;
  /** The count in Storage; null for a Fallback Item, which is never short. */
  readonly store: number | null;
  /** MVIEW, Deploy grid: how many Agents outside the team wear it; null in the Equip grid. */
  readonly others: number | null;
  readonly fallback: boolean;
}

/** AVIEW, Equip grid: whether an Item rack has none to give, so that it is faded. */
export function rackEmpty(rack: ItemRack): boolean {
  return !rack.fallback && (rack.store ?? 0) + (rack.others ?? 0) === 0;
}

/**
 * AVIEW, Equip grid: the Item racks of each kind: every Weapon whose count in Storage is at least 1 or that an Agent
 * wears, from the highest `base_weapon_damage` down, then the Fallback Weapon; the Armors likewise. MVIEW, Deploy grid:
 * with `team`, each counts the Agents outside the team that wear it too.
 */
export function itemRacks(
  equipment: EquipmentView,
  agents: readonly Wearer[],
  team: readonly string[] | null,
): { readonly weapons: readonly ItemRack[]; readonly armors: readonly ItemRack[] } {
  const racks = (kind: 'weapon' | 'armor'): ItemRack[] => {
    const wornBy = (id: string) => agents.filter((agent) => agent[kind] === id);
    const items = equipment.items
      .filter((item) => item.kind === kind && (item.available > 0 || wornBy(item.id).length > 0))
      .sort((a, b) => (b.stat ?? 0) - (a.stat ?? 0))
      .map((item): ItemRack => ({
        id: item.id,
        kind,
        name: item.name,
        stat: item.stat ?? 0,
        weightHundredths: item.weightHundredths,
        ammoType: item.ammoType,
        store: item.available,
        others: team === null ? null : wornBy(item.id).filter((agent) => !team.includes(agent.id)).length,
        fallback: false,
      }));
    const fallback: ItemRack = {
      id: kind === 'weapon' ? equipment.fallbackWeapon : equipment.fallbackArmor,
      kind,
      name: kind === 'weapon' ? equipment.fallbackWeaponName : equipment.fallbackArmorName,
      stat: kind === 'weapon' ? equipment.fallbackWeaponDamage : equipment.fallbackArmorValue,
      weightHundredths:
        kind === 'weapon'
          ? equipment.fallbackWeaponWeightHundredths
          : equipment.fallbackArmorWeightHundredths,
      ammoType: null,
      store: null,
      others: null,
      fallback: true,
    };
    return [...items, fallback];
  };
  return { weapons: racks('weapon'), armors: racks('armor') };
}

/** AVIEW, Equip grid: the line after a drop, e.g. "Rifle → 3 Agents · 2 without one". */
export function equipOutcomeText(name: string, plan: EquipPlan): string {
  const got = plan.equipped.length;
  const missed = plan.without.length;
  const head = `${name} → ${got} ${got === 1 ? 'Agent' : 'Agents'}`;
  return missed === 0 ? head : `${head} · ${missed} without one`;
}

/** AVIEW, Equip grid: a change of CR with its sign, e.g. "+42", "−18", or "0". */
export function signedText(value: number): string {
  return value > 0 ? `+${groupDigits(value)}` : value < 0 ? `−${groupDigits(-value)}` : '0';
}
