/**
 * AVIEW, Equip grid, and MVIEW, Deploy grid: ordering Equip badges, their looks, the Item racks, and the equipAgents
 * changes of a drop and of Best kit.
 */
import { describe, expect, it } from 'vite-plus/test';
import type { AgentView, EquipmentView } from '../../src/engine/index.ts';
import { FULL_TINT_PERCENT, pressHold } from '../../src/web/agent-grid.ts';
import {
  DEFAULT_EQUIP_SORT,
  DEPLOYABLE,
  DEPLOY_ORDERS,
  EQUIP_ORDERS,
  FULL_SHIELD_ARMOR,
  TEAM,
  armoryOf,
  assignmentColumns,
  combatRatingRange,
  combatRatingTint,
  deployColumns,
  donorOrder,
  equipOutcomeText,
  itemRacks,
  moveToGroup,
  orderEquipBadges,
  orderShare,
  planBestKit,
  planEquip,
  pressEquipSort,
  rackEmpty,
  shieldFill,
  signedText,
  teamFirst,
  weaponGlyph,
  type Armory,
  type EquipChange,
  type EquipOrder,
  type Wearer,
} from '../../src/web/equip-grid.ts';
import { ok, startEngine } from '../helpers/engine.ts';

const KNIFE = 'knife-x';
const PISTOL = 'pistol-x';
const RIFLE = 'rifle-x';
const LASER = 'laser-x';
const UNIFORM = 'uniform-x';
const VEST = 'vest-x';

/** A made-up Storage: Weapons and Armors with their stats, the fallbacks, and the counts in Storage. */
function equipmentOf(store: Readonly<Record<string, number>>): EquipmentView {
  const item = (id: string, kind: 'weapon' | 'armor', stat: number, ammoType: string | null = null) => ({
    id,
    kind,
    name: id,
    price: 1,
    stat,
    ammoType,
    owned: 0,
    equipped: 0,
    available: store[id] ?? 0,
    unlocked: true,
    ammoAgents: 0,
    ammoNeeded: 0,
    ammoShort: false,
  });
  return {
    items: [
      item(PISTOL, 'weapon', 10, 'ammo-x'),
      item(RIFLE, 'weapon', 14),
      item(LASER, 'weapon', 28),
      item(VEST, 'armor', 20),
    ],
    salePriceFraction: { numerator: 1, denominator: 2 },
    ammoShortRoundsPerAgent: 10,
    fallbackWeapon: KNIFE,
    fallbackArmor: UNIFORM,
    fallbackWeaponName: 'Knife',
    fallbackArmorName: 'Uniform',
    fallbackWeaponDamage: 5,
    fallbackArmorValue: 0,
  };
}

function wearer(id: string, weapon: string, armor = UNIFORM, inBase = true): Wearer {
  return { id, weapon, armor, inBase };
}

/**
 * EQUIP, Equipping Agents: applies `equipAgents` changes as the rule states, each on what the ones before it left, and
 * fails when an entry's requirement fails, so that a plan is checked against the rule rather than against itself.
 */
function applyChanges(armory: Armory, changes: readonly EquipChange[]) {
  const store = new Map(armory.store);
  const worn = new Map(
    armory.agents.map((agent) => [agent.id, { weapon: agent.weapon, armor: agent.armor }]),
  );
  for (const change of changes) {
    const kind = armory.kinds.get(change.equipment);
    const agent = worn.get(change.agent);
    if (kind === undefined || agent === undefined) {
      throw new Error(`Unknown entry ${change.agent} ${change.equipment}`);
    }
    const fallback = kind === 'weapon' ? armory.fallbackWeapon : armory.fallbackArmor;
    if (agent[kind] === change.equipment) {
      throw new Error(`${change.agent} already wears ${change.equipment}`);
    }
    if (change.equipment !== fallback && (store.get(change.equipment) ?? 0) < 1) {
      throw new Error(`Storage holds no ${change.equipment}`);
    }
    if (agent[kind] !== fallback) {
      store.set(agent[kind], (store.get(agent[kind]) ?? 0) + 1);
    }
    if (change.equipment !== fallback) {
      store.set(change.equipment, (store.get(change.equipment) ?? 0) - 1);
    }
    agent[kind] = change.equipment;
  }
  return { store, worn };
}

