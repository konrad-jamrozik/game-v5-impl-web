/**
 * Tests of BASICAI: the Required rating share; the Equipping plan, which gives a Weapon only while Storage has rounds
 * for it; the Next rung and the Strike team; and one Turn routine of a new Campaign, which keeps the Strike team in
 * base, investigates the Lead that unlocks Contracting first, sends everybody who is free on the first Mission, and
 * sells surplus Items; and that it rates Agents as the game does (REUSE). Every Tuning parameter a test depends on is
 * read from BASIC_AI_THRESHOLDS.
 */
import { describe, expect, it } from 'vite-plus/test';
import { kitOn, memberOf, ratingRulesIn } from '../../src/ai/basic/rating.ts';
import { nextRungs } from '../../src/ai/basic/strategy.ts';
import { meetsRequiredShare, requiredRatingSharePct } from '../../src/ai/basic/tuning.ts';
import { BASIC_AI_THRESHOLDS, createBasicAutopilotAi, makePlan } from '../../src/ai/index.ts';
import {
  byDeployedFirst,
  explosivesToBuy,
  planExplosives,
  planEquipment,
} from '../../src/ai/basic/equipping.ts';
import {
  RATING_FORMS,
  exactRatingOf,
  type AgentView,
  type CurrentLiveWorldStateView,
  type EquipmentView,
  type PlayerApi,
} from '../../src/engine/index.ts';
import { currentLiveWorldStateView, gameDataView } from '../../src/engine/views/views.ts';
import { ok, startEngine } from '../helpers/engine.ts';
import { catalogWith, newCampaign as campaignWith, setLevel, tweak } from '../helpers/game.ts';

describe('BASICAI: Required rating share', () => {
  it('rises by the Loss margin step for each Lost Mission at a Mission site of the same MissionSiteArchetype', () => {
    const sites = [
      { id: 'site-1', archetype: 'foil_sabotage' },
      { id: 'site-2', archetype: 'foil_sabotage' },
      { id: 'site-3', archetype: 'raid_safehouse' },
      { id: 'site-4', archetype: 'foil_sabotage' },
    ];
    const missions = [
      { missionSite: 'site-1', lifecycle: 'Lost' },
      { missionSite: 'site-2', lifecycle: 'Lost' },
      { missionSite: 'site-3', lifecycle: 'Lost' },
      // A Won or still Deployed Mission raises nothing.
      { missionSite: 'site-4', lifecycle: 'Won' },
    ];
    const required = (archetype: string, list = missions) =>
      requiredRatingSharePct(BASIC_AI_THRESHOLDS, sites, list, archetype);
    const margin = BASIC_AI_THRESHOLDS.combatMarginPct;
    const step = BASIC_AI_THRESHOLDS.lossMarginStepPct;
    expect(required('apprehend_member')).toBe(margin);
    expect(required('raid_safehouse')).toBe(margin + step);
    expect(required('foil_sabotage')).toBe(margin + 2 * step);
    expect(required('foil_sabotage', [])).toBe(margin);
  });

  it('is met by a Combat rating equal to the required share, and not by one below it', () => {
    expect(meetsRequiredShare(500, 500, 100)).toBe(true);
    expect(meetsRequiredShare(499, 500, 100)).toBe(false);
    expect(meetsRequiredShare(525, 500, 105)).toBe(true);
    expect(meetsRequiredShare(524, 500, 105)).toBe(false);
  });
});

describe('BASICAI: Combat ratings', () => {
  it.each(RATING_FORMS)(
    'are those of the game for whoever is in a team, in a formula of the form %s',
    (form) => {
      const catalog = catalogWith((raw) => {
        Object.assign(raw.get('combat_rating_parameters'), { level_form: form, item_form: form });
      });
      const { exhaustionFreePoints, exhaustionSpan } = catalog.combatRatingParameters;
      const state = tweak(campaignWith({ catalog }), (world) => {
        Object.values(world.agents).forEach(({ state: agent }, at) => {
          setLevel(agent, 5 + at, catalog);
          agent.weapon = 'rifle';
          agent.armor = 'ballistic_vest';
          agent.explosives = { frag_grenade: at };
          agent.exactExhaustionHundredths = 100 * (exhaustionFreePoints + Math.floor(exhaustionSpan / 2));
        });
      });
      const rules = ratingRulesIn(gameDataView(catalog));
      const { agents } = currentLiveWorldStateView(state, catalog);
      const rated = agents.map((agent) =>
        Math.round(exactRatingOf(memberOf(agent, agent.exhaustion, kitOn(agent)), rules)),
      );
      expect(new Set(rated).size).toBe(agents.length);
      expect(rated).toEqual(agents.map(({ combatRating }) => combatRating));
    },
  );
});

