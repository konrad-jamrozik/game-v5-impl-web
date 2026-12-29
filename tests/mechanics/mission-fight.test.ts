/**
 * MISSION, Mission resolution: the Tactical combat that a Mission is fought as, i.e. its Combat map, its two sides, and
 * its seed, and what its Result does to the Campaign and leaves in the Turn report and the History.
 */
import { describe, expect, it } from 'vite-plus/test';
import { advanceTurnOf } from '../../src/engine/play.ts';
import { allAt } from '../../src/engine/mechanics/tactical-combat/attributes.ts';
import { layoutOf, startingAreaTiles } from '../../src/engine/mechanics/tactical-combat/map.ts';
import { decodeTacticalSetupSeed } from '../../src/engine/mechanics/tactical-combat/setup-seed.ts';
import {
  fightMission,
  missionCombatSeed,
  missionFights,
  resultOfReport,
  setupSeedOfMission,
  tacticalBuildOf,
} from '../../src/engine/mechanics/missions/mission-fight.ts';
import { isRejection } from '../../src/engine/result.ts';
import { checkInvariants } from '../../src/engine/state/invariants.ts';
import type { CampaignState } from '../../src/engine/state/types.ts';
import { bootstrapGdrCatalog } from '../../src/gdr/index.ts';
import { DECIDED_TIME } from '../helpers/fights.ts';
import {
  act,
  addMissionSite,
  advance,
  agent,
  agentIds,
  funding,
  gdrs,
  losing,
  missionAt,
  newCampaign,
  retreating,
  setLevel,
  tweak,
  useExampleCatalog,
  winning,
  withAgents,
} from '../helpers/game.ts';

// The levels, the Weapons, and the Consequences that the expected values follow from are Fixture values; see
// EXAMPLE_VALUES.
useExampleCatalog({ legacy: true });

/** A new Campaign with a Mission site and so many of its Agents Deployed there. */
function deployed(archetype: string, count: number) {
  const { state: withSite, site } = addMissionSite(newCampaign(), archetype);
  const team = agentIds(withSite).slice(0, count);
  const state = act(withSite, 'deployAgents', { missionSite: site, agents: team });
  return { state, site, team, enemies: state.world.current.missionSites[site]!.state.enemies };
}

/** What the only Mission of a Campaign would be fought from now. */
const setupSeedNow = ({ world }: CampaignState): string =>
  setupSeedOfMission(world.current, missionFights(world.current, gdrs)[0]!, gdrs);