type Ordered = Pick<
  AgentView,
  | 'id'
  | 'combatRating'
  | 'equipmentCombatRating'
  | 'baseWeaponDamage'
  | 'baseArmor'
  | 'assignment'
  | 'exhaustion'
  | 'effectiveSkill'
  | 'skillHundredths'
  | 'experience'
>;

function ordered(
  id: string,
  combatRating: number,
  equipment: number,
  weapon: number,
  armor: number,
  more: Partial<Pick<Ordered, 'exhaustion' | 'effectiveSkill' | 'skillHundredths' | 'experience'>> = {},
): Ordered {
  return {
    id,
    combatRating,
    equipmentCombatRating: equipment,
    baseWeaponDamage: weapon,
    baseArmor: armor,
    assignment: { kind: 'Standby' },
    exhaustion: 0,
    effectiveSkill: 0,
    skillHundredths: 0,
    experience: 0,
    ...more,
  };
}

describe('AVIEW, Equip grid: order control and looks', () => {
  const agents = [
    ordered('agent-10', 300, 5, 10, 0),
    ordered('agent-2', 300, 40, 14, 20),
    ordered('agent-9', 500, -10, 5, 20),
  ];
  it('orders by CR, Equipment Combat rating, Weapon, or Armor, highest first, ties by Instance ID', () => {
    const ids = (key: EquipOrder, reversed = false) =>
      orderEquipBadges(agents, { key, reversed, held: null }).map((agent) => agent.id);
    expect(ids('combatRating')).toEqual(['agent-9', 'agent-2', 'agent-10']);
    expect(ids('equipment')).toEqual(['agent-2', 'agent-10', 'agent-9']);
    expect(ids('weapon')).toEqual(['agent-2', 'agent-10', 'agent-9']);
    expect(ids('armor')).toEqual(['agent-2', 'agent-9', 'agent-10']);
    // Reversed, lowest first; ties still by Instance ID.
    expect(ids('combatRating', true)).toEqual(['agent-2', 'agent-10', 'agent-9']);
    expect(ids('armor', true)).toEqual(['agent-10', 'agent-2', 'agent-9']);
  });

  it('orders the Deploy grid also by exhaustion lowest first, and by skill and Experience highest first', () => {
    const team = [
      ordered('agent-1', 0, 0, 0, 0, {
        exhaustion: 40,
        effectiveSkill: 90,
        skillHundredths: 8000,
        experience: 5,
      }),
      ordered('agent-2', 0, 0, 0, 0, {
        exhaustion: 10,
        effectiveSkill: 60,
        skillHundredths: 9000,
        experience: 50,
      }),
      ordered('agent-3', 0, 0, 0, 0, {
        exhaustion: 20,
        effectiveSkill: 30,
        skillHundredths: 7000,
        experience: 20,
      }),
    ];
    const ids = (key: EquipOrder, reversed = false) =>
      orderEquipBadges(team, { key, reversed, held: null }).map((agent) => agent.id);
    // In the order of the Equip table's columns.
    expect(DEPLOY_ORDERS).toEqual([
      'combatRating',
      'equipment',
      'effectiveSkill',
      'baseSkill',
      'experience',
      'exhaustion',
      'weapon',
      'armor',
    ]);
    expect(EQUIP_ORDERS.every((order) => DEPLOY_ORDERS.includes(order))).toBe(true);
    expect(ids('exhaustion')).toEqual(['agent-2', 'agent-3', 'agent-1']);
    expect(ids('exhaustion', true)).toEqual(['agent-1', 'agent-3', 'agent-2']);
    expect(ids('effectiveSkill')).toEqual(['agent-1', 'agent-2', 'agent-3']);
    expect(ids('baseSkill')).toEqual(['agent-2', 'agent-1', 'agent-3']);
    expect(ids('experience')).toEqual(['agent-2', 'agent-3', 'agent-1']);
  });

  it("fills an Equip badge's left bar by its value as a share of the highest shown", () => {
    expect(orderShare(45, 90)).toBe(0.5);
    expect(orderShare(90, 90)).toBe(1);
    expect(orderShare(-10, 90)).toBe(0);
    expect(orderShare(0, 0)).toBe(0);
  });

  it('reverses the chosen order when pressed again, holds it by Hold, and starts another order unreversed', () => {
    const reversed = pressEquipSort(DEFAULT_EQUIP_SORT, 'combatRating');
    expect(reversed).toEqual({ key: 'combatRating', reversed: true, held: null });
    const held = pressHold(reversed, ['agent-10', 'agent-9', 'agent-2']);
    expect(held.held).toEqual(['agent-10', 'agent-9', 'agent-2']);
    // A held order stands whatever the CRs now are.
    expect(orderEquipBadges(agents, held).map((agent) => agent.id)).toEqual([
      'agent-10',
      'agent-9',
      'agent-2',
    ]);
    // The chosen order, pressed while held, orders again in the direction the Player chose.
    expect(pressEquipSort(held, 'combatRating')).toEqual(reversed);
    expect(pressEquipSort(reversed, 'armor')).toEqual({ key: 'armor', reversed: false, held: null });
  });

  it('tints from 0% at the lowest CR shown to the full tint at the highest', () => {
    const range = combatRatingRange([300, 700, 500]);
    expect(range).toEqual({ lowest: 300, highest: 700 });
    expect(combatRatingTint(300, range)).toBe(0);
    expect(combatRatingTint(500, range)).toBe(FULL_TINT_PERCENT / 2);
    expect(combatRatingTint(700, range)).toBe(FULL_TINT_PERCENT);
  });

  it('tints fully when every CR shown is equal', () => {
    expect(combatRatingTint(400, combatRatingRange([400, 400]))).toBe(FULL_TINT_PERCENT);
    expect(combatRatingRange([])).toEqual({ lowest: 0, highest: 0 });
  });

  it('fills the shield by base_armor as a share of 50', () => {
    expect(shieldFill(0)).toBe(0);
    expect(shieldFill(FULL_SHIELD_ARMOR / 2)).toBe(0.5);
    expect(shieldFill(FULL_SHIELD_ARMOR * 2)).toBe(1);
  });

  it('draws a Weapon by the kind of its shot, a laser with its ring, an augmented one with its sight', () => {
    expect(weaponGlyph('blade')).toEqual({ shape: 'knife', laser: false, augmented: false });
    expect(weaponGlyph('heavy_pistol').shape).toBe('pistol');
    expect(weaponGlyph('sighted_rifle')).toEqual({ shape: 'rifle', laser: false, augmented: true });
    expect(weaponGlyph('machine_gun').shape).toBe('machineGun');
    expect(weaponGlyph('submachine_gun')).toEqual({ shape: 'submachineGun', laser: false, augmented: false });
    expect(weaponGlyph('shotgun')).toEqual({ shape: 'shotgun', laser: false, augmented: false });
    expect(weaponGlyph('laser_pistol')).toEqual({ shape: 'pistol', laser: true, augmented: false });
    expect(weaponGlyph('focused_laser_rifle')).toEqual({ shape: 'rifle', laser: true, augmented: true });
  });

  it('writes a change of CR with its sign', () => {
    expect(signedText(1234)).toBe('+1,234');
    expect(signedText(-18)).toBe('−18');
    expect(signedText(0)).toBe('0');
  });
});

