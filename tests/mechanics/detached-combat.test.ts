/**
 * Tests of COMBAT, Detached Combat and Batch of Detached Combats, for `developer.tools.fightCombat(setup)` and
 * `developer.tools.fightCombatBatch(setup, count)`.
 */
import { describe, expect, it } from 'vite-plus/test';
import {
  BATCH_MAX_COUNT,
  detachedCombat,
  detachedCombatBatch,
  type DetachedCombatBatchResult,
  type DetachedCombatResult,
  type DetachedCombatSetup,
  type DetachedEnemyEntry,
} from '../../src/engine/mechanics/combat/detached-combat.ts';
import { isRejection } from '../../src/engine/result.ts';
import type { Engine } from '../../src/engine/index.ts';
import { errorCode, ok, startEngine } from '../helpers/engine.ts';
import { gdrs } from '../helpers/game.ts';

function fought(setup: unknown): DetachedCombatResult {
  const result = detachedCombat(gdrs, setup);
  if (isRejection(result)) {
    throw new Error(`Expected the setup to be accepted: ${result.message}`);
  }
  return result;
}

function batch(setup: unknown, count: unknown, stop?: unknown): DetachedCombatBatchResult {
  const result = detachedCombatBatch(gdrs, setup, count, stop);
  if (isRejection(result)) {
    throw new Error(`Expected the batch to be accepted: ${result.message}`);
  }
  return result;
}

function rejection(setup: unknown): string {
  const result = detachedCombat(gdrs, setup);
  return isRejection(result) ? result.reason : 'accepted';
}

const explicitAgent = {
  kind: 'explicit',
  baseSkill: 100,
  currentHealth: 30,
  effectiveMaxHealth: 30,
  exhaustion: 0,
  effectiveWeaponDamage: 10,
} as const;
const fourAgents = [explicitAgent, explicitAgent, explicitAgent, explicitAgent];
/** Four Agents against the Enemies of a `raid_outpost`. */
const raid = (seed: string): DetachedCombatSetup => ({
  agents: fourAgents,
  enemies: { missionSiteArchetype: 'raid_outpost' },
  seed,
});