describe('MISSION: the Tactical combat of a Mission', () => {
  it('has a Combat map with room for a team of the Team limit and for every Enemy, whatever the Mission site', () => {
    const catalog = bootstrapGdrCatalog();
    const { content, maps } = tacticalBuildOf(catalog);
    for (const { id, combatMap, teamLimit, enemies } of catalog.missionSiteArchetypes) {
      const layout = layoutOf(
        maps.find((map) => map.id === combatMap)!,
        content.pieces,
      );
      const room = (side: 'agents' | 'enemies') => startingAreaTiles(layout, side).length;
      expect(room('agents'), id).toBeGreaterThanOrEqual(teamLimit);
      expect(room('enemies'), id).toBeGreaterThanOrEqual(enemies.reduce((sum, [, count]) => sum + count, 0));
    }
  });

  it('has the Agents and the Enemies as they are, on the Combat map of the Mission site, and in the Simultaneous mode', () => {
    const { state: before, site, team, enemies } = deployed('foil_sabotage', 2);
    const [a1] = team as [string];
    const explosives = { frag_grenade: 2 };
    const state = tweak(before, (world) => {
      const { state: veteran } = world.agents[a1]!;
      setLevel(veteran, 5.2);
      Object.assign(veteran, {
        weapon: 'rifle',
        armor: 'ballistic_vest',
        explosives,
        exactExhaustionHundredths: 1250,
      });
      Object.assign(world.agency.state.storage, { rifle_ammo: 40, pistol_ammo: 25 });
    });
    const held = decodeTacticalSetupSeed(setupSeedNow(state));
    if (isRejection(held)) {
      throw new Error(held.message);
    }
    expect(held).toMatchObject({
      map: gdrs.missionSiteArchetypes.find(({ id }) => id === 'foil_sabotage')!.combatMap,
      mode: 'simultaneous',
      // Nobody of either side is placed by hand: the Tactical combat begins at once.
      inputs: [{ time: 0, input: { kind: 'begin' } }],
      agents: [
        {
          attributes: allAt(520),
          weapon: 'rifle',
          armor: 'ballistic_vest',
          exhaustion: 12.5,
          explosives,
          rounds: 40,
        },
        {
          attributes: allAt(300),
          weapon: 'combat_pistol',
          armor: 'standard_uniform',
          explosives: {},
          rounds: 25,
        },
      ],
    });
    const world = state.world.current;
    expect(held.enemies).toEqual(
      enemies.map((id) => {
        const { level, weapon, armor, terror, explosives } = gdrs.enemyArchetypes.get(
          world.enemies[id]!.archetype,
        )!;
        return { name: expect.any(String), attributes: allAt(level), weapon, armor, terror, explosives };
      }),
    );
    expect(held.seed).toBe(missionCombatSeed(world.seed, missionAt(state, site)));
  });

  it('draws from a seed of its own, which follows from the Campaign seed and the Mission alone', () => {
    const seed = missionCombatSeed('abc', 'mission-1');
    expect(seed).toMatch(/^m[0-9a-f]{16}$/);
    expect(missionCombatSeed('abc', 'mission-1')).toBe(seed);
    expect(missionCombatSeed('abc', 'mission-2')).not.toBe(seed);
    expect(missionCombatSeed('abd', 'mission-1')).not.toBe(seed);
    // A Player action that draws a random outcome of the Campaign changes nothing of the Tactical combat.
    const { state } = deployed('foil_sabotage', 2);
    const later = act(state, 'startInvestigation', {
      lead: 'locate_red_dawn_member',
      agents: [agentIds(state)[2]],
    });
    expect(later.world.current.rng).not.toEqual(state.world.current.rng);
    expect(setupSeedNow(later)).toBe(setupSeedNow(state));
  });

  it('has each side in the ascending order of the numbers of their Instance IDs, whatever order the team was sent in', () => {
    const team = ['agent-12', 'agent-3', 'agent-7'];
    const { state: withSite, site } = addMissionSite(withAgents(newCampaign(), 12), 'raid_hq');
    const state = act(withSite, 'deployAgents', { missionSite: site, agents: team });
    // MISSION, Deploying Agents: the Team sent and the Current team keep the order of `agents`.
    const mission = state.world.current.missions[missionAt(state, site)]!;
    expect([mission.constants.teamSent, mission.state.currentTeam]).toEqual([team, team]);
    const number = (id: string) => Number(id.slice(id.lastIndexOf('-') + 1));
    const enemies = [...state.world.current.missionSites[site]!.state.enemies].sort(
      (a, b) => number(a) - number(b),
    );
    expect(enemies.length).toBeGreaterThanOrEqual(10);
    const [report] = advance(state, winning(site)).world.history.turnReport!.tacticalCombats;
    expect(report!.combatants.map(({ id }) => id)).toEqual(['agent-3', 'agent-7', 'agent-12', ...enemies]);
  });
});