describe('AVIEW, Equip grid: Assignment groups and Item racks', () => {
  it('stands the Equip badges in the Assignment groups, without Free slots, Contracting only under a cap', () => {
    const agents = [
      { ...ordered('agent-1', 100, 0, 10, 0), assignment: { kind: 'Standby' } },
      { ...ordered('agent-2', 200, 0, 10, 0), assignment: { kind: 'Training' } },
      {
        ...ordered('agent-3', 50, 0, 10, 0),
        assignment: { kind: 'Investigation', investigation: 'investigation-2' },
      },
      {
        ...ordered('agent-4', 60, 0, 10, 0),
        assignment: { kind: 'Investigation', investigation: 'investigation-1' },
      },
    ] as Ordered[];
    const state = {
      agency: {
        agentCap: 10,
        servingAgents: 4,
        trainingCap: 4,
        trainingAgents: 1,
        contractingCap: 0,
        contractingAgents: 0,
        transportCap: 6,
        deployedAgents: 0,
      },
      investigations: [{ id: 'investigation-2' }, { id: 'investigation-1' }],
      missions: [],
      agents,
    } as unknown as Parameters<typeof assignmentColumns>[1];
    const [inBase, away] = assignmentColumns(agents, state);
    expect(inBase?.groups.map((group) => group.key)).toEqual(['standby', 'training', 'recovery']);
    expect(away?.groups.map((group) => group.key)).toEqual(['investigating', 'deployed']);
    expect(inBase?.groups.every((group) => group.slots === 0)).toBe(true);
    expect(inBase?.groups[1]?.count).toBe('1 / 4');
    // AVIEW, Equip grid: dragged Equip badges move their Agents onto the drop targets of the Agent grid, but for New.
    expect(inBase?.groups.map((group) => group.drop)).toEqual(['assign:Standby', 'assign:Training', null]);
    expect(away?.groups.map((group) => group.drop)).toEqual([null, null]);
    // AVIEW, Assignment groups: one cluster per Investigation, by Instance ID, each a drop target.
    expect(away?.groups[0]?.clusters.map((cluster) => cluster.map((agent) => agent.id))).toEqual([
      ['agent-4'],
      ['agent-3'],
    ]);
    expect(away?.groups[0]?.clusterDrops).toEqual([
      'investigation:investigation-1',
      'investigation:investigation-2',
    ]);
  });

  it('lists every Item in Storage or worn, from the highest number down, then its fallback', () => {
    const equipment = equipmentOf({ [PISTOL]: 2 });
    const agents = [wearer('agent-1', RIFLE, VEST), wearer('agent-2', LASER), wearer('agent-3', KNIFE)];
    const racks = itemRacks(equipment, agents, null);
    expect(racks.weapons.map((rack) => rack.id)).toEqual([LASER, RIFLE, PISTOL, KNIFE]);
    expect(racks.armors.map((rack) => rack.id)).toEqual([VEST, UNIFORM]);
    expect(racks.weapons.map((rack) => rack.store)).toEqual([0, 0, 2, null]);
    expect(racks.weapons.every((rack) => rack.others === null)).toBe(true);
    // A worn Item with none in Storage has none to give; a fallback always has.
    expect(racks.weapons.map(rackEmpty)).toEqual([true, true, false, false]);
  });

  it('MVIEW, Deploy grid: counts the Agents outside the team that wear each Item', () => {
    const equipment = equipmentOf({});
    const agents = [wearer('agent-1', RIFLE), wearer('agent-2', RIFLE), wearer('agent-3', RIFLE)];
    const racks = itemRacks(equipment, agents, ['agent-1']);
    const rifle = racks.weapons.find((rack) => rack.id === RIFLE);
    expect(rifle).toMatchObject({ store: 0, others: 2 });
    expect(rifle === undefined ? true : rackEmpty(rifle)).toBe(false);
  });
});