/** A new Campaign and its Current world state. */
async function newCampaign(seed: string) {
  const { engine } = await startEngine();
  ok(await engine.session.campaign.create({ seed }));
  return { engine, live: ok(engine.player.queries.getCurrentLiveWorldState()) };
}

const instance = (id: string) => Number(id.slice(id.lastIndexOf('-') + 1));

describe('BASICAI: Equipping', () => {
  it('gives a Weapon only while Storage holds its rounds for every Agent before, and the best first', async () => {
    const { live } = await newCampaign('equipping');
    const equipment = live.agency.equipment;
    const pistol = live.agents[0]?.weapon;
    const ratingOf = (id: string | null | undefined): number =>
      equipment.items.find((item) => item.id === id)?.combatRating ?? 0;
    // A better Weapon whose Ammo is not Unlocked yet, e.g. one taken as Spoils of war.
    const looted = equipment.items.find(
      (item) =>
        item.kind === 'weapon' &&
        ratingOf(item.id) > ratingOf(pistol) &&
        equipment.items.some((ammo) => ammo.id === item.ammoType && !ammo.unlocked),
    );
    if (looted === undefined) {
      throw new Error('The Game build has no better Weapon whose Ammo starts locked.');
    }
    const per = equipment.ammoShortMagazinesPerAgent * looted.magazine;
    // Three of them in Storage and rounds for two and a half.
    const items = equipment.items.map((item) =>
      item.id === looted.id
        ? { ...item, owned: 3, available: 3 }
        : item.id === looted.ammoType
          ? { ...item, available: 2 * per + Math.floor(per / 2) }
          : item,
    );
    const view: EquipmentView = { ...equipment, items };
    const ordered = [...live.agents].sort(
      (a, b) => b.averageLevel - a.averageLevel || instance(a.id) - instance(b.id),
    );
    const weapons = (mode: 'storage' | 'buying' | 'unlimited') => {
      const plan = planEquipment(live.agents, view, mode, new Map());
      return ordered.slice(0, 4).map((agent) => plan.kit.get(agent.id)?.weapon);
    };
    expect(weapons('storage')).toEqual([looted.id, looted.id, pistol, pistol]);
    // Its Ammo is not Unlocked, so buying cannot add rounds for the third.
    expect(weapons('buying')).toEqual([looted.id, looted.id, pistol, pistol]);
    expect(weapons('unlimited')).toEqual([looted.id, looted.id, looted.id, pistol]);
  });
  it('gives the best gear to the Deployed Agents first, then in Agent order', async () => {
    const { live } = await newCampaign('deployed-first');
    const ordered = [...live.agents].sort(
      (a, b) => b.averageLevel - a.averageLevel || instance(a.id) - instance(b.id),
    );
    const strongest = ordered[0];
    const weakest = ordered[ordered.length - 1];
    if (strongest === undefined || weakest === undefined || strongest === weakest) {
      throw new Error('A new Campaign needs two Agents.');
    }
    const deployed: AgentView = { ...weakest, assignment: { kind: 'Deployed', mission: 'mission-1' } };
    expect([strongest, deployed].sort(byDeployedFirst).map((agent) => agent.id)).toEqual([
      weakest.id,
      strongest.id,
    ]);
    expect([weakest, strongest].sort(byDeployedFirst).map((agent) => agent.id)).toEqual([
      strongest.id,
      weakest.id,
    ]);
  });

  it('has everybody carry in turn an Explosive that stuns and one that harms, and buys what is lacking', async () => {
    const { engine, live } = await newCampaign('explosives');
    const { explosives } = ok(engine.player.queries.getGameData());
    const stunner = explosives.reduce((best, one) => (one.stun > best.stun ? one : best));
    const harmer = explosives.find(({ damage, stun }) => damage > stun);
    if (harmer === undefined) {
      throw new Error('The Game build has no Explosive that harms more than it stuns.');
    }
    const [first, second] = [...live.agents].sort(byDeployedFirst) as [AgentView, AgentView];
    // One that harms and three that stun, for two Agents, as if the Agency could buy more of both.
    const owned = new Map([
      [stunner.id, 3],
      [harmer.id, 1],
    ]);
    const items = live.agency.equipment.items.map((item) => ({
      ...item,
      ...(owned.has(item.id) ? { owned: owned.get(item.id) ?? 0, unlocked: true } : {}),
    }));
    const view: EquipmentView = { ...live.agency.equipment, items };
    expect([...planExplosives([second, first], view, explosives, 2)]).toEqual([
      [first.id, { [stunner.id]: 1, [harmer.id]: 1 }],
      [second.id, { [stunner.id]: 2 }],
    ]);
    expect(explosivesToBuy(2, view, explosives, 2).map(({ id, count }) => [id, count])).toEqual([
      [harmer.id, 1],
    ]);
  });
});

