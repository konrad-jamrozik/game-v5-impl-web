/**
 * EQUIP (Equipment): Storage, equipping, buying and selling, Unlocked Items, Ammo short, the rounds and the Explosives
 * of a Mission, Mission equipment losses, Spoils of war, and the Rested and Equipment Combat ratings.
 */
import { describe, expect, it } from 'vite-plus/test';
import { averageLevelOf } from '../../src/engine/mechanics/agents/agents.ts';
import { magazineOf } from '../../src/engine/mechanics/equipment/equipment.ts';
import { missionFights } from '../../src/engine/mechanics/missions/mission-fight.ts';
import { currentLiveWorldStateView, previewEquipment } from '../../src/engine/views/views.ts';
import type { CampaignState } from '../../src/engine/state/types.ts';
import {
  act,
  addMissionSite,
  advance,
  agent,
  agentIds,
  completeLead,
  expectRejected,
  gdrs,
  losing,
  money,
  newCampaign,
  retreating,
  setLevel,
  tweak,
  winning,
} from '../helpers/game.ts';

const storage = (state: CampaignState) => state.world.current.agency.state.storage;
const stock = (state: CampaignState, items: Record<string, number>) =>
  tweak(state, (world) => {
    Object.assign(world.agency.state.storage, items);
  });
const view = (state: CampaignState) => currentLiveWorldStateView(state, gdrs);
/** What so many rounds of an AmmoType cost, exactly. */
const worthOf = (ammoType: string, rounds: number): number =>
  (gdrs.ammoTypes.get(ammoType)!.price * rounds) / gdrs.equipment.ammoPackRounds;