describe('AVIEW, Equip grid: one equipAgents per drop, as far as the count lasts', () => {
  it('equips from Storage, skips the Agents that wear the Item, and says who went without', () => {
    const armory = armoryOf(equipmentOf({ [RIFLE]: 1 }), [
      wearer('agent-1', PISTOL),
      wearer('agent-2', RIFLE),
      wearer('agent-3', PISTOL),
    ]);
    const plan = planEquip(armory, ['agent-1', 'agent-2', 'agent-3'], RIFLE);
    expect(plan.equipped).toEqual(['agent-1']);
    expect(plan.without).toEqual(['agent-3']);
    const after = applyChanges(armory, plan.changes);
    expect(after.worn.get('agent-1')?.weapon).toBe(RIFLE);
    expect(after.store.get(PISTOL)).toBe(1);
    expect(equipOutcomeText('Rifle', plan)).toBe('Rifle → 1 Agent · 1 without one');
  });

  it('never runs short of a fallback, and puts back into Storage what was taken off', () => {
    const armory = armoryOf(equipmentOf({}), [wearer('agent-1', RIFLE), wearer('agent-2', PISTOL)]);
    const plan = planEquip(armory, ['agent-1', 'agent-2'], KNIFE);
    expect(plan.equipped).toEqual(['agent-1', 'agent-2']);
    const after = applyChanges(armory, plan.changes);
    expect(after.store.get(RIFLE)).toBe(1);
    expect(after.store.get(PISTOL)).toBe(1);
    expect(equipOutcomeText('Knife', plan)).toBe('Knife → 2 Agents');
  });
});