describe('COMBAT: Detached Combat', () => {
  it('gives the same outputs for the same setup and can differ for another Detached seed', () => {
    expect(fought(raid('1'))).toEqual(fought(raid('1')));
    const reports = new Set(
      ['1', '2', '3', '4', '5', '6', '7', '8'].map((seed) => JSON.stringify(fought(raid(seed)).combatReport)),
    );
    expect(reports.size).toBeGreaterThan(1);
  });

  it('expands a MissionSiteArchetype into the Enemies a new Mission site of it would have, in creation order', () => {
    const archetype = gdrs.missionSiteArchetypes.find((item) => item.id === 'raid_outpost')!;
    const entries: DetachedEnemyEntry[] = archetype.enemies.flatMap(([id, count]) =>
      new Array<DetachedEnemyEntry>(count).fill({ kind: 'enemyArchetype', id }),
    );
    const expanded = fought(raid('s'));
    expect(expanded).toEqual(fought({ agents: fourAgents, enemies: entries, seed: 's' }));
    expect(expanded.combatReport.enemies).toHaveLength(entries.length);
    expect(
      expanded.participants.filter((participant) => participant.side === 'enemy').map((p) => p.named),
    ).toEqual(entries.map((entry) => ({ kind: 'enemyArchetype', id: (entry as { id: string }).id })));
    // An EnemyArchetype contributes an unhurt and rested Enemy with its base skill and its base health.
    const soldier = gdrs.enemyArchetypes.get('soldier')!;
    const one = fought({
      agents: fourAgents,
      enemies: [{ kind: 'enemyArchetype', id: 'soldier' }],
      seed: 's',
    });
    expect(one.combatReport.participants[4]!.start).toMatchObject({
      skillHundredths: soldier.skill * 100,
      currentHealthHundredths: soldier.baseHealth * 100,
      maxHealth: soldier.baseHealth,
      exhaustion: 0,
      weaponDamage: gdrs.weapons.get(soldier.weapon)!.damage,
      armor: gdrs.armors.get(soldier.armor)!.armor,
    });
    // COMBAT, Detached Combat: an explicit entry that leaves out effective armor has armor 0.
    expect(one.combatReport.participants[0]!.start.armor).toBe(0);
    const armored = fought({
      agents: [{ ...explicitAgent, effectiveArmor: 6 }],
      enemies: [{ kind: 'enemyArchetype', id: 'soldier' }],
      seed: 's',
    });
    expect(armored.combatReport.participants[0]!.start.armor).toBe(6);
  });

  it('applies GDR values the setup supplies and keeps the Game build values otherwise', () => {
    const enemies = [{ kind: 'enemyArchetype', id: 'initiate' }];
    const incapacitatedAtStart = (result: DetachedCombatResult): boolean =>
      result.combatReport.participants[0]!.start.incapacitated;
    // Fixture values: no loss of skill from exhaustion, so that only the exhaustion clause can hold.
    const noPenalty = { exhaustion_penalty_pct: 0 };
    const limit = gdrs.agentParameters.exhaustionIncapacitation;
    const tired = { ...explicitAgent, exhaustion: limit - 1 };
    // The Game build's exhaustion_incapacitation is kept: one point below it is not Incapacitated, at it is.
    expect(incapacitatedAtStart(fought({ agents: [tired], enemies, gdrValues: noPenalty, seed: 'g' }))).toBe(
      false,
    );
    expect(
      incapacitatedAtStart(
        fought({
          agents: [{ ...explicitAgent, exhaustion: limit }],
          enemies,
          gdrValues: noPenalty,
          seed: 'g',
        }),
      ),
    ).toBe(true);
    // A supplied exhaustion_incapacitation at the exhaustion of the Agent has them Incapacitated from Combat start.
    const lowered = fought({
      agents: [tired],
      enemies,
      gdrValues: { ...noPenalty, exhaustion_incapacitation: limit - 1 },
      seed: 'g',
    });
    expect(lowered.combatReport).toMatchObject({ outcome: 'Wiped', rounds: 0 });
    // A decimal value may be given as its text. Fixture values: with no free points and 1% per point, exhaustion 20
    // gives effective skill 80 of skill 100, which meets the skill clause under a fraction of 0.9 and not under 0.7.
    const skillClause = (fraction: string) =>
      fought({
        agents: [{ ...explicitAgent, exhaustion: 20 }],
        enemies,
        gdrValues: {
          exhaustion_free_points: 0,
          exhaustion_penalty_pct: 1,
          exhaustion_incapacitation: 100,
          incapacitation_skill_fraction: fraction,
        },
        seed: 'g',
      });
    expect(skillClause('0.9').combatReport).toMatchObject({ outcome: 'Wiped', rounds: 0 });
    expect(incapacitatedAtStart(skillClause('0.7'))).toBe(false);
    expect(
      fought({ agents: [tired], enemies, gdrValues: { weapon_damage_range: 0.25 }, seed: 'g' }),
    ).toBeDefined();
  });

  it('rejects an invalid setup by its first fault and fights nothing', () => {
    const enemies: DetachedEnemyEntry[] = [{ kind: 'enemyArchetype', id: 'initiate' }];
    const base = { agents: [explicitAgent], enemies, seed: 'x' };
    expect(rejection(base)).toBe('accepted');
    expect(rejection({ ...base, agents: [] })).toBe('empty_agents_side');
    // COMBAT, CombatParameters, for a rating value given as a GDR value.
    expect(rejection({ ...base, gdrValues: { rating_team_size_exponent: 2.5 } })).toBe('invalid_gdr_value');
    expect(rejection({ ...base, gdrValues: { rating_base_weapon_damage: 0 } })).toBe('invalid_gdr_value');
    expect(rejection({ ...base, gdrValues: { rating_base_health: 0, rating_base_armor: 0 } })).toBe(
      'invalid_gdr_value',
    );
    // A removed rating value is no GDR value a Combat reads.
    expect(rejection({ ...base, gdrValues: { rating_bonus_per_armor: 0.004 } })).toBe('invalid_gdr_value');
    // An Agent is given by explicit values alone, and no entry names an Agent or an Enemy of a Campaign.
    expect(rejection({ ...base, agents: [{ kind: 'agent', id: 'agent-1' }] })).toBe('malformed_setup');
    expect(rejection({ ...base, agents: enemies })).toBe('malformed_setup');
    expect(rejection({ ...base, enemies: [{ kind: 'enemy', id: 'enemy-1' }] })).toBe('malformed_setup');
    expect(rejection({ ...base, enemies: [{ kind: 'enemyArchetype', id: 'dragon' }] })).toBe(
      'unknown_enemy_archetype',
    );
    expect(rejection({ ...base, enemies: { missionSiteArchetype: 'nowhere' } })).toBe(
      'unknown_mission_site_archetype',
    );
    // Only the entry of an Agent names a Weapon, one of the Game build.
    expect(rejection({ ...base, agents: [{ ...explicitAgent, weapon: 'rifle' }] })).toBe('accepted');
    expect(rejection({ ...base, agents: [{ ...explicitAgent, weapon: 'bow' }] })).toBe('unknown_weapon');
    expect(rejection({ ...base, enemies: [{ ...explicitAgent, weapon: 'rifle' }] })).toBe('unknown_weapon');
    for (const bad of [
      { currentHealth: 31 },
      { currentHealth: -1 },
      { baseSkill: 10.555 },
      { effectiveMaxHealth: 0 },
      // The exhaustion of an Agent is their Exact exhaustion, with at most two digits after the decimal point.
      { exhaustion: 1.555 },
      { effectiveWeaponDamage: 0 },
      { effectiveArmor: -1 },
      { effectiveArmor: 1.5 },
    ]) {
      expect(rejection({ ...base, agents: [{ ...explicitAgent, ...bad }] })).toBe('value_out_of_range');
    }
    // An Enemy's base skill and current health are whole numbers.
    expect(rejection({ ...base, enemies: [{ ...explicitAgent, baseSkill: 10.5 }] })).toBe(
      'value_out_of_range',
    );
    expect(rejection({ ...base, agents: [{ ...explicitAgent, baseSkill: 10.55 }] })).toBe('accepted');
    expect(rejection({ ...base, agents: [{ ...explicitAgent, effectiveArmor: 4 }] })).toBe('accepted');
    for (const gdrValues of [
      { incapacitation_skill_fraction: 1 },
      { weapon_damage_range: '1.5' },
      { exhaustion_per_attack: 0, exhaustion_per_defense: 0 },
      { exhaustion_incapacitation: 10 },
      { exhaustion_per_attack: -1 },
      { initial_roster_size: 3 },
    ]) {
      expect(rejection({ ...base, gdrValues })).toBe('invalid_gdr_value');
    }
    expect(rejection({ ...base, seed: '' })).toBe('invalid_seed');
    expect(rejection({ ...base, seed: 'é' })).toBe('invalid_seed');
    expect(rejection({ ...base, seed: 7 })).toBe('invalid_seed');
    // The first fault is named: an empty Agents' side before an invalid seed.
    expect(rejection({ ...base, agents: [], seed: '' })).toBe('empty_agents_side');
    expect(rejection(null)).toBe('malformed_setup');
  });
});