describe('EQUIP: Storage and equipping', () => {
  it('a new Campaign holds the starting rounds, and every Agent wears the issued kit', () => {
    const state = newCampaign();
    expect(storage(state)).toEqual(gdrs.equipment.startingAmmo);
    for (const id of agentIds(state)) {
      expect(agent(state, id).state).toMatchObject({
        weapon: gdrs.agentArchetype.weapon,
        armor: gdrs.agentArchetype.armor,
      });
    }
  });

  it('equipAgent swaps through Storage, and the fallbacks need no Storage', () => {
    let state = stock(newCampaign(), { rifle: 2 });
    const [a1] = agentIds(state) as [string];
    state = act(state, 'equipAgent', { agent: a1, equipment: 'rifle' });
    expect(agent(state, a1).state.weapon).toBe('rifle');
    expect(storage(state)['rifle']).toBe(1);
    expect(storage(state)['combat_pistol']).toBe(1);
    // EQUIP, Equipping Agents: the Fallback Weapon goes nowhere, and the rifle taken off goes into Storage.
    state = act(state, 'equipAgent', { agent: a1, equipment: gdrs.combatParameters.fallbackWeapon });
    expect(agent(state, a1).state.weapon).toBe(gdrs.combatParameters.fallbackWeapon);
    expect(storage(state)['rifle']).toBe(2);
    expectRejected(state, 'equipAgent', { agent: a1, equipment: 'machine_gun' }, 'not_in_storage');
    expectRejected(
      state,
      'equipAgent',
      { agent: a1, equipment: gdrs.combatParameters.fallbackWeapon },
      'already_equipped',
    );
  });

  it('equipAgents applies its entries in order, so one can take what an earlier one freed, or equips nothing', () => {
    let state = stock(newCampaign(), { rifle: 1 });
    const [a1, a2] = agentIds(state) as [string, string];
    const fallback = gdrs.combatParameters.fallbackWeapon;
    state = act(state, 'equipAgents', { changes: [{ agent: a1, equipment: 'rifle' }] });
    const pistols = storage(state)['combat_pistol'] ?? 0;
    // a1 frees the rifle, then a2 puts it on.
    const swap = [
      { agent: a1, equipment: fallback },
      { agent: a2, equipment: 'rifle' },
    ];
    expectRejected(state, 'equipAgents', { changes: [...swap].reverse() }, 'not_in_storage');
    state = act(state, 'equipAgents', { changes: swap });
    expect(agent(state, a1).state.weapon).toBe(fallback);
    expect(agent(state, a2).state.weapon).toBe('rifle');
    expect(storage(state)['rifle'] ?? 0).toBe(0);
    expect(storage(state)['combat_pistol']).toBe(pistols + 1);
    expectRejected(state, 'equipAgents', { changes: [] }, 'invalid_changes');
  });

  it('an Agent carries so many of an Explosive as they are told, through Storage, up to explosives_per_agent of all kinds', () => {
    const most = gdrs.equipment.explosivesPerAgent;
    let state = stock(newCampaign(), { frag_grenade: most, stun_grenade: 1 });
    const [a1] = agentIds(state) as [string];
    const carry = (equipment: string, count: unknown) => ({ agent: a1, equipment, count });
    const { loadHundredths } = view(state).agents[0]!;
    state = act(state, 'equipAgent', carry('stun_grenade', 1));
    state = act(state, 'equipAgent', carry('frag_grenade', most - 1));
    expect(agent(state, a1).state.explosives).toEqual({ frag_grenade: most - 1, stun_grenade: 1 });
    expect(storage(state)).toMatchObject({ frag_grenade: 1, stun_grenade: 0 });
    const items = view(state).agency.equipment.items;
    expect(items.find((item) => item.id === 'frag_grenade')).toMatchObject({
      kind: 'explosive',
      owned: most,
      equipped: most - 1,
      available: 1,
    });
    // TSTRAIN, Load: what they carry weighs on them.
    const weight = (id: string) => gdrs.explosives.find((explosive) => explosive.id === id)!.weight;
    expect(view(state).agents[0]!.loadHundredths).toBe(
      loadHundredths + (most - 1) * weight('frag_grenade') + weight('stun_grenade'),
    );
    expectRejected(state, 'equipAgent', carry('frag_grenade', most), 'too_many_explosives');
    expectRejected(state, 'equipAgent', carry('frag_grenade', most - 1), 'already_equipped');
    expectRejected(state, 'equipAgent', carry('rocket', 1), 'too_many_explosives');
    for (const count of [-1, 0.5, undefined]) {
      expectRejected(state, 'equipAgent', carry('frag_grenade', count), 'invalid_count');
    }
    // One Weapon and one Armor for each Agent, so there is no count of them.
    expectRejected(state, 'equipAgent', carry(gdrs.combatParameters.fallbackWeapon, 1), 'invalid_count');
    state = act(state, 'equipAgents', { changes: [carry('stun_grenade', 0), carry('frag_grenade', 1)] });
    expect(agent(state, a1).state.explosives).toEqual({ frag_grenade: 1 });
    expect(storage(state)).toMatchObject({ frag_grenade: most - 1, stun_grenade: 1 });
    expectRejected(state, 'equipAgent', carry('stun_grenade', 2), 'not_in_storage');
  });

  it('every Weapon, Armor, and Explosive but the fallbacks is an Item, so an Agent can have it from Storage', () => {
    const fallbacks = [gdrs.combatParameters.fallbackWeapon, gdrs.equipment.fallbackArmor];
    // What Enemies alone wear is in no Storage.
    const clothing = ['basic_clothing'];
    const base = newCampaign();
    const [a1] = agentIds(base) as [string];
    for (const { id, type } of [...gdrs.weapons.values(), ...gdrs.armors.values(), ...gdrs.explosives]) {
      if (![...fallbacks, ...clothing].includes(id) && id !== gdrs.agentArchetype.weapon) {
        const count = type === 'Explosive' ? { count: 1 } : {};
        act(stock(base, { [id]: 1 }), 'equipAgent', { agent: a1, equipment: id, ...count });
      }
    }
  });

  it('a hired Agent wears the Fallback Weapon and the AgentArchetype armor, and brings no Ammo', () => {
    let state = newCampaign({ money: 100 * gdrs.economy.hireCost });
    const before = { ...storage(state) };
    const roster = new Set(Object.keys(state.world.current.agents));
    state = act(state, 'hireAgents', { count: 3 });
    const hired = Object.values(state.world.current.agents).filter((item) => !roster.has(item.id));
    expect(hired).toHaveLength(3);
    for (const item of hired) {
      expect(item.state.weapon).toBe(gdrs.combatParameters.fallbackWeapon);
      expect(item.state.armor).toBe(gdrs.agentArchetype.armor);
    }
    // The Initial roster still wears the issued kit.
    for (const id of roster) {
      expect(agent(state, id).state.weapon).toBe(gdrs.agentArchetype.weapon);
    }
    // EQUIP, Equipment of new and departing Agents: what a new Agent wears comes from no Storage, and it brings no Ammo.
    expect(storage(state)).toEqual(before);
  });

  it('a Dismissed Agent leaves its Items in Storage', () => {
    let state = stock(newCampaign(), { ballistic_vest: 1, frag_grenade: 2 });
    const [a1] = agentIds(state) as [string];
    state = act(state, 'equipAgent', { agent: a1, equipment: 'ballistic_vest' });
    state = act(state, 'equipAgent', { agent: a1, equipment: 'frag_grenade', count: 2 });
    state = act(state, 'dismissAgents', { agents: [a1] });
    expect(storage(state)).toMatchObject({ ballistic_vest: 1, combat_pistol: 1, frag_grenade: 2 });
  });
});

