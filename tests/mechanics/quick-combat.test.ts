/**
 * Tests of QCOMBAT: how a Quick combat goes, what is recorded and told of it, and the GDRs that stand for the Combat maps.
 * What each of its numbers is worth is no test's matter: `npm run quick:compare` tells how far Quick combats lie from
 * Tactical combats.
 */
import { describe, expect, it } from 'vite-plus/test';
import { createCombatTools } from '../../src/engine/index.ts';
import { allAt } from '../../src/engine/mechanics/tactical-combat/attributes.ts';
import {
  combatantOfArchetype,
  type TacticalCombatantSetup,
} from '../../src/engine/mechanics/tactical-combat/tactical-state.ts';
import { retreatedCheckHolds } from '../../src/engine/mechanics/combat/combat.ts';
import { quickBuildOf } from '../../src/engine/mechanics/missions/mission-fight.ts';
import {
  RATE_COMBATS,
  RATE_SEED,
  QUICK_COMBATS_MOST,
  quickCombatRatingsOf,
  quickCombatReportOf,
  quickCombatTotalsOf,
  quickSetupOf,
} from '../../src/engine/mechanics/quick-combat/quick-combat-report.ts';
import {
  foughtQuickly,
  type QuickSetup,
  type QuickState,
} from '../../src/engine/mechanics/quick-combat/quick-combat.ts';
import { isRejection, type Rejection } from '../../src/engine/result.ts';
import { bootstrapGdrCatalog, type MissionSiteArchetypeGdr } from '../../src/gdr/index.ts';
import { must } from '../../src/kernel/index.ts';
import { foughtForRate, partsOf, together } from '../../src/simulators/quick-rate.ts';
import { errorCode, inspect, ok, startEngine } from '../helpers/engine.ts';
import { expectDefective } from '../helpers/game.ts';

const gdrs = bootstrapGdrCatalog();
const build = quickBuildOf(gdrs);
const sites = gdrs.missionSiteArchetypes;

const accepted = <T>(value: T | Rejection): T => {
  if (isRejection(value)) {
    throw new Error(value.message);
  }
  return value;
};
const reasonOf = (value: unknown): string | null => (isRejection(value) ? value.reason : null);

/** So many people alike, each of one level in every Attribute. */
const team = (
  count: number,
  level: number,
  values: Partial<TacticalCombatantSetup> = {},
): TacticalCombatantSetup[] =>
  Array.from({ length: count }, (_, place) => ({
    name: `Somebody ${place + 1}`,
    attributes: allAt(100 * level),
    weapon: 'rifle',
    armor: 'ballistic_vest',
    ...values,
  }));

const enemiesOf = ({ enemies }: MissionSiteArchetypeGdr): TacticalCombatantSetup[] =>
  enemies.flatMap(([id, count]) => {
    const archetype = must(gdrs.enemyArchetypes.get(id), id);
    return Array.from({ length: count }, (_, place) =>
      combatantOfArchetype({ ...archetype, side: 'enemies' }, `${archetype.name} ${place + 1}`),
    );
  });

/** The Enemies of a Mission site against as many trained Agents, or as many as may be sent. */
const missionOf = (site: MissionSiteArchetypeGdr, seed: string): QuickSetup => {
  const enemies = enemiesOf(site);
  const explosives = { frag_grenade: 1, stun_grenade: 1 };
  return {
    agents: team(Math.min(site.teamLimit, enemies.length), 5, { explosives, rounds: 60 }),
    enemies,
    map: site.combatMap,
    seed,
  };
};
const SEEDS = ['a', 'b', 'c', 'd'] as const;
const missions = sites.flatMap((site) => SEEDS.map((seed) => missionOf(site, seed)));

const even: QuickSetup = { agents: team(8, 5), enemies: team(8, 5), map: sites[0]!.combatMap, seed: 'even' };

