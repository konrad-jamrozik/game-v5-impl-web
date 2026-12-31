/**
 * Tests of VALUES, the Values screen. What follows from the values is worked out by the rules of a Campaign, so its
 * Agreement tests (REUSE) play the same in one: for how long Agents work and rest, what money a Turn brings, how long an
 * Investigation takes, and when a Faction becomes more active. The others check at which Mission sites a changed value has
 * the Test team fight again, that its odds are those of a Mission, and that everybody is rated as the game rates them with the
 * same Variant. The screen counts with average new Agents, so those of these Campaigns are average ones too. The screen
 * itself is tested in `e2e/values-screen.spec.ts`.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  createCombatTools,
  gdrsOfVariant,
  type RulesVariant,
  type TacticalCombatantSetup,
  type ValueGroups,
} from '../../src/engine/index.ts';
import { agentAnswers } from '../../src/simulators/values/agents.ts';
import { agentsOf, enemiesAt, ratingOfTeam } from '../../src/simulators/teams.ts';
import { siteFigures, type TestTeam } from '../../src/simulators/values/combat.ts';
import { economyAnswers, standardStart } from '../../src/simulators/values/economy.ts';
import { activityFigures } from '../../src/simulators/values/factions.ts';
import { gainOf, turnsOfLead } from '../../src/simulators/values/leads.ts';
import { keyOfFight, siteFights, siteOddsWith } from '../../src/simulators/values/site-fights.ts';
import { ok } from '../helpers/engine.ts';
import {
  act,
  addMissionSite,
  advance,
  agent,
  agentIds,
  arriveAgent,
  catalogWith,
  gdrs,
  money,
  newCampaign,
  onlyFaction,
  setAssignment,
  setHealthLeft,
  healthLeft,
  tweak,
  units,
  winning,
  withAverageAgents,
  type Injected,
} from '../helpers/game.ts';
import type { CampaignState } from '../../src/engine/state/types.ts';
import type { GdrCatalog } from '../../src/gdr/index.ts';

const RICH = 1_000_000;

/** Plays Turn after Turn until something has come about, and tells how many Turns it took. */
function turnsUntil(
  start: CampaignState,
  hasComeAbout: (state: CampaignState) => boolean,
  injected: Injected = {},
  catalog: GdrCatalog = gdrs,
): number {
  let state = start;
  for (let turns = 0; turns <= 1_000; turns += 1) {
    if (hasComeAbout(state)) {
      return turns;
    }
    state = advance(state, injected, catalog);
  }
  throw new Error('It has not come about within 1,000 Turns.');
}