describe('BASICAI: Next rung and Strike team', () => {
  it('sets each Faction the weakest Initiative MissionSiteArchetype stronger than every one Won against it', async () => {
    const { engine, live } = await newCampaign('rungs');
    const data = ok(engine.player.queries.getGameData());
    const ladder = data.missionSiteArchetypes
      .filter((item) => item.kind === 'initiative')
      .sort((a, b) => a.enemiesCombatRating - b.enemiesCombatRating);
    const [first, second] = live.factions;
    if (first === undefined || second === undefined || ladder.length < 2) {
      throw new Error('The Game build needs two Factions and two Initiative MissionSiteArchetypes.');
    }
    const rungs = nextRungs(live, data, new Map([[first.id, new Set([ladder[0]?.id ?? ''])]]));
    expect(rungs.get(first.id)?.archetype).toBe(ladder[1]?.id);
    expect(rungs.get(second.id)?.archetype).toBe(ladder[0]?.id);
  });

  it('keeps the Strike team within the Transport cap, leaving room for Contracting and one Investigation team', async () => {
    const { engine, live } = await newCampaign('strike');
    const plan = makePlan(
      live,
      ok(engine.player.queries.getCurrentRetiredWorldState()),
      ok(engine.player.queries.getGameData()),
      BASIC_AI_THRESHOLDS,
    );
    expect(plan.strike.length).toBeGreaterThan(0);
    expect(plan.strike.length).toBeLessThanOrEqual(live.agency.transportCap);
    expect(plan.strike.length).toBeLessThanOrEqual(
      live.agency.servingAgents - live.agency.contractingCap - BASIC_AI_THRESHOLDS.researchTeamSize,
    );
    // The Strike team is the first Agents in Agent order.
    expect(plan.strike.map((agent) => agent.id)).toEqual(
      plan.order.slice(0, plan.strike.length).map((agent) => agent.id),
    );
  });

  it('asks for the Agents of the more numerous Enemies of the Threat even when a stronger Next rung sets the goal', async () => {
    const { engine, live } = await newCampaign('strike-count');
    const data = ok(engine.player.queries.getGameData());
    // Every Initiative MissionSiteArchetype far stronger than any Response one, so that the weakest Next rung sets the
    // Strike goal's Combat rating.
    const strongest = Math.max(...data.missionSiteArchetypes.map((item) => item.enemiesCombatRating));
    const rungsStronger = {
      ...data,
      missionSiteArchetypes: data.missionSiteArchetypes.map((item) =>
        item.kind === 'initiative'
          ? { ...item, enemiesCombatRating: item.enemiesCombatRating + strongest }
          : item,
      ),
    };
    const plan = makePlan(
      live,
      ok(engine.player.queries.getCurrentRetiredWorldState()),
      rungsStronger,
      BASIC_AI_THRESHOLDS,
    );
    const weakest = [...plan.rungs.values()].sort((a, b) => a.combatRating - b.combatRating)[0];
    if (plan.threat === null || weakest === undefined || plan.goal === null) {
      throw new Error('A new Campaign needs a Threat and a Next rung.');
    }
    if (plan.threat.enemies <= weakest.enemies) {
      throw new Error('The Game build needs a Threat with more Enemies than the first Next rung.');
    }
    expect(plan.goal.combatRating).toBe(
      Math.ceil((weakest.combatRating * BASIC_AI_THRESHOLDS.combatMarginPct) / 100),
    );
    expect(plan.goal.enemies).toBe(plan.threat.enemies);
  });
});