describe('EQUIP: Buying and selling', () => {
  it('buys only Unlocked Items, and an interrogation of the rank unlocks them', () => {
    let state = newCampaign({ money: 1000 });
    const grenade = gdrs.explosives.find((explosive) => explosive.id === 'frag_grenade')!;
    for (const id of ['rifle', grenade.id]) {
      expectRejected(state, 'buyItems', { items: [{ id, count: 1 }] }, 'not_unlocked');
    }
    state = completeLead(state, grenade.unlockedBy![0]!);
    state = act(state, 'buyItems', {
      items: [
        { id: 'combat_pistol', count: 2 },
        { id: 'frag_grenade', count: 3 },
        { id: 'pistol_ammo', count: 31 },
      ],
    });
    // The price of an AmmoType is that of ammo_pack_rounds rounds, and what is bought of one costs whole money.
    const cost =
      2 * gdrs.weapons.get('combat_pistol')!.price! +
      3 * grenade.price! +
      Math.ceil(worthOf('pistol_ammo', 31));
    expect(money(state)).toBe(1000 - cost);
    expect(storage(state)).toMatchObject({
      combat_pistol: 2,
      frag_grenade: 3,
      pistol_ammo: gdrs.equipment.startingAmmo['pistol_ammo']! + 31,
    });
    // EQUIP, Unlocked Items: any one Lead of `unlocked_by`, once completed.
    state = completeLead(state, gdrs.weapons.get('rifle')!.unlockedBy![0]!);
    state = act(state, 'buyItems', {
      items: [
        { id: 'rifle', count: 1 },
        { id: 'rifle_ammo', count: 10 },
      ],
    });
    expect(storage(state)).toMatchObject({ rifle: 1, rifle_ammo: 10 });
    expectRejected(state, 'buyItems', { items: [{ id: 'rifle', count: 1000 }] }, 'not_enough_money');
  });

  it('sells for the Sale value rounded down once, and takes equipped Items from the Agents of the lowest Average level, only when allowed', () => {
    let state = stock(newCampaign({ money: 0 }), { rifle: 1 });
    const [a1, a2, a3] = agentIds(state) as [string, string, string];
    state = tweak(state, (world) => {
      for (const id of [a1, a2, a3]) {
        world.agents[id]!.state.weapon = 'rifle';
      }
      setLevel(world.agents[a3]!.state, averageLevelOf(world.agents[a1]!.state, gdrs) / 100 + 1);
    });
    expectRejected(
      state,
      'sellItems',
      { items: [{ id: 'rifle', count: 2 }], takeEquipped: false },
      'items_equipped',
    );
    state = act(state, 'sellItems', {
      items: [
        { id: 'rifle', count: 2 },
        { id: 'pistol_ammo', count: 51 },
      ],
      takeEquipped: true,
    });
    // EQUIP, Selling Items: e.g. 2 rifles at 30 and 51 rounds at 1 for ten, round down(0.5 × 65.1) = 32.
    const priced = 2 * gdrs.weapons.get('rifle')!.price! + worthOf('pistol_ammo', 51);
    expect(money(state)).toBe(
      Math.floor(
        (priced * Number(gdrs.equipment.salePriceFraction.n)) / Number(gdrs.equipment.salePriceFraction.d),
      ),
    );
    // The one in Storage first, then that of a2: a3 has a higher Average level, and a1 as low a one, but the lower
    // Instance ID number.
    expect(storage(state)['rifle']).toBe(0);
    expect([a1, a2, a3].map((id) => agent(state, id).state.weapon)).toEqual([
      'rifle',
      gdrs.combatParameters.fallbackWeapon,
      'rifle',
    ]);
  });

  it('takes the Explosives that Storage lacks for a sale from one Agent after the other', () => {
    const before = newCampaign({ money: 0 });
    const [a1, a2, a3] = agentIds(before) as [string, string, string];
    const state = tweak(before, (world) => {
      for (const id of [a1, a2, a3]) {
        world.agents[id]!.state.explosives = { frag_grenade: 2, stun_grenade: 1 };
      }
      world.agency.state.storage['frag_grenade'] = 1;
    });
    const sale = { items: [{ id: 'frag_grenade', count: 4 }] };
    expectRejected(state, 'sellItems', { ...sale, takeEquipped: false }, 'items_equipped');
    const sold = act(state, 'sellItems', { ...sale, takeEquipped: true });
    expect([a1, a2, a3].map((id) => agent(sold, id).state.explosives)).toEqual([
      { frag_grenade: 2, stun_grenade: 1 },
      { frag_grenade: 1, stun_grenade: 1 },
      { stun_grenade: 1 },
    ]);
  });
});