describe('MISSION: the Result of a Tactical combat in the Campaign', () => {
  it('everybody of a wiped team who is alive comes home: with Health lost to Recovery, and otherwise to Standby', () => {
    const { state, site, team } = deployed('foil_sabotage', 3);
    const [collapsed, wounded, dead] = team as [string, string, string];
    const after = advance(
      state,
      losing(site, {
        [collapsed]: { condition: 'incapacitated', exhaustion: 100 },
        [wounded]: { condition: 'incapacitated', healthLost: 28 },
      }),
    );
    expect(after.world.history.turnReport!.missions[0]).toMatchObject({
      result: 'Lost',
      killed: [dead],
      toRecovery: [wounded],
      toStandby: [collapsed],
    });
    expect(agent(after, collapsed).state).toMatchObject({
      assignment: { kind: 'Standby' },
      status: 'InTransit',
      healthLostHundredths: 0,
    });
    expect(agent(after, wounded).state).toMatchObject({
      assignment: { kind: 'Recovery' },
      status: 'InTransit',
      healthLostHundredths: 2800,
    });
    expect(agent(after, dead).state).toMatchObject({ assignment: null, status: 'Killed' });
  });

  it('whom somebody of their own side killed counts for nobody, and an Agent killed so was killed by no Enemy', () => {
    const { state, site, team, enemies } = deployed('foil_sabotage', 2);
    const [a1, a2] = team as [string, string];
    const [e1, e2] = enemies as [string, string];
    // Of the 6 Enemies the first kills the second, and one burns; a1 kills the other 4 and, by mistake, a2.
    const after = advance(
      state,
      winning(site, {
        [a2]: { condition: 'dead', killedBy: a1 },
        [e2]: { killedBy: e1 },
        [enemies[2]!]: { killedBy: null },
      }),
    );
    expect(enemies).toHaveLength(6);
    expect(agent(after, a1).state.enemiesKilled).toBe(4);
    expect(agent(after, a2).state.killedBy).toEqual({ enemy: null, missionSite: site });
  });

  it('the Loss severity of a Lost Response Mission is that of the Enemies as they came out of it', () => {
    const { state: before, site, team, enemies } = deployed('foil_sabotage', 1);
    const state = tweak(before, (world) => (world.panicHundredths = 1000));
    const [i1, i2, i3, , s1] = enemies as [string, string, string, string, string];
    // Of four initiates of level 2 and two soldiers of level 5, i.e. of 18 levels, one initiate is Incapacitated, one has
    // half of their Health left, one is tired, which does not count, and one soldier is dead: 0 + 1 + 2 + 2 + 0 + 5.
    const after = advance(
      state,
      retreating(site, {
        [i1]: { condition: 'incapacitated' },
        [i2]: { healthLost: 10 },
        [i3]: { exhaustion: 60 },
        [s1]: { condition: 'dead', killedBy: team[0]! },
      }),
    );
    // An operation of level 2 Lost costs 8 Panic and 1 funding: 8 × 10 / 18 = 4.44 rounds up to 4.5, and a loss of 0.56
    // funding to 1.
    expect(after.world.history.turnReport!.missions[0]).toMatchObject({
      lossSeverityTenThousandths: 5555,
      consequence: { panicIncreaseHundredths: 450, fundingChange: -1 },
    });
    expect(after.world.current.panicHundredths).toBe(1450);
    expect(funding(after)).toBe(funding(state) - 1);
  });
});