describe('VALUES: What follows from the values', () => {
  describe('Agents', () => {
    const answers = agentAnswers(gdrs);
    const start = withAverageAgents(newCampaign({ money: RICH }));
    const [id] = agentIds(start) as [string];
    const own = (state: CampaignState) => agent(state, id).state;
    const isOnStandby = (state: CampaignState) => own(state).assignment?.kind === 'Standby';

    it('work for as many Turns in a row, and rest for as many, as in a Campaign', () => {
      expect(turnsUntil(setAssignment(start, [id], 'Contracting'), isOnStandby)).toBe(
        answers.contractingTurns,
      );
      const tired = tweak(start, (world) => {
        const { exhaustionWorkLimit } = gdrs.agentParameters;
        world.agents[id]!.state.exactExhaustionHundredths = 100 * exhaustionWorkLimit;
      });
      const isFit = (state: CampaignState) =>
        units(own(state)).exhaustion <= gdrs.agentParameters.exhaustionWorkStartMax;
      expect(turnsUntil(tired, isFit)).toBe(answers.restAfterWork);
    });

    it('recover from what they have lost of their Health in as many Turns as in a Campaign', () => {
      const hurt = tweak(setAssignment(start, [id], 'Recovery'), (world) => {
        setHealthLeft(world.agents[id]!.state, healthLeft(own(start)) / 2);
      });
      expect(turnsUntil(hurt, isOnStandby)).toBe(answers.recoveryFromHalf);
    });

    it('become better by Training and by Missions as fast as in a Campaign', () => {
      const { level } = units(own(start));
      const isBetter = (state: CampaignState) => units(own(state)).level >= level + 1;
      const gains = { [`agent.trainingGain.${id}`]: [true] };
      expect(turnsUntil(setAssignment(start, [id], 'Training'), isBetter, gains)).toBe(
        answers.trainingToNextLevel,
      );

      const { state, site } = addMissionSite(start, gdrs.missionSiteArchetypes[0]!.id);
      const back = advance(act(state, 'deployAgents', { missionSite: site, agents: [id] }), winning(site));
      const [once] = answers.levelsAfter;
      expect(once?.missions).toBe(1);
      expect(units(own(back)).level).toBe(once!.level / 100);
    });
  });

  it('Money: a Turn changes that of a new Campaign as in a Campaign, whoever is on Contracting', () => {
    const { startIdle, startAtCap, contractingCap } = economyAnswers(gdrs);
    const { startingMoney, startingFunding } = standardStart(gdrs);
    const start = withAverageAgents(newCampaign({ money: startingMoney, funding: startingFunding }));
    const changeWith = (working: number): number =>
      money(advance(setAssignment(start, agentIds(start).slice(0, working), 'Contracting'))) - money(start);
    expect(changeWith(0)).toBe(startIdle);
    expect(changeWith(contractingCap)).toBe(startAtCap);
  });

  it('Leads: a team investigates for as many Turns as in a Campaign where it is certain what a Lead needs', () => {
    const certain = catalogWith((raw) => {
      raw.get('investigation_parameters')['required_progress_max_pct'] = 100;
    });
    const lead = certain.leads.find(({ id }) => id === 'locate_red_dawn_member')!;
    const start = withAverageAgents(newCampaign({ money: RICH, catalog: certain }), certain);
    const team = agentIds(start);
    const investigating = tweak(
      act(start, 'startInvestigation', { lead: lead.id, agents: team }, 'player', certain),
      (world) => {
        team.forEach((id) => {
          arriveAgent(world.agents[id]!.state);
        });
      },
    );
    const isDone = ({ world }: CampaignState) =>
      Object.values(world.current.investigations).every(({ state }) => state.lifecycle === 'Completed');
    const gain = gainOf({ agents: team.length, level: certain.agentArchetype.level }, certain);
    expect(turnsUntil(investigating, isDone, {}, certain)).toBe(turnsOfLead(lead, gain, certain));
  });

  it('Factions: become more active in the same Turns as in a Campaign where it is certain how long each level lasts', () => {
    const certain = catalogWith((raw) => {
      raw.get('red_dawn')['initial_lasts_turns'] = [3, 3];
      gdrs.factionActivityLevels.forEach(({ id, lastsTurns }) => {
        if (Array.isArray(lastsTurns)) {
          raw.get(id)['lasts_turns'] = [4, 4];
        }
      });
    });
    const start = newCampaign({ money: RICH, catalog: certain, quietFactions: false });
    const levels = activityFigures(certain);
    expect(levels.length).toBeGreaterThan(1);
    for (const { level, from } of levels) {
      const isAt = (state: CampaignState) => onlyFaction(state).state.activityLevel === level.id;
      expect(1 + turnsUntil(start, isAt, {}, certain), level.id).toBe(from[0]);
    }
  });
});

const GAME = ok(gdrsOfVariant(null));
const TEAM: TestTeam = {
  agents: 6,
  level: 450,
  weapon: 'rifle',
  armor: 'ballistic_vest',
  explosives: { frag_grenade: 1 },
  exhaustion: 10,
};