describe('MVIEW, Deploy grid: Items of the Agents outside the team', () => {
  const agents = [
    wearer('agent-1', KNIFE),
    wearer('agent-2', PISTOL),
    wearer('agent-3', RIFLE, UNIFORM, false),
    wearer('agent-4', RIFLE),
    wearer('agent-5', RIFLE),
  ];

  it('takes from the Agents the Deploy grid does not show first, In base before Away, then by Instance ID', () => {
    // agent-4 is shown as Deployable, agent-3 is Away and agent-5 In base, neither shown.
    expect(donorOrder(agents, ['agent-1', 'agent-2'], ['agent-1', 'agent-2', 'agent-4'])).toEqual([
      'agent-5',
      'agent-3',
      'agent-4',
    ]);
  });

  it('gives the donor what the team member took off, or the fallback, and only team members take from others', () => {
    const armory = armoryOf(equipmentOf({}), agents);
    const team = ['agent-1', 'agent-2'];
    const donors = donorOrder(agents, team, [...team, 'agent-4']);
    const plan = planEquip(armory, teamFirst(['agent-4', 'agent-2', 'agent-1'], team), RIFLE, (id) =>
      team.includes(id) ? donors : [],
    );
    expect(plan.equipped).toEqual(['agent-2', 'agent-1']);
    const after = applyChanges(armory, plan.changes);
    // agent-2 took agent-5's rifle and gave it its pistol; agent-1 took agent-3's and gave it the Fallback Weapon.
    expect(after.worn.get('agent-5')?.weapon).toBe(PISTOL);
    expect(after.worn.get('agent-3')?.weapon).toBe(KNIFE);
    expect(after.worn.get('agent-4')?.weapon).toBe(RIFLE);
    expect(plan.without).toEqual([]);
    // For an Agent outside the team, only Storage counts.
    expect(planEquip(armory, ['agent-2'], RIFLE).without).toEqual(['agent-2']);
  });

  it('Best kit gives each team member, strongest first, the best Item that beats what it wears', () => {
    const armory = armoryOf(equipmentOf({ [VEST]: 1 }), [
      ...agents,
      wearer('agent-6', LASER, UNIFORM, false),
    ]);
    const team = [
      { id: 'agent-1', effectiveSkill: 100 },
      { id: 'agent-2', effectiveSkill: 200 },
    ];
    const donors = donorOrder(armory.agents, ['agent-1', 'agent-2'], ['agent-1', 'agent-2']);
    const plan = planBestKit(armory, team, donors);
    const after = applyChanges(armory, plan.changes);
    expect(after.worn.get('agent-2')).toEqual({ weapon: LASER, armor: VEST });
    // agent-2's pistol went to agent-6, and agent-1 takes the best Weapon left: a rifle.
    expect(after.worn.get('agent-1')).toEqual({ weapon: RIFLE, armor: UNIFORM });
    expect(after.worn.get('agent-6')?.weapon).toBe(PISTOL);
    // Nothing beats what the team wears now.
    const again = armoryOf(equipmentOf({}), [
      { id: 'agent-1', weapon: LASER, armor: VEST, inBase: true },
      wearer('agent-2', PISTOL),
    ]);
    expect(planBestKit(again, [{ id: 'agent-1', effectiveSkill: 1 }], ['agent-2']).changes).toEqual([]);
  });

  it('stands the checked Agents in Team, with a Free slot per place left', () => {
    const team = [ordered('agent-3', 10, 0, 0, 0), ordered('agent-1', 900, 0, 0, 0)];
    const rest = [ordered('agent-4', 90, 0, 0, 0), ordered('agent-2', 10, 0, 0, 0)];
    const [column] = deployColumns(team, rest, 3);
    expect(column?.groups.map((group) => group.drop)).toEqual([TEAM, DEPLOYABLE]);
    const ids = (key: string) =>
      column?.groups
        .find((group) => group.key === key)
        ?.clusters.flat()
        .map((agent) => agent.id);
    expect(ids(TEAM)).toEqual(['agent-3', 'agent-1']);
    expect(ids(DEPLOYABLE)).toEqual(['agent-4', 'agent-2']);
    expect(column?.groups[0]?.slots).toBe(3);
    expect(moveToGroup(['agent-3'], ['agent-1', 'agent-3'], TEAM)).toEqual(['agent-3', 'agent-1']);
    expect(moveToGroup(['agent-3', 'agent-1'], ['agent-3'], DEPLOYABLE)).toEqual(['agent-1']);
  });
});