describe('COMBAT: Combat summary and Batch of Detached Combats', () => {
  const setup = raid('raid_outpost|4');

  it('returns the Combat summary and the final values of each participant with the Combat report, and they agree', () => {
    for (const seed of ['1', '2', '3', '4', '5', '6']) {
      const { summary, participants, combatReport } = fought(raid(seed));
      expect(summary).toEqual({
        outcome: combatReport.outcome,
        agentsDead: participants.filter((p) => p.side === 'agent' && p.dead).length,
      });
      const { length } = fourAgents;
      expect(participants).toEqual(
        combatReport.participants.map(({ final }, index) =>
          expect.objectContaining({
            side: index < length ? 'agent' : 'enemy',
            position: index < length ? index + 1 : index - length + 1,
            finalCurrentHealthHundredths: final.currentHealthHundredths,
            finalExhaustion: final.exhaustion,
            dead: final.condition === 'dead',
          }),
        ),
      );
    }
  });

  it('fights Combat i with the Detached seed <seed>#<i> and totals the batch', () => {
    const result = batch(setup, 12);
    expect(result.combats).toHaveLength(12);
    result.combats.forEach((summary, index) => {
      const full = fought(raid(`raid_outpost|4#${index + 1}`));
      expect(summary).toEqual(full.summary);
      expect(summary.outcome).toBe(full.combatReport.outcome);
    });
    const count = (outcome: string) => result.combats.filter((summary) => summary.outcome === outcome).length;
    expect(result.totals).toEqual({
      fought: 12,
      won: count('Won'),
      retreated: count('Retreated'),
      wiped: count('Wiped'),
      agentsDead: result.combats.reduce((sum, summary) => sum + summary.agentsDead, 0),
    });
    // Every Combat starts from the setup's values, so a batch's first Combats do not depend on its count.
    expect(batch(setup, 3).combats).toEqual(result.combats.slice(0, 3));
  });

  it('stops after the Combat at which enough Combats were, or were not, Won', () => {
    const all = batch(setup, 40).combats;
    const ended = (wonLimit: number, notWonLimit: number): number => {
      let won = 0;
      let lost = 0;
      for (const [index, summary] of all.entries()) {
        if (summary.outcome === 'Won') {
          won += 1;
        } else {
          lost += 1;
        }
        if (won >= wonLimit || lost >= notWonLimit) {
          return index + 1;
        }
      }
      return all.length;
    };
    for (const stop of [{ won: 1 }, { notWon: 1 }, { won: 5, notWon: 3 }, { won: 36, notWon: 5 }]) {
      const limits = { won: Infinity, notWon: Infinity, ...stop };
      const stopped = batch(setup, 40, stop);
      const count = ended(limits.won, limits.notWon);
      expect(stopped.combats).toEqual(all.slice(0, count));
      expect(stopped.totals.fought).toBe(count);
    }
    // A stop the count cannot reach fights every Combat.
    expect(batch(setup, 40, { won: 41, notWon: 41 }).combats).toEqual(all);
    const reason = (stop: unknown): string => {
      const result = detachedCombatBatch(gdrs, setup, 3, stop);
      return isRejection(result) ? result.reason : 'accepted';
    };
    expect(reason({ won: 0 })).toBe('invalid_stop');
    expect(reason({ won: 1.5 })).toBe('invalid_stop');
    expect(reason({ wins: 2 })).toBe('invalid_stop');
    expect(reason([1])).toBe('invalid_stop');
    expect(reason({})).toBe('accepted');
  });

  it('rejects a bad count, a too long last Detached seed, and a bad setup, and fights nothing', () => {
    const reason = (s: unknown, count: unknown): string => {
      const result = detachedCombatBatch(gdrs, s, count);
      return isRejection(result) ? result.reason : 'accepted';
    };
    expect(reason(setup, 0)).toBe('invalid_count');
    expect(reason(setup, 1.5)).toBe('invalid_count');
    expect(reason(setup, BATCH_MAX_COUNT + 1)).toBe('invalid_count');
    expect(reason(setup, '3')).toBe('invalid_count');
    expect(reason(setup, BATCH_MAX_COUNT)).toBe('accepted');
    // 61 characters leave room for "#9" but not for "#10".
    const long = { ...setup, seed: 'x'.repeat(62) };
    expect(reason(long, 9)).toBe('accepted');
    expect(reason(long, 10)).toBe('invalid_seed');
    expect(reason({ ...setup, agents: [] }, 3)).toBe('empty_agents_side');
  });
});