/** EQUIP, Ammo short: the rounds that one Agent with a Weapon needs. */
const roundsNeeded = (weapon: string): number =>
  gdrs.equipment.ammoShortMagazinesPerAgent * magazineOf(weapon, gdrs);

describe('EQUIP: Ammo short and Combat ratings', () => {
  it('marks an AmmoType short below ammo_short_magazines_per_agent for each Agent, and reports the Equipment Combat rating', () => {
    const agents = (state: CampaignState) => view(state).agents;
    let state = newCampaign();
    const users = agentIds(state).length;
    const needed = roundsNeeded(gdrs.agentArchetype.weapon) * users;
    state = tweak(state, (world) => {
      world.agency.state.storage['pistol_ammo'] = needed;
    });
    expect(agents(state).every((item) => !item.ammoShort)).toBe(true);
    state = tweak(state, (world) => {
      world.agency.state.storage['pistol_ammo'] = needed - 1;
    });
    expect(agents(state).every((item) => item.ammoShort)).toBe(true);
    // COMBAT, Equipment Combat rating: 0 in the issued kit, below 0 with the Fallback Weapon.
    const [a1] = agentIds(state) as [string];
    expect(agents(state).find((item) => item.id === a1)!.equipmentCombatRating).toBe(0);
    state = act(state, 'equipAgent', { agent: a1, equipment: gdrs.combatParameters.fallbackWeapon });
    const after = agents(state).find((item) => item.id === a1)!;
    expect(after.equipmentCombatRating).toBeLessThan(0);
    expect(after.restedCombatRating).toBeGreaterThanOrEqual(after.combatRating!);
  });

  it('previewEquipment reports the Combat rating each Agent view reports once equipAgent put the Item on', () => {
    // AVIEW, Equip grid: the change of CR an Item would make is the engine's own, for every Weapon and Armor.
    const base = newCampaign();
    const ids = agentIds(base);
    const items = [...gdrs.weapons.values(), ...gdrs.armors.values()].filter((item) => item.price !== null);
    const state = stock(base, Object.fromEntries(items.map((item) => [item.id, ids.length])));
    for (const item of [
      ...items,
      gdrs.weapons.get(gdrs.combatParameters.fallbackWeapon)!,
      gdrs.armors.get(gdrs.equipment.fallbackArmor)!,
    ]) {
      const preview = previewEquipment(state, gdrs, item.id, ids) as Record<string, number>;
      for (const id of ids) {
        const worn = item.type === 'Weapon' ? agent(state, id).state.weapon : agent(state, id).state.armor;
        const after = worn === item.id ? state : act(state, 'equipAgent', { agent: id, equipment: item.id });
        expect(preview[id]).toBe(view(after).agents.find((each) => each.id === id)!.combatRating);
      }
    }
    expect(previewEquipment(state, gdrs, 'nothing', ids)).toMatchObject({ reason: 'unknown_equipment' });
  });

  it('counts at most the Transport cap of the Agents whose Weapons use an AmmoType', () => {
    let state = newCampaign({ money: 1_000_000 });
    const cap = view(state).agency.transportCap;
    const pistolAmmo = () => view(state).agency.equipment.items.find((item) => item.id === 'pistol_ammo')!;
    while (agentIds(state).length <= cap) {
      state = act(state, 'hireAgents', { count: 1 });
    }
    // Every Agent wears the issued Weapon, whose AmmoType is pistol_ammo, so more of them use it than the Transport cap.
    state = tweak(state, (world) => {
      for (const each of Object.values(world.agents)) {
        each.state.weapon = gdrs.agentArchetype.weapon;
      }
    });
    const needed = roundsNeeded(gdrs.agentArchetype.weapon) * cap;
    expect(pistolAmmo()).toMatchObject({ ammoAgents: cap, ammoNeeded: needed });
    state = tweak(state, (world) => {
      world.agency.state.storage['pistol_ammo'] = needed;
    });
    expect(pistolAmmo().ammoShort).toBe(false);
    state = tweak(state, (world) => {
      world.agency.state.storage['pistol_ammo'] = needed - 1;
    });
    expect(pistolAmmo().ammoShort).toBe(true);
  });
});