describe('QCOMBAT: how a Quick combat goes', () => {
  it('goes the same way from the same setup, whether or not it is recorded, and another way from another seed', () => {
    for (const setup of missions) {
      const { result, record } = accepted(foughtQuickly(build, setup));
      expect(record).toEqual({ start: [], attacks: [], rounds: [] });
      expect(accepted(foughtQuickly(build, setup, true)).result).toEqual(result);
    }
    const [one, other] = ['one', 'other'].map(
      (seed) => accepted(foughtQuickly(build, { ...even, seed })).result,
    );
    expect(one).not.toEqual(other);
  });

  it('ends as its Combat outcome says, and in every one of the three', () => {
    const outcomes = new Set<string>();
    for (const setup of missions) {
      const { result } = accepted(foughtQuickly(build, setup));
      const standing = (side: 'agents' | 'enemies') =>
        result[side].filter(({ condition }) => condition === 'ableToFight').length;
      outcomes.add(result.outcome);
      expect(standing('enemies') === 0).toBe(result.outcome === 'Won');
      if (result.outcome !== 'Won') {
        expect(standing('agents') === 0).toBe(result.outcome === 'Wiped');
      }
      expect(result.time % build.content.rules.phaseTime).toBe(0);
    }
    expect([...outcomes].sort()).toEqual(['Retreated', 'Wiped', 'Won']);
  });

  it('is recorded so that what the record tells comes to its Result', () => {
    for (const setup of missions) {
      const { result, record } = accepted(foughtQuickly(build, setup, true));
      const supplied = [...setup.agents, ...setup.enemies];
      const isAgent = (combatant: number) => combatant < setup.agents.length;
      const now: QuickState[] = [...record.start];
      record.rounds.forEach((round, before) => {
        const attacks = record.attacks.filter((attack) => attack.round === before + 1);
        // In its Phase each member of a side does one thing at most, and whoever is Ducking or out of the fight nothing.
        expect(new Set(attacks.map(({ by }) => by)).size).toBe(attacks.length);
        for (const { by, target, harmed, changed } of attacks) {
          expect(now[by]).toMatchObject({ condition: 'ableToFight', ducking: false });
          expect(isAgent(target)).toBe(!isAgent(by));
          const was = [...now];
          for (const { combatant, now: state } of changed) {
            now[combatant] = state;
          }
          for (const { combatant, armorRemoved, healthRemovedHundredths } of harmed) {
            expect(now[combatant]).toMatchObject({
              armorPoints: was[combatant]!.armorPoints - armorRemoved,
              healthHundredths: was[combatant]!.healthHundredths - healthRemovedHundredths,
            });
          }
        }
        for (const { combatant, now: state } of round.changed) {
          now[combatant] = state;
        }
        expect(now.map(({ condition }) => condition === 'ableToFight')).toEqual(round.able);
        const rating = (agents: boolean) =>
          now.reduce((sum, state, combatant) => sum + (isAgent(combatant) === agents ? state.rating : 0), 0);
        expect(round.ratings).toEqual({ agents: rating(true), enemies: rating(false) });
      });
      expect(result.time).toBe(record.rounds.length * build.content.rules.phaseTime);
      [...result.agents, ...result.enemies].forEach((final, combatant) => {
        const { healthHundredths, armorPoints, exhaustionHundredths, condition, unconscious } = final;
        expect(now[combatant]).toMatchObject({
          healthHundredths,
          armorPoints,
          exhaustionHundredths,
          condition,
          unconscious,
        });
        // What they carried and did not use is what they come home with.
        const own = record.attacks.filter(({ by }) => by === combatant);
        const { rounds, explosives = {} } = supplied[combatant]!;
        const shot = own.reduce((sum, { kind, fires }) => sum + (kind === 'shots' ? fires : 0), 0);
        expect(final.rounds).toBe(rounds === undefined ? null : rounds - shot);
        for (const [id, count] of Object.entries(explosives)) {
          const used = own.filter(({ explosive }) => explosive === id).length;
          expect(final.explosives[id] ?? 0).toBe(count - used);
        }
      });
    }
  });

  it('the Agents attack no more once the Retreated check holds, and are gone a few Combat rounds later', () => {
    const { combatParameters } = gdrs;
    let retreats = 0;
    for (const setup of missions) {
      const { result, record } = accepted(foughtQuickly(build, setup, true));
      const start = record.start.slice(0, setup.agents.length).reduce((sum, { rating }) => sum + rating, 0);
      const held = record.rounds.findIndex(({ ratings: { agents, enemies } }) =>
        retreatedCheckHolds(agents, enemies, start, combatParameters),
      );
      if (result.outcome !== 'Retreated') {
        continue;
      }
      retreats += 1;
      expect(held).toBeGreaterThanOrEqual(0);
      const later = record.attacks.filter(({ round }) => round > held + 1);
      expect(later.filter(({ by }) => by < setup.agents.length)).toEqual([]);
      const { retreatRounds } = must(build.grounds.get(setup.map as string), 'The ground of a Mission');
      expect(record.rounds.length - held - 1).toBeLessThanOrEqual(Math.ceil(retreatRounds));
    }
    expect(retreats).toBeGreaterThan(0);
  });

  it('whoever has nothing to shoot with strikes, and whoever has shot all their rounds does', () => {
    const kindsOf = (values: Partial<TacticalCombatantSetup>) => {
      const setup = { ...even, agents: team(8, 9, values), enemies: team(8, 3) };
      const { attacks } = accepted(foughtQuickly(build, setup, true)).record;
      return attacks.filter(({ by }) => by < 8);
    };
    expect(new Set(kindsOf({ weapon: 'knife' }).map(({ kind }) => kind))).toEqual(new Set(['blows']));
    const attacks = kindsOf({ rounds: 1 });
    const isFirst = (attack: (typeof attacks)[number]) =>
      attacks.find(({ by }) => by === attack.by) === attack;
    for (const attack of attacks.filter(isFirst)) {
      expect(attack).toMatchObject({ kind: 'shots', fires: 1 });
    }
    const later = attacks.filter((attack) => !isFirst(attack));
    expect(new Set(later.map(({ kind }) => kind))).toEqual(new Set(['blows']));
  });

  it('is won by the side of the far higher levels, whichever side that is', () => {
    const wonOf = (agents: number, enemies: number) =>
      accepted(
        quickCombatTotalsOf(build, { ...even, agents: team(8, agents), enemies: team(8, enemies) }, 50),
      ).outcomes.Won;
    expect(wonOf(9, 3)).toBeGreaterThan(45);
    expect(wonOf(3, 9)).toBeLessThan(5);
  });
});