describe('DEV: developer.tools.fightCombat through the engine API', () => {
  async function campaign(): Promise<Engine> {
    const { engine } = await startEngine();
    ok(await engine.session.campaign.create({ seed: 'detached' }));
    return engine;
  }

  it('is available only with Dev mode enabled', async () => {
    const { session, developer } = await campaign();
    expect(errorCode(developer.tools.fightCombat(raid('1')))).toBe('dev_mode_disabled');
    ok(session.developer.enable());
    expect(ok(developer.tools.fightCombat(raid('1'))).combatReport.log.length).toBeGreaterThan(0);
    expect(errorCode(developer.tools.fightCombatBatch(raid('1'), 0))).toBe('invalid_input');
    const fromBatch = ok(developer.tools.fightCombatBatch(raid('1'), 5));
    expect(fromBatch.combats).toHaveLength(5);
    expect(ok(developer.tools.fightCombat(raid('1#5'))).summary).toEqual(fromBatch.combats[4]);
    const rejected = developer.tools.fightCombat(raid(''));
    expect(rejected.ok ? null : rejected.error.reason).toBe('invalid_seed');
  });

  it('changes no Campaign state, Timeline, Turn report, or later random outcome of the Campaign', async () => {
    const used = await campaign();
    const untouched = await campaign();
    for (const engine of [used, untouched]) {
      ok(engine.session.developer.enable());
    }
    const before = ok(used.developer.queries.getCampaignState());
    const timeline = ok(used.session.timeline.getStatus());
    for (const seed of ['1', '2', '3']) {
      ok(used.developer.tools.fightCombat(raid(seed)));
    }
    ok(used.developer.tools.fightCombatBatch(raid('4'), 3));
    expect(ok(used.developer.queries.getCampaignState())).toEqual(before);
    expect(ok(used.session.timeline.getStatus())).toEqual(timeline);
    expect(ok(used.player.queries.getTurnReport())).toBeNull();
    for (const engine of [used, untouched]) {
      ok(await engine.player.actions.advanceTurn());
    }
    expect(ok(used.player.queries.getTurnReport())).toEqual(ok(untouched.player.queries.getTurnReport()));
    expect(ok(used.player.queries.getCurrentLiveWorldState())).toEqual(
      ok(untouched.player.queries.getCurrentLiveWorldState()),
    );
  });
});