type Engine = Awaited<ReturnType<typeof startEngine>>['engine'];

/** One Turn routine of the Basic Autopilot AI, and the Current world state it leaves when it requests Advance turn. */
async function routine(engine: Engine): Promise<CurrentLiveWorldStateView> {
  let end: CurrentLiveWorldStateView | null = null;
  const player: PlayerApi = {
    ...engine.player,
    actions: {
      ...engine.player.actions,
      advanceTurn: async () => {
        end = ok(engine.player.queries.getCurrentLiveWorldState());
        return engine.player.actions.advanceTurn();
      },
    },
  };
  await createBasicAutopilotAi().step({ player });
  const live = end as CurrentLiveWorldStateView | null;
  if (live === null) {
    throw new Error('The Turn routine did not request Advance turn.');
  }
  return live;
}

describe('BASICAI: one Turn routine', () => {
  // CTEST, Limits: each test plays a few Turns of one Campaign.
  it('keeps the Strike team in base and investigates the Lead that unlocks Contracting first', async () => {
    const { engine, live: start } = await newCampaign('routine');
    const retired = ok(engine.player.queries.getCurrentRetiredWorldState());
    const unlocking = retired.leads.find((lead) => lead.unlocksContracting && lead.canBeInvestigatedNow);
    const plan = makePlan(start, retired, ok(engine.player.queries.getGameData()), BASIC_AI_THRESHOLDS);
    const live = await routine(engine);
    expect(live.investigations[0]?.lead).toBe(unlocking?.id);
    for (const agent of live.agents.filter((item) => plan.strikeIds.has(item.id))) {
      expect(['Standby', 'Training']).toContain(agent.assignment?.kind);
    }
  });

  it('sends everybody who is free along with a Winning team, as many as may go there', async () => {
    const { engine } = await newCampaign('filling');
    const now = () => ok(engine.player.queries.getCurrentLiveWorldState());
    const active = () => now().missionSites.find((item) => item.lifecycle === 'Active');
    for (let turn = 1; turn < 20 && active() === undefined; turn += 1) {
      await createBasicAutopilotAi().step({ player: engine.player });
    }
    const site = active();
    if (site === undefined) {
      throw new Error('No Mission site appeared.');
    }
    const free = now().agents.filter((agent) => agent.deployable && agent.fitForWork);
    const ratings = free.map((agent) => agent.combatRating ?? 0).sort((a, b) => b - a);
    const fewer = ratings.slice(0, -1).reduce((sum, rating) => sum + rating, 0);
    // The test shows something only when a Winning team of fewer Agents could be formed as well.
    expect(meetsRequiredShare(fewer, site.enemiesCombatRating, BASIC_AI_THRESHOLDS.combatMarginPct)).toBe(
      true,
    );
    const places = Math.min(site.teamLimit, now().agency.transportCap);
    const after = await routine(engine);
    const deployed = after.agents.filter((agent) => agent.assignment?.kind === 'Deployed');
    expect(deployed.length).toBe(Math.min(places, free.length));
  });

  it('sells the Items no Agent is to wear beyond Spare Items of each', async () => {
    const { engine, live } = await newCampaign('selling');
    const pistol = live.agency.equipment.items.find((item) => item.id === live.agents[0]?.weapon);
    if (pistol === undefined) {
      throw new Error('The Initial roster wears no Item.');
    }
    const surplus = 20;
    ok(engine.session.developer.enable());
    ok(await engine.developer.actions.addMoney(pistol.price * surplus));
    ok(engine.session.developer.disable());
    ok(await engine.player.actions.buyItems([{ id: pistol.id, count: surplus }]));
    const after = await routine(engine);
    const owned = after.agency.equipment.items.find((item) => item.id === pistol.id)?.owned ?? 0;
    expect(owned).toBeLessThanOrEqual(after.agency.servingAgents + BASIC_AI_THRESHOLDS.spareItems);
    expect(owned).toBeLessThan(live.agents.length + surplus);
  });
});