describe('QCOMBAT: Quick combats that a simulator or a tool has fought', () => {
  it('a report holds the Tactical setup seed that fights the same again, and the Combat ratings of every moment', () => {
    for (const setup of missions.slice(0, 12)) {
      const report = accepted(quickCombatReportOf(build, setup));
      expect(report.result).toEqual(accepted(foughtQuickly(build, setup)).result);
      const again = accepted(quickSetupOf(report.setupSeed));
      expect(accepted(quickCombatReportOf(build, again))).toEqual(report);
      expect(report.combatants.map(({ side, name }) => [side, name])).toEqual([
        ...setup.agents.map(({ name }) => ['agents', name]),
        ...setup.enemies.map(({ name }) => ['enemies', name]),
      ]);
      expect(report.ratings).toHaveLength(report.record.rounds.length + 1);
      expect(report.ratings[0]).toEqual(quickCombatRatingsOf(build, setup));
      expect(report.ratings[1]).toEqual(report.record.rounds[0]!.ratings);
    }
  });

  it('adds up how so many end, number i of them with the seed <seed>#<i>', () => {
    const setup = missionOf(sites[0]!, 'many');
    const totals = accepted(quickCombatTotalsOf(build, setup, 30));
    const each = Array.from(
      { length: 30 },
      (_, i) => accepted(foughtQuickly(build, { ...setup, seed: `many#${i + 1}` })).result,
    );
    const endedIn = (outcome: string) => each.filter((result) => result.outcome === outcome).length;
    const fell = (side: 'agents' | 'enemies', condition: string) =>
      each.flatMap((result) => result[side]).filter((final) => final.condition === condition).length;
    expect(totals).toEqual({
      fought: 30,
      outcomes: { Won: endedIn('Won'), Retreated: endedIn('Retreated'), Wiped: endedIn('Wiped') },
      fallen: {
        agents: { dead: fell('agents', 'dead'), incapacitated: fell('agents', 'incapacitated') },
        enemies: { dead: fell('enemies', 'dead'), incapacitated: fell('enemies', 'incapacitated') },
      },
    });
  });

  it('gives the Quick win rate by the same Quick combats, whoever shares them', () => {
    const setup = missionOf(sites[0]!, RATE_SEED);
    const tools = ok(createCombatTools(null));
    const all = ok(tools.fightQuickCombats(setup, RATE_COMBATS));
    for (const most of [1, 7, RATE_COMBATS]) {
      const parts = partsOf(RATE_COMBATS, most).map((part) => foughtForRate(tools, setup, part));
      expect(together(parts)).toEqual(all);
    }
  });

  it('has odds only for the Agents of a Mission: at its site, against its own Enemies, and as in the Campaign', () => {
    const tools = ok(createCombatTools(null));
    for (const site of sites) {
      const setup = missionOf(site, 'odds');
      const rifles = {
        ...setup,
        agents: setup.agents.map((agent) => ({ ...agent, explosives: { frag_grenade: 1 } })),
      };
      const odds = ok(tools.getOdds(rifles));
      expect(odds, site.id).toBeGreaterThan(0);
      expect(odds, site.id).toBeLessThan(1);
      expect(ok(tools.getOdds({ ...rifles, enemies: [...rifles.enemies, ...rifles.enemies] }))).toBeNull();
      // Whoever has no round left fights with the Fallback Weapon.
      const withKnife = rifles.agents.map((agent) => ({
        ...agent,
        weapon: gdrs.combatParameters.fallbackWeapon,
      }));
      expect(
        ok(tools.getOdds({ ...rifles, agents: rifles.agents.map((agent) => ({ ...agent, rounds: 0 })) })),
      ).toBe(ok(tools.getOdds({ ...rifles, agents: withKnife })));
    }
    expect(ok(tools.getOdds(even))).toBeNull();
  });

  it('fights nothing from a setup or a number that is none', () => {
    const reportOf = (value: unknown) => {
      const setup = quickSetupOf(value);
      return reasonOf(isRejection(setup) ? setup : quickCombatReportOf(build, setup));
    };
    expect(reportOf({ ...even, map: 'nowhere' })).toBe('no_quick_combat_ground');
    expect(reportOf({ ...even, agents: [] })).toBe('empty_side');
    expect(reportOf({ ...even, seed: '' })).toBe('malformed_setup');
    expect(reportOf(null)).toBe('malformed_setup');
    expect(reportOf('ts1-nothing')).not.toBeNull();
    for (const count of [0, 1.5, '3', QUICK_COMBATS_MOST + 1]) {
      expect(reasonOf(quickCombatTotalsOf(build, even, count))).toBe('invalid_count');
    }
    expect(reasonOf(quickCombatTotalsOf(build, even, 1, 0))).toBe('invalid_count');
  });

  it('needs no Campaign, and as a Developer tool Dev mode, and changes nothing of a Campaign', async () => {
    const { engine } = await startEngine();
    const { combatSimulator, developer } = engine.session;
    const report = ok(combatSimulator.fightQuickCombat(even));
    ok(await engine.session.campaign.create({ seed: 'quick' }));
    expect(errorCode(engine.developer.tools.fightQuickCombat(even))).toBe('dev_mode_disabled');
    ok(developer.enable());
    const before = inspect(engine);
    expect(ok(engine.developer.tools.fightQuickCombat(report.setupSeed))).toEqual(report);
    expect(ok(engine.developer.tools.fightQuickCombats(even, 5))).toEqual(
      ok(combatSimulator.fightQuickCombats(even, 5)),
    );
    expect(ok(combatSimulator.rateSides(even))).toEqual(report.ratings[0]);
    expect(inspect(engine)).toEqual(before);
  });
});

describe('QCOMBAT: GDRs', () => {
  it('every Mission site has the numbers of its Combat map, and every Weapon that shoots has its own', () => {
    expectDefective((raw) => (raw.get('motel_ground')['combat_map'] = 'nowhere'));
    expectDefective(
      (raw) => (raw.get('motel_ground')['combat_map'] = raw.get('temple_ground')['combat_map']),
    );
    expectDefective((raw) => (raw.get('motel_ground')['people'] = 0));
    expectDefective((raw) => (raw.get('motel_ground')['first'] = { $decimal: '1.5' }));
    expectDefective((raw) => delete raw.get('quick_combat_model')['luck']);
    expectDefective((raw) => {
      const { weapons } = raw.get('quick_combat_model');
      weapons.$entries = weapons.$entries.slice(1);
    });
  });
});