describe('MVIEW, Deploy grid: the engine accepts the plans', () => {
  it('takes a Weapon off an Agent outside the team in one equipAgents, and Best kit likewise', async () => {
    const { engine } = await startEngine();
    ok(await engine.session.campaign.create({ seed: 'equip-grid' }));
    const { player } = engine;
    const read = () => ok(player.queries.getCurrentLiveWorldState());
    let state = read();
    const [first, second] = state.agents;
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    const member = first?.id ?? '';
    const donor = second?.id ?? '';
    const issued = second?.weapon ?? '';
    // The team member puts on the Fallback Weapon, so the issued Weapon is in Storage; the Equip grid takes it back.
    ok(await player.actions.equipAgent(member, state.agency.equipment.fallbackWeapon));
    state = read();
    const fromStore = planEquip(armoryOf(state.agency.equipment, state.agents), [member], issued);
    expect(fromStore.equipped).toEqual([member]);
    ok(await player.actions.equipAgents(fromStore.changes));
    // Now Storage holds none: the issued Weapon is taken off the donor outside the team.
    ok(await player.actions.equipAgent(member, read().agency.equipment.fallbackWeapon));
    const sold = read().agency.equipment.items.find((item) => item.id === issued)?.available ?? 0;
    if (sold > 0) {
      ok(await player.actions.sellItems([{ id: issued, count: sold }], false));
    }
    state = read();
    const plan = planEquip(armoryOf(state.agency.equipment, state.agents), [member], issued, () => [donor]);
    expect(plan.equipped).toEqual([member]);
    ok(await player.actions.equipAgents(plan.changes));
    state = read();
    expect(state.agents.find((agent) => agent.id === member)?.weapon).toBe(issued);
    expect(state.agents.find((agent) => agent.id === donor)?.weapon).toBe(
      state.agency.equipment.fallbackWeapon,
    );
    // Best kit gives the issued Weapon back to the donor, now the team member, from the other Agent.
    const kit = planBestKit(
      armoryOf(state.agency.equipment, state.agents),
      [{ id: donor, effectiveSkill: 1 }],
      [member],
    );
    expect(kit.changes.length).toBeGreaterThan(0);
    ok(await player.actions.equipAgents(kit.changes));
    expect(read().agents.find((agent) => agent.id === donor)?.weapon).toBe(issued);
  });
});