describe('VALUES: The Test team', () => {
  const nothing = { values: {} };
  const fightsWith = (values: ValueGroups) => siteFights(ok(gdrsOfVariant({ name: 'x', values })), TEAM);
  const everywhere = GAME.missionSiteArchetypes.map(({ id }) => id);
  /** The Mission sites with somebody of whom something holds. */
  const where = (holds: (enemy: TacticalCombatantSetup) => boolean): readonly string[] =>
    GAME.missionSiteArchetypes.filter((site) => enemiesAt(site, GAME).some(holds)).map(({ id }) => id);
  /** Something that is found at some Mission sites, but not at all of them. */
  const atSome = <Thing>(things: Iterable<Thing>, sitesOf: (thing: Thing) => readonly string[]): Thing =>
    [...things].find((thing) => {
      const { length } = sitesOf(thing);
      return length > 0 && length < everywhere.length;
    })!;

  const withWeapon = (weapon: string) => where((enemy) => enemy.weapon === weapon);
  const theirs = atSome(
    [...GAME.weapons.keys()].filter((weapon) => weapon !== TEAM.weapon),
    withWeapon,
  );
  const sitesOfKind = (kind: string) =>
    GAME.missionSiteArchetypes
      .filter(({ enemies }) => enemies.some(([id, count]) => id === kind && count > 0))
      .map(({ id }) => id);
  const kind = atSome(
    GAME.combatantArchetypes.map(({ id }) => id),
    sitesOfKind,
  );
  it.each<readonly [string, ValueGroups, readonly string[]]>([
    ['the price of what they carry, nowhere', { 'weapons.rifle': { price: 1 } }, []],
    ['what a Lead needs, nowhere', { 'leads.locate_red_dawn_member': { required_progress: 1 } }, []],
    ['how Quick combats go, nowhere', { quick_combat_model: { blows: 7 } }, []],
    ['what their Weapon does, everywhere', { 'weapons.rifle': { base_weapon_damage: 1 } }, everywhere],
    [
      'what a Weapon of some Enemies does, where these are',
      { [`weapons.${theirs}`]: { base_weapon_damage: 1 } },
      withWeapon(theirs),
    ],
    [
      'the level of an Enemy, where they are',
      { [`enemy_archetypes.${kind}`]: { level: 12.5 } },
      sitesOfKind(kind),
    ],
    ['how the Tactical AI decides, everywhere', { 'tactical_ai.weigh': { to_post: 0 } }, everywhere],
  ])('fights again at the Mission sites that a changed value concerns: %s', (_what, values, expected) => {
    const after = new Map(fightsWith(values).map((fight) => [fight.site, fight]));
    const again = fightsWith({})
      .filter((fight) => keyOfFight(after.get(fight.site)!, { values }) !== keyOfFight(fight, nothing))
      .map(({ site }) => site);
    expect(again.toSorted()).toEqual(expected.toSorted());
  });

  it('has the Odds of a Mission, and needs the fewest Agents whose odds are as good as asked', () => {
    const tools = ok(createCombatTools(null));
    const oddsOf = siteOddsWith(GAME, nothing, 0.8);
    for (const fight of fightsWith({})) {
      const { site, map, enemies, member, agents, most } = fight;
      const oddsWith = (count: number) =>
        ok(tools.getOdds({ agents: agentsOf([{ ...member, agents: count }]), enemies, map, seed: '1' }))!;
      const need = Array.from({ length: most }, (_, at) => at + 1).find((count) => oddsWith(count) >= 0.8);
      expect(oddsOf(fight), site).toEqual({ odds: oddsWith(agents), need: need ?? null });
    }
  });

  it('has no odds where a changed value has it fight otherwise, or for a Weapon of which the odds know nothing', () => {
    const sitesWithout = (values: ValueGroups, team: TestTeam = TEAM): readonly string[] => {
      const gdrs = ok(gdrsOfVariant({ name: 'x', values }));
      const oddsOf = siteOddsWith(gdrs, { values }, 0.8);
      return siteFights(gdrs, team)
        .filter((fight) => oddsOf(fight) === null)
        .map(({ site }) => site);
    };
    expect(sitesWithout({ 'weapons.rifle': { price: 1 } })).toEqual([]);
    expect(sitesWithout({ [`enemy_archetypes.${kind}`]: { level: 12.5 } }).toSorted()).toEqual(
      sitesOfKind(kind).toSorted(),
    );
    expect(sitesWithout({}, { ...TEAM, weapon: 'shotgun' }).toSorted()).toEqual(everywhere.toSorted());
  });
});

describe('VALUES: The formula of the Combat rating', () => {
  it('is that of the game for everybody who is rated on the screen, whichever form and numbers it has', () => {
    const added: RulesVariant = {
      name: 'added',
      values: {
        combat_rating_parameters: {
          level_form: 'add',
          item_form: 'add',
          level_growth: { shooting_accuracy: 1.3, toughness: 1.2 },
        },
        'weapons.rifle': { combat_rating: 140 },
      },
    };
    for (const variant of [null, added]) {
      const catalog = ok(gdrsOfVariant(variant));
      const tools = ok(createCombatTools(variant));
      for (const { site, agents, rating } of siteFigures(TEAM, catalog)) {
        const sides = {
          agents: agentsOf([{ ...TEAM, agents }]),
          enemies: enemiesAt(site, catalog),
          map: site.combatMap,
          seed: '1',
        };
        expect(ok(tools.rateSides(sides)), site.id).toEqual({
          agents: ratingOfTeam([{ ...TEAM, agents }], catalog),
          enemies: rating,
        });
      }
    }
    expect(ratingOfTeam([TEAM], ok(gdrsOfVariant(added)))).not.toBe(ratingOfTeam([TEAM], GAME));
  });
});