describe('EQUIP: Rounds for a Mission', () => {
  /** Four Agents, two at each of two Mission sites, with these Weapons and so many rounds of pistol_ammo in Storage. */
  function sent(weapons: readonly string[], rounds: number): readonly (readonly (number | null)[])[] {
    let state = newCampaign();
    const ids = agentIds(state).slice(0, 4);
    state = tweak(state, (world) => {
      ids.forEach((id, place) => {
        world.agents[id]!.state.weapon = weapons[place]!;
      });
      world.agency.state.storage['pistol_ammo'] = rounds;
    });
    for (const team of [ids.slice(0, 2), ids.slice(2)]) {
      const { state: withSite, site } = addMissionSite(state, 'apprehend_member');
      state = act(withSite, 'deployAgents', { missionSite: site, agents: team });
    }
    return missionFights(state.world.current, gdrs).map((fight) => fight.rounds);
  }

  it('each Deployed Agent takes an even share of the rounds of their AmmoType, at most magazines_carried Magazines', () => {
    const [pistol, basic] = ['combat_pistol', 'basic_pistol'];
    const full = (weapon: string) => gdrs.equipment.magazinesCarried * magazineOf(weapon, gdrs);
    const knife = gdrs.combatParameters.fallbackWeapon;
    expect(sent([pistol, basic, pistol, knife], 10_000)).toEqual([
      [full(pistol), full(basic)],
      [full(pistol), null],
    ]);
    // 100 among the three of both Missions who shoot them, and none of the rifle's.
    expect(sent([pistol, basic, pistol, 'rifle'], 100)).toEqual([
      [33, 33],
      [33, 0],
    ]);
  });
});