describe('MISSION: Tactical combat report', () => {
  it('holds each Combatant as they went in and came out, and the History entry keeps a part of it', () => {
    const { state: before, site, team, enemies } = deployed('apprehend_member', 2);
    const [a1, a2] = team as [string, string];
    const [e1, e2, e3] = enemies as [string, string, string];
    const state = tweak(before, (world) => {
      Object.assign(world.agents[a1]!.state, {
        armor: 'ballistic_vest',
        explosives: { frag_grenade: 2 },
        exactExhaustionHundredths: 1150,
      });
      world.agency.state.storage['pistol_ammo'] = 100;
    });
    const mission = missionAt(state, site);
    // The first of each side does all the harm to the other side.
    const after = advance(
      state,
      winning(site, {
        [a1]: { healthLost: 12, exhaustion: 8, shot: 13, used: { frag_grenade: 1 } },
        [a2]: { condition: 'dead', killedBy: e2 },
        [e3]: { condition: 'incapacitated', healthLost: 18 },
      }),
    );
    // Exhaustion is rounded up to a whole number, and that of the Mission itself comes later.
    const agentStart = { averageLevel: 300, mostHealthHundredths: 3000, weapon: 'combat_pistol' };
    const enemyStart = {
      side: 'enemy',
      averageLevel: 200,
      mostHealthHundredths: 2000,
      weapon: 'combat_pistol',
      armor: 'basic_clothing',
    };
    // Enemies never run out of rounds; two Agents share those in Storage.
    const enemyHas = { rounds: null, explosives: {} };
    const enemyStarts = { healthHundredths: 2000, armorPoints: 0, exhaustion: 0 };
    const dead = {
      healthHundredths: 0,
      armorPoints: 0,
      exhaustion: 0,
      exactExhaustionHundredths: 0,
      condition: 'dead',
      unconscious: false,
    };
    // COMBAT, Combat rating: each level of Shooting accuracy below 5 divides by 1.25, so a1 with two Frag grenades of
    // factor 1.2 rates 100 × 0.64 × √((30 + 20) / 50) × 1.44 = 92 and a2 100 × 0.64 × √(30 / 50) = 50. In the end a1 has
    // 18 Health, no armor, and one Frag grenade: 100 × 0.64 × √(18 / 50) × 1.2 = 46. Three initiates of level 2 rate
    // 100 × 0.512 × √(20 / 50) = 32 each, times the Ground factor 1.5.
    const ratings = { ratingsStart: { agents: 142, enemies: 144 }, ratingsEnd: { agents: 46, enemies: 0 } };
    expect(after.world.history.turnReport!.tacticalCombats).toEqual([
      {
        mission,
        outcome: 'Won',
        time: DECIDED_TIME,
        combatants: [
          {
            id: a1,
            side: 'agent',
            ...agentStart,
            armor: 'ballistic_vest',
            start: {
              healthHundredths: 3000,
              armorPoints: 20,
              exhaustion: 12,
              rounds: 50,
              explosives: { frag_grenade: 2 },
            },
            final: {
              healthHundredths: 1800,
              armorPoints: 0,
              exhaustion: 20,
              exactExhaustionHundredths: 1950,
              condition: 'ableToFight',
              unconscious: false,
              rounds: 37,
              explosives: { frag_grenade: 1 },
            },
            killedBy: null,
            damageDealtHundredths: 5800,
            damageTakenHundredths: 1200,
          },
          {
            id: a2,
            side: 'agent',
            ...agentStart,
            armor: 'standard_uniform',
            start: {
              healthHundredths: 3000,
              armorPoints: 0,
              exhaustion: 0,
              rounds: 50,
              explosives: {},
            },
            final: { ...dead, rounds: 50, explosives: {} },
            killedBy: e2,
            damageDealtHundredths: 0,
            damageTakenHundredths: 3000,
          },
          {
            id: e1,
            ...enemyStart,
            start: { ...enemyStarts, ...enemyHas },
            final: { ...dead, ...enemyHas },
            killedBy: a1,
            damageDealtHundredths: 4200,
            damageTakenHundredths: 2000,
          },
          {
            id: e2,
            ...enemyStart,
            start: { ...enemyStarts, ...enemyHas },
            final: { ...dead, ...enemyHas },
            killedBy: a1,
            damageDealtHundredths: 0,
            damageTakenHundredths: 2000,
          },
          {
            id: e3,
            ...enemyStart,
            start: { ...enemyStarts, ...enemyHas },
            final: { ...dead, ...enemyHas, healthHundredths: 200, condition: 'incapacitated' },
            killedBy: null,
            damageDealtHundredths: 0,
            damageTakenHundredths: 1800,
          },
        ],
        ...ratings,
        setupSeed: null,
        redoable: false,
      },
    ]);
    const kept = (id: string, start: number, end: number, condition: string) => ({
      id,
      side: team.includes(id) ? 'agent' : 'enemy',
      averageLevel: team.includes(id) ? 300 : 200,
      startHealthHundredths: start,
      endHealthHundredths: end,
      condition,
    });
    expect(after.world.history.historyEntries.at(-1)!.report.missions[0]).toMatchObject({
      mission,
      combatOutcome: 'Won',
      combatTime: DECIDED_TIME,
      killed: [a2],
      wounded: [a1],
      unharmed: [],
      combatants: [
        kept(a1, 3000, 1800, 'ableToFight'),
        kept(a2, 3000, 0, 'dead'),
        kept(e1, 2000, 0, 'dead'),
        kept(e2, 2000, 0, 'dead'),
        kept(e3, 2000, 200, 'incapacitated'),
      ],
      ...ratings,
    });
  });

  it('of a Mission fought to its end agrees with the Campaign, and its Tactical setup seed fights the same again', () => {
    const catalog = bootstrapGdrCatalog();
    const { state, site } = addMissionSite(newCampaign({ catalog }), 'apprehend_member', { catalog });
    const team = agentIds(state).slice(0, 3);
    const sent = act(state, 'deployAgents', { missionSite: site, agents: team }, 'player', catalog);
    const after = advanceTurnOf(sent, catalog);
    if (isRejection(after)) {
      throw new Error(after.message);
    }
    expect(checkInvariants(after, catalog)).toEqual([]);
    const { missions, tacticalCombats } = after.world.history.turnReport!;
    const [report] = tacticalCombats;
    expect(missions[0]!.result).toBe(report!.outcome === 'Won' ? 'Won' : 'Lost');
    for (const { id, side, final, mostHealthHundredths } of report!.combatants) {
      const { healthLostHundredths } = (
        side === 'agent' ? after.world.current.agents[id]! : after.world.current.enemies[id]!
      ).state;
      expect([id, healthLostHundredths]).toEqual([id, mostHealthHundredths - final.healthHundredths]);
      if (side === 'agent') {
        const came =
          final.condition === 'dead' ? 'killed' : healthLostHundredths > 0 ? 'toRecovery' : 'toStandby';
        expect(missions[0]![came]).toContain(id);
      }
    }
    expect(fightMission(report!.setupSeed!, catalog)).toEqual(resultOfReport(report!));
  });
});