describe('EQUIP: Mission equipment losses and Spoils of war', () => {
  const issued = gdrs.agentArchetype.weapon;
  /** Two Agents Deployed to one Mission site, with the issued Weapon each, and a1 with a ballistic vest as well. */
  function deployed(archetype = 'apprehend_member') {
    const stocked = stock(newCampaign({ money: 5000 }), { ballistic_vest: 1 });
    const [a1, a2] = agentIds(stocked) as [string, string];
    const equipped = act(stocked, 'equipAgent', { agent: a1, equipment: 'ballistic_vest' });
    const { state: withSite, site } = addMissionSite(equipped, archetype);
    return { state: act(withSite, 'deployAgents', { missionSite: site, agents: [a1, a2] }), site, a1, a2 };
  }
  /** The Enemies of a Mission site who have a Frag grenade, one each. */
  const withGrenade = (state: CampaignState, site: string) =>
    state.world.current.missionSites[site]!.state.enemies.filter((id) => {
      const { archetype } = state.world.current.enemies[id]!;
      return gdrs.enemyArchetypes.get(archetype)!.explosives['frag_grenade'] === 1;
    });
  /** The same with two Frag grenades and a Stun grenade for each, and one more Frag grenade in Storage. */
  function armed(archetype?: string) {
    const before = deployed(archetype);
    const state = tweak(before.state, (world) => {
      for (const id of [before.a1, before.a2]) {
        world.agents[id]!.state.explosives = { frag_grenade: 2, stun_grenade: 1 };
      }
      world.agency.state.storage['frag_grenade'] = 1;
    });
    return { ...before, state };
  }
  const roundsOf = (state: CampaignState) => storage(state)['pistol_ammo'] ?? 0;
  const equipmentOf = (state: CampaignState) => state.world.history.turnReport!.missions[0]!.equipment;

  it('a Won Mission brings back the Items of its Killed, and each Weapon of its Enemies that is an Item with its spoils ammo outcome', () => {
    const { state: before, site, a1 } = deployed('raid_outpost');
    const enemies = before.world.current.missionSites[site]!.state.enemies;
    // The first Enemy has the Fallback Weapon, which has no price and so is no Item, and every other one a rifle.
    const state = tweak(before, (world) => {
      enemies.forEach((id, place) => {
        world.enemies[id]!.state.weapon = place === 0 ? gdrs.combatParameters.fallbackWeapon : 'rifle';
      });
    });
    const rounds = Object.fromEntries(enemies.map((id) => [`equipment.spoilsAmmo.${id}`, [2]]));
    const won = advance(state, { ...winning(site, { [a1]: { condition: 'dead' } }), ...rounds });
    const grenades = withGrenade(state, site).length;
    expect(grenades).toBeGreaterThan(0);
    const rifles = enemies.length - 1;
    const spoils = { rifle: rifles, rifle_ammo: 2 * rifles, frag_grenade: grenades };
    const returned = { [issued]: 1, ballistic_vest: 1 };
    expect(equipmentOf(won)).toEqual({ used: {}, spoils, returned, lost: {} });
    for (const [id, count] of Object.entries({ ...spoils, ...returned })) {
      expect([id, storage(won)[id]]).toEqual([id, (storage(state)[id] ?? 0) + count]);
    }
  });

  it('a team that retreats loses the Items of its Killed alone', () => {
    const { state, site, a1, a2 } = deployed();
    const back = advance(state, retreating(site, { [a1]: { condition: 'dead' } }));
    expect(equipmentOf(back)).toEqual({
      used: {},
      lost: { [issued]: 1, ballistic_vest: 1 },
      returned: {},
      spoils: {},
    });
    expect(agent(back, a2).state.weapon).toBe(issued);
    expect(storage(back)).toEqual(storage(state));
  });

  it('a wiped team loses all its Items, and its survivors wear the fallbacks', () => {
    const { state, site, a1 } = armed();
    const exhaustion = gdrs.tacticalStrainParameters.collapseExhaustion;
    const wiped = advance(
      state,
      losing(site, {
        [a1]: { condition: 'incapacitated', exhaustion, shot: 7, used: { frag_grenade: 1 } },
      }),
    );
    expect(equipmentOf(wiped)).toEqual({
      used: { pistol_ammo: 7, frag_grenade: 1 },
      lost: { [issued]: 2, ballistic_vest: 1, frag_grenade: 3, stun_grenade: 2 },
      returned: {},
      spoils: {},
    });
    expect(agent(wiped, a1).state).toMatchObject({
      weapon: gdrs.combatParameters.fallbackWeapon,
      armor: gdrs.equipment.fallbackArmor,
      explosives: {},
    });
    expect(storage(wiped)).toEqual({ ...storage(state), pistol_ammo: roundsOf(state) - 7 });
  });

  it('Storage loses the rounds that were shot, and whoever survives takes again from it what they used of their Explosives', () => {
    const { state, site, a1, a2 } = armed();
    const fates = {
      [a1]: { condition: 'dead', shot: 20, used: { stun_grenade: 1 } },
      [a2]: { shot: 5, used: { frag_grenade: 2, stun_grenade: 1 } },
    } as const;
    const back = advance(state, retreating(site, fates));
    expect(equipmentOf(back)).toEqual({
      used: { pistol_ammo: 25, frag_grenade: 2, stun_grenade: 2 },
      lost: { [issued]: 1, ballistic_vest: 1, frag_grenade: 2 },
      returned: {},
      spoils: {},
    });
    expect(roundsOf(back)).toBe(roundsOf(state) - 25);
    // The one Frag grenade in Storage, and no Stun grenade.
    expect(agent(back, a2).state.explosives).toEqual({ frag_grenade: 1 });
    expect(storage(back)['frag_grenade']).toBe(0);
  });

  it('the Explosives that the Enemies of a Won Mission have left are Spoils of war, from which the team is served as well', () => {
    const { state: before, site, a1, a2 } = armed('raid_outpost');
    const state = tweak(before, (world) => {
      world.agency.state.storage['frag_grenade'] = 0;
    });
    // Of the Enemies who have a Frag grenade, everybody throws it, or all but one.
    for (const left of [0, 1]) {
      const throwers = withGrenade(state, site).slice(left);
      const fates = Object.fromEntries([a1, ...throwers].map((id) => [id, { used: { frag_grenade: 1 } }]));
      const won = advance(state, winning(site, fates));
      expect(equipmentOf(won).spoils['frag_grenade'] ?? 0).toBe(left);
      expect(agent(won, a1).state.explosives).toEqual({ frag_grenade: 1 + left, stun_grenade: 1 });
      expect(agent(won, a2).state.explosives).toEqual({ frag_grenade: 2, stun_grenade: 1 });
      expect(storage(won)['frag_grenade'] ?? 0).toBe(0);
    }
  });
});
